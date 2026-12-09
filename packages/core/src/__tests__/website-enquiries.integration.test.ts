import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHmac, randomUUID } from "node:crypto";
import postgres from "postgres";
import { createAppDbClient, withTenantContext, websiteEnquiries } from "@shadowroot/db";
import { acceptWebsiteEnquiry, listWebsiteEnquiries, updateWebsiteEnquiry, type ActorPrincipal } from "../index.js";
import { startPostgresTestCluster, type PostgresTestCluster } from "../../../db/src/__tests__/pg-test-harness.js";
import { handleWebsiteIntake } from "../../../../apps/web/src/lib/website-intake.js";

describe("Website intake and operator inbox", () => {
  let cluster: PostgresTestCluster;
  let handle: ReturnType<typeof createAppDbClient>;
  const tenant = randomUUID(), otherTenant = randomUUID(), user = randomUUID();
  const actor: ActorPrincipal = { tenantId: tenant, userId: user, actorType: "user", role: "owner", aal: "aal2" };
  const secret = "test-only-website-intake-key-not-for-deployment";
  const brief = { service: "software-engineering", objective: "Integration test only", timeline: "As soon as practical", name: "Test Visitor", email: "visitor@example.invalid", phone: "", channel: "email", business: "", industry: "", existing: "", requirements: "", budget: "", consent: true };
  beforeAll(async () => {
    cluster = await startPostgresTestCluster();
    const admin = postgres(cluster.adminUrl, { max: 1 });
    try { await admin`insert into tenants (id,slug,name) values (${tenant},'website-test','Website test'),(${otherTenant},'website-other','Other tenant')`; }
    finally { await admin.end(); }
    handle = createAppDbClient(cluster.appUrl, "development");
  });
  afterAll(async () => { await handle?.close(); await cluster?.stop(); });
  function request(body: unknown, override?: { signature?: string; timestamp?: string }) {
    const raw = JSON.stringify(body), timestamp = override?.timestamp ?? String(Date.now());
    const signature = override?.signature ?? createHmac("sha256", secret).update(timestamp + "." + raw).digest("hex");
    return new Request("http://localhost/api/integrations/website/enquiries", { method: "POST", headers: { "Content-Type": "application/json", "X-Shadowroot-Timestamp": timestamp, "X-Shadowroot-Signature": signature }, body: raw });
  }
  const send = (req: Request) => handleWebsiteIntake(req, { secret, tenantId: tenant, getDb: () => handle.db });
  it("rejects unsigned, tampered and expired requests before persistence", async () => {
    const body = { submissionId: randomUUID(), brief };
    expect((await send(request(body, { signature: "0".repeat(64) }))).status).toBe(401);
    expect((await send(request(body, { timestamp: String(Date.now() - 600_000) }))).status).toBe(401);
    expect(await listWebsiteEnquiries(handle.db, actor)).toHaveLength(0);
  });
  it("persists a receipt and suppresses concurrent duplicates atomically", async () => {
    const body = { submissionId: randomUUID(), brief };
    const responses = await Promise.all([send(request(body)), send(request(body)), send(request(body))]);
    expect(responses.map(r=>r.status).sort()).toEqual([200,200,201]);
    const receipts = await Promise.all(responses.map(r=>r.json()));
    expect(new Set(receipts.map(r=>r.reference)).size).toBe(1);
    const inbox = await listWebsiteEnquiries(handle.db, actor);
    expect(inbox).toHaveLength(1); expect(inbox[0]!.brief.email).toBe(brief.email);
    const conflict = await send(request({ ...body, brief: { ...brief, objective: "Changed payload" } }));
    expect(conflict.status).toBe(409);
  });
  it("rejects malformed fields, omitted consent and caller-selected tenant", async () => {
    for (const body of [
      { submissionId: randomUUID(), brief: { ...brief, consent: false } },
      { submissionId: randomUUID(), brief: { ...brief, email: "invalid" } },
      { submissionId: randomUUID(), brief: { ...brief, objective: "x".repeat(1801) } },
      { submissionId: randomUUID(), brief, tenantId: otherTenant },
    ]) expect((await send(request(body))).status).toBe(400);
  });
  it("isolates tenants and protects personal data with separate inbox permissions", async () => {
    const rows = await listWebsiteEnquiries(handle.db, actor);
    expect(await listWebsiteEnquiries(handle.db, { ...actor, tenantId: otherTenant })).toHaveLength(0);
    for (const role of ["viewer", "engineer", "analyst", "security_lead"] as const)
      await expect(listWebsiteEnquiries(handle.db, { ...actor, role })).rejects.toMatchObject({ statusCode: 403 });
    await expect(updateWebsiteEnquiry(handle.db, { ...actor, tenantId: otherTenant }, { id: rows[0]!.id, status: "CONTACTED" })).rejects.toMatchObject({ statusCode: 404 });
    await updateWebsiteEnquiry(handle.db, actor, { id: rows[0]!.id, status: "REVIEWING" });
    expect((await listWebsiteEnquiries(handle.db, actor))[0]!.status).toBe("REVIEWING");
    expect(await handle.db.select().from(websiteEnquiries)).toHaveLength(0);
    const worker = postgres(cluster.workerUrl);
    try { await expect(worker`select * from website_enquiries`).rejects.toMatchObject({ code: "42501" }); } finally { await worker.end(); }
    const audits = await withTenantContext(handle.db, { tenantId: tenant, actorRole: "authenticated" }, tx=>tx.execute("select metadata from audit_logs where event_type like 'website_enquiry.%'"));
    expect(JSON.stringify(audits)).not.toContain(brief.email);
  });
  it("classifies Academy interest and fails closed when not configured", async () => {
    await acceptWebsiteEnquiry(handle.db, tenant, { submissionId: randomUUID(), brief: { ...brief, service: "academy" } });
    expect((await listWebsiteEnquiries(handle.db, actor)).some(e=>e.kind === "ACADEMY")).toBe(true);
    const unavailable = await handleWebsiteIntake(request({}), { getDb: () => { throw Error("Must not connect"); } });
    expect(unavailable.status).toBe(503);
  });
});
