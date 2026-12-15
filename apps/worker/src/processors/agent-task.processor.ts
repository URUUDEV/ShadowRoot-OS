import crypto from "node:crypto";
import type { ModelGateway } from "@shadowroot/ai-gateway";
import {
  approvalRequests,
  auditLogs,
  taskEvents,
  tenants,
  workflowRuns,
  withTenantContext,
  type ShadowrootDb,
} from "@shadowroot/db";
import { createLogger } from "@shadowroot/observability";
import { parseAgentTaskJob } from "@shadowroot/queue";
import type { Job } from "bullmq";
import { and, eq } from "drizzle-orm";
import { buildApprovalGatedAgentGraph } from "../orchestration/approval-gated-graph.js";
import {
  collectPermittedActionContext,
  verifyAgentRuntimeEligibility,
} from "../policy/tool-policy-enforcer.js";

export interface ProcessorDependencies {
  db: ShadowrootDb;
  modelGateway: ModelGateway;
  envAllowExternalSecurityData: boolean;
}

export function createAgentTaskProcessor(deps: ProcessorDependencies) {
  const logger = createLogger("worker-processor");

  return async function processAgentJob(job: Job): Promise<{
    status: string;
    summary?: string;
    invokedTools?: string[];
    deniedTools?: string[];
  }> {
    const payload = parseAgentTaskJob(job.data);

    try {
      return await withTenantContext(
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

          const hasVerifiedHumanApproval =
            approvalStatus === "APPROVED" && Boolean(approvedByUserId);

          const verifiedAgent = await verifyAgentRuntimeEligibility(tx, {
            tenantId: payload.tenantId,
            agentCode: payload.workflowId,
            hasVerifiedHumanApproval,
          });

          const [existingRun] = await tx
            .select({
              id: workflowRuns.id,
              taskId: workflowRuns.taskId,
            })
            .from(workflowRuns)
            .where(
              and(
                eq(workflowRuns.tenantId, payload.tenantId),
                eq(workflowRuns.correlationId, payload.correlationId)
              )
            )
            .limit(1);

          await tx
            .update(workflowRuns)
            .set({
              status: "RUNNING",
              startedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(workflowRuns.tenantId, payload.tenantId),
                eq(workflowRuns.correlationId, payload.correlationId)
              )
            );

          const graph = buildApprovalGatedAgentGraph(deps.modelGateway, {
            contextProvider: async (state) =>
              collectPermittedActionContext(tx, {
                tenantId: state.tenantId,
                agentUuid: verifiedAgent.id,
                requestedAction: state.requestedAction,
                inputRef: state.inputRef,
                taskId: existingRun?.taskId,
              }),
          });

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
            toolContextSummary: undefined,
            invokedTools: [],
            deniedTools: [],
          });

          let createdApprovalId: string | undefined = payload.approvalRequestId;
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

            const [createdApproval] = await tx
              .insert(approvalRequests)
              .values({
                tenantId: payload.tenantId,
                workflowRunId: payload.correlationId,
                agentUuid: verifiedAgent.id,
                taskId: existingRun?.taskId ?? null,
                autonomyLevel: verifiedAgent.autonomyLevel,
                actionType: payload.requestedAction,
                riskLevel: "CRITICAL",
                payloadHash,
                status: "PENDING",
                requestedByAgent: payload.workflowId,
                expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
              })
              .returning({ id: approvalRequests.id });
            createdApprovalId = createdApproval?.id;
          }

          const mappedRunStatus =
            result.status === "AWAITING_HUMAN_APPROVAL"
              ? "AWAITING_HUMAN_APPROVAL"
              : result.status === "REJECTED"
                ? "REJECTED"
                : "COMPLETED";

          await tx
            .update(workflowRuns)
            .set({
              status: mappedRunStatus,
              approvalRequestId: createdApprovalId ?? null,
              resultSummary: result.resultSummary ?? null,
              errorMessage: null,
              completedAt:
                mappedRunStatus === "AWAITING_HUMAN_APPROVAL"
                  ? null
                  : new Date(),
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(workflowRuns.tenantId, payload.tenantId),
                eq(workflowRuns.correlationId, payload.correlationId)
              )
            );

          if (mappedRunStatus === "COMPLETED" && existingRun?.taskId) {
            await tx.insert(taskEvents).values({
              tenantId: payload.tenantId,
              taskId: existingRun.taskId,
              actorType: "agent",
              actorId: verifiedAgent.agentId,
              eventType: "agent.workflow_completed",
              note: (result.resultSummary ?? "Completed controlled workflow.").slice(
                0,
                500
              ),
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
              agentId: verifiedAgent.agentId,
              requestedAction: payload.requestedAction,
              classification: payload.dataClassification,
              status: result.status,
              invokedTools: result.invokedTools ?? [],
              deniedTools: result.deniedTools ?? [],
            },
          });

          logger.info("Processed agent orchestration job", {
            tenantId: payload.tenantId,
            correlationId: payload.correlationId,
            agentId: verifiedAgent.agentId,
            status: result.status,
            invokedToolsCount: result.invokedTools?.length ?? 0,
          });

          return {
            status: result.status,
            summary: result.resultSummary,
            invokedTools: result.invokedTools,
            deniedTools: result.deniedTools,
          };
        }
      );
    } catch (err) {
      const errorMessage =
        err instanceof Error
          ? err.message.slice(0, 500)
          : "Worker execution failed.";
      await withTenantContext(
        deps.db,
        { tenantId: payload.tenantId, actorRole: "worker" },
        async (tx) =>
          tx
            .update(workflowRuns)
            .set({
              status: "FAILED",
              errorMessage,
              completedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(workflowRuns.tenantId, payload.tenantId),
                eq(workflowRuns.correlationId, payload.correlationId)
              )
            )
      ).catch(() => undefined);
      throw err;
    }
  };
}
