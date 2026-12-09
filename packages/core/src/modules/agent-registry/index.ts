import {
  agentEvaluations,
  agentPermissions,
  agents,
  agentVersions,
  departments,
  permissions,
  tenantMemberships,
  withTenantContext,
  type ShadowrootDb,
} from "@shadowroot/db";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  ConflictError,
  NotFoundError,
  SelfEscalationForbiddenError,
  ValidationError,
} from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import {
  ALL_PERMISSION_KEYS,
  authorizeAction,
  type ActorPrincipal,
} from "../permissions/index.js";

export const AUTONOMY_LEVELS = {
  L1: "Observe and analyse.",
  L2: "Prepare recommendations and changes.",
  L3: "Execute explicitly permitted low-risk actions.",
  L4: "Critical actions requiring explicit human approval.",
} as const;

export type AutonomyLevel = keyof typeof AUTONOMY_LEVELS;

export const RegisterAgentSchema = z.object({
  agentId: z
    .string()
    .min(3)
    .max(64)
    .regex(/^[A-Z0-9-]+$/),
  name: z.string().min(2).max(120),
  departmentId: z.string().uuid(),
  role: z.string().min(2).max(120),
  version: z
    .string()
    .regex(/^\d+\.\d+\.\d+$/)
    .default("0.1.0"),
  supervisorUserId: z.string().uuid(),
  autonomyLevel: z.enum(["L1", "L2", "L3", "L4"]).default("L1"),
  configuration: z.record(z.string(), z.unknown()).default({}),
  approvalPolicy: z
    .object({
      requireHumanApprovalForL3: z.boolean().default(false),
      requireHumanApprovalForL4: z.literal(true).default(true),
      maxActionsPerHour: z.number().int().min(1).max(1000).default(20),
    })
    .default({
      requireHumanApprovalForL3: false,
      requireHumanApprovalForL4: true,
      maxActionsPerHour: 20,
    }),
});

export const PublishAgentVersionSchema = z.object({
  agentUuid: z.string().uuid(),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  changelog: z.string().min(3).max(500),
  autonomyLevel: z.enum(["L1", "L2", "L3", "L4"]).optional(),
  configuration: z.record(z.string(), z.unknown()).optional(),
  approvalPolicy: z.record(z.string(), z.unknown()).optional(),
  status: z.enum(["DRAFT", "REGISTERED", "SUSPENDED", "RETIRED"]).optional(),
});

export const AssignAgentPermissionSchema = z.object({
  agentUuid: z.string().uuid(),
  permissionKey: z.enum(ALL_PERMISSION_KEYS),
  departmentIds: z.array(z.string().uuid()).optional(),
});

export const RecordAgentEvaluationSchema = z.object({
  agentUuid: z.string().uuid(),
  score: z.number().int().min(0).max(100),
  verdict: z.enum(["PASS", "REVIEW_REQUIRED", "FAIL"]),
  summary: z.string().min(5).max(1000),
  metrics: z.record(z.string(), z.unknown()).default({}),
});

export async function listAgents(db: ShadowrootDb, actor: ActorPrincipal) {
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "agents:read", {
        enforceMfaPolicy: false,
      });

      return tx
        .select({
          id: agents.id,
          tenantId: agents.tenantId,
          agentId: agents.agentId,
          name: agents.name,
          departmentId: agents.departmentId,
          departmentCode: departments.code,
          departmentName: departments.name,
          role: agents.role,
          currentVersion: agents.currentVersion,
          supervisorUserId: agents.supervisorUserId,
          status: agents.status,
          autonomyLevel: agents.autonomyLevel,
          isRuntimeEnabled: agents.isRuntimeEnabled,
          configuration: agents.configuration,
          approvalPolicy: agents.approvalPolicy,
          createdAt: agents.createdAt,
          updatedAt: agents.updatedAt,
        })
        .from(agents)
        .leftJoin(departments, eq(agents.departmentId, departments.id))
        .where(eq(agents.tenantId, actor.tenantId))
        .orderBy(desc(agents.createdAt));
    }
  );
}

export async function getAgentDetail(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  agentUuid: string
) {
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "agents:read", {
        enforceMfaPolicy: false,
      });

      const [agent] = await tx
        .select()
        .from(agents)
        .where(and(eq(agents.id, agentUuid), eq(agents.tenantId, actor.tenantId)))
        .limit(1);

      if (!agent) {
        throw new NotFoundError("Agent not found.");
      }

      const versions = await tx
        .select()
        .from(agentVersions)
        .where(
          and(
            eq(agentVersions.agentUuid, agent.id),
            eq(agentVersions.tenantId, actor.tenantId)
          )
        )
        .orderBy(desc(agentVersions.createdAt));

      const assignedPermissions = await tx
        .select({
          id: agentPermissions.id,
          permissionKey: permissions.key,
          description: permissions.description,
          resourceScope: agentPermissions.resourceScope,
          grantedByUserId: agentPermissions.grantedByUserId,
          createdAt: agentPermissions.createdAt,
        })
        .from(agentPermissions)
        .innerJoin(permissions, eq(agentPermissions.permissionId, permissions.id))
        .where(
          and(
            eq(agentPermissions.agentUuid, agent.id),
            eq(agentPermissions.tenantId, actor.tenantId)
          )
        );

      const evaluations = await tx
        .select()
        .from(agentEvaluations)
        .where(
          and(
            eq(agentEvaluations.agentUuid, agent.id),
            eq(agentEvaluations.tenantId, actor.tenantId)
          )
        )
        .orderBy(desc(agentEvaluations.createdAt));

      return {
        agent,
        versions,
        permissions: assignedPermissions,
        evaluations,
      };
    }
  );
}

export async function registerAgent(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof RegisterAgentSchema>
) {
  const parsed = RegisterAgentSchema.parse(input);
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "agents:register", {
        departmentId: parsed.departmentId,
      });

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

      const [supervisor] = await tx
        .select({ id: tenantMemberships.id })
        .from(tenantMemberships)
        .where(
          and(
            eq(tenantMemberships.tenantId, actor.tenantId),
            eq(tenantMemberships.userId, parsed.supervisorUserId)
          )
        )
        .limit(1);
      if (!supervisor) {
        throw new NotFoundError("Supervisor user is not a member of this tenant.");
      }

      const [existing] = await tx
        .select({ id: agents.id })
        .from(agents)
        .where(
          and(
            eq(agents.tenantId, actor.tenantId),
            eq(agents.agentId, parsed.agentId)
          )
        )
        .limit(1);
      if (existing) {
        throw new ConflictError(`Agent ID "${parsed.agentId}" already registered.`);
      }

      // Sprint 1 invariant: isRuntimeEnabled is unconditionally false
      const [created] = await tx
        .insert(agents)
        .values({
          tenantId: actor.tenantId,
          agentId: parsed.agentId,
          name: parsed.name,
          departmentId: parsed.departmentId,
          role: parsed.role,
          currentVersion: parsed.version,
          supervisorUserId: parsed.supervisorUserId,
          configuration: parsed.configuration,
          status: "REGISTERED",
          autonomyLevel: parsed.autonomyLevel,
          approvalPolicy: parsed.approvalPolicy,
          isRuntimeEnabled: false,
          createdByUserId: actor.userId!,
        })
        .returning();

      await tx.insert(agentVersions).values({
        tenantId: actor.tenantId,
        agentUuid: created!.id,
        version: parsed.version,
        changelog: "Initial Sprint 1 registry registration (runtime inactive).",
        configurationSnapshot: parsed.configuration,
        autonomyLevelSnapshot: parsed.autonomyLevel,
        approvalPolicySnapshot: parsed.approvalPolicy,
        createdByUserId: actor.userId!,
      });

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: "user",
        actorId: actor.userId!,
        eventType: "agent.registered",
        targetType: "agent",
        targetId: created!.id,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          agentId: created!.agentId,
          autonomyLevel: created!.autonomyLevel,
          isRuntimeEnabled: false,
        },
      });

      return created!;
    }
  );
}

export async function publishAgentVersion(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof PublishAgentVersionSchema>
) {
  const parsed = PublishAgentVersionSchema.parse(input);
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
        .from(agents)
        .where(
          and(
            eq(agents.id, parsed.agentUuid),
            eq(agents.tenantId, actor.tenantId)
          )
        )
        .limit(1);

      if (!existing) {
        throw new NotFoundError("Agent not found.");
      }

      await authorizeAction(tx, actor, "agents:configure", {
        departmentId: existing.departmentId,
      });

      const [dupVer] = await tx
        .select({ id: agentVersions.id })
        .from(agentVersions)
        .where(
          and(
            eq(agentVersions.agentUuid, existing.id),
            eq(agentVersions.version, parsed.version)
          )
        )
        .limit(1);
      if (dupVer) {
        throw new ConflictError(`Version "${parsed.version}" already exists.`);
      }

      const nextConfig = parsed.configuration ?? existing.configuration;
      const nextAutonomy = parsed.autonomyLevel ?? existing.autonomyLevel;
      const nextPolicy = parsed.approvalPolicy ?? existing.approvalPolicy;
      const nextStatus = parsed.status ?? existing.status;

      const [updated] = await tx
        .update(agents)
        .set({
          currentVersion: parsed.version,
          configuration: nextConfig,
          autonomyLevel: nextAutonomy,
          approvalPolicy: nextPolicy,
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(
          and(eq(agents.id, existing.id), eq(agents.tenantId, actor.tenantId))
        )
        .returning();

      await tx.insert(agentVersions).values({
        tenantId: actor.tenantId,
        agentUuid: existing.id,
        version: parsed.version,
        changelog: parsed.changelog,
        configurationSnapshot: nextConfig,
        autonomyLevelSnapshot: nextAutonomy,
        approvalPolicySnapshot: nextPolicy,
        createdByUserId: actor.userId!,
      });

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: "user",
        actorId: actor.userId!,
        eventType: "agent.version_published",
        targetType: "agent",
        targetId: existing.id,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          agentId: existing.agentId,
          version: parsed.version,
          autonomyLevel: nextAutonomy,
        },
      });

      return updated!;
    }
  );
}

/**
 * Grants an explicit permission to a registered agent.
 * Enforces:
 * - Only authenticated HUMAN operators may call this (agents cannot self-escalate).
 * - Requires AAL2 MFA when tenant enforces MFA for privileged operations.
 */
export async function assignAgentPermission(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof AssignAgentPermissionSchema>
) {
  if (actor.actorType !== "user") {
    throw new SelfEscalationForbiddenError(
      "Agents must never assign themselves or other agents additional permissions."
    );
  }

  const parsed = AssignAgentPermissionSchema.parse(input);
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: "authenticated",
    },
    async (tx) => {
      const [agent] = await tx
        .select()
        .from(agents)
        .where(
          and(
            eq(agents.id, parsed.agentUuid),
            eq(agents.tenantId, actor.tenantId)
          )
        )
        .limit(1);
      if (!agent) {
        throw new NotFoundError("Agent not found.");
      }

      await authorizeAction(tx, actor, "agents:assign_permissions", {
        departmentId: agent.departmentId,
      });

      const [perm] = await tx
        .select()
        .from(permissions)
        .where(eq(permissions.key, parsed.permissionKey))
        .limit(1);
      if (!perm) {
        throw new ValidationError(
          `Unknown permission "${parsed.permissionKey}".`
        );
      }

      const [existing] = await tx
        .select({ id: agentPermissions.id })
        .from(agentPermissions)
        .where(
          and(
            eq(agentPermissions.agentUuid, agent.id),
            eq(agentPermissions.permissionId, perm.id)
          )
        )
        .limit(1);

      if (existing) {
        throw new ConflictError(
          `Agent "${agent.agentId}" already holds permission "${parsed.permissionKey}".`
        );
      }

      const [inserted] = await tx
        .insert(agentPermissions)
        .values({
          tenantId: actor.tenantId,
          agentUuid: agent.id,
          permissionId: perm.id,
          resourceScope: parsed.departmentIds
            ? { departmentIds: parsed.departmentIds }
            : {},
          grantedByUserId: actor.userId!,
        })
        .returning();

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: "user",
        actorId: actor.userId!,
        eventType: "agent.permission_assigned",
        targetType: "agent",
        targetId: agent.id,
        severity: "WARN",
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          agentId: agent.agentId,
          permissionKey: parsed.permissionKey,
        },
      });

      return inserted!;
    }
  );
}

export async function revokeAgentPermission(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  params: { agentUuid: string; permissionKey: string }
) {
  if (actor.actorType !== "user") {
    throw new SelfEscalationForbiddenError();
  }

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: "authenticated",
    },
    async (tx) => {
      const [agent] = await tx
        .select()
        .from(agents)
        .where(
          and(
            eq(agents.id, params.agentUuid),
            eq(agents.tenantId, actor.tenantId)
          )
        )
        .limit(1);
      if (!agent) {
        throw new NotFoundError("Agent not found.");
      }

      await authorizeAction(tx, actor, "agents:assign_permissions", {
        departmentId: agent.departmentId,
      });

      const [perm] = await tx
        .select()
        .from(permissions)
        .where(eq(permissions.key, params.permissionKey))
        .limit(1);
      if (!perm) {
        throw new NotFoundError("Permission key not found.");
      }

      await tx
        .delete(agentPermissions)
        .where(
          and(
            eq(agentPermissions.tenantId, actor.tenantId),
            eq(agentPermissions.agentUuid, agent.id),
            eq(agentPermissions.permissionId, perm.id)
          )
        );

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: "user",
        actorId: actor.userId!,
        eventType: "agent.permission_revoked",
        targetType: "agent",
        targetId: agent.id,
        severity: "WARN",
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          agentId: agent.agentId,
          permissionKey: params.permissionKey,
        },
      });
    }
  );
}

export async function recordAgentEvaluation(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof RecordAgentEvaluationSchema>
) {
  const parsed = RecordAgentEvaluationSchema.parse(input);
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      const [agent] = await tx
        .select()
        .from(agents)
        .where(
          and(
            eq(agents.id, parsed.agentUuid),
            eq(agents.tenantId, actor.tenantId)
          )
        )
        .limit(1);
      if (!agent) {
        throw new NotFoundError("Agent not found.");
      }

      await authorizeAction(tx, actor, "agents:evaluate", {
        departmentId: agent.departmentId,
      });

      const [evaluation] = await tx
        .insert(agentEvaluations)
        .values({
          tenantId: actor.tenantId,
          agentUuid: agent.id,
          agentVersion: agent.currentVersion,
          evaluatedByUserId: actor.userId!,
          score: parsed.score,
          verdict: parsed.verdict,
          summary: parsed.summary,
          metrics: parsed.metrics,
        })
        .returning();

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: "user",
        actorId: actor.userId!,
        eventType: "agent.evaluation_recorded",
        targetType: "agent",
        targetId: agent.id,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          agentId: agent.agentId,
          score: parsed.score,
          verdict: parsed.verdict,
        },
      });

      return evaluation!;
    }
  );
}
