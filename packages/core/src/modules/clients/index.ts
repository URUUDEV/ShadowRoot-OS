import {requireCommercialAdmin} from "../commercial/index.js";
import {
  billingAccounts,
  clients,
  departments,
  projects,
  websiteEnquiries,
  withTenantContext,
  type ShadowrootDb,
  type ShadowrootTx,
} from "@shadowroot/db";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { ConflictError, ForbiddenError, NotFoundError } from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";

export const CLIENT_TIERS = [
  "ENTERPRISE",
  "GROWTH",
  "STANDARD",
  "ACADEMY",
] as const;

export const CLIENT_STATUSES = [
  "PROSPECT",
  "ACTIVE",
  "PAUSED",
  "ARCHIVED",
] as const;

export const PROJECT_SERVICE_LINES = [
  "ENGINEERING",
  "CYBERSECURITY",
  "AI_AUTOMATION",
  "CLOUD_INFRASTRUCTURE",
  "ACADEMY",
  "ADVISORY",
] as const;

export const PROJECT_STATUSES = [
  "SCOPING",
  "ACTIVE",
  "AT_RISK",
  "ON_HOLD",
  "COMPLETED",
  "ARCHIVED",
] as const;

export const PROJECT_PRIORITIES = [
  "LOW",
  "MEDIUM",
  "HIGH",
  "CRITICAL",
] as const;

export const CreateClientSchema = z.object({
  clientCode: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[A-Z0-9-]+$/),
  name: z.string().trim().min(2).max(160),
  industry: z.string().trim().max(120).optional(),
  tier: z.enum(CLIENT_TIERS).default("ENTERPRISE"),
  status: z.enum(CLIENT_STATUSES).default("ACTIVE"),
  primaryContactName: z.string().trim().max(120).optional(),
  primaryContactEmail: z.email().max(254).optional(),
  notes: z.string().trim().max(2000).optional(),
});

export const UpdateClientStatusSchema = z.object({
  clientId: z.string().uuid(),
  status: z.enum(CLIENT_STATUSES),
});

export const CreateProjectSchema = z.object({
  projectKey: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[A-Z0-9-]+$/),
  clientId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  name: z.string().trim().min(3).max(160),
  description: z.string().trim().max(4000).optional(),
  serviceLine: z.enum(PROJECT_SERVICE_LINES).default("ENGINEERING"),
  status: z.enum(PROJECT_STATUSES).default("SCOPING"),
  priority: z.enum(PROJECT_PRIORITIES).default("MEDIUM"),
});

export const UpdateProjectStatusSchema = z.object({
  projectId: z.string().uuid(),
  status: z.enum(PROJECT_STATUSES),
});

function isPgUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

function tenantRole(actor: ActorPrincipal): "authenticated" | "worker" {
  return actor.actorType === "user" ? "authenticated" : "worker";
}

function mapServiceLineFromEnquiry(
  service: string,
  kind: "PROJECT" | "ACADEMY"
): (typeof PROJECT_SERVICE_LINES)[number] {
  if (kind === "ACADEMY") return "ACADEMY";
  const upper = service.toUpperCase();
  if (upper.includes("INCIDENT") || upper.includes("SECURITY")) {
    return "CYBERSECURITY";
  }
  if (upper.includes("AI") || upper.includes("AUTOMATION")) {
    return "AI_AUTOMATION";
  }
  if (upper.includes("CLOUD") || upper.includes("INFRA")) {
    return "CLOUD_INFRASTRUCTURE";
  }
  if (upper.includes("PARTNER")) {
    return "ADVISORY";
  }
  return "ENGINEERING";
}

export async function listClients(db: ShadowrootDb, actor: ActorPrincipal) {
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "clients:read", {
        enforceMfaPolicy: false,
      });

      return tx
        .select()
        .from(clients)
        .where(eq(clients.tenantId, actor.tenantId))
        .orderBy(desc(clients.createdAt));
    }
  );
}

export async function createClient(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof CreateClientSchema>
) {
  const parsed = CreateClientSchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "clients:write", {
        enforceMfaPolicy: false,
      });

      try {
        const [created] = await tx
          .insert(clients)
          .values({
            tenantId: actor.tenantId,
            clientCode: parsed.clientCode,
            name: parsed.name,
            industry: parsed.industry ?? null,
            tier: parsed.tier,
            status: parsed.status,
            primaryContactName: parsed.primaryContactName ?? null,
            primaryContactEmail: parsed.primaryContactEmail ?? null,
            accountOwnerUserId: actor.userId ?? null,
            notes: parsed.notes ?? null,
          })
          .returning();

        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorType: actor.actorType === "user" ? "user" : "system",
          actorId: actor.userId ?? "system",
          eventType: "client.created",
          targetType: "client",
          targetId: created!.id,
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
          metadata: {
            clientCode: created!.clientCode,
            tier: created!.tier,
            status: created!.status,
          },
        });

        return created!;
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw new ConflictError(
            `Client code "${parsed.clientCode}" already exists in this tenant.`
          );
        }
        throw err;
      }
    }
  );
}

export async function updateClientStatus(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof UpdateClientStatusSchema>
) {
  const parsed = UpdateClientStatusSchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "clients:write", {
        enforceMfaPolicy: false,
      });

      const [updated] = await tx
        .update(clients)
        .set({ status: parsed.status, updatedAt: new Date() })
        .where(
          and(
            eq(clients.tenantId, actor.tenantId),
            eq(clients.id, parsed.clientId)
          )
        )
        .returning();

      if (!updated) {
        throw new NotFoundError("Client not found.");
      }

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "system",
        actorId: actor.userId ?? "system",
        eventType: "client.status_updated",
        targetType: "client",
        targetId: updated.id,
        metadata: { status: updated.status },
      });

      return updated;
    }
  );
}

export async function listProjects(db: ShadowrootDb, actor: ActorPrincipal) {
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "projects:read", {
        enforceMfaPolicy: false,
      });

      return tx
        .select({
          id: projects.id,
          projectKey: projects.projectKey,
          clientId: projects.clientId,
          clientName: clients.name,
          clientCode: clients.clientCode,
          departmentId: projects.departmentId,
          departmentCode: departments.code,
          sourceEnquiryId: projects.sourceEnquiryId,
          name: projects.name,
          description: projects.description,
          serviceLine: projects.serviceLine,
          status: projects.status,
          priority: projects.priority,
          createdAt: projects.createdAt,
          updatedAt: projects.updatedAt,
        })
        .from(projects)
        .leftJoin(clients, eq(projects.clientId, clients.id))
        .leftJoin(departments, eq(projects.departmentId, departments.id))
        .where(eq(projects.tenantId, actor.tenantId))
        .orderBy(desc(projects.createdAt));
    }
  );
}

async function assertProjectRelations(
  tx: ShadowrootTx,
  tenantId: string,
  clientId?: string,
  departmentId?: string
): Promise<void> {
  if (clientId) {
    const [client] = await tx
      .select({ id: clients.id })
      .from(clients)
      .where(and(eq(clients.id, clientId), eq(clients.tenantId, tenantId)))
      .limit(1);
    if (!client) {
      throw new NotFoundError("Referenced client does not exist in this tenant.");
    }
  }
  if (departmentId) {
    const [dept] = await tx
      .select({ id: departments.id })
      .from(departments)
      .where(
        and(eq(departments.id, departmentId), eq(departments.tenantId, tenantId))
      )
      .limit(1);
    if (!dept) {
      throw new NotFoundError(
        "Referenced department does not exist in this tenant."
      );
    }
  }
}

export async function createProject(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof CreateProjectSchema>
) {
  const parsed = CreateProjectSchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "projects:write", {
        departmentId: parsed.departmentId,
        enforceMfaPolicy: false,
      });

      await assertProjectRelations(
        tx,
        actor.tenantId,
        parsed.clientId,
        parsed.departmentId
      );

      try {
        const [created] = await tx
          .insert(projects)
          .values({
            tenantId: actor.tenantId,
            projectKey: parsed.projectKey,
            clientId: parsed.clientId ?? null,
            departmentId: parsed.departmentId ?? null,
            name: parsed.name,
            description: parsed.description ?? null,
            serviceLine: parsed.serviceLine,
            status: parsed.status,
            priority: parsed.priority,
            leadUserId: actor.userId ?? null,
          })
          .returning();

        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorType: actor.actorType === "user" ? "user" : "system",
          actorId: actor.userId ?? "system",
          eventType: "project.created",
          targetType: "project",
          targetId: created!.id,
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
          metadata: {
            projectKey: created!.projectKey,
            serviceLine: created!.serviceLine,
            priority: created!.priority,
          },
        });

        return created!;
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw new ConflictError(
            `Project key "${parsed.projectKey}" already exists in this tenant.`
          );
        }
        throw err;
      }
    }
  );
}

export async function updateProjectStatus(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof UpdateProjectStatusSchema>
) {
  const parsed = UpdateProjectStatusSchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "projects:write", {
        enforceMfaPolicy: false,
      });

      if(parsed.status==="ACTIVE"||parsed.status==="COMPLETED"){const [project]=await tx.select({controlled:projects.billingControlled}).from(projects).where(and(eq(projects.tenantId,actor.tenantId),eq(projects.id,parsed.projectId)));if(project?.controlled)await requireCommercialAdmin(tx,actor,true);const linked=await tx.select({status:billingAccounts.status}).from(billingAccounts).where(and(eq(billingAccounts.tenantId,actor.tenantId),eq(billingAccounts.projectId,parsed.projectId)));if(linked.some(a=>a.status!=="CANCELLED"&&a.status!==parsed.status))throw new ConflictError("Use the billing workflow to verify the deposit/agreement or reconcile final payments before changing this project state.");}
      const [updated] = await tx
        .update(projects)
        .set({ status: parsed.status, updatedAt: new Date() })
        .where(
          and(
            eq(projects.tenantId, actor.tenantId),
            eq(projects.id, parsed.projectId)
          )
        )
        .returning();

      if (!updated) {
        throw new NotFoundError("Project not found.");
      }

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "system",
        actorId: actor.userId ?? "system",
        eventType: "project.status_updated",
        targetType: "project",
        targetId: updated.id,
        metadata: { status: updated.status },
      });

      return updated;
    }
  );
}

/**
 * Converts a website intake enquiry into a linked tenant Client + Project
 * atomically inside one RLS transaction.
 */
export async function convertWebsiteEnquiryToClientProject(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  enquiryId: string
) {
  const parsedEnquiryId = z.string().uuid().parse(enquiryId);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "enquiries:write", {
        enforceMfaPolicy: false,
      });
      await authorizeAction(tx, actor, "clients:write", {
        enforceMfaPolicy: false,
      });
      await authorizeAction(tx, actor, "projects:write", {
        enforceMfaPolicy: false,
      });

      const [enquiry] = await tx
        .select()
        .from(websiteEnquiries)
        .where(
          and(
            eq(websiteEnquiries.tenantId, actor.tenantId),
            eq(websiteEnquiries.id, parsedEnquiryId)
          )
        )
        .limit(1);

      if (!enquiry) {
        throw new NotFoundError("Website enquiry not found.");
      }

      if (enquiry.isVerificationTest) {
        throw new ForbiddenError(
          `Enquiry ${enquiry.reference} is flagged as a verification/test record and cannot be converted into a live client or project.`
        );
      }

      const [existingProject] = await tx
        .select()
        .from(projects)
        .where(
          and(
            eq(projects.tenantId, actor.tenantId),
            eq(projects.sourceEnquiryId, enquiry.id)
          )
        )
        .limit(1);

      if (existingProject) {
        throw new ConflictError(
          `Enquiry ${enquiry.reference} has already been converted to project ${existingProject.projectKey}.`
        );
      }

      const refToken = enquiry.reference
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, "")
        .slice(0, 28);
      const clientCode = `CL-${refToken}`;
      const projectKey = `PRJ-${refToken}`;

      const fullName =
        typeof enquiry.brief.fullName === "string"
          ? enquiry.brief.fullName
          : "Website Contact";
      const email =
        typeof enquiry.brief.email === "string" ? enquiry.brief.email : undefined;
      const company =
        typeof enquiry.brief.company === "string" &&
        enquiry.brief.company.trim().length > 1
          ? enquiry.brief.company.trim()
          : fullName;
      const subject =
        typeof enquiry.brief.subject === "string"
          ? enquiry.brief.subject
          : `${enquiry.service} Engagement`;
      const message =
        typeof enquiry.brief.message === "string" ? enquiry.brief.message : "";

      const [existingClient] = await tx
        .select()
        .from(clients)
        .where(
          and(
            eq(clients.tenantId, actor.tenantId),
            eq(clients.sourceEnquiryId, enquiry.id)
          )
        )
        .limit(1);

      const client =
        existingClient ??
        (
          await tx
            .insert(clients)
            .values({
              tenantId: actor.tenantId,
              clientCode,
              name: company,
              tier: enquiry.kind === "ACADEMY" ? "ACADEMY" : "ENTERPRISE",
              status: "PROSPECT",
              primaryContactName: fullName,
              primaryContactEmail: email ?? null,
              accountOwnerUserId: actor.userId ?? null,
              sourceEnquiryId: enquiry.id,
              notes: `Converted from website intake ${enquiry.reference}.`,
            })
            .returning()
        )[0]!;

      const serviceLine = mapServiceLineFromEnquiry(
        enquiry.service,
        enquiry.kind
      );
      const priority =
        enquiry.service === "INCIDENT_RESPONSE"
          ? "CRITICAL"
          : enquiry.service === "SECURITY_ASSESSMENT"
            ? "HIGH"
            : "MEDIUM";

      const [project] = await tx
        .insert(projects)
        .values({
          tenantId: actor.tenantId,
          projectKey,
          clientId: client.id,
          sourceEnquiryId: enquiry.id,
          name: subject.slice(0, 160),
          description: message.slice(0, 4000),
          serviceLine,
          status: "SCOPING",
          priority,
          leadUserId: actor.userId ?? null,
        })
        .returning();

      if (enquiry.status === "NEW") {
        await tx
          .update(websiteEnquiries)
          .set({ status: "REVIEWING", updatedAt: new Date() })
          .where(
            and(
              eq(websiteEnquiries.tenantId, actor.tenantId),
              eq(websiteEnquiries.id, enquiry.id)
            )
          );
      }

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "system",
        actorId: actor.userId ?? "system",
        eventType: "enquiry.converted_to_project",
        targetType: "project",
        targetId: project!.id,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          enquiryId: enquiry.id,
          reference: enquiry.reference,
          clientId: client.id,
          serviceLine,
        },
      });

      return { client, project: project! };
    }
  );
}
