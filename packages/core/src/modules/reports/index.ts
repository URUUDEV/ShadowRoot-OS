import { createHash, randomUUID } from "node:crypto";
import {
  agentEvaluations,
  agents,
  approvalRequests,
  auditLogs,
  clients,
  engineeringReleases,
  engineeringRepositories,
  evidenceObjects,
  generatedReports,
  knowledgeDocuments,
  projects,
  securityEngagements,
  securityFindings,
  tasks,
  tenants,
  withTenantContext,
  type ShadowrootDb,
} from "@shadowroot/db";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { ConflictError, NotFoundError } from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";

export const REPORT_TYPES = [
  "EXECUTIVE_POSTURE",
  "SECURITY_COMPLIANCE",
  "AI_WORKFORCE_EVALUATION",
  "ENGINEERING_DELIVERY",
] as const;

export const REPORT_CLASSIFICATIONS = [
  "INTERNAL",
  "CONFIDENTIAL",
  "CLIENT_SECURITY_EVIDENCE",
] as const;

export interface ReportArtifactStoragePort {
  putEvidenceObject(params: {
    tenantId: string;
    evidenceId: string;
    artifactName: string;
    contentType: string;
    body: Uint8Array | string;
    sha256Base64?: string;
  }): Promise<{ key: string; sizeBytes: number }>;

  createPresignedDownloadUrl(params: {
    tenantId: string;
    key: string;
    ttlSeconds?: number;
  }): Promise<{
    url: string;
    key: string;
    expiresAt: string;
    ttlSeconds: number;
  }>;
}

export const GeneratePlatformReportSchema = z.object({
  reportCode: z
    .string()
    .trim()
    .min(3)
    .max(48)
    .regex(/^[A-Z0-9-]+$/)
    .optional(),
  title: z.string().trim().min(4).max(180),
  reportType: z.enum(REPORT_TYPES),
  classification: z.enum(REPORT_CLASSIFICATIONS).default("CONFIDENTIAL"),
  uploadToPrivateStorage: z.boolean().default(true),
});

export const ExportGeneratedReportSchema = z.object({
  reportId: z.string().uuid(),
  ttlSeconds: z.number().int().min(30).max(900).default(300),
});

function isPgUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

function tenantRole(actor: ActorPrincipal): "authenticated" | "worker" {
  return actor.actorType === "user" ? "authenticated" : "worker";
}

function buildDefaultReportCode(reportType: (typeof REPORT_TYPES)[number]): string {
  const prefixMap: Record<(typeof REPORT_TYPES)[number], string> = {
    EXECUTIVE_POSTURE: "RPT-EXEC",
    SECURITY_COMPLIANCE: "RPT-SEC",
    AI_WORKFORCE_EVALUATION: "RPT-AI",
    ENGINEERING_DELIVERY: "RPT-ENG",
  };
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = randomUUID().slice(0, 6).toUpperCase();
  return `${prefixMap[reportType]}-${datePart}-${suffix}`;
}

export interface CompiledTenantMetrics {
  generatedAt: string;
  tenantSlug: string;
  tenantName: string;
  governance: {
    mfaRequiredForPrivileged: boolean;
    allowExternalAiSecurityData: boolean;
    pendingApprovals: number;
    approvedDecisions: number;
    totalAuditEvents: number;
  };
  operations: {
    activeClients: number;
    totalProjects: number;
    activeProjects: number;
    atRiskProjects: number;
    totalTasks: number;
    completedTasks: number;
    blockedTasks: number;
    verifiedKnowledgeDocs: number;
  };
  security: {
    activeEngagements: number;
    totalFindings: number;
    openCriticalFindings: number;
    openHighFindings: number;
    remediatedFindings: number;
  };
  aiWorkforce: {
    registeredAgents: number;
    runtimeEnabledAgents: number;
    evaluationsCount: number;
    averageEvaluationScore: number | null;
    passVerdicts: number;
  };
  engineering: {
    repositoriesCount: number;
    verifiedSecurityGates: number;
    blockedSecurityGates: number;
    totalReleases: number;
    productionDeployments: number;
  };
}

function renderReportMarkdown(params: {
  reportCode: string;
  title: string;
  reportType: (typeof REPORT_TYPES)[number];
  classification: (typeof REPORT_CLASSIFICATIONS)[number];
  metrics: CompiledTenantMetrics;
}): string {
  const { reportCode, title, reportType, classification, metrics } = params;
  const avgScoreText =
    metrics.aiWorkforce.averageEvaluationScore !== null
      ? `${metrics.aiWorkforce.averageEvaluationScore}/100`
      : "No evaluations recorded";

  return [
    `# ${title}`,
    ``,
    `- **Report Code:** \`${reportCode}\``,
    `- **Report Type:** \`${reportType}\``,
    `- **Classification:** \`${classification}\``,
    `- **Workspace:** ${metrics.tenantName} (\`${metrics.tenantSlug}\`)`,
    `- **Compiled At (UTC):** ${metrics.generatedAt}`,
    ``,
    `## 1. Governance & Zero-Trust Controls`,
    `- Privileged AAL2 MFA Required: **${metrics.governance.mfaRequiredForPrivileged ? "ENFORCED" : "OPTIONAL"}**`,
    `- External AI Client Security Data Policy: **${metrics.governance.allowExternalAiSecurityData ? "PERMITTED_WITH_ZDR" : "STRICTLY_PROHIBITED"}**`,
    `- Pending Human Approvals: **${metrics.governance.pendingApprovals}** (Approved: **${metrics.governance.approvedDecisions}**)`,
    `- Immutable Audit Events Recorded: **${metrics.governance.totalAuditEvents}**`,
    ``,
    `## 2. Cybersecurity Posture & Findings`,
    `- Active Security Engagements: **${metrics.security.activeEngagements}**`,
    `- Total Tracked Findings: **${metrics.security.totalFindings}**`,
    `- Open Critical Findings: **${metrics.security.openCriticalFindings}** | Open High Findings: **${metrics.security.openHighFindings}**`,
    `- Verified / Closed Findings: **${metrics.security.remediatedFindings}**`,
    ``,
    `## 3. Controlled AI Workforce Telemetry`,
    `- Registered AI Agents: **${metrics.aiWorkforce.registeredAgents}** (Controlled L1/L2 Runtime Active: **${metrics.aiWorkforce.runtimeEnabledAgents}**)`,
    `- Human Evaluations Logged: **${metrics.aiWorkforce.evaluationsCount}** (PASS Verdicts: **${metrics.aiWorkforce.passVerdicts}**, Avg Score: **${avgScoreText}**)`,
    ``,
    `## 4. Engineering Delivery & Release Gates`,
    `- Governed Repositories: **${metrics.engineering.repositoriesCount}** (Verified Gates: **${metrics.engineering.verifiedSecurityGates}**, Blocked Gates: **${metrics.engineering.blockedSecurityGates}**)`,
    `- Tracked Releases: **${metrics.engineering.totalReleases}** (Production Deployments: **${metrics.engineering.productionDeployments}**)`,
    ``,
    `## 5. Client Delivery & Knowledge Operations`,
    `- Active Enterprise Clients: **${metrics.operations.activeClients}**`,
    `- Delivery Projects: **${metrics.operations.activeProjects}** active / **${metrics.operations.totalProjects}** total (**${metrics.operations.atRiskProjects}** at-risk)`,
    `- Operational Tasks: **${metrics.operations.completedTasks}** completed / **${metrics.operations.totalTasks}** total (**${metrics.operations.blockedTasks}** blocked)`,
    `- Verified Knowledge Runbooks: **${metrics.operations.verifiedKnowledgeDocs}**`,
  ].join("\n");
}

export async function listGeneratedReports(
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
      await authorizeAction(tx, actor, "reports:read", {
        enforceMfaPolicy: false,
      });

      return tx
        .select({
          id: generatedReports.id,
          reportCode: generatedReports.reportCode,
          title: generatedReports.title,
          reportType: generatedReports.reportType,
          classification: generatedReports.classification,
          metricsSnapshot: generatedReports.metricsSnapshot,
          markdownBody: generatedReports.markdownBody,
          sha256Checksum: generatedReports.sha256Checksum,
          evidenceObjectId: generatedReports.evidenceObjectId,
          storageKey: evidenceObjects.storageKey,
          createdAt: generatedReports.createdAt,
        })
        .from(generatedReports)
        .leftJoin(
          evidenceObjects,
          eq(generatedReports.evidenceObjectId, evidenceObjects.id)
        )
        .where(eq(generatedReports.tenantId, actor.tenantId))
        .orderBy(desc(generatedReports.createdAt))
        .limit(50);
    }
  );
}

/**
 * Compiles live tenant posture across operations, security, AI workforce, and engineering
 * into an append-only immutable report snapshot, optionally persisting an encrypted JSON bundle
 * into private S3/R2 evidence storage.
 */
export async function generatePlatformReport(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof GeneratePlatformReportSchema>,
  storage?: ReportArtifactStoragePort
) {
  const parsed = GeneratePlatformReportSchema.parse(input);
  const reportCode =
    parsed.reportCode ?? buildDefaultReportCode(parsed.reportType);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "reports:generate", {
        enforceMfaPolicy: false,
      });

      const [tenant] = await tx
        .select()
        .from(tenants)
        .where(eq(tenants.id, actor.tenantId))
        .limit(1);

      if (!tenant) {
        throw new NotFoundError("Tenant workspace not found.");
      }

      const [
        clientRows,
        projectRows,
        taskRows,
        engagementRows,
        findingRows,
        agentRows,
        evalRows,
        repoRows,
        releaseRows,
        approvalRows,
        auditRows,
        knowledgeRows,
      ] = await Promise.all([
        tx
          .select({ status: clients.status })
          .from(clients)
          .where(eq(clients.tenantId, actor.tenantId)),
        tx
          .select({ status: projects.status })
          .from(projects)
          .where(eq(projects.tenantId, actor.tenantId)),
        tx
          .select({ status: tasks.status })
          .from(tasks)
          .where(eq(tasks.tenantId, actor.tenantId)),
        tx
          .select({ status: securityEngagements.status })
          .from(securityEngagements)
          .where(eq(securityEngagements.tenantId, actor.tenantId)),
        tx
          .select({
            severity: securityFindings.severity,
            status: securityFindings.status,
          })
          .from(securityFindings)
          .where(eq(securityFindings.tenantId, actor.tenantId)),
        tx
          .select({
            status: agents.status,
            isRuntimeEnabled: agents.isRuntimeEnabled,
          })
          .from(agents)
          .where(eq(agents.tenantId, actor.tenantId)),
        tx
          .select({
            score: agentEvaluations.score,
            verdict: agentEvaluations.verdict,
          })
          .from(agentEvaluations)
          .where(eq(agentEvaluations.tenantId, actor.tenantId)),
        tx
          .select({
            securityGateStatus: engineeringRepositories.securityGateStatus,
          })
          .from(engineeringRepositories)
          .where(eq(engineeringRepositories.tenantId, actor.tenantId)),
        tx
          .select({
            targetEnvironment: engineeringReleases.targetEnvironment,
            status: engineeringReleases.status,
          })
          .from(engineeringReleases)
          .where(eq(engineeringReleases.tenantId, actor.tenantId)),
        tx
          .select({ status: approvalRequests.status })
          .from(approvalRequests)
          .where(eq(approvalRequests.tenantId, actor.tenantId)),
        tx
          .select({ id: auditLogs.id })
          .from(auditLogs)
          .where(eq(auditLogs.tenantId, actor.tenantId)),
        tx
          .select({ status: knowledgeDocuments.status })
          .from(knowledgeDocuments)
          .where(eq(knowledgeDocuments.tenantId, actor.tenantId)),
      ]);

      const openFindings = findingRows.filter(
        (f) => f.status === "OPEN" || f.status === "IN_REMEDIATION"
      );
      const avgScore =
        evalRows.length > 0
          ? Math.round(
              evalRows.reduce((acc, row) => acc + row.score, 0) /
                evalRows.length
            )
          : null;

      const generatedAt = new Date().toISOString();
      const metrics: CompiledTenantMetrics = {
        generatedAt,
        tenantSlug: tenant.slug,
        tenantName: tenant.name,
        governance: {
          mfaRequiredForPrivileged: tenant.mfaRequiredForPrivileged,
          allowExternalAiSecurityData: tenant.allowExternalAiSecurityData,
          pendingApprovals: approvalRows.filter((a) => a.status === "PENDING")
            .length,
          approvedDecisions: approvalRows.filter((a) => a.status === "APPROVED")
            .length,
          totalAuditEvents: auditRows.length,
        },
        operations: {
          activeClients: clientRows.filter((c) => c.status === "ACTIVE").length,
          totalProjects: projectRows.length,
          activeProjects: projectRows.filter((p) => p.status === "ACTIVE")
            .length,
          atRiskProjects: projectRows.filter((p) => p.status === "AT_RISK")
            .length,
          totalTasks: taskRows.length,
          completedTasks: taskRows.filter((t) => t.status === "COMPLETED")
            .length,
          blockedTasks: taskRows.filter((t) => t.status === "BLOCKED").length,
          verifiedKnowledgeDocs: knowledgeRows.filter(
            (k) => k.status === "VERIFIED"
          ).length,
        },
        security: {
          activeEngagements: engagementRows.filter(
            (e) => e.status === "ACTIVE" || e.status === "REMEDIATION"
          ).length,
          totalFindings: findingRows.length,
          openCriticalFindings: openFindings.filter(
            (f) => f.severity === "CRITICAL"
          ).length,
          openHighFindings: openFindings.filter((f) => f.severity === "HIGH")
            .length,
          remediatedFindings: findingRows.filter(
            (f) => f.status === "VERIFIED" || f.status === "CLOSED"
          ).length,
        },
        aiWorkforce: {
          registeredAgents: agentRows.filter((a) => a.status === "REGISTERED")
            .length,
          runtimeEnabledAgents: agentRows.filter((a) => a.isRuntimeEnabled)
            .length,
          evaluationsCount: evalRows.length,
          averageEvaluationScore: avgScore,
          passVerdicts: evalRows.filter((e) => e.verdict === "PASS").length,
        },
        engineering: {
          repositoriesCount: repoRows.length,
          verifiedSecurityGates: repoRows.filter(
            (r) => r.securityGateStatus === "VERIFIED"
          ).length,
          blockedSecurityGates: repoRows.filter(
            (r) => r.securityGateStatus === "BLOCKED"
          ).length,
          totalReleases: releaseRows.length,
          productionDeployments: releaseRows.filter(
            (r) =>
              r.targetEnvironment === "PRODUCTION" && r.status === "DEPLOYED"
          ).length,
        },
      };

      const markdownBody = renderReportMarkdown({
        reportCode,
        title: parsed.title,
        reportType: parsed.reportType,
        classification: parsed.classification,
        metrics,
      });

      const artifactPayload = JSON.stringify(
        {
          reportCode,
          title: parsed.title,
          reportType: parsed.reportType,
          classification: parsed.classification,
          metrics,
          markdownBody,
        },
        null,
        2
      );

      const sha256Hex = createHash("sha256")
        .update(artifactPayload)
        .digest("hex");
      const sha256Base64 = createHash("sha256")
        .update(artifactPayload)
        .digest("base64");

      let evidenceObjectId: string | null = null;

      if (storage && parsed.uploadToPrivateStorage) {
        const evidenceId = randomUUID();
        const artifactName = `${reportCode.toLowerCase()}.json`;
        const uploaded = await storage.putEvidenceObject({
          tenantId: actor.tenantId,
          evidenceId,
          artifactName,
          contentType: "application/json",
          body: artifactPayload,
          sha256Base64,
        });

        const [evidence] = await tx
          .insert(evidenceObjects)
          .values({
            id: evidenceId,
            tenantId: actor.tenantId,
            storageKey: uploaded.key,
            sha256Checksum: sha256Hex,
            mimeType: "application/json",
            sizeBytes: uploaded.sizeBytes,
            classification: parsed.classification,
            uploadedByUserId: actor.userId!,
          })
          .returning();

        evidenceObjectId = evidence!.id;
      }

      try {
        const [created] = await tx
          .insert(generatedReports)
          .values({
            tenantId: actor.tenantId,
            reportCode,
            title: parsed.title,
            reportType: parsed.reportType,
            classification: parsed.classification,
            metricsSnapshot: metrics as unknown as Record<string, unknown>,
            markdownBody,
            sha256Checksum: sha256Hex,
            evidenceObjectId,
            generatedByUserId: actor.userId!,
          })
          .returning();

        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorType: actor.actorType === "user" ? "user" : "system",
          actorId: actor.userId ?? "system",
          eventType: "report.generated",
          targetType: "generated_report",
          targetId: created!.id,
          severity:
            parsed.classification === "CLIENT_SECURITY_EVIDENCE"
              ? "WARN"
              : "INFO",
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
          metadata: {
            reportCode: created!.reportCode,
            reportType: created!.reportType,
            classification: created!.classification,
            sha256Checksum: created!.sha256Checksum,
            storedInVault: Boolean(evidenceObjectId),
          },
        });

        return created!;
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw new ConflictError(
            `Report code "${reportCode}" already exists in this tenant.`
          );
        }
        throw err;
      }
    }
  );
}

/**
 * Exports an immutable generated report snapshot and, if vaulted in private S3/R2 storage,
 * issues a short-lived (<= 900s) audited presigned download URL.
 */
export async function exportGeneratedReport(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof ExportGeneratedReportSchema>,
  storage?: ReportArtifactStoragePort
) {
  const parsed = ExportGeneratedReportSchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "reports:export", {
        enforceMfaPolicy: false,
      });

      const [row] = await tx
        .select({
          report: generatedReports,
          storageKey: evidenceObjects.storageKey,
        })
        .from(generatedReports)
        .leftJoin(
          evidenceObjects,
          eq(generatedReports.evidenceObjectId, evidenceObjects.id)
        )
        .where(
          and(
            eq(generatedReports.tenantId, actor.tenantId),
            eq(generatedReports.id, parsed.reportId)
          )
        )
        .limit(1);

      if (!row) {
        throw new NotFoundError("Generated report not found.");
      }

      let presignedDownloadUrl: string | null = null;
      let expiresAt: string | null = null;

      if (row.storageKey && storage) {
        const signed = await storage.createPresignedDownloadUrl({
          tenantId: actor.tenantId,
          key: row.storageKey,
          ttlSeconds: parsed.ttlSeconds,
        });
        presignedDownloadUrl = signed.url;
        expiresAt = signed.expiresAt;
      }

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "system",
        actorId: actor.userId ?? "system",
        eventType: "report.exported",
        targetType: "generated_report",
        targetId: row.report.id,
        severity:
          row.report.classification === "CLIENT_SECURITY_EVIDENCE"
            ? "WARN"
            : "INFO",
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          reportCode: row.report.reportCode,
          classification: row.report.classification,
          presignedIssued: Boolean(presignedDownloadUrl),
          ttlSeconds: presignedDownloadUrl ? parsed.ttlSeconds : null,
        },
      });

      return {
        report: row.report,
        presignedDownloadUrl,
        expiresAt,
      };
    }
  );
}
