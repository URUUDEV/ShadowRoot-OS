import crypto from "node:crypto";
import {
  agents,
  approvalRequests,
  workflowRuns,
  withTenantContext,
  type ShadowrootDb,
} from "@shadowroot/db";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { ConflictError, NotFoundError } from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";
import type { EnqueuedAgentTaskJob } from "../workflows/index.js";

export const CreateApprovalSchema = z.object({
  workflowRunId: z.string().min(2).max(128),
  taskId: z.string().uuid().optional(),
  agentUuid: z.string().uuid().optional(),
  autonomyLevel: z.enum(["L1", "L2", "L3", "L4"]).optional(),
  actionType: z.string().min(2).max(120),
  riskLevel: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  requestedByAgent: z.string().min(2).max(120),
  reason: z.string().max(1000).optional(),
});

export const DecideApprovalSchema = z.object({
  approvalId: z.string().uuid(),
  decision: z.enum(["APPROVED", "REJECTED"]),
  decisionNote: z.string().max(1000).optional(),
});

export async function listApprovals(db: ShadowrootDb, actor: ActorPrincipal) {
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "approvals:read", {
        enforceMfaPolicy: false,
      });

      return tx
        .select()
        .from(approvalRequests)
        .where(eq(approvalRequests.tenantId, actor.tenantId))
        .orderBy(desc(approvalRequests.createdAt));
    }
  );
}

export async function createApprovalRequest(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof CreateApprovalSchema>
) {
  const parsed = CreateApprovalSchema.parse(input);
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "approvals:read", {
        enforceMfaPolicy: false,
      });

      const payloadHash = crypto
        .createHash("sha256")
        .update(
          `${actor.tenantId}:${parsed.workflowRunId}:${parsed.actionType}:${parsed.requestedByAgent}`
        )
        .digest("hex");

      const [created] = await tx
        .insert(approvalRequests)
        .values({
          tenantId: actor.tenantId,
          workflowRunId: parsed.workflowRunId,
          taskId: parsed.taskId ?? null,
          agentUuid: parsed.agentUuid ?? null,
          autonomyLevel: parsed.autonomyLevel ?? null,
          actionType: parsed.actionType,
          riskLevel: parsed.riskLevel,
          payloadHash,
          status: "PENDING",
          requestedByAgent: parsed.requestedByAgent,
          reason: parsed.reason ?? null,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        })
        .returning();

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "worker",
        actorId: actor.userId ?? parsed.requestedByAgent,
        eventType: "approval.requested",
        targetType: "approval_request",
        targetId: created!.id,
        severity: parsed.riskLevel === "CRITICAL" ? "WARN" : "INFO",
        metadata: {
          actionType: parsed.actionType,
          riskLevel: parsed.riskLevel,
        },
      });

      return created!;
    }
  );
}

/**
 * Records an AAL2-verified human approval decision.
 * When the approval is linked to a parked workflow_run (AWAITING_HUMAN_APPROVAL):
 * - REJECTED immediately transitions the workflow_run to REJECTED.
 * - APPROVED transitions the workflow_run to QUEUED and dispatches the approved job to BullMQ.
 */
export async function decideApprovalRequest(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof DecideApprovalSchema>,
  enqueueJob?: (payload: EnqueuedAgentTaskJob) => Promise<string | undefined>
) {
  const parsed = DecideApprovalSchema.parse(input);

  const txResult = await withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: "authenticated",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "approvals:decide");

      const [existing] = await tx
        .select()
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.id, parsed.approvalId),
            eq(approvalRequests.tenantId, actor.tenantId)
          )
        )
        .limit(1);

      if (!existing) {
        throw new NotFoundError("Approval request not found.");
      }
      if (existing.status !== "PENDING") {
        throw new ConflictError(
          `Approval request is already ${existing.status}.`
        );
      }

      const [updated] = await tx
        .update(approvalRequests)
        .set({
          status: parsed.decision,
          decidedByUserId: actor.userId!,
          decisionNote: parsed.decisionNote ?? null,
          decidedAt: new Date(),
        })
        .where(
          and(
            eq(approvalRequests.id, existing.id),
            eq(approvalRequests.tenantId, actor.tenantId)
          )
        )
        .returning();

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: "user",
        actorId: actor.userId!,
        eventType: `approval.${parsed.decision.toLowerCase()}`,
        targetType: "approval_request",
        targetId: existing.id,
        severity: "WARN",
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          actionType: existing.actionType,
          riskLevel: existing.riskLevel,
          decision: parsed.decision,
        },
      });

      const [linkedRun] = await tx
        .select({
          id: workflowRuns.id,
          correlationId: workflowRuns.correlationId,
          requestedAction: workflowRuns.requestedAction,
          dataClassification: workflowRuns.dataClassification,
          inputRef: workflowRuns.inputRef,
          initiatedByUserId: workflowRuns.initiatedByUserId,
          agentCode: agents.agentId,
        })
        .from(workflowRuns)
        .innerJoin(agents, eq(workflowRuns.agentUuid, agents.id))
        .where(
          and(
            eq(workflowRuns.tenantId, actor.tenantId),
            eq(workflowRuns.approvalRequestId, existing.id),
            eq(workflowRuns.status, "AWAITING_HUMAN_APPROVAL")
          )
        )
        .limit(1);

      let jobToEnqueue: {
        runId: string;
        payload: EnqueuedAgentTaskJob;
      } | null = null;

      if (linkedRun) {
        if (parsed.decision === "REJECTED") {
          await tx
            .update(workflowRuns)
            .set({
              status: "REJECTED",
              resultSummary: parsed.decisionNote
                ? `Rejected by human reviewer: ${parsed.decisionNote}`
                : "Rejected by human reviewer.",
              completedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(workflowRuns.tenantId, actor.tenantId),
                eq(workflowRuns.id, linkedRun.id)
              )
            );

          await recordAuditEvent(tx, {
            tenantId: actor.tenantId,
            actorType: "user",
            actorId: actor.userId!,
            eventType: "workflow.approval_rejected",
            targetType: "workflow_run",
            targetId: linkedRun.id,
            severity: "WARN",
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
            metadata: {
              agentId: linkedRun.agentCode,
              requestedAction: linkedRun.requestedAction,
              approvalRequestId: existing.id,
            },
          });
        } else {
          await tx
            .update(workflowRuns)
            .set({
              status: "QUEUED",
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(workflowRuns.tenantId, actor.tenantId),
                eq(workflowRuns.id, linkedRun.id)
              )
            );

          await recordAuditEvent(tx, {
            tenantId: actor.tenantId,
            actorType: "user",
            actorId: actor.userId!,
            eventType: "workflow.approval_resumed",
            targetType: "workflow_run",
            targetId: linkedRun.id,
            severity: "WARN",
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
            metadata: {
              agentId: linkedRun.agentCode,
              requestedAction: linkedRun.requestedAction,
              approvalRequestId: existing.id,
            },
          });

          jobToEnqueue = {
            runId: linkedRun.id,
            payload: {
              tenantId: actor.tenantId,
              correlationId: linkedRun.correlationId,
              workflowId: linkedRun.agentCode,
              requestedAction: linkedRun.requestedAction,
              dataClassification: linkedRun.dataClassification,
              inputRef: linkedRun.inputRef,
              approvalRequestId: existing.id,
              initiatedByUserId: linkedRun.initiatedByUserId,
            },
          };
        }
      }

      return {
        approval: updated!,
        jobToEnqueue,
      };
    }
  );

  if (txResult.jobToEnqueue && enqueueJob) {
    const { runId, payload } = txResult.jobToEnqueue;
    try {
      const jobId = await enqueueJob(payload);
      await withTenantContext(
        db,
        {
          tenantId: actor.tenantId,
          userId: actor.userId,
          actorRole: "authenticated",
        },
        async (tx) => {
          await tx
            .update(workflowRuns)
            .set({
              bullmqJobId: jobId ?? null,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(workflowRuns.tenantId, actor.tenantId),
                eq(workflowRuns.id, runId)
              )
            );
        }
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Queue enqueue failed.";
      await withTenantContext(
        db,
        {
          tenantId: actor.tenantId,
          userId: actor.userId,
          actorRole: "authenticated",
        },
        async (tx) => {
          await tx
            .update(workflowRuns)
            .set({
              status: "FAILED",
              errorMessage: message.slice(0, 500),
              completedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(workflowRuns.tenantId, actor.tenantId),
                eq(workflowRuns.id, runId)
              )
            );
        }
      );
    }
  }

  return txResult.approval;
}
