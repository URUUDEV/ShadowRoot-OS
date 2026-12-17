import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHmac, randomUUID } from "node:crypto";
import postgres from "postgres";
import {
  createAppDbClient,
  withTenantContext,
  websiteEnquiries,
} from "@shadowroot/db";
import {
  convertWebsiteEnquiryToClientProject,
  ForbiddenError,
  listWebsiteEnquiries,
  updateWebsiteEnquiry,
  WEBSITE_SUBMISSION_TYPES,
  type ActorPrincipal,
} from "../index.js";
import {
  startPostgresTestCluster,
  type PostgresTestCluster,
} from "../../../db/src/__tests__/pg-test-harness.js";
import { handleWebsiteIntake } from "../../../../apps/web/src/lib/website-intake.js";

describe("Website intake v1 and operator inbox", () => {
  let cluster: PostgresTestCluster;
  let handle: ReturnType<typeof createAppDbClient>;
  const tenant = randomUUID();
  const otherTenant = randomUUID();
  const user = randomUUID();
  const otherUser = randomUUID();
  const actor: ActorPrincipal = {
    tenantId: tenant,
    userId: user,
    actorType: "user",
    role: "owner",
    aal: "aal2",
  };
  // 64-char hex secret used strictly as a UTF-8 key string (matches website adapter)
  const secret =
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

  function makePayload(overrides: Record<string, unknown> = {}) {
    return {
      idempotencyKey: randomUUID(),
      submissionType: "SECURITY_ASSESSMENT",
      fullName: "Ada Lovelace",
      email: "ada@example.invalid",
      company: "Analytical Engines Ltd",
      phone: "+44 20 7946 0000",
      subject: "Cloud & Kubernetes security review",
      message:
        "Requesting an external and Kubernetes posture assessment for Q1.",
      sourcePath: "/contact",
      utm: { source: "website", medium: "organic", campaign: "q1-assessment" },
      submittedAt: new Date().toISOString(),
      ...overrides,
    };
  }

  function makeRequest(
    payload: unknown,
    opts?: {
      rawBody?: string;
      timestamp?: string;
      signature?: string;
      idempotencyHeader?: string;
      contentType?: string;
    }
  ) {
    const raw = opts?.rawBody ?? JSON.stringify(payload);
    const timestamp =
      opts?.timestamp ?? String(Math.floor(Date.now() / 1000));
    const sigHex = createHmac("sha256", Buffer.from(secret, "utf8"))
      .update(Buffer.from(`${timestamp}.`, "utf8"))
      .update(Buffer.from(raw, "utf8"))
      .digest("hex");
    const signature = opts?.signature ?? `v1=${sigHex}`;
    const bodyIdKey =
      typeof payload === "object" && payload !== null && "idempotencyKey" in payload
        ? String((payload as { idempotencyKey: unknown }).idempotencyKey)
        : randomUUID();
    const idempotencyHeader = opts?.idempotencyHeader ?? bodyIdKey;

    return new Request("http://localhost/api/v1/intake/website-submissions", {
      method: "POST",
      headers: {
        "Content-Type": opts?.contentType ?? "application/json",
        "X-Shadowroot-Timestamp": timestamp,
        "X-Shadowroot-Idempotency-Key": idempotencyHeader,
        "X-Shadowroot-Signature": signature,
      },
      body: raw,
    });
  }

  const send = (req: Request) =>
    handleWebsiteIntake(req, {
      secret,
      tenantId: tenant,
      getDb: () => handle.db,
    });

  beforeAll(async () => {
    cluster = await startPostgresTestCluster();
    const admin = postgres(cluster.adminUrl, { max: 1 });
    try {
      await admin`
        insert into tenants (id, slug, name)
        values (${tenant}, 'website-test', 'Website test'),
               (${otherTenant}, 'website-other', 'Other tenant')
      `;
      await admin`
        insert into users (id, email, full_name)
        values (${user}, 'handler@website-test.invalid', 'Primary Handler'),
               (${otherUser}, 'outsider@other-tenant.invalid', 'Other Tenant User')
      `;
      await admin`
        insert into tenant_memberships (tenant_id, user_id, role, status)
        values (${tenant}, ${user}, 'owner', 'ACTIVE'),
               (${otherTenant}, ${otherUser}, 'owner', 'ACTIVE')
      `;
    } finally {
      await admin.end();
    }
    handle = createAppDbClient(cluster.appUrl, "development");
  });

  afterAll(async () => {
    await handle?.close();
    await cluster?.stop();
  });

  it("verifies raw-body HMAC (UTF-8 key + Unicode/whitespace) and rejects bad/stale/ms/unprefixed signatures", async () => {
    const payload = makePayload({
      fullName: "Zo� M�ller - Ops",
      message: "Need Unicode-safe   HMAC verification over exact raw JSON bytes.",
    });
    // Non-canonical whitespace formatting preserved in exact raw bytes
    const rawWithWhitespace = JSON.stringify(payload, null, 2) + "\n";

    // Reject 13-digit milliseconds timestamp
    const msTimestamp = String(Date.now());
    expect(
      (await send(makeRequest(payload, { timestamp: msTimestamp }))).status
    ).toBe(401);

    // Reject stale (>300s) seconds timestamp
    const staleSec = String(Math.floor(Date.now() / 1000) - 600);
    expect(
      (await send(makeRequest(payload, { timestamp: staleSec }))).status
    ).toBe(401);

    // Reject unprefixed hex HMAC signature
    const unprefixed = createHmac("sha256", Buffer.from(secret, "utf8"))
      .update(`${Math.floor(Date.now() / 1000)}.${rawWithWhitespace}`)
      .digest("hex");
    expect(
      (
        await send(
          makeRequest(payload, {
            rawBody: rawWithWhitespace,
            signature: unprefixed,
          })
        )
      ).status
    ).toBe(401);

    // Reject hex-decoded key assumption (must use UTF-8 string key, not Buffer.from(secret, 'hex'))
    const nowSec = String(Math.floor(Date.now() / 1000));
    const wrongKeyHex = createHmac("sha256", Buffer.from(secret, "hex"))
      .update(`${nowSec}.${rawWithWhitespace}`)
      .digest("hex");
    expect(
      (
        await send(
          makeRequest(payload, {
            rawBody: rawWithWhitespace,
            timestamp: nowSec,
            signature: `v1=${wrongKeyHex}`,
          })
        )
      ).status
    ).toBe(401);

    // Reject invalid signature
    expect(
      (
        await send(
          makeRequest(payload, { signature: `v1=${"0".repeat(64)}` })
        )
      ).status
    ).toBe(401);

    // Valid raw-body UTF-8 HMAC with Unicode and extra whitespace succeeds
    const validRes = await send(
      makeRequest(payload, { rawBody: rawWithWhitespace })
    );
    expect(validRes.status).toBe(201);
    const validBody = (await validRes.json()) as {
      received: boolean;
      submissionId: string;
      reference: string;
    };
    expect(validBody.received).toBe(true);
    expect(validBody.submissionId).toBe(payload.idempotencyKey.toLowerCase());
    expect(validBody.reference).toMatch(/^SUB-/);
  });

  it("persists receipts atomically, handles 24h retries, concurrent duplicates, and conflicts", async () => {
    const twelveHoursAgo = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
    const payload = makePayload({ submittedAt: twelveHoursAgo });

    // Concurrent bursts produce exactly one 201 and two 200 duplicates
    const responses = await Promise.all([
      send(makeRequest(payload)),
      send(makeRequest(payload)),
      send(makeRequest(payload)),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 200, 201]);

    const receipts = (await Promise.all(responses.map((r) => r.json()))) as Array<{
      received: boolean;
      duplicate?: boolean;
      submissionId: string;
      reference: string;
    }>;
    expect(new Set(receipts.map((r) => r.reference)).size).toBe(1);
    expect(receipts.every((r) => r.received && r.reference.startsWith("SUB-"))).toBe(true);

    // Retry later with original 12h-old submittedAt and fresh header timestamp -> 200 duplicate
    const retryRes = await send(makeRequest(payload));
    expect(retryRes.status).toBe(200);
    const retryJson = (await retryRes.json()) as {
      received: boolean;
      duplicate: boolean;
      submissionId: string;
    };
    expect(retryJson.received).toBe(true);
    expect(retryJson.duplicate).toBe(true);
    expect(retryJson.submissionId).toBe(payload.idempotencyKey.toLowerCase());

    // Altered payload with same idempotencyKey -> 409 conflict
    const conflictRes = await send(
      makeRequest({ ...payload, subject: "Altered conflicting subject" })
    );
    expect(conflictRes.status).toBe(409);
  });

  it("rejects mismatched idempotency headers, tenantId, extra fields, and oversized bodies", async () => {
    const valid = makePayload();
    // Mismatched X-Shadowroot-Idempotency-Key header
    expect(
      (
        await send(
          makeRequest(valid, { idempotencyHeader: randomUUID() })
        )
      ).status
    ).toBe(400);

    // Oversized (>16 KiB) raw body
    expect(
      (
        await send(
          makeRequest(makePayload({ message: "a".repeat(20_000) }))
        )
      ).status
    ).toBe(413);

    // Extra forbidden fields / invalid fields
    const malformedCases = [
      makePayload({ tenantId: otherTenant }),
      makePayload({ consent: true }),
      makePayload({ email: "not-an-email" }),
      makePayload({ fullName: "A" }),
      makePayload({ subject: "Hi" }),
      makePayload({ message: "Short" }),
      makePayload({ sourcePath: "https://evil.example/phish" }),
      makePayload({
        submittedAt: new Date(Date.now() - 25 * 3600 * 1000).toISOString(),
      }),
    ];
    for (const bad of malformedCases) {
      expect((await send(makeRequest(bad))).status).toBe(400);
    }
  });

  it("supports all four submission categories and rolls back on audit/storage failure", async () => {
    for (const submissionType of WEBSITE_SUBMISSION_TYPES) {
      const payload = makePayload({ submissionType });
      const res = await send(makeRequest(payload));
      expect(res.status).toBe(201);
    }

    // Force an audit_logs failure inside Postgres to prove transactional rollback
    const rollbackKey = randomUUID();
    const admin = postgres(cluster.adminUrl, { max: 1 });
    try {
      await admin`
        CREATE OR REPLACE FUNCTION test_fail_audit_fn() RETURNS trigger AS $$
        BEGIN
          RAISE EXCEPTION 'simulated audit storage failure';
        END;
        $$ LANGUAGE plpgsql;
      `;
      await admin`
        CREATE TRIGGER test_fail_audit_trigger
        BEFORE INSERT ON public.audit_logs
        FOR EACH ROW
        WHEN (NEW.event_type = 'website_enquiry.received')
        EXECUTE FUNCTION test_fail_audit_fn();
      `;

      const res = await send(makeRequest(makePayload({ idempotencyKey: rollbackKey })));
      expect(res.status).toBe(503);
      const errBody = await res.text();
      expect(errBody).not.toContain("simulated audit");
      expect(errBody).not.toContain(secret);
    } finally {
      await admin`DROP TRIGGER IF EXISTS test_fail_audit_trigger ON public.audit_logs;`;
      await admin`DROP FUNCTION IF EXISTS test_fail_audit_fn();`;
      await admin.end();
    }

    const inbox = await listWebsiteEnquiries(handle.db, actor);
    expect(
      inbox.some((row) => row.reference === `SUB-${rollbackKey.toUpperCase()}`)
    ).toBe(false);
    // Double-check table row count didn't store rollbackKey
    const stored = await withTenantContext(
      handle.db,
      { tenantId: tenant, actorRole: "authenticated" },
      (tx) =>
        tx.execute(
          `select count(*)::int as c from website_enquiries where submission_id = '${rollbackKey}'`
        )
    );
    expect((stored[0] as { c: number }).c).toBe(0);
  });

  it("isolates tenants, enforces RBAC, keeps PII out of audit logs, and fails closed", async () => {
    const rows = await listWebsiteEnquiries(handle.db, actor);
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(
      await listWebsiteEnquiries(handle.db, { ...actor, tenantId: otherTenant })
    ).toHaveLength(0);

    for (const role of ["viewer", "engineer", "analyst", "security_lead"] as const) {
      await expect(
        listWebsiteEnquiries(handle.db, { ...actor, role })
      ).rejects.toMatchObject({ statusCode: 403 });
    }

    await expect(
      updateWebsiteEnquiry(
        handle.db,
        { ...actor, tenantId: otherTenant },
        { id: rows[0]!.id, status: "CONTACTED" }
      )
    ).rejects.toMatchObject({ statusCode: 403 });

    await updateWebsiteEnquiry(handle.db, actor, {
      id: rows[0]!.id,
      status: "REVIEWING",
    });
    expect(
      (await listWebsiteEnquiries(handle.db, actor)).find(
        (r) => r.id === rows[0]!.id
      )?.status
    ).toBe("REVIEWING");

    // Raw query without tenant context returns 0 rows (FORCE RLS)
    expect(await handle.db.select().from(websiteEnquiries)).toHaveLength(0);

    // Worker role has zero access to website_enquiries
    const worker = postgres(cluster.workerUrl);
    try {
      await expect(
        worker`select * from website_enquiries`
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await worker.end();
    }

    // No visitor PII in audit_logs metadata
    const audits = await withTenantContext(
      handle.db,
      { tenantId: tenant, actorRole: "authenticated" },
      (tx) =>
        tx.execute(
          "select metadata from audit_logs where event_type like 'website_enquiry.%'"
        )
    );
    expect(JSON.stringify(audits)).not.toContain("ada@example.invalid");

    // Fail-closed 503 when intake secret/tenant are absent
    const unavailable = await handleWebsiteIntake(
      makeRequest(makePayload()),
      { getDb: () => { throw new Error("Must not connect"); } }
    );
    expect(unavailable.status).toBe(503);
  });

  it("supports coordinated follow-up workflow: context extraction, handler assignment, next action, contact notes, closure, and verification-record isolation", async () => {
    // 1. Clearly labelled synthetic verification test is auto-flagged and blocked from customer conversion
    const syntheticPayload = makePayload({
      submissionType: "GENERAL_INQUIRY",
      subject: "[SYNTHETIC VERIFICATION] Website 3.13 intake check",
      message:
        "Synthetic verification enquiry for coordinated inbox workflow check. Do not treat as customer lead.",
    });
    const synthRes = await send(makeRequest(syntheticPayload));
    expect(synthRes.status).toBe(201);
    const synthReceipt = (await synthRes.json()) as { reference: string };

    // 2. Customer Academy/Project enquiry carrying Website 3.6/3.7/3.12 message lines
    const customerPayload = makePayload({
      submissionType: "GENERAL_INQUIRY",
      sourcePath: "/academy",
      fullName: "Chanda Mwale",
      email: "chanda.synthetic@example.invalid",
      subject: "Team automation workshop & cloud starter",
      message: [
        "Programme: Automation & Responsible AI (ZMW950)",
        "Starting point: Cloud essentials",
        "Related services: AI & Automation; Cloud & Infrastructure",
        "Looking to train 6 operations staff and scope an internal workflow pilot.",
      ].join("\n"),
    });
    const custRes = await send(makeRequest(customerPayload));
    expect(custRes.status).toBe(201);
    const custReceipt = (await custRes.json()) as { reference: string };

    const inbox = await listWebsiteEnquiries(handle.db, actor);
    const synthRow = inbox.find((r) => r.reference === synthReceipt.reference)!;
    const custRow = inbox.find((r) => r.reference === custReceipt.reference)!;

    expect(synthRow.isVerificationTest).toBe(true);
    expect(custRow.isVerificationTest).toBe(false);
    expect(custRow.kind).toBe("ACADEMY");
    expect(custRow.structuredContext).toEqual({
      academyProgramme: "Automation & Responsible AI (ZMW950)",
      startingPoint: "Cloud essentials",
      relatedServices: "AI & Automation; Cloud & Infrastructure",
    });

    // Verification record cannot be converted into a live client/project
    await expect(
      convertWebsiteEnquiryToClientProject(handle.db, actor, synthRow.id)
    ).rejects.toThrow(ForbiddenError);

    // Cross-tenant assignee is rejected
    await expect(
      updateWebsiteEnquiry(handle.db, actor, {
        id: custRow.id,
        assigneeUserId: otherUser,
      })
    ).rejects.toMatchObject({ statusCode: 404 });

    // Assign active tenant handler, record next action + due date + contact notes
    await updateWebsiteEnquiry(handle.db, actor, {
      id: custRow.id,
      status: "CONTACTED",
      assigneeUserId: user,
      nextAction: "Send written pilot scope & Academy cohort outline",
      nextActionDueAt: "2026-12-18",
      triageNotes: "Spoke via phone; confirmed 6 learners and Q1 cloud pilot budget.",
    });

    // Close enquiry with documented outcome
    await updateWebsiteEnquiry(handle.db, actor, {
      id: custRow.id,
      status: "CLOSED",
      closureReason: "Written proposal shared; awaiting Q1 board sign-off.",
    });

    const updatedInbox = await listWebsiteEnquiries(handle.db, actor);
    const closedLead = updatedInbox.find((r) => r.id === custRow.id)!;
    expect(closedLead.status).toBe("CLOSED");
    expect(closedLead.assigneeUserId).toBe(user);
    expect(closedLead.assigneeName).toBe("Primary Handler");
    expect(closedLead.nextAction).toBe(
      "Send written pilot scope & Academy cohort outline"
    );
    expect(closedLead.nextActionDueAt).toBeTruthy();
    expect(closedLead.lastContactedAt).toBeTruthy();
    expect(closedLead.triageNotes).toContain("6 learners");
    expect(closedLead.closureReason).toContain("Written proposal shared");

    // Audit log remains strictly free of visitor PII and free-text triage notes
    const triageAudits = await withTenantContext(
      handle.db,
      { tenantId: tenant, actorRole: "authenticated" },
      (tx) =>
        tx.execute(
          "select metadata from audit_logs where event_type = 'website_enquiry.triage_updated'"
        )
    );
    const serializedAudits = JSON.stringify(triageAudits);
    expect(serializedAudits).not.toContain("chanda.synthetic@example.invalid");
    expect(serializedAudits).not.toContain("6 learners");
  });
});
