import { tenants, withTenantContext, type ShadowrootDb } from "@shadowroot/db";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { NotFoundError } from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";

export const UpdateTenantSettingsSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  mfaRequiredForPrivileged: z.boolean().optional(),
  allowExternalAiSecurityData: z.boolean().optional(),
  approvedAiProviders: z.array(z.string().min(2).max(64)).max(20).optional(),
});

export async function getTenantOverview(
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
      const [tenant] = await tx
        .select()
        .from(tenants)
        .where(eq(tenants.id, actor.tenantId))
        .limit(1);

      if (!tenant) {
        throw new NotFoundError("Tenant not found.");
      }
      return tenant;
    }
  );
}

export async function updateTenantSecuritySettings(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof UpdateTenantSettingsSchema>
) {
  const parsed = UpdateTenantSettingsSchema.parse(input);
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "tenants:manage");

      const updates: Partial<typeof tenants.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (parsed.name !== undefined) updates.name = parsed.name;
      if (parsed.mfaRequiredForPrivileged !== undefined) {
        updates.mfaRequiredForPrivileged = parsed.mfaRequiredForPrivileged;
      }
      if (parsed.allowExternalAiSecurityData !== undefined) {
        updates.allowExternalAiSecurityData = parsed.allowExternalAiSecurityData;
      }
      if (parsed.approvedAiProviders !== undefined) {
        updates.approvedAiProviders = parsed.approvedAiProviders;
      }

      const [updated] = await tx
        .update(tenants)
        .set(updates)
        .where(eq(tenants.id, actor.tenantId))
        .returning();

      if (!updated) {
        throw new NotFoundError("Tenant not found.");
      }

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: "user",
        actorId: actor.userId!,
        eventType: "tenant.security_settings_updated",
        targetType: "tenant",
        targetId: actor.tenantId,
        severity: "WARN",
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          mfaRequiredForPrivileged: updated.mfaRequiredForPrivileged,
          allowExternalAiSecurityData: updated.allowExternalAiSecurityData,
        },
      });

      return updated;
    }
  );
}
