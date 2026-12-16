import { requireCommercialAdmin } from "../commercial/index.js";
import { createHash, randomUUID } from "node:crypto";
import {
  tenantMemberships,
  tenants,
  users,
  websiteEnquiries,
  withTenantContext,
  type ShadowrootDb,
} from "@shadowroot/db";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { ConflictError, NotFoundError } from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";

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
    submittedAt: z.iso.datetime().refine((value) => {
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

export interface EnquiryStructuredContext {
  relatedServices: string | null;
  startingPoint: string | null;
  academyProgramme: string | null;
}

/**
 * Extracts structured plain-text context lines serialized into brief.message
 * by Website releases 3.6, 3.7, 3.12, and 3.13 without altering the frozen intake schema.
 */
export function extractEnquiryStructuredContext(
  brief: Record<string, unknown>
): EnquiryStructuredContext {
  const message = typeof brief.message === "string" ? brief.message : "";
  const relatedMatch = message.match(/^Related services:\s*(.+)$/im);
  const starterMatch = message.match(/^Starting point:\s*(.+)$/im);
  const programmeMatch = message.match(
    /^(?:Programme|Course|Selected programme|Academy programme):\s*(.+)$/im
  );

  return {
    relatedServices: relatedMatch?.[1]?.trim() ?? null,
    startingPoint: starterMatch?.[1]?.trim() ?? null,
    academyProgramme: programmeMatch?.[1]?.trim() ?? null,
  };
}

function detectSyntheticVerificationEnquiry(
  parsed: WebsiteSubmissionPayload
): boolean {
  const combined = `${parsed.subject}\n${parsed.message}`;
  return /\[(?:synthetic|verification|smoke[- ]?test)\b|synthetic (?:test|verification|enquiry)|smoke[- ]test enquiry/i.test(
    combined
  );
}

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
      const isVerificationTest = detectSyntheticVerificationEnquiry(parsed);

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
          isVerificationTest,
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
            isVerificationTest: created.isVerificationTest,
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
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: "authenticated",
    },
    async (tx) => {
      await authorizeAction(tx, actor, "enquiries:read");
      const rows = await tx
        .select({
          id: websiteEnquiries.id,
          reference: websiteEnquiries.reference,
          kind: websiteEnquiries.kind,
          service: websiteEnquiries.service,
          brief: websiteEnquiries.brief,
          status: websiteEnquiries.status,
          assigneeUserId: websiteEnquiries.assigneeUserId,
          assigneeName: users.fullName,
          assigneeEmail: users.email,
          isVerificationTest: websiteEnquiries.isVerificationTest,
          nextAction: websiteEnquiries.nextAction,
          nextActionDueAt: websiteEnquiries.nextActionDueAt,
          triageNotes: websiteEnquiries.triageNotes,
          closureReason: websiteEnquiries.closureReason,
          lastContactedAt: websiteEnquiries.lastContactedAt,
          createdAt: websiteEnquiries.createdAt,
          updatedAt: websiteEnquiries.updatedAt,
        })
        .from(websiteEnquiries)
        .leftJoin(users, eq(websiteEnquiries.assigneeUserId, users.id))
        .where(eq(websiteEnquiries.tenantId, actor.tenantId))
        .orderBy(desc(websiteEnquiries.createdAt))
        .limit(100);

      return rows.map((row) => ({
        ...row,
        structuredContext: extractEnquiryStructuredContext(row.brief),
      }));
    }
  );
}

function parseOptionalDueDate(raw: string | null | undefined): Date | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw.trim() === "") return null;
  const trimmed = raw.trim();
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}T17:00:00.000Z`
    : trimmed;
  const ms = Date.parse(normalized);
  if (!Number.isFinite(ms)) {
    throw new z.ZodError([
      {
        code: "custom",
        path: ["nextActionDueAt"],
        message: "nextActionDueAt must be a valid ISO date or timestamp",
      },
    ]);
  }
  return new Date(ms);
}

export const UpdateWebsiteEnquirySchema = z
  .object({
    id: z.uuid(),
    status: z.enum(ENQUIRY_STATUSES).optional(),
    assigneeUserId: z.uuid().nullable().optional(),
    isVerificationTest: z.boolean().optional(),
    nextAction: z.string().trim().max(400).nullable().optional(),
    nextActionDueAt: z.string().trim().max(64).nullable().optional(),
    triageNotes: z.string().trim().max(4000).nullable().optional(),
    closureReason: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export async function updateWebsiteEnquiry(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: unknown
) {
  const parsed = UpdateWebsiteEnquirySchema.parse(input);
  const dueDate = parseOptionalDueDate(parsed.nextActionDueAt);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: "authenticated",
    },
    async (tx) => {
      await requireCommercialAdmin(tx, actor);

      const [existing] = await tx
        .select()
        .from(websiteEnquiries)
        .where(
          and(
            eq(websiteEnquiries.tenantId, actor.tenantId),
            eq(websiteEnquiries.id, parsed.id)
          )
        )
        .limit(1);

      if (!existing) {
        throw new NotFoundError("Enquiry not found.");
      }

      if (parsed.assigneeUserId) {
        const [member] = await tx
          .select({ id: tenantMemberships.id })
          .from(tenantMemberships)
          .where(
            and(
              eq(tenantMemberships.tenantId, actor.tenantId),
              eq(tenantMemberships.userId, parsed.assigneeUserId),
              eq(tenantMemberships.status, "ACTIVE"),
              inArray(tenantMemberships.role,["owner","admin"])
            )
          )
          .limit(1);

        if (!member) {
          throw new NotFoundError(
            "Assigned handler must be an active administrator of this tenant."
          );
        }
      }

      const nextStatus = parsed.status ?? existing.status;
      const nextAssignee =
        parsed.assigneeUserId !== undefined
          ? parsed.assigneeUserId
          : existing.assigneeUserId;
      const nextVerificationFlag =
        parsed.isVerificationTest !== undefined
          ? parsed.isVerificationTest
          : existing.isVerificationTest;
      const nextAction =
        parsed.nextAction !== undefined
          ? parsed.nextAction || null
          : existing.nextAction;
      const nextDueAt =
        dueDate !== undefined ? dueDate : existing.nextActionDueAt;
      const nextNotes =
        parsed.triageNotes !== undefined
          ? parsed.triageNotes || null
          : existing.triageNotes;
      const nextClosure =
        parsed.closureReason !== undefined
          ? parsed.closureReason || null
          : existing.closureReason;
      const nextLastContactedAt =
        nextStatus === "CONTACTED" && !existing.lastContactedAt
          ? new Date()
          : existing.lastContactedAt;

      const [updated] = await tx
        .update(websiteEnquiries)
        .set({
          status: nextStatus,
          assigneeUserId: nextAssignee,
          isVerificationTest: nextVerificationFlag,
          nextAction,
          nextActionDueAt: nextDueAt,
          triageNotes: nextNotes,
          closureReason: nextClosure,
          lastContactedAt: nextLastContactedAt,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(websiteEnquiries.tenantId, actor.tenantId),
            eq(websiteEnquiries.id, existing.id)
          )
        )
        .returning({
          id: websiteEnquiries.id,
          status: websiteEnquiries.status,
          assigneeUserId: websiteEnquiries.assigneeUserId,
          isVerificationTest: websiteEnquiries.isVerificationTest,
        });

      const eventType =
        parsed.status !== undefined &&
        parsed.assigneeUserId === undefined &&
        parsed.isVerificationTest === undefined &&
        parsed.nextAction === undefined &&
        parsed.nextActionDueAt === undefined &&
        parsed.triageNotes === undefined &&
        parsed.closureReason === undefined
          ? "website_enquiry.status_changed"
          : "website_enquiry.triage_updated";

      // Strictly PII-free audit metadata (never persists visitor names, emails, or free-text notes)
      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: "user",
        actorId: actor.userId!,
        eventType,
        targetType: "website_enquiry",
        targetId: existing.id,
        metadata: {
          reference: existing.reference,
          status: nextStatus,
          assignedHandlerId: nextAssignee,
          isVerificationTest: nextVerificationFlag,
          hasNextAction: Boolean(nextAction),
          hasNextActionDueAt: Boolean(nextDueAt),
          hasTriageNotes: Boolean(nextNotes),
          hasClosureReason: Boolean(nextClosure),
        },
      });

      return updated!;
    }
  );
}
