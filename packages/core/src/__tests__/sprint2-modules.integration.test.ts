import { randomUUID } from "node:crypto";
import {
  agents,
  clients,
  createAppDbClient,
  createWorkerDbClient,
  projects,
  securityEngagements,
  securityFindings,
  withTenantContext,
  workflowRuns,
  type ManagedDbHandle,
} from "@shadowroot/db";
import { eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  startPostgresTestCluster,
  type PostgresTestCluster,
} from "../../../db/src/__tests__/pg-test-harness.js";
import {
  acceptWebsiteEnquiry,
  convertWebsiteEnquiryToClientProject,
  createClient,
  createDepartment,
  createProject,
  createSecurityEngagement,
  createSecurityFinding,
  dispatchWorkflowRun,
  ForbiddenError,
  listClients,
  listProjects,
  listSecurityEngagements,
  listSecurityFindings,
  listWebsiteEnquiries,
  listWorkflowRuns,
  MfaRequiredError,
  prepareEvidenceUpload,
  registerAgent,
  toggleAgentRuntime,
  type ActorPrincipal,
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

describe("Sprint 2 modules live PostgreSQL 18.3 security, RLS & controlled runtime suite", () => {
  let cluster: PostgresTestCluster;
  let appHandle: ManagedDbHandle;
  let workerHandle: ManagedDbHandle;

  const tenantAlpha = "11000000-0000-4000-8000-000000000001";
  const tenantBeta = "22000000-0000-4000-8000-000000000002";
  const userAlphaOwner = "33000000-0000-4000-8000-000000000001";
  const userBetaOwner = "44000000-0000-4000-8000-000000000001";

  let deptAlphaId = "";
  let l2AgentId = "";
  let l4AgentId = "";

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

  beforeAll(async () => {
    cluster = await startPostgresTestCluster();

    const adminSql = postgres(cluster.adminUrl, { max: 1 });
    try {
      await adminSql.unsafe(`
        INSERT INTO tenants (id, slug, name, mfa_required_for_privileged) VALUES
          ('${tenantAlpha}', 'alpha-s2', 'Alpha Sprint 2', true),
          ('${tenantBeta}', 'beta-s2', 'Beta Sprint 2', true);

        INSERT INTO users (id, email, full_name, mfa_enrolled) VALUES
          ('${userAlphaOwner}', 'owner@alpha-s2.test', 'Alpha Owner', true),
          ('${userBetaOwner}', 'owner@beta-s2.test', 'Beta Owner', true);

        INSERT INTO tenant_memberships (tenant_id, user_id, role, status) VALUES
          ('${tenantAlpha}', '${userAlphaOwner}', 'owner', 'ACTIVE'),
          ('${tenantBeta}', '${userBetaOwner}', 'owner', 'ACTIVE');
      `);
    } finally {
      await adminSql.end({ timeout: 5 });
    }

    appHandle = createAppDbClient(cluster.appUrl, "development");
    workerHandle = createWorkerDbClient(cluster.workerUrl, "development");

    const dept = await createDepartment(appHandle.db, alphaOwnerAal2, {
      code: "SEC-ENG",
      name: "Security Engineering",
    });
    deptAlphaId = dept.id;

    const l2Agent = await registerAgent(appHandle.db, alphaOwnerAal2, {
      agentId: "AGT-SENTINEL-L2",
      name: "Sentinel Controlled",
      departmentId: deptAlphaId,
      role: "Security Analyst",
      supervisorUserId: userAlphaOwner,
      autonomyLevel: "L2",
    });
    l2AgentId = l2Agent.id;

    const l4Agent = await registerAgent(appHandle.db, alphaOwnerAal2, {
      agentId: "AGT-EXEC-L4",
      name: "Critical Executor",
      departmentId: deptAlphaId,
      role: "Critical Operator",
      supervisorUserId: userAlphaOwner,
      autonomyLevel: "L4",
    });
    l4AgentId = l4Agent.id;
  });

  afterAll(async () => {
    await appHandle?.close().catch(() => undefined);
    await workerHandle?.close().catch(() => undefined);
    await cluster?.stop();
  });

  it("enforces strict cross-tenant RLS isolation across clients, projects, security centre, and workflow runs", async () => {
    const clientAlpha = await createClient(appHandle.db, alphaOwnerAal2, {
      clientCode: "CL-ALPHA-01",
      name: "Alpha Client Inc",
      tier: "ENTERPRISE",
    });
    const projectAlpha = await createProject(appHandle.db, alphaOwnerAal2, {
      projectKey: "PRJ-ALPHA-01",
      name: "Zero Trust Deployment",
      clientId: clientAlpha.id,
      departmentId: deptAlphaId,
      serviceLine: "CYBERSECURITY",
      priority: "HIGH",
    });
    const engAlpha = await createSecurityEngagement(appHandle.db, alphaOwnerAal2, {
      engagementCode: "SEC-ALPHA-01",
      title: "Alpha AppSec Review",
      clientId: clientAlpha.id,
      projectId: projectAlpha.id,
      engagementType: "APPSEC_REVIEW",
    });
    await createSecurityFinding(appHandle.db, alphaOwnerAal2, {
      engagementId: engAlpha.id,
      findingCode: "FND-ALPHA-01",
      title: "Sensitive debug endpoint exposed",
      severity: "HIGH",
    });

    // Beta tenant sees 0 Alpha records across all Sprint 2 modules
    expect(await listClients(appHandle.db, betaOwnerAal2)).toHaveLength(0);
    expect(await listProjects(appHandle.db, betaOwnerAal2)).toHaveLength(0);
    expect(await listSecurityEngagements(appHandle.db, betaOwnerAal2)).toHaveLength(0);
    expect(await listSecurityFindings(appHandle.db, betaOwnerAal2)).toHaveLength(0);
    expect(await listWorkflowRuns(appHandle.db, betaOwnerAal2)).toHaveLength(0);
  });

  it("converts a website enquiry into linked Client + Project atomically and initiates private S3 evidence upload", async () => {
    const submission = await acceptWebsiteEnquiry(appHandle.db, tenantAlpha, {
      idempotencyKey: randomUUID(),
      submissionType: "SECURITY_ASSESSMENT",
      fullName: "Nadia Vance",
      email: "nadia@vancelabs.test",
      company: "Vance Labs",
      subject: "Cloud Penetration Test Q1",
      message: "Requesting an external API and AWS IAM security review.",
      sourcePath: "/contact/",
      submittedAt: new Date().toISOString(),
    });

    const listedEnquiries = await listWebsiteEnquiries(appHandle.db, alphaOwnerAal2);
    const createdEnquiry = listedEnquiries.find(
      (e) => e.reference === submission.reference
    );
    expect(createdEnquiry?.id).toBeTruthy();

    const converted = await convertWebsiteEnquiryToClientProject(
      appHandle.db,
      alphaOwnerAal2,
      createdEnquiry!.id
    );
    expect(converted.client.name).toBe("Vance Labs");
    expect(converted.project.serviceLine).toBe("CYBERSECURITY");
    expect(converted.project.sourceEnquiryId).toBe(createdEnquiry!.id);

    const mockStorage = {
      async createPresignedUploadUrl(params: {
        tenantId: string;
        evidenceId: string;
        artifactName: string;
      }) {
        const key = `tenants/${params.tenantId}/evidence/${params.evidenceId}/${params.artifactName}`;
        return {
          url: `https://private-s3.example/${key}`,
          key,
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
          ttlSeconds: 300,
          requiredHeaders: { "x-amz-server-side-encryption": "AES256" },
        };
      },
      async createPresignedDownloadUrl(params: { key: string }) {
        return {
          url: `https://private-s3.example/${params.key}?dl=1`,
          key: params.key,
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
          ttlSeconds: 300,
          requiredHeaders: {},
        };
      },
    };

    const upload = await prepareEvidenceUpload(
      appHandle.db,
      alphaOwnerAal2,
      mockStorage,
      {
        artifactName: "iam-report.json",
        contentType: "application/json",
        sizeBytes: 2048,
        sha256Hex: "a".repeat(64),
        classification: "CLIENT_SECURITY_EVIDENCE",
      }
    );
    expect(upload.evidence.storageKey).toContain(tenantAlpha);
    expect(upload.uploadUrl).toContain("iam-report.json");
  });

  it("enforces AAL2 MFA + L1/L2 controlled runtime limits, BullMQ dispatch, L4 approval gate, and worker isolation", async () => {
    // AAL1 cannot toggle runtime
    await expect(
      toggleAgentRuntime(appHandle.db, alphaOwnerAal1, {
        agentUuid: l2AgentId,
        isRuntimeEnabled: true,
      })
    ).rejects.toThrow(MfaRequiredError);

    // Cannot dispatch safe L2 run while runtime is disabled
    await expect(
      dispatchWorkflowRun(appHandle.db, alphaOwnerAal2, {
        agentUuid: l2AgentId,
        requestedAction: "SUMMARIZE_SECURITY_POSTURE",
        dataClassification: "INTERNAL",
        inputRef: "project:PRJ-ALPHA-01",
      })
    ).rejects.toThrow(ForbiddenError);

    // L4 cannot enable autonomous runtime at app or DB layer
    await expect(
      toggleAgentRuntime(appHandle.db, alphaOwnerAal2, {
        agentUuid: l4AgentId,
        isRuntimeEnabled: true,
      })
    ).rejects.toThrow(ForbiddenError);

    await expectPostgresError(
      withTenantContext(
        appHandle.db,
        { tenantId: tenantAlpha, userId: userAlphaOwner, actorRole: "authenticated" },
        async (tx) =>
          tx
            .update(agents)
            .set({ isRuntimeEnabled: true })
            .where(eq(agents.id, l4AgentId))
      ),
      /agents_sprint2_controlled_autonomy_chk|check constraint/i
    );

    // Enable L2 controlled runtime under AAL2
    const enabled = await toggleAgentRuntime(appHandle.db, alphaOwnerAal2, {
      agentUuid: l2AgentId,
      isRuntimeEnabled: true,
    });
    expect(enabled.isRuntimeEnabled).toBe(true);

    // Safe L2 dispatch goes to QUEUED + calls enqueueJob
    const dispatched = await dispatchWorkflowRun(
      appHandle.db,
      alphaOwnerAal2,
      {
        agentUuid: l2AgentId,
        requestedAction: "SUMMARIZE_SECURITY_POSTURE",
        dataClassification: "INTERNAL",
        inputRef: "project:PRJ-ALPHA-01",
      },
      async (job) => `bullmq:${job.correlationId}`
    );
    expect(dispatched.dispatchedToQueue).toBe(true);
    expect(dispatched.run.status).toBe("QUEUED");
    expect(dispatched.run.bullmqJobId).toContain("bullmq:");

    // Critical action is intercepted into AWAITING_HUMAN_APPROVAL without queuing
    const critical = await dispatchWorkflowRun(
      appHandle.db,
      alphaOwnerAal2,
      {
        agentUuid: l2AgentId,
        requestedAction: "ROTATE_COMPROMISED_CREDENTIALS",
        dataClassification: "CLIENT_SECURITY_EVIDENCE",
        inputRef: "engagement:SEC-ALPHA-01",
      },
      async () => "should-not-enqueue"
    );
    expect(critical.dispatchedToQueue).toBe(false);
    expect(critical.run.status).toBe("AWAITING_HUMAN_APPROVAL");
    expect(critical.approvalRequest?.status).toBe("PENDING");

    // Worker can update workflow_runs inside tenant context, but is denied clients/projects/security tables
    const workerUpdated = await withTenantContext(
      workerHandle.db,
      { tenantId: tenantAlpha, actorRole: "worker" },
      async (tx) =>
        tx
          .update(workflowRuns)
          .set({ status: "COMPLETED", resultSummary: "Posture summary compiled." })
          .where(eq(workflowRuns.id, dispatched.run.id))
          .returning()
    );
    expect(workerUpdated[0]?.status).toBe("COMPLETED");

    await expectPostgresError(
      withTenantContext(
        workerHandle.db,
        { tenantId: tenantAlpha, actorRole: "worker" },
        async (tx) => tx.select().from(clients)
      ),
      /permission denied/i
    );
    await expectPostgresError(
      withTenantContext(
        workerHandle.db,
        { tenantId: tenantAlpha, actorRole: "worker" },
        async (tx) => tx.select().from(projects)
      ),
      /permission denied/i
    );
    await expectPostgresError(
      withTenantContext(
        workerHandle.db,
        { tenantId: tenantAlpha, actorRole: "worker" },
        async (tx) => tx.select().from(securityEngagements)
      ),
      /permission denied/i
    );
    await expectPostgresError(
      withTenantContext(
        workerHandle.db,
        { tenantId: tenantAlpha, actorRole: "worker" },
        async (tx) => tx.select().from(securityFindings)
      ),
      /permission denied/i
    );
  });
});
