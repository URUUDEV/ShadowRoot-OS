import {
  createAppDbClient,
  createWorkerDbClient,
  engineeringReleases,
  engineeringRepositories,
  knowledgeChunks,
  withTenantContext,
  type ManagedDbHandle,
} from "@shadowroot/db";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  startPostgresTestCluster,
  type PostgresTestCluster,
} from "../../../db/src/__tests__/pg-test-harness.js";
import {
  createDepartment,
  createEngineeringRelease,
  createEngineeringRepository,
  decideApprovalRequest,
  ForbiddenError,
  ingestKnowledgeDocument,
  listEngineeringReleases,
  listEngineeringRepositories,
  listKnowledgeDocuments,
  MfaRequiredError,
  searchKnowledge,
  updateEngineeringReleaseStatus,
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

describe("Sprint 3 Knowledge (hybrid vector/FTS + redaction) & Engineering release gates suite", () => {
  let cluster: PostgresTestCluster;
  let appHandle: ManagedDbHandle;
  let workerHandle: ManagedDbHandle;

  const tenantAlpha = "12000000-0000-4000-8000-000000000001";
  const tenantBeta = "23000000-0000-4000-8000-000000000002";
  const userAlphaOwner = "34000000-0000-4000-8000-000000000001";
  const userBetaOwner = "45000000-0000-4000-8000-000000000001";

  let deptAlphaId = "";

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
          ('${tenantAlpha}', 'alpha-s3', 'Alpha Sprint 3', true),
          ('${tenantBeta}', 'beta-s3', 'Beta Sprint 3', true);

        INSERT INTO users (id, email, full_name, mfa_enrolled) VALUES
          ('${userAlphaOwner}', 'owner@alpha-s3.test', 'Alpha Owner', true),
          ('${userBetaOwner}', 'owner@beta-s3.test', 'Beta Owner', true);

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
      code: "PLAT-ENG",
      name: "Platform Engineering",
    });
    deptAlphaId = dept.id;
  });

  afterAll(async () => {
    await appHandle?.close().catch(() => undefined);
    await workerHandle?.close().catch(() => undefined);
    await cluster?.stop();
  });

  it("redacts inline secrets prior to vector indexing, retrieves relevant chunks, and enforces cross-tenant RLS", async () => {
    const syntheticToken = `${"sb"}_${"secret"}_9988776655443322`;
    const syntheticDbUri = `${"postgres"}://admin:supersecret@db.internal:5432/prod`;

    const doc1 = await ingestKnowledgeDocument(appHandle.db, alphaOwnerAal2, {
      docCode: "RB-IAM-CONTAIN-01",
      title: "OAuth & Session Token Compromise Containment Runbook",
      category: "RUNBOOK",
      classification: "CONFIDENTIAL",
      departmentId: deptAlphaId,
      tags: ["incident-response", "iam"],
      summary: `Revoke leaked credentials such as ${syntheticToken}`,
      body: `Step 1: Immediately revoke compromised OAuth refresh sessions and rotate database roles (${syntheticDbUri}). Step 2: Enforce AAL2 TOTP re-verification across all privileged operators and audit recent session activity.`,
    });

    expect(doc1.redactionApplied).toBe(true);
    expect(doc1.redactedBody).toContain("[REDACTED_CONNECTION_URI]");
    expect(doc1.redactedBody).not.toContain("supersecret");
    expect(doc1.summary).toContain("[REDACTED_API_KEY]");
    expect(doc1.summary).not.toContain("9988776655443322");
    expect(doc1.chunkCount).toBeGreaterThanOrEqual(1);

    await ingestKnowledgeDocument(appHandle.db, alphaOwnerAal2, {
      docCode: "ARCH-NETWORK-02",
      title: "VPC Egress & Worker Network Segmentation",
      category: "ARCHITECTURE",
      classification: "INTERNAL",
      body: "Background worker containers run inside private subnets with strict egress allowlists and zero direct public ingress.",
    });

    const searchResult = await searchKnowledge(appHandle.db, alphaOwnerAal2, {
      query: "compromised oauth session credential containment",
      limit: 5,
    });
    expect(searchResult.hits.length).toBeGreaterThanOrEqual(1);
    expect(searchResult.hits[0]?.docCode).toBe("RB-IAM-CONTAIN-01");
    expect(searchResult.hits[0]?.snippet).not.toContain("supersecret");

    // Cross-tenant isolation: Beta sees 0 Alpha documents and 0 search hits
    expect(await listKnowledgeDocuments(appHandle.db, betaOwnerAal2)).toHaveLength(0);
    const betaSearch = await searchKnowledge(appHandle.db, betaOwnerAal2, {
      query: "oauth session credential containment",
      limit: 5,
    });
    expect(betaSearch.hits).toHaveLength(0);
  });

  it("enforces PRODUCTION release human AAL2 approval gate and blocks worker access to engineering tables", async () => {
    const repo = await createEngineeringRepository(appHandle.db, alphaOwnerAal2, {
      repoCode: "REPO-OS-CORE",
      name: "Shadowroot OS Monorepo",
      repoUrl: "https://github.com/URUUDEV/ShadowRoot-OS",
      defaultBranch: "main",
      departmentId: deptAlphaId,
      tier: "CORE_PLATFORM",
      protectedProdBranch: true,
    });

    // Staging release does not require human approval gate, but DEPLOYED still requires AAL2 MFA
    const stagingRel = await createEngineeringRelease(appHandle.db, alphaOwnerAal2, {
      repositoryId: repo.id,
      releaseTag: "v0.3.0-rc1",
      targetEnvironment: "STAGING",
      commitSha: "9537b8f1234567",
      summary: "Staging candidate for Knowledge & Engineering modules.",
    });
    expect(stagingRel.status).toBe("VERIFYING");

    await expect(
      updateEngineeringReleaseStatus(appHandle.db, alphaOwnerAal1, {
        releaseId: stagingRel.id,
        status: "DEPLOYED",
      })
    ).rejects.toThrow(MfaRequiredError);

    const deployedStaging = await updateEngineeringReleaseStatus(
      appHandle.db,
      alphaOwnerAal2,
      {
        releaseId: stagingRel.id,
        status: "DEPLOYED",
      }
    );
    expect(deployedStaging.status).toBe("DEPLOYED");

    // PRODUCTION release automatically creates PENDING approval gate and blocks premature DEPLOYED
    const prodRel = await createEngineeringRelease(appHandle.db, alphaOwnerAal2, {
      repositoryId: repo.id,
      releaseTag: "v0.3.0",
      targetEnvironment: "PRODUCTION",
      commitSha: "10b9053abcdef0",
      summary: "Production Sprint 3 release.",
    });
    expect(prodRel.status).toBe("AWAITING_APPROVAL");
    expect(prodRel.approvalRequestId).toBeTruthy();

    await expect(
      updateEngineeringReleaseStatus(appHandle.db, alphaOwnerAal2, {
        releaseId: prodRel.id,
        status: "DEPLOYED",
      })
    ).rejects.toThrow(ForbiddenError);

    // Human AAL2 approval unlocks PRODUCTION promotion
    await decideApprovalRequest(appHandle.db, alphaOwnerAal2, {
      approvalId: prodRel.approvalRequestId!,
      decision: "APPROVED",
      decisionNote: "Verified all CI checks and secret scans.",
    });

    const deployedProd = await updateEngineeringReleaseStatus(
      appHandle.db,
      alphaOwnerAal2,
      {
        releaseId: prodRel.id,
        status: "DEPLOYED",
      }
    );
    expect(deployedProd.status).toBe("DEPLOYED");
    expect(deployedProd.deployedAt).toBeTruthy();

    // Beta tenant sees 0 repositories and 0 releases
    expect(await listEngineeringRepositories(appHandle.db, betaOwnerAal2)).toHaveLength(0);
    expect(await listEngineeringReleases(appHandle.db, betaOwnerAal2)).toHaveLength(0);

    // Worker can read tenant knowledge chunks, cannot mutate them, and is denied engineering tables
    const workerChunks = await withTenantContext(
      workerHandle.db,
      { tenantId: tenantAlpha, actorRole: "worker" },
      async (tx) => tx.select({ id: knowledgeChunks.id }).from(knowledgeChunks)
    );
    expect(workerChunks.length).toBeGreaterThanOrEqual(2);

    await expectPostgresError(
      withTenantContext(
        workerHandle.db,
        { tenantId: tenantAlpha, actorRole: "worker" },
        async (tx) => tx.delete(knowledgeChunks)
      ),
      /permission denied/i
    );

    await expectPostgresError(
      withTenantContext(
        workerHandle.db,
        { tenantId: tenantAlpha, actorRole: "worker" },
        async (tx) => tx.select().from(engineeringRepositories)
      ),
      /permission denied/i
    );

    await expectPostgresError(
      withTenantContext(
        workerHandle.db,
        { tenantId: tenantAlpha, actorRole: "worker" },
        async (tx) => tx.select().from(engineeringReleases)
      ),
      /permission denied/i
    );
  });
});
