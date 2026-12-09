import crypto from "node:crypto";
import {
  agents,
  approvalRequests,
  departments,
  taskEvents,
  tasks,
  tenantMemberships,
  withTenantContext,
  type ShadowrootDb,
} from "@shadowroot/db";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { ConflictError, ForbiddenError, NotFoundError } from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";

export const TASK_STATUSES = [
  "BACKLOG",
  "TODO",
  "IN_PROGRESS",
  "BLOCKED",
  "IN_REVIEW",
  "COMPLETED",
  "CANCELLED",
] as const;

export const CreateTaskSchema = z.object({
  taskKey: z
    .string()
    .min(3)
    .max(32)
    .regex(/^[A-Z]+-\d+$/),
  title: z.string().min(3).max(200),
  description: z.string().max(4000).optional(),
  departmentId: z.string().uuid().optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
  assigneeUserId: z.string().uuid().optional(),
  assigneeAgentUuid: z.string().uuid().optional(),
  requiresApproval: z.boolean().default(false),
});

export const TransitionTaskSchema = z.object({
  taskId: z.string().uuid(),
  status: z.enum(TASK_STATUSES),
  note: z.string().max(1000).optional(),
});

export async function listTasks(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  filters?: { status?: (typeof TASK_STATUSES)[number]; departmentId?: string }
) {
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "tasks:read", {
        departmentId: filters?.departmentId,
        enforceMfaPolicy: false,
      });

      const conditions = [eq(tasks.tenantId, actor.tenantId)];
      if (filters?.status) conditions.push(eq(tasks.status, filters.status));
      if (filters?.departmentId) {
        conditions.push(eq(tasks.departmentId, filters.departmentId));
      }

      return tx
        .select({
          id: tasks.id,
          tenantId: tasks.tenantId,
          taskKey: tasks.taskKey,
          title: tasks.title,
          description: tasks.description,
          departmentId: tasks.departmentId,
          departmentCode: departments.code,
          status: tasks.status,
          priority: tasks.priority,
          assigneeUserId: tasks.assigneeUserId,
          assigneeAgentUuid: tasks.assigneeAgentUuid,
          assignedAgentId: agents.agentId,
          createdByUserId: tasks.createdByUserId,
          requiresApproval: tasks.requiresApproval,
          completedAt: tasks.completedAt,
          createdAt: tasks.createdAt,
          updatedAt: tasks.updatedAt,
        })
        .from(tasks)
        .leftJoin(departments, eq(tasks.departmentId, departments.id))
        .leftJoin(agents, eq(tasks.assigneeAgentUuid, agents.id))
        .where(and(...conditions))
        .orderBy(desc(tasks.createdAt));
    }
  );
}

export async function getTaskDetail(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  taskId: string
) {
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "tasks:read", {
        enforceMfaPolicy: false,
      });

      const [task] = await tx
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, taskId), eq(tasks.tenantId, actor.tenantId)))
        .limit(1);

      if (!task) {
        throw new NotFoundError("Task not found.");
      }

      const events = await tx
        .select()
        .from(taskEvents)
        .where(
          and(
            eq(taskEvents.taskId, task.id),
            eq(taskEvents.tenantId, actor.tenantId)
          )
        )
        .orderBy(desc(taskEvents.createdAt));

      return { task, events };
    }
  );
}

export async function createTask(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof CreateTaskSchema>
) {
  const parsed = CreateTaskSchema.parse(input);
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "tasks:write", {
        departmentId: parsed.departmentId,
      });

      if (parsed.assigneeUserId || parsed.assigneeAgentUuid) {
        await authorizeAction(tx, actor, "tasks:assign", {
          departmentId: parsed.departmentId,
        });
      }

      const [dup] = await tx
        .select({ id: tasks.id })
        .from(tasks)
        .where(
          and(
            eq(tasks.tenantId, actor.tenantId),
            eq(tasks.taskKey, parsed.taskKey)
          )
        )
        .limit(1);
      if (dup) {
        throw new ConflictError(`Task key "${parsed.taskKey}" already exists.`);
      }

      if (parsed.departmentId) {
        const [dept] = await tx
          .select({ id: departments.id })
          .from(departments)
          .where(
            and(
              eq(departments.id, parsed.departmentId),
              eq(departments.tenantId, actor.tenantId)
            )
          )
          .limit(1);
        if (!dept) {
          throw new NotFoundError("Target department not found in this tenant.");
        }
      }

      if (parsed.assigneeUserId) {
        const [member] = await tx
          .select({ id: tenantMemberships.id })
          .from(tenantMemberships)
          .where(
            and(
              eq(tenantMemberships.tenantId, actor.tenantId),
              eq(tenantMemberships.userId, parsed.assigneeUserId)
            )
          )
          .limit(1);
        if (!member) {
          throw new NotFoundError("Assignee user is not in this tenant.");
        }
      }

      let agentNeedsApproval = false;
      let assignedAgentLabel = "unassigned";
      if (parsed.assigneeAgentUuid) {
        const [agent] = await tx
          .select({
            id: agents.id,
            agentId: agents.agentId,
            autonomyLevel: agents.autonomyLevel,
          })
          .from(agents)
          .where(
            and(
              eq(agents.id, parsed.assigneeAgentUuid),
              eq(agents.tenantId, actor.tenantId)
            )
          )
          .limit(1);
        if (!agent) {
          throw new NotFoundError("Assignee agent not found in this tenant.");
        }
        assignedAgentLabel = agent.agentId;
        if (agent.autonomyLevel === "L4") {
          agentNeedsApproval = true;
        }
      }

      const requiresApproval =
        parsed.requiresApproval ||
        parsed.priority === "CRITICAL" ||
        agentNeedsApproval;

      const [created] = await tx
        .insert(tasks)
        .values({
          tenantId: actor.tenantId,
          taskKey: parsed.taskKey,
          title: parsed.title,
          description: parsed.description ?? null,
          departmentId: parsed.departmentId ?? null,
          status: "TODO",
          priority: parsed.priority,
          assigneeUserId: parsed.assigneeUserId ?? null,
          assigneeAgentUuid: parsed.assigneeAgentUuid ?? null,
          createdByUserId: actor.userId!,
          requiresApproval,
        })
        .returning();

      await tx.insert(taskEvents).values({
        tenantId: actor.tenantId,
        taskId: created!.id,
        actorType: "user",
        actorId: actor.userId!,
        eventType: "CREATED",
        previousState: null,
        newState: {
          status: created!.status,
          priority: created!.priority,
          requiresApproval,
        },
        note: `Created task ${created!.taskKey}`,
      });

      if (requiresApproval) {
        const payloadHash = crypto
          .createHash("sha256")
          .update(`${actor.tenantId}:${created!.id}:${created!.taskKey}`)
          .digest("hex");

        await tx.insert(approvalRequests).values({
          tenantId: actor.tenantId,
          workflowRunId: `task:${created!.id}`,
          taskId: created!.id,
          agentUuid: parsed.assigneeAgentUuid ?? null,
          autonomyLevel: agentNeedsApproval ? "L4" : null,
          actionType: "TASK_EXECUTION_GATE",
          riskLevel: parsed.priority === "CRITICAL" ? "CRITICAL" : "HIGH",
          payloadHash,
          status: "PENDING",
          requestedByAgent: assignedAgentLabel,
          reason: `Human approval gate required before completing ${created!.taskKey}.`,
          expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
        });
      }

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: "user",
        actorId: actor.userId!,
        eventType: "task.created",
        targetType: "task",
        targetId: created!.id,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          taskKey: created!.taskKey,
          priority: created!.priority,
          requiresApproval,
        },
      });

      return created!;
    }
  );
}

export async function transitionTaskStatus(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof TransitionTaskSchema>
) {
  const parsed = TransitionTaskSchema.parse(input);
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      const [existing] = await tx
        .select()
        .from(tasks)
        .where(
          and(eq(tasks.id, parsed.taskId), eq(tasks.tenantId, actor.tenantId))
        )
        .limit(1);

      if (!existing) {
        throw new NotFoundError("Task not found.");
      }

      await authorizeAction(tx, actor, "tasks:write", {
        departmentId: existing.departmentId,
      });

      if (parsed.status === "COMPLETED" && existing.requiresApproval) {
        const [approved] = await tx
          .select({ id: approvalRequests.id })
          .from(approvalRequests)
          .where(
            and(
              eq(approvalRequests.tenantId, actor.tenantId),
              eq(approvalRequests.taskId, existing.id),
              eq(approvalRequests.status, "APPROVED")
            )
          )
          .limit(1);

        if (!approved) {
          throw new ForbiddenError(
            `Task "${existing.taskKey}" requires explicit human approval before completion.`
          );
        }
      }

      const [updated] = await tx
        .update(tasks)
        .set({
          status: parsed.status,
          completedAt: parsed.status === "COMPLETED" ? new Date() : null,
          updatedAt: new Date(),
        })
        .where(and(eq(tasks.id, existing.id), eq(tasks.tenantId, actor.tenantId)))
        .returning();

      await tx.insert(taskEvents).values({
        tenantId: actor.tenantId,
        taskId: existing.id,
        actorType: actor.actorType === "user" ? "user" : "agent",
        actorId: actor.userId ?? "worker",
        eventType: "STATUS_CHANGED",
        previousState: { status: existing.status },
        newState: { status: parsed.status },
        note: parsed.note ?? null,
      });

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "worker",
        actorId: actor.userId ?? "worker",
        eventType: "task.status_changed",
        targetType: "task",
        targetId: existing.id,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          taskKey: existing.taskKey,
          fromStatus: existing.status,
          toStatus: parsed.status,
        },
      });

      return updated!;
    }
  );
}
