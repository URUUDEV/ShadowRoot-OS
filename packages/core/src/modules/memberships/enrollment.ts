import { tenantMemberships, withTenantContext, type ShadowrootDb } from "@shadowroot/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { ConflictError, ForbiddenError, MfaRequiredError, NotFoundError } from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";

const enrollment = z.object({ tenantId: z.uuid(), userId: z.uuid() }).strict();

/** Certified enrollment transaction: access is assigned to an existing account at viewer scope. */
export async function enrollWorkspaceMember(db: ShadowrootDb, actor: ActorPrincipal, input: unknown) {
  const target = enrollment.parse(input);
  const actorId = actor.userId;
  if (actor.actorType !== "user" || !actorId || !["owner", "admin"].includes(actor.role)) {
    throw new ForbiddenError("A workspace administrator is required.");
  }
  if (actor.aal !== "aal2") throw new MfaRequiredError("Verify MFA before enrolling a member.");
  if (target.userId === actorId) throw new ForbiddenError("You cannot enroll yourself.");
  if (target.tenantId !== actor.tenantId) throw new ConflictError("The active workspace changed. Refresh before enrolling.");

  return withTenantContext(db, { tenantId: actor.tenantId, userId: actorId, actorRole: "authenticated" }, async tx => {
    await authorizeAction(tx, actor, "memberships:manage");
    const [operator] = await tx.select({ role: tenantMemberships.role }).from(tenantMemberships).where(and(
      eq(tenantMemberships.tenantId, actor.tenantId), eq(tenantMemberships.userId, actorId),
      eq(tenantMemberships.status, "ACTIVE"),
    )).limit(1);
    if (!operator || !["owner", "admin"].includes(operator.role)) throw new ForbiddenError("Active administrator membership is required.");
    // The foreign key verifies the account without exposing the global user directory.
    const [member] = await tx.insert(tenantMemberships)
      .values({ tenantId: actor.tenantId, userId: target.userId, role: "viewer", status: "ACTIVE" })
      .onConflictDoNothing().returning({ id: tenantMemberships.id })
      .catch((error: unknown) => {
        const cause = error instanceof Error ? error.cause : undefined;
        if (cause && typeof cause === "object" && "code" in cause && cause.code === "23503") {
          throw new NotFoundError("The account must already exist in Shadowroot OS.");
        }
        throw error;
      });
    if (!member) throw new ConflictError("This account already has a membership. Use membership management to change it.");

    await recordAuditEvent(tx, {
      tenantId: actor.tenantId, actorType: "user", actorId,
      eventType: "membership.enrolled", targetType: "tenant_membership", targetId: member.id,
      severity: "WARN", metadata: { userId: target.userId, role: "viewer", operation: "enrollment" },
    });
    return { membershipId: member.id };
  });
}
