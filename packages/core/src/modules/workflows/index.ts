import { createHash, randomUUID } from "node:crypto";
import {
  agents,
  approvalRequests,
  projects,
  tasks,
  workflowRuns,
  withTenantContext,
  type ShadowrootDb,
} from "@shadowroot/db";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { ForbiddenError, NotFoundError } from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";

export const SAFE_CONTROLLED_ACTIONS = [
  "OBSERVE_TELEMETRY",
  "SUMMARIZE_SECURITY_POSTURE",
  "PREPARE_REMEDIATION_PLAN",
  "DRAFT_PROJECT_BRIEF",
] as const;

export const CRITICAL_APPROVAL_ACTIONS = [
  "ROTATE_COMPROMISED_CREDENTIALS",
  "DEPLOY_PRODUCTION_CHANGE",
  "MODIFY_FIREWALL_RULE",
] as const;

export const CONTROLLED_WORKFLOW_ACTIONS = [
  ...SAFE_CONTROLLED_ACTIONS,
  ...CRITICAL_APPROVAL_ACTIONS,
] as const;

export const WORKFLOW_DATA_CLASSIFICATIONS = [
  "PUBLIC",
  "INTERNAL",
  "CONFIDENTIAL",
  "CLIENT_SECURITY_EVIDENCE",
  "RESTRICTED_PII",
] as const;

export const ToggleAgentRuntimeSchema = z.object({
  agentUuid: z.string().uuid(),
  isRuntimeEnabled: z.boolean(),
});

export const DispatchWorkflowRunSchema = z.object({
  agentUuid: z.string().uuid(),
  requestedAction: z.enum(CONTROLLED_WORKFLOW_ACTIONS),
  dataClassification: z
    .enum(WORKFLOW_DATA_CLASSIFICATIONS)
    .default("INTERNAL"),
  inputRef: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .refine(
      (val) =>
        !/(-----BEGIN [A-Z ]*PRIVATE KEY-----|sb_secret_|sk-[a-zA-Z0-9_-]{16,}|postgres(ql)?:\/\/)/i.test(
          val
        ),
      "Inline secrets or connection strings are forbidden in workflow inputRef."
    ),
  taskId: z.string().uuid().optional(),
  projectId: z.string().uuid().optional(),
});

export interface EnqueuedAgentTaskJob {
  tenantId: string;
  correlationId: string;
  workflowId: string;
  requestedAction: string;
  dataClassification: (typeof WORKFLOW_DATA_CLASSIFICATIONS)[number];
  inputRef: string;
  approvalRequestId?: string;
  initiatedByUserId: string;
}

function tenantRole(actor: ActorPrincipal): "authenticated" | "worker" {
  return actor.actorType === "user" ? "authenticated" : "worker";
}

function isCriticalAction(action: string): boolean {
  return (CRITICAL_APPROVAL_ACTIONS as readonly string[]).includes(action);
}

/**
 * Toggles controlled L1/L2 agent runtime execution (requires AAL2 MFA).
 * L3 and L4 agents remain blocked from autonomous runtime execution.
 */
export async function toggleAgentRuntime(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof ToggleAgentRuntimeSchema>
) {
  const parsed = ToggleAgentRuntimeSchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "agents:runtime_toggle", {
        enforceMfaPolicy: true,
      });

      const [agent] = await tx
        .select()
        .from(agents)
        .where(
          and(
            eq(agents.tenantId, actor.tenantId),
            eq(agents.id, parsed.agentUuid)
          )
        )
        .limit(1);

      if (!agent) {
        throw new NotFoundError("Agent not found.");
      }

      if (agent.status !== "REGISTERED") {
        throw new ForbiddenError(
          `Cannot toggle runtime while agent status is "${agent.status}".`
        );
      }

      if (
        parsed.isRuntimeEnabled &&
        agent.autonomyLevel !== "L1" &&
        agent.autonomyLevel !== "L2"
      ) {
        throw new ForbiddenError(
          `Controlled runtime supports L1/L2 agents only. Agent "${agent.agentId}" is ${agent.autonomyLevel}.`
        );
      }

      const [updated] = await tx
        .update(agents)
        .set({
          isRuntimeEnabled: parsed.isRuntimeEnabled,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(agents.tenantId, actor.tenantId),
            eq(agents.id, agent.id)
          )
        )
        .returning();

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "system",
        actorId: actor.userId ?? "system",
        eventType: "agent.runtime_toggled",
        targetType: "agent",
        targetId: updated!.id,
        severity: parsed.isRuntimeEnabled ? "WARN" : "INFO",
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          agentId: updated!.agentId,
          autonomyLevel: updated!.autonomyLevel,
          isRuntimeEnabled: updated!.isRuntimeEnabled,
        },
      });

      return updated!;
    }
  );
}

export async function listWorkflowRuns(
  db: ShadowrootDb,
  actor: ActorPrincipal
) {
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "workflows:read", {
        enforceMfaPolicy: false,
      });

      return tx
        .select({
          id: workflowRuns.id,
          correlationId: workflowRuns.correlationId,
          agentUuid: workflowRuns.agentUuid,
          agentCode: agents.agentId,
          agentName: agents.name,
          taskId: workflowRuns.taskId,
          projectId: workflowRuns.projectId,
          requestedAction: workflowRuns.requestedAction,
          autonomyLevel: workflowRuns.autonomyLevel,
          dataClassification: workflowRuns.dataClassification,
          inputRef: workflowRuns.inputRef,
          status: workflowRuns.status,
          bullmqJobId: workflowRuns.bullmqJobId,
          approvalRequestId: workflowRuns.approvalRequestId,
          resultSummary: workflowRuns.resultSummary,
          errorMessage: workflowRuns.errorMessage,
          startedAt: workflowRuns.startedAt,
          completedAt: workflowRuns.completedAt,
          createdAt: workflowRuns.createdAt,
        })
        .from(workflowRuns)
        .innerJoin(agents, eq(workflowRuns.agentUuid, agents.id))
        .where(eq(workflowRuns.tenantId, actor.tenantId))
        .orderBy(desc(workflowRuns.createdAt))
        .limit(50);
    }
  );
}

/**
 * Dispatches an allowlisted agent workflow run.
 * - Critical actions or L3/L4 agents always create a human approval gate first.
 * - L1/L2 safe actions require agent.isRuntimeEnabled === true and enqueue to BullMQ.
 */
export async function dispatchWorkflowRun(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof DispatchWorkflowRunSchema>,
  enqueueJob?: (payload: EnqueuedAgentTaskJob) => Promise<string | undefined>
) {
  const parsed = DispatchWorkflowRunSchema.parse(input);
  const correlationId = randomUUID();

  const prepared = await withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "workflows:dispatch", {
        enforceMfaPolicy: false,
      });

      const [agent] = await tx
        .select()
        .from(agents)
        .where(
          and(
            eq(agents.tenantId, actor.tenantId),
            eq(agents.id, parsed.agentUuid)
          )
        )
        .limit(1);

      if (!agent) {
        throw new NotFoundError("Agent not found.");
      }

      if (agent.status !== "REGISTERED") {
        throw new ForbiddenError(
          `Agent "${agent.agentId}" cannot run while status is "${agent.status}".`
        );
      }

      if (parsed.taskId) {
        const [task] = await tx
          .select({ id: tasks.id })
          .from(tasks)
          .where(
            and(eq(tasks.id, parsed.taskId), eq(tasks.tenantId, actor.tenantId))
          )
          .limit(1);
        if (!task) {
          throw new NotFoundError("Referenced task not found in this tenant.");
        }
      }

      if (parsed.projectId) {
        const [project] = await tx
          .select({ id: projects.id })
          .from(projects)
          .where(
            and(
              eq(projects.id, parsed.projectId),
              eq(projects.tenantId, actor.tenantId)
            )
          )
          .limit(1);
        if (!project) {
          throw new NotFoundError("Referenced project not found in this tenant.");
        }
      }

      const requiresApproval =
        isCriticalAction(parsed.requestedAction) ||
        agent.autonomyLevel === "L3" ||
        agent.autonomyLevel === "L4";

      if (requiresApproval) {
        const payloadHash = createHash("sha256")
          .update(
            `${actor.tenantId}:${agent.agentId}:${parsed.requestedAction}:${parsed.inputRef}`
          )
          .digest("hex");

        const [approval] = await tx
          .insert(approvalRequests)
          .values({
            tenantId: actor.tenantId,
            workflowRunId: correlationId,
            taskId: parsed.taskId ?? null,
            agentUuid: agent.id,
            autonomyLevel: agent.autonomyLevel,
            actionType: parsed.requestedAction,
            riskLevel: "CRITICAL",
            payloadHash,
            status: "PENDING",
            requestedByAgent: agent.agentId,
            reason: `Controlled runtime gate for ${agent.autonomyLevel} action ${parsed.requestedAction}.`,
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          })
          .returning();

        const [run] = await tx
          .insert(workflowRuns)
          .values({
            tenantId: actor.tenantId,
            correlationId,
            agentUuid: agent.id,
            taskId: parsed.taskId ?? null,
            projectId: parsed.projectId ?? null,
            requestedAction: parsed.requestedAction,
            autonomyLevel: agent.autonomyLevel,
            dataClassification: parsed.dataClassification,
            inputRef: parsed.inputRef,
            status: "AWAITING_HUMAN_APPROVAL",
            approvalRequestId: approval!.id,
            initiatedByUserId: actor.userId!,
          })
          .returning();

        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorType: actor.actorType === "user" ? "user" : "system",
          actorId: actor.userId ?? "system",
          eventType: "workflow.approval_requested",
          targetType: "workflow_run",
          targetId: run!.id,
          severity: "WARN",
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
          metadata: {
            agentId: agent.agentId,
            requestedAction: parsed.requestedAction,
            approvalRequestId: approval!.id,
          },
        });

        return {
          run: run!,
          approvalRequest: approval!,
          shouldEnqueue: false,
          jobPayload: null as EnqueuedAgentTaskJob | null,
        };
      }

      if (!agent.isRuntimeEnabled) {
        throw new ForbiddenError(
          `Controlled runtime is disabled for "${agent.agentId}". Enable L1/L2 runtime (requires AAL2 MFA) before dispatching.`
        );
      }

      const [run] = await tx
        .insert(workflowRuns)
        .values({
          tenantId: actor.tenantId,
          correlationId,
          agentUuid: agent.id,
          taskId: parsed.taskId ?? null,
          projectId: parsed.projectId ?? null,
          requestedAction: parsed.requestedAction,
          autonomyLevel: agent.autonomyLevel,
          dataClassification: parsed.dataClassification,
          inputRef: parsed.inputRef,
          status: "QUEUED",
          initiatedByUserId: actor.userId!,
        })
        .returning();

      const jobPayload: EnqueuedAgentTaskJob = {
        tenantId: actor.tenantId,
        correlationId,
        workflowId: agent.agentId,
        requestedAction: parsed.requestedAction,
        dataClassification: parsed.dataClassification,
        inputRef: parsed.inputRef,
        initiatedByUserId: actor.userId!,
      };

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "system",
        actorId: actor.userId ?? "system",
        eventType: "workflow.dispatched",
        targetType: "workflow_run",
        targetId: run!.id,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          agentId: agent.agentId,
          requestedAction: parsed.requestedAction,
          dataClassification: parsed.dataClassification,
        },
      });

      return {
        run: run!,
        approvalRequest: null,
        shouldEnqueue: true,
        jobPayload,
      };
    }
  );

  if (!prepared.shouldEnqueue || !prepared.jobPayload || !enqueueJob) {
    return {
      run: prepared.run,
      approvalRequest: prepared.approvalRequest,
      dispatchedToQueue: false,
    };
  }

  try {
    const jobId = await enqueueJob(prepared.jobPayload);
    const updatedRun = await withTenantContext(
      db,
      {
        tenantId: actor.tenantId,
        userId: actor.userId,
        actorRole: tenantRole(actor),
      },
      async (tx) => {
        const [row] = await tx
          .update(workflowRuns)
          .set({
            bullmqJobId: jobId ?? null,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(workflowRuns.tenantId, actor.tenantId),
              eq(workflowRuns.id, prepared.run.id)
            )
          )
          .returning();
        return row ?? prepared.run;
      }
    );

    return {
      run: updatedRun,
      approvalRequest: null,
      dispatchedToQueue: true,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Queue enqueue failed.";
    const failedRun = await withTenantContext(
      db,
      {
        tenantId: actor.tenantId,
        userId: actor.userId,
        actorRole: tenantRole(actor),
      },
      async (tx) => {
        const [row] = await tx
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
              eq(workflowRuns.id, prepared.run.id)
            )
          )
          .returning();
        return row ?? prepared.run;
      }
    );

    return {
      run: failedRun,
      approvalRequest: null,
      dispatchedToQueue: false,
    };
  }
}
