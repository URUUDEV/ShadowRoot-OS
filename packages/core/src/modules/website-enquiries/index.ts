import { createHash, randomUUID } from "node:crypto";
import { websiteEnquiries, tenants, withTenantContext, type ShadowrootDb } from "@shadowroot/db";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { ConflictError, NotFoundError } from "../../errors.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";
import { recordAuditEvent } from "../audit-logging/index.js";

export const ENQUIRY_STATUSES = ["NEW", "REVIEWING", "CONTACTED", "CLOSED", "SPAM"] as const;
export const WebsiteBriefSchema = z.object({
  service: z.enum(["software-engineering", "cybersecurity", "ai-automation", "cloud-infrastructure", "consulting-creative", "academy", "not-sure"]),
  objective: z.string().trim().min(1).max(1800),
  business: z.string().trim().max(160).default(""),
  industry: z.string().trim().max(100).default(""),
  existing: z.string().trim().max(1200).default(""),
  requirements: z.string().trim().max(1500).default(""),
  timeline: z.enum(["Let’s discuss a realistic timeline", "As soon as practical", "Within 1–3 months", "Within 3–6 months", "Exploring for a future project", "Academy programme dates when confirmed"]),
  budget: z.string().trim().max(200).default(""),
  name: z.string().trim().min(1).max(100),
  email: z.email().max(200),
  phone: z.string().trim().max(40).default(""),
  channel: z.enum(["email", "whatsapp"]),
  consent: z.literal(true),
}).strict();
export const WebsiteSubmissionSchema = z.object({
  submissionId: z.uuid(),
  brief: WebsiteBriefSchema,
}).strict();

/** Called only by the authenticated website bridge. Tenant comes from server configuration. */
export async function acceptWebsiteEnquiry(db: ShadowrootDb, tenantId: string, input: unknown) {
  z.uuid().parse(tenantId);
  const parsed = WebsiteSubmissionSchema.parse(input);
  const payloadHash = createHash("sha256").update(JSON.stringify(parsed.brief)).digest("hex");
  return withTenantContext(db, { tenantId, actorRole: "worker" }, async (tx) => {
    const [tenant] = await tx.select({ status: tenants.status }).from(tenants).where(eq(tenants.id, tenantId));
    if (!tenant || tenant.status !== "ACTIVE") throw new NotFoundError("Intake tenant unavailable.");
    const id = randomUUID();
    const [created] = await tx.insert(websiteEnquiries).values({
      id, tenantId, submissionId: parsed.submissionId, payloadHash,
      reference: `SR-${id.toUpperCase()}`, kind: parsed.brief.service === "academy" ? "ACADEMY" : "PROJECT",
      service: parsed.brief.service, brief: parsed.brief, consentVersion: "website-enquiry-v1",
    }).onConflictDoNothing({ target: [websiteEnquiries.tenantId, websiteEnquiries.submissionId] }).returning();
    const existing = created ?? (await tx.select().from(websiteEnquiries).where(and(
      eq(websiteEnquiries.tenantId, tenantId), eq(websiteEnquiries.submissionId, parsed.submissionId)
    )).limit(1))[0]!;
    if (existing.payloadHash !== payloadHash) throw new ConflictError("Submission ID already used for a different brief.");
    if (created) await recordAuditEvent(tx, {
      tenantId, actorType: "system", actorId: "website-intake", eventType: "website_enquiry.received",
      targetType: "website_enquiry", targetId: created.id,
      metadata: { reference: created.reference, kind: created.kind, service: created.service },
    });
    return { reference: existing.reference, receivedAt: existing.createdAt.toISOString(), duplicate: !created };
  });
}

export async function listWebsiteEnquiries(db: ShadowrootDb, actor: ActorPrincipal) {
  return withTenantContext(db, { tenantId: actor.tenantId, userId: actor.userId, actorRole: "authenticated" }, async (tx) => {
    await authorizeAction(tx, actor, "enquiries:read");
    return tx.select({ id: websiteEnquiries.id, reference: websiteEnquiries.reference, kind: websiteEnquiries.kind,
      service: websiteEnquiries.service, brief: websiteEnquiries.brief, status: websiteEnquiries.status,
      createdAt: websiteEnquiries.createdAt, updatedAt: websiteEnquiries.updatedAt,
    }).from(websiteEnquiries).where(eq(websiteEnquiries.tenantId, actor.tenantId)).orderBy(desc(websiteEnquiries.createdAt)).limit(100);
  });
}

export async function updateWebsiteEnquiry(db: ShadowrootDb, actor: ActorPrincipal, input: unknown) {
  const parsed = z.object({ id: z.uuid(), status: z.enum(ENQUIRY_STATUSES) }).strict().parse(input);
  return withTenantContext(db, { tenantId: actor.tenantId, userId: actor.userId, actorRole: "authenticated" }, async (tx) => {
    await authorizeAction(tx, actor, "enquiries:write");
    const [updated] = await tx.update(websiteEnquiries).set({ status: parsed.status, updatedAt: new Date() })
      .where(and(eq(websiteEnquiries.tenantId, actor.tenantId), eq(websiteEnquiries.id, parsed.id))).returning({ id: websiteEnquiries.id });
    if (!updated) throw new NotFoundError("Enquiry not found.");
    await recordAuditEvent(tx, { tenantId: actor.tenantId, actorType: "user", actorId: actor.userId!,
      eventType: "website_enquiry.status_changed", targetType: "website_enquiry", targetId: parsed.id,
      metadata: { status: parsed.status } });
    return updated;
  });
}
