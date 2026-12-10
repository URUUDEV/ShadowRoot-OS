import { randomUUID } from "node:crypto";
import {
  clients,
  evidenceObjects,
  projects,
  securityEngagements,
  securityFindings,
  withTenantContext,
  type ShadowrootDb,
} from "@shadowroot/db";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { ConflictError, NotFoundError } from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";

export const ENGAGEMENT_TYPES = [
  "PENTEST",
  "RED_TEAM",
  "SOC_MONITORING",
  "INCIDENT_RESPONSE",
  "APPSEC_REVIEW",
  "CLOUD_AUDIT",
] as const;

export const ENGAGEMENT_CLASSIFICATIONS = [
  "INTERNAL",
  "CONFIDENTIAL",
  "CLIENT_SECURITY_EVIDENCE",
] as const;

export const ENGAGEMENT_STATUSES = [
  "SCOPING",
  "ACTIVE",
  "REMEDIATION",
  "CLOSED",
] as const;

export const FINDING_SEVERITIES = [
  "CRITICAL",
  "HIGH",
  "MEDIUM",
  "LOW",
  "INFO",
] as const;

export const FINDING_STATUSES = [
  "OPEN",
  "IN_REMEDIATION",
  "VERIFIED",
  "ACCEPTED_RISK",
  "CLOSED",
] as const;

export interface PrivateEvidenceStoragePort {
  createPresignedUploadUrl(params: {
    tenantId: string;
    evidenceId: string;
    artifactName: string;
    contentType: string;
    sha256Base64: string;
    ttlSeconds?: number;
  }): Promise<{
    url: string;
    key: string;
    expiresAt: string;
    ttlSeconds: number;
    requiredHeaders: Record<string, string>;
  }>;

  createPresignedDownloadUrl(params: {
    tenantId: string;
    key: string;
    ttlSeconds?: number;
  }): Promise<{
    url: string;
    key: string;
    expiresAt: string;
    ttlSeconds: number;
    requiredHeaders: Record<string, string>;
  }>;
}

export const CreateSecurityEngagementSchema = z.object({
  engagementCode: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[A-Z0-9-]+$/),
  clientId: z.string().uuid().optional(),
  projectId: z.string().uuid().optional(),
  title: z.string().trim().min(3).max(180),
  engagementType: z.enum(ENGAGEMENT_TYPES).default("APPSEC_REVIEW"),
  classification: z
    .enum(ENGAGEMENT_CLASSIFICATIONS)
    .default("CLIENT_SECURITY_EVIDENCE"),
  status: z.enum(ENGAGEMENT_STATUSES).default("ACTIVE"),
  scopeSummary: z.string().trim().max(4000).optional(),
});

export const UpdateSecurityEngagementStatusSchema = z.object({
  engagementId: z.string().uuid(),
  status: z.enum(ENGAGEMENT_STATUSES),
});

export const CreateSecurityFindingSchema = z.object({
  engagementId: z.string().uuid(),
  findingCode: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[A-Z0-9-]+$/),
  title: z.string().trim().min(3).max(200),
  severity: z.enum(FINDING_SEVERITIES),
  affectedAsset: z.string().trim().max(240).optional(),
  cvssScore: z.string().trim().max(16).optional(),
  remediationGuidance: z.string().trim().max(4000).optional(),
  evidenceObjectId: z.string().uuid().optional(),
});

export const UpdateSecurityFindingStatusSchema = z.object({
  findingId: z.string().uuid(),
  status: z.enum(FINDING_STATUSES),
});

export const PrepareEvidenceUploadSchema = z.object({
  artifactName: z
    .string()
    .trim()
    .min(1)
    .max(180)
    .regex(/^[a-zA-Z0-9._-]+$/, "Invalid artifact filename."),
  contentType: z.string().trim().min(3).max(120),
  sizeBytes: z.number().int().min(1).max(100 * 1024 * 1024),
  sha256Hex: z.string().regex(/^[a-fA-F0-9]{64}$/),
  classification: z
    .enum(ENGAGEMENT_CLASSIFICATIONS)
    .default("CLIENT_SECURITY_EVIDENCE"),
});

function isPgUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

function tenantRole(actor: ActorPrincipal): "authenticated" | "worker" {
  return actor.actorType === "user" ? "authenticated" : "worker";
}

export async function listSecurityEngagements(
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
      await authorizeAction(tx, actor, "security:read", {
        enforceMfaPolicy: false,
      });

      return tx
        .select({
          id: securityEngagements.id,
          engagementCode: securityEngagements.engagementCode,
          clientId: securityEngagements.clientId,
          clientName: clients.name,
          projectId: securityEngagements.projectId,
          projectKey: projects.projectKey,
          title: securityEngagements.title,
          engagementType: securityEngagements.engagementType,
          classification: securityEngagements.classification,
          status: securityEngagements.status,
          scopeSummary: securityEngagements.scopeSummary,
          createdAt: securityEngagements.createdAt,
        })
        .from(securityEngagements)
        .leftJoin(clients, eq(securityEngagements.clientId, clients.id))
        .leftJoin(projects, eq(securityEngagements.projectId, projects.id))
        .where(eq(securityEngagements.tenantId, actor.tenantId))
        .orderBy(desc(securityEngagements.createdAt));
    }
  );
}

export async function createSecurityEngagement(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof CreateSecurityEngagementSchema>
) {
  const parsed = CreateSecurityEngagementSchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "security:write", {
        enforceMfaPolicy: false,
      });

      if (parsed.clientId) {
        const [client] = await tx
          .select({ id: clients.id })
          .from(clients)
          .where(
            and(
              eq(clients.id, parsed.clientId),
              eq(clients.tenantId, actor.tenantId)
            )
          )
          .limit(1);
        if (!client) {
          throw new NotFoundError("Referenced client not found in this tenant.");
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

      try {
        const [created] = await tx
          .insert(securityEngagements)
          .values({
            tenantId: actor.tenantId,
            engagementCode: parsed.engagementCode,
            clientId: parsed.clientId ?? null,
            projectId: parsed.projectId ?? null,
            title: parsed.title,
            engagementType: parsed.engagementType,
            classification: parsed.classification,
            status: parsed.status,
            leadUserId: actor.userId ?? null,
            scopeSummary: parsed.scopeSummary ?? null,
            startedAt: parsed.status === "ACTIVE" ? new Date() : null,
          })
          .returning();

        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorType: actor.actorType === "user" ? "user" : "system",
          actorId: actor.userId ?? "system",
          eventType: "security.engagement_created",
          targetType: "security_engagement",
          targetId: created!.id,
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
          metadata: {
            engagementCode: created!.engagementCode,
            engagementType: created!.engagementType,
            classification: created!.classification,
          },
        });

        return created!;
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw new ConflictError(
            `Engagement code "${parsed.engagementCode}" already exists.`
          );
        }
        throw err;
      }
    }
  );
}

export async function updateSecurityEngagementStatus(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof UpdateSecurityEngagementStatusSchema>
) {
  const parsed = UpdateSecurityEngagementStatusSchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "security:write", {
        enforceMfaPolicy: false,
      });

      const [updated] = await tx
        .update(securityEngagements)
        .set({
          status: parsed.status,
          closedAt: parsed.status === "CLOSED" ? new Date() : null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(securityEngagements.tenantId, actor.tenantId),
            eq(securityEngagements.id, parsed.engagementId)
          )
        )
        .returning();

      if (!updated) {
        throw new NotFoundError("Security engagement not found.");
      }

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "system",
        actorId: actor.userId ?? "system",
        eventType: "security.engagement_status_updated",
        targetType: "security_engagement",
        targetId: updated.id,
        metadata: { status: updated.status },
      });

      return updated;
    }
  );
}

export async function listSecurityFindings(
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
      await authorizeAction(tx, actor, "security:read", {
        enforceMfaPolicy: false,
      });

      return tx
        .select({
          id: securityFindings.id,
          engagementId: securityFindings.engagementId,
          engagementCode: securityEngagements.engagementCode,
          findingCode: securityFindings.findingCode,
          title: securityFindings.title,
          severity: securityFindings.severity,
          status: securityFindings.status,
          affectedAsset: securityFindings.affectedAsset,
          cvssScore: securityFindings.cvssScore,
          remediationGuidance: securityFindings.remediationGuidance,
          evidenceObjectId: securityFindings.evidenceObjectId,
          createdAt: securityFindings.createdAt,
        })
        .from(securityFindings)
        .innerJoin(
          securityEngagements,
          eq(securityFindings.engagementId, securityEngagements.id)
        )
        .where(eq(securityFindings.tenantId, actor.tenantId))
        .orderBy(desc(securityFindings.createdAt));
    }
  );
}

export async function createSecurityFinding(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof CreateSecurityFindingSchema>
) {
  const parsed = CreateSecurityFindingSchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "security:write", {
        enforceMfaPolicy: false,
      });

      const [engagement] = await tx
        .select({ id: securityEngagements.id })
        .from(securityEngagements)
        .where(
          and(
            eq(securityEngagements.id, parsed.engagementId),
            eq(securityEngagements.tenantId, actor.tenantId)
          )
        )
        .limit(1);

      if (!engagement) {
        throw new NotFoundError("Security engagement not found in this tenant.");
      }

      if (parsed.evidenceObjectId) {
        const [ev] = await tx
          .select({ id: evidenceObjects.id })
          .from(evidenceObjects)
          .where(
            and(
              eq(evidenceObjects.id, parsed.evidenceObjectId),
              eq(evidenceObjects.tenantId, actor.tenantId)
            )
          )
          .limit(1);
        if (!ev) {
          throw new NotFoundError("Evidence object not found in this tenant.");
        }
      }

      try {
        const [created] = await tx
          .insert(securityFindings)
          .values({
            tenantId: actor.tenantId,
            engagementId: parsed.engagementId,
            findingCode: parsed.findingCode,
            title: parsed.title,
            severity: parsed.severity,
            status: "OPEN",
            affectedAsset: parsed.affectedAsset ?? null,
            cvssScore: parsed.cvssScore ?? null,
            remediationGuidance: parsed.remediationGuidance ?? null,
            evidenceObjectId: parsed.evidenceObjectId ?? null,
            reportedByUserId: actor.userId!,
          })
          .returning();

        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorType: actor.actorType === "user" ? "user" : "system",
          actorId: actor.userId ?? "system",
          eventType: "security.finding_created",
          targetType: "security_finding",
          targetId: created!.id,
          severity:
            parsed.severity === "CRITICAL"
              ? "CRITICAL"
              : parsed.severity === "HIGH"
                ? "WARN"
                : "INFO",
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
          metadata: {
            findingCode: created!.findingCode,
            severity: created!.severity,
          },
        });

        return created!;
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw new ConflictError(
            `Finding code "${parsed.findingCode}" already exists.`
          );
        }
        throw err;
      }
    }
  );
}

export async function updateSecurityFindingStatus(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof UpdateSecurityFindingStatusSchema>
) {
  const parsed = UpdateSecurityFindingStatusSchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "security:write", {
        enforceMfaPolicy: false,
      });

      const [updated] = await tx
        .update(securityFindings)
        .set({ status: parsed.status, updatedAt: new Date() })
        .where(
          and(
            eq(securityFindings.tenantId, actor.tenantId),
            eq(securityFindings.id, parsed.findingId)
          )
        )
        .returning();

      if (!updated) {
        throw new NotFoundError("Security finding not found.");
      }

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "system",
        actorId: actor.userId ?? "system",
        eventType: "security.finding_status_updated",
        targetType: "security_finding",
        targetId: updated.id,
        metadata: { status: updated.status },
      });

      return updated;
    }
  );
}

export async function listEvidenceObjects(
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
      await authorizeAction(tx, actor, "security:evidence_read", {
        enforceMfaPolicy: false,
      });

      return tx
        .select()
        .from(evidenceObjects)
        .where(eq(evidenceObjects.tenantId, actor.tenantId))
        .orderBy(desc(evidenceObjects.createdAt));
    }
  );
}

export async function prepareEvidenceUpload(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  storage: PrivateEvidenceStoragePort,
  input: z.input<typeof PrepareEvidenceUploadSchema>
) {
  const parsed = PrepareEvidenceUploadSchema.parse(input);
  const evidenceId = randomUUID();
  const sha256Base64 = Buffer.from(parsed.sha256Hex, "hex").toString(
    "base64"
  );

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "security:evidence_write", {
        enforceMfaPolicy: false,
      });

      const presigned = await storage.createPresignedUploadUrl({
        tenantId: actor.tenantId,
        evidenceId,
        artifactName: parsed.artifactName,
        contentType: parsed.contentType,
        sha256Base64,
      });

      const [evidence] = await tx
        .insert(evidenceObjects)
        .values({
          id: evidenceId,
          tenantId: actor.tenantId,
          storageKey: presigned.key,
          sha256Checksum: parsed.sha256Hex.toLowerCase(),
          mimeType: parsed.contentType,
          sizeBytes: parsed.sizeBytes,
          classification: parsed.classification,
          uploadedByUserId: actor.userId!,
        })
        .returning();

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "system",
        actorId: actor.userId ?? "system",
        eventType: "evidence.upload_initiated",
        targetType: "evidence_object",
        targetId: evidence!.id,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          storageKey: evidence!.storageKey,
          classification: evidence!.classification,
          sizeBytes: evidence!.sizeBytes,
        },
      });

      return {
        evidence: evidence!,
        uploadUrl: presigned.url,
        requiredHeaders: presigned.requiredHeaders,
        expiresAt: presigned.expiresAt,
      };
    }
  );
}

export async function issueEvidenceDownloadUrl(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  storage: PrivateEvidenceStoragePort,
  evidenceId: string
) {
  const parsedId = z.string().uuid().parse(evidenceId);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "security:evidence_read", {
        enforceMfaPolicy: false,
      });

      const [evidence] = await tx
        .select()
        .from(evidenceObjects)
        .where(
          and(
            eq(evidenceObjects.tenantId, actor.tenantId),
            eq(evidenceObjects.id, parsedId)
          )
        )
        .limit(1);

      if (!evidence) {
        throw new NotFoundError("Evidence object not found.");
      }

      const presigned = await storage.createPresignedDownloadUrl({
        tenantId: actor.tenantId,
        key: evidence.storageKey,
      });

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "system",
        actorId: actor.userId ?? "system",
        eventType: "evidence.download_url_issued",
        targetType: "evidence_object",
        targetId: evidence.id,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          storageKey: evidence.storageKey,
          expiresAt: presigned.expiresAt,
        },
      });

      return {
        evidenceId: evidence.id,
        url: presigned.url,
        expiresAt: presigned.expiresAt,
      };
    }
  );
}
