import {
  tenantIntegrations,
  tenants,
  withTenantContext,
  type ShadowrootDb,
} from "@shadowroot/db";
import { redactSensitiveAttributes } from "@shadowroot/observability";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";

export const INTEGRATION_CATEGORIES = [
  "WEBSITE_INTAKE",
  "AI_MODEL_GATEWAY",
  "SOURCE_CONTROL",
  "SIEM_TELEMETRY",
  "CLOUD_POSTURE",
  "OBJECT_STORAGE",
] as const;

export const INTEGRATION_STATUSES = [
  "ACTIVE",
  "CONFIGURED",
  "DISABLED",
  "DEGRADED",
] as const;

/**
 * Only uppercase environment variable identifiers (e.g. WEBSITE_INTAKE_SECRET)
 * may be stored in tenant_integrations. Raw secret values are strictly rejected.
 */
export const SECRET_ENV_KEY_REGEX = /^[A-Z][A-Z0-9_]{2,80}$/;

export const RegisterTenantIntegrationSchema = z.object({
  integrationKey: z
    .string()
    .trim()
    .min(3)
    .max(64)
    .regex(/^[A-Z0-9-]+$/),
  name: z.string().trim().min(2).max(140),
  category: z.enum(INTEGRATION_CATEGORIES),
  provider: z.string().trim().min(2).max(80),
  endpointUrl: z
    .url()
    .max(300)
    .refine((u) => u.startsWith("https://"), "Connector endpoint URL must use HTTPS.")
    .optional(),
  secretEnvKey: z
    .string()
    .trim()
    .regex(
      SECRET_ENV_KEY_REGEX,
      "secretEnvKey must be an uppercase environment variable identifier (e.g. OPENAI_API_KEY), never a raw secret."
    )
    .optional(),
  keyVersionLabel: z.string().trim().min(1).max(64).optional(),
  zeroDataRetention: z.boolean().default(false),
  allowSecurityEvidence: z.boolean().default(false),
  status: z.enum(INTEGRATION_STATUSES).default("CONFIGURED"),
  configMetadata: z.record(z.string(), z.unknown()).default({}),
});

export const UpdateTenantIntegrationStatusSchema = z.object({
  integrationId: z.string().uuid(),
  status: z.enum(INTEGRATION_STATUSES),
  keyVersionLabel: z.string().trim().min(1).max(64).optional(),
  markVerified: z.boolean().default(false),
});

function isPgUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

function tenantRole(actor: ActorPrincipal): "authenticated" | "worker" {
  return actor.actorType === "user" ? "authenticated" : "worker";
}

export async function listTenantIntegrations(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  checkEnvDefined?: (envKey: string) => boolean
) {
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "integrations:read", {
        enforceMfaPolicy: false,
      });

      const rows = await tx
        .select()
        .from(tenantIntegrations)
        .where(eq(tenantIntegrations.tenantId, actor.tenantId))
        .orderBy(asc(tenantIntegrations.category), asc(tenantIntegrations.name));

      return rows.map((row) => ({
        ...row,
        secretConfiguredInRuntime: row.secretEnvKey
          ? Boolean(checkEnvDefined?.(row.secretEnvKey))
          : null,
      }));
    }
  );
}

/**
 * Registers or updates a governed external connector metadata entry (requires AAL2 MFA).
 * Never accepts or stores raw secrets; enforces tenant AI privacy & Zero-Data-Retention
 * rules before allowing security evidence routing.
 */
export async function registerOrUpdateTenantIntegration(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof RegisterTenantIntegrationSchema>
) {
  const parsed = RegisterTenantIntegrationSchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "integrations:manage", {
        enforceMfaPolicy: true,
      });

      const [tenant] = await tx
        .select({
          allowExternalAiSecurityData: tenants.allowExternalAiSecurityData,
        })
        .from(tenants)
        .where(eq(tenants.id, actor.tenantId))
        .limit(1);

      if (!tenant) {
        throw new NotFoundError("Tenant workspace not found.");
      }

      if (parsed.allowSecurityEvidence) {
        if (!parsed.zeroDataRetention) {
          throw new ForbiddenError(
            "Connectors permitted to handle client security evidence must enforce Zero-Data-Retention (ZDR)."
          );
        }
        if (
          parsed.category === "AI_MODEL_GATEWAY" &&
          !tenant.allowExternalAiSecurityData
        ) {
          throw new ForbiddenError(
            "Tenant privacy policy prohibits external AI model connectors from receiving client security evidence."
          );
        }
      }

      const scrubbedMetadata = redactSensitiveAttributes(parsed.configMetadata);

      const [existing] = await tx
        .select({ id: tenantIntegrations.id })
        .from(tenantIntegrations)
        .where(
          and(
            eq(tenantIntegrations.tenantId, actor.tenantId),
            eq(tenantIntegrations.integrationKey, parsed.integrationKey)
          )
        )
        .limit(1);

      try {
        if (existing) {
          const [updated] = await tx
            .update(tenantIntegrations)
            .set({
              name: parsed.name,
              category: parsed.category,
              provider: parsed.provider,
              endpointUrl: parsed.endpointUrl ?? null,
              secretEnvKey: parsed.secretEnvKey ?? null,
              keyVersionLabel: parsed.keyVersionLabel ?? null,
              zeroDataRetention: parsed.zeroDataRetention,
              allowSecurityEvidence: parsed.allowSecurityEvidence,
              status: parsed.status,
              configMetadata: scrubbedMetadata,
              configuredByUserId: actor.userId!,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(tenantIntegrations.tenantId, actor.tenantId),
                eq(tenantIntegrations.id, existing.id)
              )
            )
            .returning();

          await recordAuditEvent(tx, {
            tenantId: actor.tenantId,
            actorType: "user",
            actorId: actor.userId!,
            eventType: "integration.updated",
            targetType: "tenant_integration",
            targetId: updated!.id,
            severity: "WARN",
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
            metadata: {
              integrationKey: updated!.integrationKey,
              category: updated!.category,
              provider: updated!.provider,
              secretEnvKey: updated!.secretEnvKey,
              zeroDataRetention: updated!.zeroDataRetention,
              allowSecurityEvidence: updated!.allowSecurityEvidence,
              status: updated!.status,
            },
          });

          return updated!;
        }

        const [created] = await tx
          .insert(tenantIntegrations)
          .values({
            tenantId: actor.tenantId,
            integrationKey: parsed.integrationKey,
            name: parsed.name,
            category: parsed.category,
            provider: parsed.provider,
            endpointUrl: parsed.endpointUrl ?? null,
            secretEnvKey: parsed.secretEnvKey ?? null,
            keyVersionLabel: parsed.keyVersionLabel ?? null,
            zeroDataRetention: parsed.zeroDataRetention,
            allowSecurityEvidence: parsed.allowSecurityEvidence,
            status: parsed.status,
            configMetadata: scrubbedMetadata,
            configuredByUserId: actor.userId!,
          })
          .returning();

        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorType: "user",
          actorId: actor.userId!,
          eventType: "integration.registered",
          targetType: "tenant_integration",
          targetId: created!.id,
          severity: "WARN",
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
          metadata: {
            integrationKey: created!.integrationKey,
            category: created!.category,
            provider: created!.provider,
            secretEnvKey: created!.secretEnvKey,
            zeroDataRetention: created!.zeroDataRetention,
            allowSecurityEvidence: created!.allowSecurityEvidence,
            status: created!.status,
          },
        });

        return created!;
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw new ConflictError(
            `Integration key "${parsed.integrationKey}" already exists.`
          );
        }
        throw err;
      }
    }
  );
}

export async function updateTenantIntegrationStatus(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof UpdateTenantIntegrationStatusSchema>
) {
  const parsed = UpdateTenantIntegrationStatusSchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "integrations:manage", {
        enforceMfaPolicy: true,
      });

      const [existing] = await tx
        .select()
        .from(tenantIntegrations)
        .where(
          and(
            eq(tenantIntegrations.tenantId, actor.tenantId),
            eq(tenantIntegrations.id, parsed.integrationId)
          )
        )
        .limit(1);

      if (!existing) {
        throw new NotFoundError("Tenant integration connector not found.");
      }

      const [updated] = await tx
        .update(tenantIntegrations)
        .set({
          status: parsed.status,
          keyVersionLabel: parsed.keyVersionLabel ?? existing.keyVersionLabel,
          lastVerifiedAt: parsed.markVerified
            ? new Date()
            : existing.lastVerifiedAt,
          configuredByUserId: actor.userId!,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(tenantIntegrations.tenantId, actor.tenantId),
            eq(tenantIntegrations.id, existing.id)
          )
        )
        .returning();

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: "user",
        actorId: actor.userId!,
        eventType: "integration.status_updated",
        targetType: "tenant_integration",
        targetId: updated!.id,
        severity: parsed.status === "DISABLED" ? "WARN" : "INFO",
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          integrationKey: updated!.integrationKey,
          previousStatus: existing.status,
          status: updated!.status,
          keyVersionLabel: updated!.keyVersionLabel,
          markVerified: parsed.markVerified,
        },
      });

      return updated!;
    }
  );
}
