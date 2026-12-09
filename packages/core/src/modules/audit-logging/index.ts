import { auditLogs, type ShadowrootDb, type ShadowrootTx, withTenantContext } from "@shadowroot/db";
import { redactSensitiveAttributes } from "@shadowroot/observability";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";

export interface AuditEventInput {
  tenantId: string;
  actorType: "user" | "worker" | "system";
  actorId: string;
  eventType: string;
  targetType: string;
  targetId: string;
  severity?: "INFO" | "WARN" | "CRITICAL";
  ipAddress?: string;
  userAgent?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Writes an immutable audit log entry within the caller's tenant-scoped DB transaction.
 * All metadata is scrubbed through @shadowroot/observability redaction prior to persistence.
 */
export async function recordAuditEvent(
  tx: ShadowrootTx,
  input: AuditEventInput
) {
  const scrubbedMeta = redactSensitiveAttributes(input.metadata ?? {});
  const [inserted] = await tx
    .insert(auditLogs)
    .values({
      tenantId: input.tenantId,
      actorType: input.actorType,
      actorId: input.actorId,
      eventType: input.eventType,
      targetType: input.targetType,
      targetId: input.targetId,
      severity: input.severity ?? "INFO",
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      metadata: scrubbedMeta,
    })
    .returning();

  return inserted!;
}

export const AuditFilterSchema = z.object({
  eventType: z.string().min(1).max(128).optional(),
  severity: z.enum(["INFO", "WARN", "CRITICAL"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export async function listAuditLogs(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  filters?: z.input<typeof AuditFilterSchema>
) {
  const parsed = AuditFilterSchema.parse(filters ?? {});
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: actor.actorType === "user" ? "authenticated" : "worker",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "audit:read");

      const conditions = [eq(auditLogs.tenantId, actor.tenantId)];
      if (parsed.eventType) {
        conditions.push(eq(auditLogs.eventType, parsed.eventType));
      }
      if (parsed.severity) {
        conditions.push(eq(auditLogs.severity, parsed.severity));
      }

      return tx
        .select()
        .from(auditLogs)
        .where(and(...conditions))
        .orderBy(desc(auditLogs.createdAt))
        .limit(parsed.limit);
    }
  );
}
