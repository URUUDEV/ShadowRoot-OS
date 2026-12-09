import { eq, sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  approvalRequests,
  auditLogs,
  createAppDbClient,
  createWorkerDbClient,
  evidenceObjects,
  tenantMemberships,
  tenants,
  withTenantContext,
  withUserContext,
  type ManagedDbHandle,
} from "../index.js";
import {
  startPostgresTestCluster,
  type PostgresTestCluster,
} from "./pg-test-harness.js";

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

describe("Live PostgreSQL 18 migrations, least-privilege roles & RLS isolation", () => {
  let cluster: PostgresTestCluster;
  let appHandle: ManagedDbHandle;
  let workerHandle: ManagedDbHandle;

  const tenantA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const tenantB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const userA = "11111111-1111-4111-8111-111111111111";
  const userB = "22222222-2222-4222-8222-222222222222";
  const approvalIdA = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

  beforeAll(async () => {
    cluster = await startPostgresTestCluster();

    const seedSql = postgres(cluster.adminUrl, { max: 1 });
    try {
      await seedSql.unsafe(`
        INSERT INTO tenants (id, slug, name) VALUES
          ('${tenantA}', 'tenant-alpha', 'Tenant Alpha'),
          ('${tenantB}', 'tenant-beta', 'Tenant Beta')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO tenant_memberships (tenant_id, user_id, role) VALUES
          ('${tenantA}', '${userA}', 'owner'),
          ('${tenantB}', '${userB}', 'owner')
        ON CONFLICT DO NOTHING;

        INSERT INTO evidence_objects (tenant_id, storage_key, sha256_checksum, mime_type, size_bytes, uploaded_by_user_id) VALUES
          ('${tenantA}', 'tenants/${tenantA}/evidence/ev-a/scan.json', 'aaa', 'application/json', 1024, '${userA}'),
          ('${tenantB}', 'tenants/${tenantB}/evidence/ev-b/scan.json', 'bbb', 'application/json', 2048, '${userB}')
        ON CONFLICT DO NOTHING;

        INSERT INTO approval_requests (id, tenant_id, workflow_run_id, action_type, risk_level, payload_hash, status, requested_by_agent, expires_at) VALUES
          ('${approvalIdA}', '${tenantA}', 'run-1', 'ROTATE_COMPROMISED_CREDENTIALS', 'CRITICAL', 'hash1', 'PENDING', 'sec-agent', NOW() + interval '1 day')
        ON CONFLICT (id) DO NOTHING;
      `);
    } finally {
      await seedSql.end({ timeout: 5 });
    }

    appHandle = createAppDbClient(cluster.appUrl, "development");
    workerHandle = createWorkerDbClient(cluster.workerUrl, "development");
  });

  afterAll(async () => {
    await appHandle?.close().catch(() => undefined);
    await workerHandle?.close().catch(() => undefined);
    await cluster?.stop();
  });

  it("enforces strict tenant RLS isolation for shadowroot_app", async () => {
    const tenantARows = await withTenantContext(
      appHandle.db,
      { tenantId: tenantA, userId: userA, actorRole: "authenticated" },
      async (tx) => tx.select().from(evidenceObjects)
    );

    expect(tenantARows).toHaveLength(1);
    expect(tenantARows[0]?.tenantId).toBe(tenantA);

    const tenantBRows = await withTenantContext(
      appHandle.db,
      { tenantId: tenantB, userId: userB, actorRole: "authenticated" },
      async (tx) => tx.select().from(evidenceObjects)
    );

    expect(tenantBRows).toHaveLength(1);
    expect(tenantBRows[0]?.tenantId).toBe(tenantB);

    const unscopedRows = await appHandle.db.select().from(evidenceObjects);
    expect(unscopedRows).toHaveLength(0);
  });

  it("prevents shadowroot_app from mutating audit_logs or executing DDL", async () => {
    await withTenantContext(
      appHandle.db,
      { tenantId: tenantA, userId: userA, actorRole: "authenticated" },
      async (tx) => {
        await tx.insert(auditLogs).values({
          tenantId: tenantA,
          actorType: "user",
          actorId: userA,
          eventType: "evidence.viewed",
          targetType: "evidence_object",
          targetId: "ev-a",
          metadata: {},
        });
      }
    );

    await expectPostgresError(
      withTenantContext(
        appHandle.db,
        { tenantId: tenantA, userId: userA, actorRole: "authenticated" },
        async (tx) => tx.delete(auditLogs)
      ),
      /permission denied/i
    );

    await expectPostgresError(
      appHandle.sql.unsafe("DROP TABLE tenants"),
      /must be owner|permission denied/i
    );
  });

  it("enforces separate restricted permissions on shadowroot_worker", async () => {
    await expectPostgresError(
      withTenantContext(
        workerHandle.db,
        { tenantId: tenantA, actorRole: "worker" },
        async (tx) => tx.select().from(tenantMemberships)
      ),
      /permission denied/i
    );

    await expectPostgresError(
      workerHandle.db
        .insert(tenants)
        .values({ slug: "rogue-tenant", name: "Rogue" }),
      /permission denied/i
    );

    await expectPostgresError(
      withTenantContext(
        workerHandle.db,
        { tenantId: tenantA, actorRole: "worker" },
        async (tx) =>
          tx
            .update(approvalRequests)
            .set({ status: "APPROVED" })
            .where(eq(approvalRequests.id, approvalIdA))
      ),
      /row-level security policy|permission denied/i
    );
  });

  it("discovers only caller active memberships via app_auth.list_user_memberships while keeping direct selects closed", async () => {
    // Direct unscoped selects remain closed (0 rows) under FORCE ROW LEVEL SECURITY
    const directMemberships = await appHandle.db.select().from(tenantMemberships);
    const directTenants = await appHandle.db.select().from(tenants);
    expect(directMemberships).toHaveLength(0);
    expect(directTenants).toHaveLength(0);

    // Function fails closed without withUserContext
    const unscopedFnRows = await appHandle.db.execute(
      sql`select tenant_id from app_auth.list_user_memberships()`
    );
    expect(Array.from(unscopedFnRows)).toHaveLength(0);

    // Inside withUserContext, returns only caller's active tenant(s)
    const userAMemberships = await withUserContext(appHandle.db, userA, async (tx) => {
      const rows = await tx.execute(
        sql`select tenant_id, role, slug from app_auth.list_user_memberships()`
      );
      return Array.from(rows) as Array<{
        tenant_id: string;
        role: string;
        slug: string;
      }>;
    });
    expect(userAMemberships).toHaveLength(1);
    expect(userAMemberships[0]?.tenant_id).toBe(tenantA);
    expect(userAMemberships[0]?.role).toBe("owner");
    expect(userAMemberships[0]?.slug).toBe("tenant-alpha");

    // shadowroot_worker must be denied execute on app_auth.list_user_memberships()
    await expectPostgresError(
      withUserContext(workerHandle.db, userA, async (tx) =>
        tx.execute(sql`select tenant_id from app_auth.list_user_memberships()`)
      ),
      /permission denied/i
    );
  });
});
