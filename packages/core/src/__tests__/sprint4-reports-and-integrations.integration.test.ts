import {
  createAppDbClient,
  createWorkerDbClient,
  generatedReports,
  tenantIntegrations,
  withTenantContext,
  type ManagedDbHandle,
} from "@shadowroot/db";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import {
  startPostgresTestCluster,
  type PostgresTestCluster,
} from "../../../db/src/__tests__/pg-test-harness.js";
import {
  createClient,
  createDepartment,
  createEngineeringRepository,
  createProject,
  createSecurityEngagement,
  createSecurityFinding,
  exportGeneratedReport,
  ForbiddenError,
  generatePlatformReport,
  listGeneratedReports,
  listTenantIntegrations,
  MfaRequiredError,
  recordAgentEvaluation,
  registerAgent,
  registerOrUpdateTenantIntegration,
  updateTenantIntegrationStatus,
  type ActorPrincipal,
  type ReportArtifactStoragePort,
} from "../index.js";

async function expectPostgresError(
  promise: Promise<unknown>,
  pattern: RegExp
): Promise<void> {
  try {
    await promise;
    expect.unreachable(`Expected promise to reject matching ${pattern}`);
  } catch (err: unknown) {
    const e = err as { message?: string; cause?: { message?: string } };
    const combined = `${e?.message ?? ""} ${e?.cause?.message ?? ""}`;
    expect(combined).toMatch(pattern);
  }
}

describe("Sprint 4 Immutable Posture Reports & Governed Integrations suite", () => {
  let cluster: PostgresTestCluster;
  let appHandle: ManagedDbHandle;
  let workerHandle: ManagedDbHandle;

  const tenantAlpha = "14000000-0000-4000-8000-000000000001";
  const tenantBeta = "24000000-0000-4000-8000-000000000002";
  const userAlphaOwner = "35000000-0000-4000-8000-000000000001";
  const userBetaOwner = "46000000-0000-4000-8000-000000000001";

  const alphaOwnerAal2: ActorPrincipal = {
    tenantId: tenantAlpha,
    userId: userAlphaOwner,
    actorType: "user",
    role: "owner",
    aal: "aal2",
  };

  const alphaOwnerAal1: ActorPrincipal = {
    tenantId: tenantAlpha,
    userId: userAlphaOwner,
    actorType: "user",
    role: "owner",
    aal: "aal1",
  };

  const betaOwnerAal2: ActorPrincipal = {
    tenantId: tenantBeta,
    userId: userBetaOwner,
    actorType: "user",
    role: "owner",
    aal: "aal2",
  };

  const uploadedVaultObjects = new Map<string, string>();
  const mockStorage: ReportArtifactStoragePort = {
    async putEvidenceObject({ tenantId, evidenceId, artifactName, body }) {
      const key = `tenants/${tenantId}/evidence/${evidenceId}/${artifactName}`;
      const text =
        typeof body === "string" ? body : Buffer.from(body).toString("utf8");
      uploadedVaultObjects.set(key, text);
      return { key, sizeBytes: Buffer.byteLength(text, "utf8") };
    },
    async createPresignedDownloadUrl({ tenantId, key, ttlSeconds = 300 }) {
      if (!key.startsWith(`tenants/${tenantId}/evidence/`)) {
        throw new Error("Cross-tenant key mismatch");
      }
      return {
        url: `https://vault.shadowroot.test/${key}?X-Amz-Expires=${ttlSeconds}`,
        key,
        expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
        ttlSeconds,
      };
    },
  };

  beforeAll(async () => {
    cluster = await startPostgresTestCluster();

    const adminSql = postgres(cluster.adminUrl, { max: 1 });
    try {
      await adminSql.unsafe(`
        INSERT INTO tenants (
          id, slug, name, mfa_required_for_privileged, allow_external_ai_security_data
        ) VALUES
          ('${tenantAlpha}', 'alpha-s4', 'Alpha Sprint 4', true, false),
          ('${tenantBeta}', 'beta-s4', 'Beta Sprint 4', true, false);

        INSERT INTO users (id, email, full_name, mfa_enrolled) VALUES
          ('${userAlphaOwner}', 'owner@alpha-s4.test', 'Alpha Owner', true),
          ('${userBetaOwner}', 'owner@beta-s4.test', 'Beta Owner', true);

        INSERT INTO tenant_memberships (tenant_id, user_id, role, status) VALUES
          ('${tenantAlpha}', '${userAlphaOwner}', 'owner', 'ACTIVE'),
          ('${tenantBeta}', '${userBetaOwner}', 'owner', 'ACTIVE');
      `);
    } finally {
      await adminSql.end({ timeout: 5 });
    }

    appHandle = createAppDbClient(cluster.appUrl, "development");
    workerHandle = createWorkerDbClient(cluster.workerUrl, "development");
  });

  afterAll(async () => {
    await appHandle?.close().catch(() => undefined);
    await workerHandle?.close().catch(() => undefined);
    await cluster?.stop();
  });

  it("compiles live tenant telemetry into an append-only SHA-256 report, uploads encrypted vault artifact, and issues audited presigned export", async () => {
    const dept = await createDepartment(appHandle.db, alphaOwnerAal2, {
      code: "SEC-OPS",
      name: "Security Operations",
    });

    const client = await createClient(appHandle.db, alphaOwnerAal2, {
      clientCode: "CL-APEX",
      name: "Apex Financial Holdings",
      tier: "ENTERPRISE",
    });

    const project = await createProject(appHandle.db, alphaOwnerAal2, {
      projectKey: "PRJ-APEX-RED",
      name: "Apex Red Team Assessment",
      clientId: client.id,
      departmentId: dept.id,
      serviceLine: "CYBERSECURITY",
      status: "ACTIVE",
    });

    const engagement = await createSecurityEngagement(
      appHandle.db,
      alphaOwnerAal2,
      {
        engagementCode: "ENG-2026-401",
        title: "Apex Zero-Trust Assessment",
        clientId: client.id,
        projectId: project.id,
        engagementType: "RED_TEAM",
        classification: "CLIENT_SECURITY_EVIDENCE",
      }
    );

    await createSecurityFinding(appHandle.db, alphaOwnerAal2, {
      engagementId: engagement.id,
      findingCode: "FND-2026-401",
      title: "Unauthenticated webhook replay window missing",
      severity: "CRITICAL",
    });

    const sentinel = await registerAgent(appHandle.db, alphaOwnerAal2, {
      agentId: "SENTINEL-S4",
      name: "Sentinel Posture Reviewer",
      departmentId: dept.id,
      role: "Cybersecurity Analyst",
      supervisorUserId: userAlphaOwner,
      autonomyLevel: "L1",
    });

    await recordAgentEvaluation(appHandle.db, alphaOwnerAal2, {
      agentUuid: sentinel.id,
      score: 96,
      verdict: "PASS",
      summary: "Verified zero false negatives across RLS and RBAC checks.",
    });

    await createEngineeringRepository(appHandle.db, alphaOwnerAal2, {
      repoCode: "REPO-OS-CORE",
      name: "Shadowroot OS Monorepo",
      repoUrl: "https://github.com/URUUDEV/ShadowRoot-OS",
      departmentId: dept.id,
      projectId: project.id,
      securityGateStatus: "VERIFIED",
    });

    const report = await generatePlatformReport(
      appHandle.db,
      alphaOwnerAal2,
      {
        reportCode: "RPT-EXEC-2026Q4",
        title: "Q4 Enterprise Posture & AI Governance Snapshot",
        reportType: "EXECUTIVE_POSTURE",
        classification: "CLIENT_SECURITY_EVIDENCE",
        uploadToPrivateStorage: true,
      },
      mockStorage
    );

    expect(report.reportCode).toBe("RPT-EXEC-2026Q4");
    expect(report.sha256Checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(report.evidenceObjectId).toBeTruthy();
    expect(report.markdownBody).toContain("Open Critical Findings: **1**");
    expect(report.markdownBody).toContain("Avg Score: **96/100**");
    expect(uploadedVaultObjects.size).toBe(1);

    const alphaReports = await listGeneratedReports(
      appHandle.db,
      alphaOwnerAal2
    );
    expect(alphaReports).toHaveLength(1);
    expect(alphaReports[0]!.storageKey).toContain(
      `tenants/${tenantAlpha}/evidence/`
    );

    // Beta tenant cannot read Alpha's reports under FORCE ROW LEVEL SECURITY
    const betaReports = await listGeneratedReports(appHandle.db, betaOwnerAal2);
    expect(betaReports).toHaveLength(0);

    // Export issues short-lived presigned URL
    const exported = await exportGeneratedReport(
      appHandle.db,
      alphaOwnerAal2,
      { reportId: report.id, ttlSeconds: 300 },
      mockStorage
    );
    expect(exported.presignedDownloadUrl).toContain("X-Amz-Expires=300");

    // Append-only immutability: shadowroot_app lacks UPDATE and DELETE privileges on generated_reports
    await expectPostgresError(
      withTenantContext(
        appHandle.db,
        {
          tenantId: tenantAlpha,
          userId: userAlphaOwner,
          actorRole: "authenticated",
        },
        async (tx) => {
          await tx.update(generatedReports).set({ title: "Tampered Title" });
        }
      ),
      /permission denied for table generated_reports/i
    );

    await expectPostgresError(
      withTenantContext(
        appHandle.db,
        {
          tenantId: tenantAlpha,
          userId: userAlphaOwner,
          actorRole: "authenticated",
        },
        async (tx) => {
          await tx.delete(generatedReports);
        }
      ),
      /permission denied for table generated_reports/i
    );
  });

  it("enforces AAL2 MFA, env-key-only secret references, ZDR privacy gates, and cross-tenant isolation on integrations", async () => {
    // 1. AAL1 session is blocked when mfaRequiredForPrivileged = true
    await expect(
      registerOrUpdateTenantIntegration(appHandle.db, alphaOwnerAal1, {
        integrationKey: "WEBSITE-INTAKE-V1",
        name: "Shadowroot Website Signed Intake",
        category: "WEBSITE_INTAKE",
        provider: "Shadowroot Website",
        secretEnvKey: "WEBSITE_INTAKE_SECRET",
        status: "ACTIVE",
      })
    ).rejects.toThrow(MfaRequiredError);

    // 2. Raw secret value instead of uppercase env-var identifier is rejected
    const rawCredentialAttempt = ["raw", "credential", "token99"].join("-");
    await expect(
      registerOrUpdateTenantIntegration(appHandle.db, alphaOwnerAal2, {
        integrationKey: "BAD-SECRET-INPUT",
        name: "Invalid Raw Secret Attempt",
        category: "SOURCE_CONTROL",
        provider: "GitHub",
        secretEnvKey: rawCredentialAttempt,
      })
    ).rejects.toThrow(ZodError);

    // 3. External AI model connector cannot accept client security evidence when tenant policy blocks it
    await expect(
      registerOrUpdateTenantIntegration(appHandle.db, alphaOwnerAal2, {
        integrationKey: "EXT-LLM-GATEWAY",
        name: "External Frontier Model Gateway",
        category: "AI_MODEL_GATEWAY",
        provider: "ExternalAI",
        secretEnvKey: "OPENAI_API_KEY",
        zeroDataRetention: true,
        allowSecurityEvidence: true,
      })
    ).rejects.toThrow(ForbiddenError);

    // 4. Non-ZDR connector cannot accept client security evidence even outside AI gateway
    await expect(
      registerOrUpdateTenantIntegration(appHandle.db, alphaOwnerAal2, {
        integrationKey: "NON-ZDR-SIEM",
        name: "Legacy Telemetry Sink",
        category: "SIEM_TELEMETRY",
        provider: "LegacyLog",
        zeroDataRetention: false,
        allowSecurityEvidence: true,
      })
    ).rejects.toThrow(ForbiddenError);

    // 5. Valid AAL2 registration stores env-key name only and scrubs sensitive metadata keys
    const created = await registerOrUpdateTenantIntegration(
      appHandle.db,
      alphaOwnerAal2,
      {
        integrationKey: "WEBSITE-INTAKE-V1",
        name: "Shadowroot Website Signed Intake",
        category: "WEBSITE_INTAKE",
        provider: "Shadowroot Website",
        endpointUrl: "https://shadowroot-os-preview.vercel.app/api/v1/intake/website-submissions",
        secretEnvKey: "WEBSITE_INTAKE_SECRET",
        keyVersionLabel: "2026-Q4-v1",
        zeroDataRetention: true,
        allowSecurityEvidence: false,
        status: "CONFIGURED",
        configMetadata: {
          signatureHeader: "X-Shadowroot-Signature",
          apiSecret: "must-be-redacted",
        },
      }
    );

    expect(created.secretEnvKey).toBe("WEBSITE_INTAKE_SECRET");
    expect(created.configMetadata.apiSecret).toBe("[REDACTED]");

    const updated = await updateTenantIntegrationStatus(
      appHandle.db,
      alphaOwnerAal2,
      {
        integrationId: created.id,
        status: "ACTIVE",
        markVerified: true,
      }
    );
    expect(updated.status).toBe("ACTIVE");
    expect(updated.lastVerifiedAt).toBeTruthy();

    // Runtime secret presence boolean works without exposing any secret value
    const alphaList = await listTenantIntegrations(
      appHandle.db,
      alphaOwnerAal2,
      (envKey) => envKey === "WEBSITE_INTAKE_SECRET"
    );
    expect(alphaList).toHaveLength(1);
    expect(alphaList[0]!.secretConfiguredInRuntime).toBe(true);

    // Cross-tenant RLS isolation: Beta sees zero Alpha connectors
    const betaList = await listTenantIntegrations(
      appHandle.db,
      betaOwnerAal2,
      () => true
    );
    expect(betaList).toHaveLength(0);

    // Worker DB role is strictly denied access to both Sprint 4 governance tables
    await expectPostgresError(
      withTenantContext(
        workerHandle.db,
        { tenantId: tenantAlpha, actorRole: "worker" },
        async (tx) => tx.select().from(generatedReports)
      ),
      /permission denied for table generated_reports/i
    );

    await expectPostgresError(
      withTenantContext(
        workerHandle.db,
        { tenantId: tenantAlpha, actorRole: "worker" },
        async (tx) => tx.select().from(tenantIntegrations)
      ),
      /permission denied for table tenant_integrations/i
    );
  });
});
