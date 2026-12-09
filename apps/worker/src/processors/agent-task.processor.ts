import crypto from "node:crypto";
import type { ModelGateway } from "@shadowroot/ai-gateway";
import {
  approvalRequests,
  auditLogs,
  tenants,
  withTenantContext,
  type ShadowrootDb,
} from "@shadowroot/db";
import { createLogger } from "@shadowroot/observability";
import { parseAgentTaskJob } from "@shadowroot/queue";
import type { Job } from "bullmq";
import { and, eq } from "drizzle-orm";
import { buildApprovalGatedAgentGraph } from "../orchestration/approval-gated-graph.js";

export interface ProcessorDependencies {
  db: ShadowrootDb;
  modelGateway: ModelGateway;
  envAllowExternalSecurityData: boolean;
}

export function createAgentTaskProcessor(deps: ProcessorDependencies) {
  const logger = createLogger("worker-processor");
  const graph = buildApprovalGatedAgentGraph(deps.modelGateway);

  return async function processAgentJob(job: Job): Promise<{
    status: string;
    summary?: string;
  }> {
    const payload = parseAgentTaskJob(job.data);

    return withTenantContext(
      deps.db,
      {
        tenantId: payload.tenantId,
        actorRole: "worker",
      },
      async (tx) => {
        const tenantRows = await tx
          .select({
            id: tenants.id,
            allowExternalAiSecurityData: tenants.allowExternalAiSecurityData,
            approvedAiProviders: tenants.approvedAiProviders,
          })
          .from(tenants)
          .where(eq(tenants.id, payload.tenantId))
          .limit(1);

        const tenant = tenantRows[0];
        if (!tenant) {
          throw new Error(`Tenant "${payload.tenantId}" not found.`);
        }

        let approvalStatus: "NONE" | "PENDING" | "APPROVED" | "REJECTED" =
          "NONE";
        let approvedByUserId: string | undefined;

        if (payload.approvalRequestId) {
          const approvalRows = await tx
            .select({
              status: approvalRequests.status,
              decidedByUserId: approvalRequests.decidedByUserId,
            })
            .from(approvalRequests)
            .where(
              and(
                eq(approvalRequests.id, payload.approvalRequestId),
                eq(approvalRequests.tenantId, payload.tenantId)
              )
            )
            .limit(1);

          const record = approvalRows[0];
          if (record) {
            approvalStatus =
              record.status === "EXPIRED" ? "REJECTED" : record.status;
            approvedByUserId = record.decidedByUserId ?? undefined;
          }
        }

        const result = await graph.invoke({
          tenantId: payload.tenantId,
          correlationId: payload.correlationId,
          requestedAction: payload.requestedAction,
          dataClassification: payload.dataClassification,
          inputRef: payload.inputRef,
          privacyPolicy: {
            tenantId: payload.tenantId,
            allowExternalSecurityData:
              deps.envAllowExternalSecurityData &&
              tenant.allowExternalAiSecurityData,
            approvedExternalProviders: tenant.approvedAiProviders,
          },
          approvalStatus,
          approvedByUserId,
          requiresHumanApproval: false,
          status: "INITIALIZED",
          resultSummary: undefined,
        });

        if (
          result.status === "AWAITING_HUMAN_APPROVAL" &&
          !payload.approvalRequestId
        ) {
          const payloadHash = crypto
            .createHash("sha256")
            .update(
              `${payload.tenantId}:${payload.workflowId}:${payload.requestedAction}:${payload.inputRef}`
            )
            .digest("hex");

          await tx.insert(approvalRequests).values({
            tenantId: payload.tenantId,
            workflowRunId: payload.correlationId,
            actionType: payload.requestedAction,
            riskLevel: "CRITICAL",
            payloadHash,
            status: "PENDING",
            requestedByAgent: payload.workflowId,
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          });
        }

        await tx.insert(auditLogs).values({
          tenantId: payload.tenantId,
          actorType: "worker",
          actorId: `worker-job:${job.id ?? payload.correlationId}`,
          eventType: `agent_workflow.${result.status.toLowerCase()}`,
          targetType: "workflow_run",
          targetId: payload.correlationId,
          metadata: {
            requestedAction: payload.requestedAction,
            classification: payload.dataClassification,
            status: result.status,
          },
        });

        logger.info("Processed agent orchestration job", {
          tenantId: payload.tenantId,
          correlationId: payload.correlationId,
          status: result.status,
        });

        return {
          status: result.status,
          summary: result.resultSummary,
        };
      }
    );
  };
}
