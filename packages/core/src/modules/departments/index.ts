import {
  departments,
  tenantMemberships,
  withTenantContext,
  type ShadowrootDb,
} from "@shadowroot/db";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { ConflictError, NotFoundError } from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";

export const CreateDepartmentSchema = z.object({
  code: z
    .string()
    .min(2)
    .max(24)
    .regex(/^[A-Z0-9_-]+$/),
  name: z.string().min(2).max(120),
  description: z.string().max(500).optional(),
  parentDepartmentId: z.string().uuid().optional(),
  leadUserId: z.string().uuid().optional(),
});

export const UpdateDepartmentSchema = z.object({
  departmentId: z.string().uuid(),
  name: z.string().min(2).max(120).optional(),
  description: z.string().max(500).nullable().optional(),
  leadUserId: z.string().uuid().nullable().optional(),
  status: z.enum(["ACTIVE", "ARCHIVED"]).optional(),
});

export async function listDepartments(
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
      await authorizeAction(tx, actor, "departments:read", {
        enforceMfaPolicy: false,
      });

      return tx
        .select()
        .from(departments)
        .where(eq(departments.tenantId, actor.tenantId))
        .orderBy(asc(departments.code));
    }
  );
}

export async function createDepartment(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof CreateDepartmentSchema>
) {
  const parsed = CreateDepartmentSchema.parse(input);
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "departments:write");

      const existing = await tx
        .select({ id: departments.id })
        .from(departments)
        .where(
          and(
            eq(departments.tenantId, actor.tenantId),
            eq(departments.code, parsed.code)
          )
        )
        .limit(1);

      if (existing[0]) {
        throw new ConflictError(
          `Department code "${parsed.code}" already exists in this tenant.`
        );
      }

      if (parsed.parentDepartmentId) {
        const [parent] = await tx
          .select({ id: departments.id })
          .from(departments)
          .where(
            and(
              eq(departments.id, parsed.parentDepartmentId),
              eq(departments.tenantId, actor.tenantId)
            )
          )
          .limit(1);
        if (!parent) {
          throw new NotFoundError("Parent department not found in this tenant.");
        }
      }

      if (parsed.leadUserId) {
        const [member] = await tx
          .select({ id: tenantMemberships.id })
          .from(tenantMemberships)
          .where(
            and(
              eq(tenantMemberships.tenantId, actor.tenantId),
              eq(tenantMemberships.userId, parsed.leadUserId)
            )
          )
          .limit(1);
        if (!member) {
          throw new NotFoundError(
            "Department lead user does not belong to this tenant."
          );
        }
      }

      const [created] = await tx
        .insert(departments)
        .values({
          tenantId: actor.tenantId,
          code: parsed.code,
          name: parsed.name,
          description: parsed.description ?? null,
          parentDepartmentId: parsed.parentDepartmentId ?? null,
          leadUserId: parsed.leadUserId ?? null,
          status: "ACTIVE",
        })
        .returning();

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "worker",
        actorId: actor.userId ?? "system",
        eventType: "department.created",
        targetType: "department",
        targetId: created!.id,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: { code: created!.code, name: created!.name },
      });

      return created!;
    }
  );
}

export async function updateDepartment(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof UpdateDepartmentSchema>
) {
  const parsed = UpdateDepartmentSchema.parse(input);
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "departments:write", {
        departmentId: parsed.departmentId,
      });

      const updates: Partial<typeof departments.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (parsed.name !== undefined) updates.name = parsed.name;
      if (parsed.description !== undefined) {
        updates.description = parsed.description;
      }
      if (parsed.leadUserId !== undefined) updates.leadUserId = parsed.leadUserId;
      if (parsed.status !== undefined) updates.status = parsed.status;

      const [updated] = await tx
        .update(departments)
        .set(updates)
        .where(
          and(
            eq(departments.id, parsed.departmentId),
            eq(departments.tenantId, actor.tenantId)
          )
        )
        .returning();

      if (!updated) {
        throw new NotFoundError("Department not found.");
      }

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "worker",
        actorId: actor.userId ?? "system",
        eventType: "department.updated",
        targetType: "department",
        targetId: updated.id,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: { code: updated.code, status: updated.status },
      });

      return updated;
    }
  );
}
