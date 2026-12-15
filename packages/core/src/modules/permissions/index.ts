import {
  permissions,
  rolePermissions,
  roles,
  tenants,
  withTenantContext,
  type ShadowrootDb,
  type ShadowrootTx,
} from "@shadowroot/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  ConflictError,
  ForbiddenError,
  MfaRequiredError,
  NotFoundError,
  SelfEscalationForbiddenError,
} from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";

export type MembershipRole =
  | "owner"
  | "admin"
  | "security_lead"
  | "engineer"
  | "analyst"
  | "viewer";

export const ALL_PERMISSION_KEYS = [
  "enquiries:read",
  "enquiries:write",
  "tenants:manage",
  "memberships:read",
  "memberships:manage",
  "roles:read",
  "roles:manage",
  "departments:read",
  "departments:write",
  "agents:read",
  "agents:register",
  "agents:configure",
  "agents:assign_permissions",
  "agents:evaluate",
  "tasks:read",
  "tasks:write",
  "tasks:assign",
  "approvals:read",
  "approvals:decide",
  "audit:read",
  "clients:read",
  "clients:write",
  "projects:read",
  "projects:write",
  "security:read",
  "security:write",
  "security:evidence_read",
  "security:evidence_write",
  "workflows:read",
  "workflows:dispatch",
  "agents:runtime_toggle",
  "knowledge:read",
  "knowledge:write",
  "engineering:read",
  "engineering:write",
  "engineering:release_deploy",
  "reports:read",
  "reports:generate",
  "reports:export",
  "integrations:read",
  "integrations:manage",
] as const;

export type PermissionKey = (typeof ALL_PERMISSION_KEYS)[number];

export const MFA_REQUIRED_PERMISSIONS: ReadonlySet<PermissionKey> = new Set([
  "tenants:manage",
  "memberships:manage",
  "roles:manage",
  "agents:assign_permissions",
  "agents:runtime_toggle",
  "engineering:release_deploy",
  "integrations:manage",
  "approvals:decide",
]);

export const PRIVILEGED_ROLES: ReadonlySet<MembershipRole> = new Set([
  "owner",
  "admin",
  "security_lead",
]);

const BUILTIN_ROLE_PERMISSIONS: Record<MembershipRole, ReadonlySet<PermissionKey>> = {
  owner: new Set(ALL_PERMISSION_KEYS),
  admin: new Set([
    "enquiries:read",
    "enquiries:write",
    "tenants:manage",
    "memberships:read",
    "memberships:manage",
    "roles:read",
    "roles:manage",
    "departments:read",
    "departments:write",
    "agents:read",
    "agents:register",
    "agents:configure",
    "agents:assign_permissions",
    "agents:evaluate",
    "tasks:read",
    "tasks:write",
    "tasks:assign",
    "approvals:read",
    "approvals:decide",
    "audit:read",
    "clients:read",
    "clients:write",
    "projects:read",
    "projects:write",
    "security:read",
    "security:write",
    "security:evidence_read",
    "security:evidence_write",
    "workflows:read",
    "workflows:dispatch",
    "agents:runtime_toggle",
    "knowledge:read",
    "knowledge:write",
    "engineering:read",
    "engineering:write",
    "engineering:release_deploy",
    "reports:read",
    "reports:generate",
    "reports:export",
    "integrations:read",
    "integrations:manage",
  ]),
  security_lead: new Set([
    "memberships:read",
    "roles:read",
    "departments:read",
    "agents:read",
    "agents:register",
    "agents:configure",
    "agents:assign_permissions",
    "agents:evaluate",
    "agents:runtime_toggle",
    "tasks:read",
    "tasks:write",
    "tasks:assign",
    "approvals:read",
    "approvals:decide",
    "audit:read",
    "clients:read",
    "projects:read",
    "security:read",
    "security:write",
    "security:evidence_read",
    "security:evidence_write",
    "workflows:read",
    "workflows:dispatch",
    "knowledge:read",
    "knowledge:write",
    "engineering:read",
    "engineering:release_deploy",
    "reports:read",
    "reports:generate",
    "reports:export",
    "integrations:read",
    "integrations:manage",
  ]),
  engineer: new Set([
    "departments:read",
    "departments:write",
    "agents:read",
    "agents:register",
    "agents:configure",
    "agents:evaluate",
    "tasks:read",
    "tasks:write",
    "tasks:assign",
    "approvals:read",
    "clients:read",
    "projects:read",
    "projects:write",
    "security:read",
    "security:evidence_read",
    "workflows:read",
    "workflows:dispatch",
    "knowledge:read",
    "knowledge:write",
    "engineering:read",
    "engineering:write",
    "engineering:release_deploy",
    "reports:read",
    "reports:generate",
    "integrations:read",
  ]),
  analyst: new Set([
    "departments:read",
    "agents:read",
    "agents:evaluate",
    "tasks:read",
    "tasks:write",
    "approvals:read",
    "audit:read",
    "clients:read",
    "projects:read",
    "security:read",
    "security:write",
    "security:evidence_read",
    "workflows:read",
    "knowledge:read",
    "knowledge:write",
    "engineering:read",
    "reports:read",
    "reports:generate",
    "reports:export",
    "integrations:read",
  ]),
  viewer: new Set([
    "departments:read",
    "agents:read",
    "tasks:read",
    "approvals:read",
    "clients:read",
    "projects:read",
    "security:read",
    "workflows:read",
    "knowledge:read",
    "engineering:read",
    "reports:read",
    "integrations:read",
  ]),
};

export interface ActorPrincipal {
  tenantId: string;
  userId?: string;
  actorType: "user" | "agent" | "worker";
  role: MembershipRole;
  customRoleId?: string | null;
  aal: "aal1" | "aal2";
  ipAddress?: string;
  userAgent?: string;
}

export async function resolveActorPermissions(
  tx: ShadowrootTx,
  actor: ActorPrincipal
): Promise<Map<PermissionKey, { departmentIds?: string[] }>> {
  const effective = new Map<PermissionKey, { departmentIds?: string[] }>();
  const builtIn = BUILTIN_ROLE_PERMISSIONS[actor.role];
  for (const key of builtIn) {
    effective.set(key, {});
  }

  if (actor.customRoleId) {
    // Custom roles narrow or extend permissions explicitly assigned in role_permissions
    effective.clear();
    const customRows = await tx
      .select({
        key: permissions.key,
        resourceScope: rolePermissions.resourceScope,
      })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(
        and(
          eq(rolePermissions.tenantId, actor.tenantId),
          eq(rolePermissions.roleId, actor.customRoleId)
        )
      );

    for (const row of customRows) {
      effective.set(row.key as PermissionKey, row.resourceScope ?? {});
    }
  }

  return effective;
}

/**
 * Enforces RBAC, resource-level department scoping, agent self-escalation prevention,
 * and AAL2 MFA checks for privileged operations.
 */
export async function authorizeAction(
  tx: ShadowrootTx,
  actor: ActorPrincipal,
  permissionKey: PermissionKey,
  options?: {
    departmentId?: string | null;
    enforceMfaPolicy?: boolean;
  }
): Promise<void> {
  if (
    actor.actorType !== "user" &&
    (permissionKey === "agents:assign_permissions" ||
      permissionKey === "agents:runtime_toggle" ||
      permissionKey === "engineering:release_deploy" ||
      permissionKey === "integrations:manage" ||
      permissionKey === "roles:manage" ||
      permissionKey === "approvals:decide")
  ) {
    throw new SelfEscalationForbiddenError(
      `Non-human actor "${actor.actorType}" cannot invoke privileged permission "${permissionKey}".`
    );
  }

  if (actor.actorType === "user" && !actor.userId) {
    throw new ForbiddenError("Authenticated user ID is required.");
  }

  const effectivePermissions = await resolveActorPermissions(tx, actor);
  const scope = effectivePermissions.get(permissionKey);
  if (!scope) {
    throw new ForbiddenError(
      `Role "${actor.role}" lacks required permission "${permissionKey}".`
    );
  }

  if (
    options?.departmentId &&
    scope.departmentIds &&
    scope.departmentIds.length > 0 &&
    !scope.departmentIds.includes(options.departmentId)
  ) {
    throw new ForbiddenError(
      `Access denied: role lacks scope for department "${options.departmentId}".`
    );
  }

  const shouldCheckMfa =
    options?.enforceMfaPolicy !== false &&
    MFA_REQUIRED_PERMISSIONS.has(permissionKey);

  if (shouldCheckMfa) {
    const [tenant] = await tx
      .select({ mfaRequiredForPrivileged: tenants.mfaRequiredForPrivileged })
      .from(tenants)
      .where(eq(tenants.id, actor.tenantId))
      .limit(1);

    if (tenant?.mfaRequiredForPrivileged && actor.aal !== "aal2") {
      throw new MfaRequiredError(
        `Action "${permissionKey}" requires verified MFA (AAL2) for tenant security compliance.`
      );
    }
  }
}

export const CreateRoleSchema = z.object({
  slug: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
  name: z.string().min(2).max(100),
  description: z.string().max(400).optional(),
  requiresMfa: z.boolean().default(false),
  permissions: z
    .array(
      z.object({
        permissionKey: z.enum(ALL_PERMISSION_KEYS),
        departmentIds: z.array(z.string().uuid()).optional(),
      })
    )
    .min(1),
});

export async function listRolesAndPermissions(
  db: ShadowrootDb,
  actor: ActorPrincipal
) {
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "roles:read", { enforceMfaPolicy: false });

      const catalog = await tx.select().from(permissions);
      const customRoles = await tx
        .select()
        .from(roles)
        .where(eq(roles.tenantId, actor.tenantId));

      const assignments = await tx
        .select({
          roleId: rolePermissions.roleId,
          permissionKey: permissions.key,
          resourceScope: rolePermissions.resourceScope,
        })
        .from(rolePermissions)
        .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
        .where(eq(rolePermissions.tenantId, actor.tenantId));

      return { catalog, customRoles, assignments };
    }
  );
}

export async function createCustomRole(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof CreateRoleSchema>
) {
  const parsed = CreateRoleSchema.parse(input);
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "roles:manage");

      const existing = await tx
        .select({ id: roles.id })
        .from(roles)
        .where(
          and(eq(roles.tenantId, actor.tenantId), eq(roles.slug, parsed.slug))
        )
        .limit(1);

      if (existing[0]) {
        throw new ConflictError(`Role slug "${parsed.slug}" already exists.`);
      }

      const [createdRole] = await tx
        .insert(roles)
        .values({
          tenantId: actor.tenantId,
          slug: parsed.slug,
          name: parsed.name,
          description: parsed.description ?? null,
          isSystem: false,
          requiresMfa: parsed.requiresMfa,
        })
        .returning();

      const allPerms = await tx.select().from(permissions);
      const permByKey = new Map(allPerms.map((p) => [p.key, p]));

      for (const item of parsed.permissions) {
        const perm = permByKey.get(item.permissionKey);
        if (!perm) {
          throw new NotFoundError(
            `Unknown permission key "${item.permissionKey}".`
          );
        }
        await tx.insert(rolePermissions).values({
          tenantId: actor.tenantId,
          roleId: createdRole!.id,
          permissionId: perm.id,
          resourceScope: item.departmentIds
            ? { departmentIds: item.departmentIds }
            : {},
        });
      }

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: "user",
        actorId: actor.userId!,
        eventType: "role.created",
        targetType: "role",
        targetId: createdRole!.id,
        severity: "WARN",
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          slug: parsed.slug,
          permissionCount: parsed.permissions.length,
        },
      });

      return createdRole!;
    }
  );
}
