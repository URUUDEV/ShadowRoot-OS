import {
  roles,
  tenantMemberships,
  users,
  withTenantContext,
  type ShadowrootDb,
} from "@shadowroot/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { NotFoundError } from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";

export async function listTenantMembers(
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
      await authorizeAction(tx, actor, "memberships:read", {
        enforceMfaPolicy: false,
      });

      return tx
        .select({
          membershipId: tenantMemberships.id,
          userId: tenantMemberships.userId,
          role: tenantMemberships.role,
          customRoleId: tenantMemberships.customRoleId,
          status: tenantMemberships.status,
          email: users.email,
          fullName: users.fullName,
          mfaEnrolled: users.mfaEnrolled,
          createdAt: tenantMemberships.createdAt,
        })
        .from(tenantMemberships)
        .leftJoin(users, eq(tenantMemberships.userId, users.id))
        .where(eq(tenantMemberships.tenantId, actor.tenantId));
    }
  );
}

export const UpsertMemberRoleSchema = z.object({
  userId: z.string().uuid(),
  role: z.enum([
    "owner",
    "admin",
    "security_lead",
    "engineer",
    "analyst",
    "viewer",
  ]),
  customRoleId: z.string().uuid().nullable().optional(),
  status: z.enum(["ACTIVE", "INVITED", "SUSPENDED"]).optional(),
});

export async function upsertMemberRole(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof UpsertMemberRoleSchema>
) {
  const parsed = UpsertMemberRoleSchema.parse(input);
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "memberships:manage");

      if (parsed.customRoleId) {
        const [roleRow] = await tx
          .select({ id: roles.id })
          .from(roles)
          .where(
            and(
              eq(roles.id, parsed.customRoleId),
              eq(roles.tenantId, actor.tenantId)
            )
          )
          .limit(1);
        if (!roleRow) {
          throw new NotFoundError("Custom role not found in this tenant.");
        }
      }

      const [existing] = await tx
        .select({ id: tenantMemberships.id })
        .from(tenantMemberships)
        .where(
          and(
            eq(tenantMemberships.tenantId, actor.tenantId),
            eq(tenantMemberships.userId, parsed.userId)
          )
        )
        .limit(1);

      let result;
      if (existing) {
        const [updated] = await tx
          .update(tenantMemberships)
          .set({
            role: parsed.role,
            customRoleId: parsed.customRoleId ?? null,
            status: parsed.status ?? "ACTIVE",
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(tenantMemberships.id, existing.id),
              eq(tenantMemberships.tenantId, actor.tenantId)
            )
          )
          .returning();
        result = updated!;
      } else {
        const [inserted] = await tx
          .insert(tenantMemberships)
          .values({
            tenantId: actor.tenantId,
            userId: parsed.userId,
            role: parsed.role,
            customRoleId: parsed.customRoleId ?? null,
            status: parsed.status ?? "ACTIVE",
          })
          .returning();
        result = inserted!;
      }

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: "user",
        actorId: actor.userId!,
        eventType: "membership.updated",
        targetType: "tenant_membership",
        targetId: result.id,
        severity: "WARN",
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          targetUserId: parsed.userId,
          role: parsed.role,
          status: result.status,
        },
      });

      return result;
    }
  );
}
