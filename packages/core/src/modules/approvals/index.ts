import crypto from "node:crypto";
import {
  approvalRequests,
  withTenantContext,
  type ShadowrootDb,
} from "@shadowroot/db";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { ConflictError, NotFoundError } from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";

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

export async function decideApprovalRequest(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof DecideApprovalSchema>
) {
  const parsed = DecideApprovalSchema.parse(input);
  return withTenantContext(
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

      return updated!;
    }
  );
}
