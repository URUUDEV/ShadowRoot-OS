import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { createAppDbClient, personalOperatingDesks, withTenantContext } from "@shadowroot/db";
import { startPostgresTestCluster, type PostgresTestCluster } from "../../../db/src/__tests__/pg-test-harness.js";
import { loadPersonalDesk, savePersonalDesk, type ActorPrincipal } from "../index.js";

describe("Personal Operating Desk isolation", () => {
  let cluster: PostgresTestCluster;
  let db: ReturnType<typeof createAppDbClient>;
  const tenantId = randomUUID(), otherTenant = randomUUID();
  const userId = randomUUID(), adminId = randomUUID();
  const actor: ActorPrincipal = { tenantId, userId, actorType: "user", role: "viewer", aal: "aal1" };
  const admin: ActorPrincipal = { ...actor, userId: adminId, role: "admin", aal: "aal2" };
  const data = {
    tenantId, userId, revision: 0,
    document: { priorities: ["Private priority"], projects: [], actions: [], ideas: [], reviews: [] },
  };

  beforeAll(async () => {
    cluster = await startPostgresTestCluster();
    const sql = postgres(cluster.adminUrl, { max: 1 });
    try {
      await sql`insert into tenants (id,slug,name) values
        (${tenantId},${"desk-"+tenantId},'Desk test'),(${otherTenant},${"desk-"+otherTenant},'Other desk')`;
      await sql`insert into users (id,email,full_name) values
        (${userId},${userId+"@example.invalid"},'Desk user'),(${adminId},${adminId+"@example.invalid"},'Desk admin')`;
      await sql`insert into tenant_memberships (tenant_id,user_id,role,status) values
        (${tenantId},${userId},'viewer','ACTIVE'),(${tenantId},${adminId},'admin','ACTIVE'),
        (${otherTenant},${userId},'viewer','ACTIVE')`;
    } finally {
      await sql.end();
    }
    db = createAppDbClient(cluster.appUrl, "development");
  });

  afterAll(async () => {
    await db?.close();
    await cluster?.stop();
  });

  it("isolates data by account and tenant, rejects forgery, and detects stale writes", async () => {
    expect((await loadPersonalDesk(db.db, actor)).revision).toBe(0);
    await savePersonalDesk(db.db, actor, data);
    expect((await loadPersonalDesk(db.db, actor)).document.priorities).toEqual(["Private priority"]);
    expect((await loadPersonalDesk(db.db, admin)).revision).toBe(0);
    expect((await loadPersonalDesk(db.db, { ...actor, tenantId: otherTenant })).revision).toBe(0);
    await expect(savePersonalDesk(db.db, admin, data)).rejects.toThrow(/account changed/);
    const raw = await withTenantContext(db.db, { tenantId, userId: adminId, actorRole: "authenticated" },
      tx => tx.select().from(personalOperatingDesks));
    expect(raw).toEqual([]);
    await expect(withTenantContext(db.db, { tenantId, userId: adminId, actorRole: "authenticated" },
      tx => tx.insert(personalOperatingDesks).values({ tenantId, userId, revision: 3, document: {} }),
    )).rejects.toThrow();
    const competing = await Promise.allSettled([
      savePersonalDesk(db.db, actor, { ...data, revision: 1 }),
      savePersonalDesk(db.db, actor, { ...data, revision: 1 }),
    ]);
    expect(competing.filter(row => row.status === "fulfilled")).toHaveLength(1);
    expect((await loadPersonalDesk(db.db, actor)).revision).toBe(2);
  });
});
