import { createHash, randomUUID } from "node:crypto";
import { websiteEnquiries, tenants, withTenantContext, type ShadowrootDb } from "@shadowroot/db";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { ConflictError, NotFoundError } from "../../errors.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";
import { recordAuditEvent } from "../audit-logging/index.js";

export const ENQUIRY_STATUSES = [
  "NEW",
  "REVIEWING",
  "CONTACTED",
  "CLOSED",
  "SPAM",
] as const;

export const WEBSITE_SUBMISSION_TYPES = [
  "GENERAL_INQUIRY",
  "SECURITY_ASSESSMENT",
  "INCIDENT_RESPONSE",
  "PARTNERSHIP",
] as const;

export const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const WebsiteUtmSchema = z
  .object({
    source: z.string().trim().max(200).optional(),
    medium: z.string().trim().max(200).optional(),
    campaign: z.string().trim().max(200).optional(),
  })
  .strict();

export const WebsiteSubmissionSchema = z
  .object({
    idempotencyKey: z
      .string()
      .regex(UUID_V4_RE, "idempotencyKey must be a valid UUID v4"),
    submissionType: z.enum(WEBSITE_SUBMISSION_TYPES),
    fullName: z.string().trim().min(2).max(120),
    email: z.email().max(254),
    company: z.string().trim().max(160).optional(),
    phone: z.string().trim().max(40).optional(),
    subject: z.string().trim().min(3).max(200),
    message: z.string().trim().min(10).max(5000),
    sourcePath: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine(
        (v) => v.startsWith("/") && !v.startsWith("//"),
        "sourcePath must be a relative path"
      ),
    utm: WebsiteUtmSchema.optional(),
    submittedAt: z
      .iso
      .datetime()
      .refine((value) => {
        const submittedMs = Date.parse(value);
        const nowMs = Date.now();
        return (
          Number.isFinite(submittedMs) &&
          nowMs - submittedMs <= 86_400_000 &&
          submittedMs - nowMs <= 300_000
        );
      }, "submittedAt must be within 24 hours of submission"),
  })
  .strict();

export type WebsiteSubmissionPayload = z.infer<typeof WebsiteSubmissionSchema>;

function toStoredBrief(
  parsed: WebsiteSubmissionPayload
): Record<string, string | boolean> {
  const brief: Record<string, string | boolean> = {
    idempotencyKey: parsed.idempotencyKey.toLowerCase(),
    submissionType: parsed.submissionType,
    fullName: parsed.fullName,
    email: parsed.email,
    subject: parsed.subject,
    message: parsed.message,
    sourcePath: parsed.sourcePath,
    submittedAt: parsed.submittedAt,
  };
  if (parsed.company) brief.company = parsed.company;
  if (parsed.phone) brief.phone = parsed.phone;
  if (parsed.utm?.source) brief.utmSource = parsed.utm.source;
  if (parsed.utm?.medium) brief.utmMedium = parsed.utm.medium;
  if (parsed.utm?.campaign) brief.utmCampaign = parsed.utm.campaign;
  return brief;
}

function resolveEnquiryKind(
  parsed: WebsiteSubmissionPayload
): "PROJECT" | "ACADEMY" {
  if (
    parsed.submissionType === "GENERAL_INQUIRY" &&
    /\bacademy\b/i.test(
      `${parsed.sourcePath} ${parsed.subject} ${parsed.message}`
    )
  ) {
    return "ACADEMY";
  }
  return "PROJECT";
}

function canonicalPayloadHash(parsed: WebsiteSubmissionPayload): string {
  const canonical = {
    idempotencyKey: parsed.idempotencyKey.toLowerCase(),
    submissionType: parsed.submissionType,
    fullName: parsed.fullName,
    email: parsed.email,
    company: parsed.company ?? "",
    phone: parsed.phone ?? "",
    subject: parsed.subject,
    message: parsed.message,
    sourcePath: parsed.sourcePath,
    utm: parsed.utm
      ? {
          source: parsed.utm.source ?? "",
          medium: parsed.utm.medium ?? "",
          campaign: parsed.utm.campaign ?? "",
        }
      : { source: "", medium: "", campaign: "" },
    submittedAt: parsed.submittedAt,
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

/** Called only by the authenticated website bridge. Tenant comes from server configuration. */
export async function acceptWebsiteEnquiry(
  db: ShadowrootDb,
  tenantId: string,
  input: unknown
) {
  z.uuid().parse(tenantId);
  const parsed = WebsiteSubmissionSchema.parse(input);
  const idempotencyKey = parsed.idempotencyKey.toLowerCase();
  const payloadHash = canonicalPayloadHash({ ...parsed, idempotencyKey });

  return withTenantContext(
    db,
    { tenantId, actorRole: "worker" },
    async (tx) => {
      const [tenant] = await tx
        .select({ status: tenants.status })
        .from(tenants)
        .where(eq(tenants.id, tenantId));
      if (!tenant || tenant.status !== "ACTIVE") {
        throw new NotFoundError("Intake tenant unavailable.");
      }

      const id = randomUUID();
      const enquiryKind = resolveEnquiryKind(parsed);
      const storedBrief = toStoredBrief(parsed);
      const [created] = await tx
        .insert(websiteEnquiries)
        .values({
          id,
          tenantId,
          submissionId: idempotencyKey,
          payloadHash,
          reference: `SUB-${id.toUpperCase()}`,
          kind: enquiryKind,
          service: parsed.submissionType,
          brief: storedBrief,
          consentVersion: "website-intake-v1",
        })
        .onConflictDoNothing({
          target: [websiteEnquiries.tenantId, websiteEnquiries.submissionId],
        })
        .returning();

      const existing =
        created ??
        (
          await tx
            .select()
            .from(websiteEnquiries)
            .where(
              and(
                eq(websiteEnquiries.tenantId, tenantId),
                eq(websiteEnquiries.submissionId, idempotencyKey)
              )
            )
            .limit(1)
        )[0]!;

      if (existing.payloadHash !== payloadHash) {
        throw new ConflictError(
          "Idempotency key already used for a different submission."
        );
      }

      if (created) {
        await recordAuditEvent(tx, {
          tenantId,
          actorType: "system",
          actorId: "website-intake",
          eventType: "website_enquiry.received",
          targetType: "website_enquiry",
          targetId: created.id,
          metadata: {
            reference: created.reference,
            kind: created.kind,
            service: created.service,
            sourcePath: parsed.sourcePath,
          },
        });
      }

      return {
        received: true as const,
        submissionId: existing.submissionId,
        reference: existing.reference,
        duplicate: !created,
      };
    }
  );
}

export async function listWebsiteEnquiries(
  db: ShadowrootDb,
  actor: ActorPrincipal
) {
  return withTenantContext(
    db,
    { tenantId: actor.tenantId, userId: actor.userId, actorRole: "authenticated" },
    async (tx) => {
      await authorizeAction(tx, actor, "enquiries:read");
      return tx
        .select({
          id: websiteEnquiries.id,
          reference: websiteEnquiries.reference,
          kind: websiteEnquiries.kind,
          service: websiteEnquiries.service,
          brief: websiteEnquiries.brief,
          status: websiteEnquiries.status,
          createdAt: websiteEnquiries.createdAt,
          updatedAt: websiteEnquiries.updatedAt,
        })
        .from(websiteEnquiries)
        .where(eq(websiteEnquiries.tenantId, actor.tenantId))
        .orderBy(desc(websiteEnquiries.createdAt))
        .limit(100);
    }
  );
}

export async function updateWebsiteEnquiry(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: unknown
) {
  const parsed = z
    .object({ id: z.uuid(), status: z.enum(ENQUIRY_STATUSES) })
    .strict()
    .parse(input);
  return withTenantContext(
    db,
    { tenantId: actor.tenantId, userId: actor.userId, actorRole: "authenticated" },
    async (tx) => {
      await authorizeAction(tx, actor, "enquiries:write");
      const [updated] = await tx
        .update(websiteEnquiries)
        .set({ status: parsed.status, updatedAt: new Date() })
        .where(
          and(
            eq(websiteEnquiries.tenantId, actor.tenantId),
            eq(websiteEnquiries.id, parsed.id)
          )
        )
        .returning({ id: websiteEnquiries.id });
      if (!updated) throw new NotFoundError("Enquiry not found.");
      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: "user",
        actorId: actor.userId!,
        eventType: "website_enquiry.status_changed",
        targetType: "website_enquiry",
        targetId: parsed.id,
        metadata: { status: parsed.status },
      });
      return updated;
    }
  );
}
