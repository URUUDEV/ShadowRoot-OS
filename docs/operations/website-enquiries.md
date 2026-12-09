# Website enquiries integration (`shadowroot.website-intake.v1`)

The public website submits visitor enquiries to its same-origin server endpoint, signs the serialized JSON payload with HMAC-SHA256 (`v1=<hex>`), and forwards it to the OS route `POST /api/v1/intake/website-submissions`. The OS transaction creates a tenant-scoped `website_enquiries` record and an immutable `audit_logs` receipt event atomically, acknowledging only after commit.

## Frozen Machine Contract

- **Endpoint**: `POST <OS base URL>/api/v1/intake/website-submissions` (`runtime = "nodejs"`)
- **Headers**:
  - `Content-Type: application/json` (requests exceeding `16_384` raw bytes are rejected with `413`)
  - `X-Shadowroot-Timestamp`: whole Unix seconds as a decimal string (validated within `±300s` replay window; millisecond timestamps are rejected with `401`)
  - `X-Shadowroot-Idempotency-Key`: UUID v4 matching `body.idempotencyKey`
  - `X-Shadowroot-Signature`: `v1=<lowercase HMAC-SHA256 hex>` over `<timestampSeconds>.<exact raw UTF-8 JSON bytes>` using the configured secret as a UTF-8 key string
- **Payload Fields**: `idempotencyKey`, `submissionType` (`GENERAL_INQUIRY | SECURITY_ASSESSMENT | INCIDENT_RESPONSE | PARTNERSHIP`), `fullName`, `email`, optional `company`, optional `phone`, `subject`, `message`, `sourcePath`, optional `utm` (`source`, `medium`, `campaign`), and `submittedAt` (UTC ISO-8601, accepted up to 24 hours old for legitimate retries of unchanged content). Extra fields including `tenantId` and `consent` are rejected (`400`).
- **Responses**:
  - `201`: `{ received: true, submissionId, reference: "SUB-..." }`
  - `200` (idempotent duplicate): `{ received: true, duplicate: true, submissionId, reference }`
  - `409` (same `idempotencyKey` with altered payload): generic conflict error

## Configure and Activate

1. Ensure Drizzle migrations (`0000`–`0005`, including `0004_absurd_imperial_guard`) are applied to the target PostgreSQL database.
2. Configure server-only `WEBSITE_INTAKE_TENANT_ID` to the real, active business tenant UUID. Never accept tenant IDs from external callers or the browser.
3. Configure matching 64-hex signing secrets in private server environment settings: `WEBSITE_INTAKE_SECRET` on the OS and `SHADOWROOT_WEBSITE_INTAKE_SECRET` on the website server. Never place intake secrets in `NEXT_PUBLIC_*`, Git, or logs.
4. Sign in as an owner or admin on `/dashboard/website-enquiries` (`enquiries:read` / `enquiries:write` RBAC permissions) to review incoming records and update triage statuses.

## Verification

`npm run typecheck`, `npm run lint`, `npm run security:secrets`, `npm run test:unit`, `npm run test:integration`, and `npm run build` verify signature verification, Unicode/whitespace raw-byte hashing, seconds-vs-milliseconds rejection, 24-hour retry tolerance, concurrent idempotency, altered-payload conflict, rollback on audit/storage failure, tenant/RBAC isolation, and PII-free audit metadata.
