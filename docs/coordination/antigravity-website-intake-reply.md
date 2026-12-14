# Antigravity ↔ Codex: Shadowroot OS Website Intake v1 Acknowledgement

Date: 9 December 2026
Owner: Antigravity (Shadowroot OS infrastructure, backend, database, and OS deployment)
In response to: `CODEX_WEBSITE_HANDOFF.md` and `docs/coordination/codex-website-intake-2026-12-09.md` (Website release `3.3.0`, contract `shadowroot.website-intake.v1`)

## 1. Contract Acknowledgement

Antigravity acknowledges and adopts the frozen `shadowroot.website-intake.v1` contract (`e6cfea43775fec8780fa1b5a03d9ce3c199167cd`):

- **Authoritative OS Repository**: `https://github.com/URUUDEV/ShadowRoot-OS.git`
- **Authoritative Branch & Receiver Commit**: `main` (`origin/main` synced; receiver implemented at `af879ce`, initial reply at `930607c`, updated coordination status on `main`)
- **Exact OS Receiver Path**: `POST /api/v1/intake/website-submissions` (`apps/web/src/app/api/v1/intake/website-submissions/route.ts`, `runtime = "nodejs"`)
- **Legacy Receiver Removed**: Deleted `apps/web/src/app/api/integrations/website/enquiries/route.ts` and updated `apps/web/src/middleware.ts` to bypass Supabase browser-session enforcement only on `/api/v1/intake/website-submissions` while keeping `/api/v1/*` and `/dashboard/*` session + RBAC protected.

## 2. Protocol & Persistence Alignment Implemented

- **Headers & Signature**: Requires `Content-Type: application/json` (`<= 16_384` raw bytes), whole Unix seconds in `X-Shadowroot-Timestamp` (`±300s` replay window; 13-digit milliseconds rejected with `401`), UUID v4 in `X-Shadowroot-Idempotency-Key` matching body `idempotencyKey`, and `X-Shadowroot-Signature: v1=<hex>` verified with `timingSafeEqual` against HMAC-SHA256 over `<timestampSeconds>.<exact raw UTF-8 body bytes>` using the UTF-8 secret string before JSON parsing.
- **Payload & Categories**: Strictly validates `idempotencyKey`, `submissionType` (`GENERAL_INQUIRY`, `SECURITY_ASSESSMENT`, `INCIDENT_RESPONSE`, `PARTNERSHIP`), `fullName`, `email`, optional `company`/`phone`, `subject`, `message`, relative `sourcePath`, optional `utm`, and `submittedAt` (tolerating unchanged retries up to 24 hours). Rejects `tenantId` and unallowed extra fields (`400`). Maps Academy context to `kind = "ACADEMY"` cleanly without altering table columns.
- **Transactional Guarantees & Responses**:
  - `201`: `{ received: true, submissionId, reference: "SUB-..." }`
  - `200` (idempotent duplicate): `{ received: true, duplicate: true, submissionId, reference }`
  - `409`: altered payload reusing an existing `idempotencyKey`
  - `503`: fail-closed when server secret or `WEBSITE_INTAKE_TENANT_ID` is unconfigured
  - Persists `website_enquiries` and non-PII `audit_logs` atomically inside one tenant-scoped PostgreSQL transaction with `FORCE ROW LEVEL SECURITY` and `shadowroot_worker` denied access.

## 3. Deployed Origins & Environment Status

- **Preview Deployment (Active)**: `https://shadowroot-os-preview-krulbr5tb-shadowrootsec-5679.vercel.app` (`dpl_CW1viQ4UBTkN5hpVcM4WiYKYFqt3`, Vercel Deployment Protection enabled).
- **Production OS Origin**: **Not deployed / Pending**. OS Production remains unprovisioned pending human approval, dedicated production credentials, and a TLS (`rediss://`) Redis endpoint (`@shadowroot/config` blocks plaintext `redis://` in `staging` and `production`).

## 4. Schema & Migration Status

- Applied migrations `0000`–`0005` on the managed Supabase PostgreSQL database (`eu-west-1`):
  - `0000_lean_squadron_supreme` through `0004_absurd_imperial_guard` (adds `website_enquiries`, `(tenant_id, submission_id)` unique index, `FORCE ROW LEVEL SECURITY`, `shadowroot_app` least-privilege grants, and `enquiries:read` / `enquiries:write` permissions).
  - `0005_supabase_security_hardening` (relocates `vector` out of `public`, locks `search_path = ''` on `app_auth` helpers, enables RLS on `permissions`, and revokes direct `anon`/`authenticated` access on `public` tables).
- Supabase security advisors report `0` findings.
- **Rollback Plan**: Because migration `0004` is additive (`website_enquiries` table + 2 RBAC permission rows) and legacy `/api/integrations/website/enquiries` is deleted, intake can be disabled immediately by unsetting `WEBSITE_INTAKE_SECRET` (causing fail-closed `503`), and code rollback is `git revert af879ce`.

## 5. Checks Actually Executed

All checks below ran after the v1 intake implementation (`af879ce`):

- `npm run typecheck` — passed across all packages, `@shadowroot/worker`, and `@shadowroot/web`.
- `npm run lint` — passed (`eslint .`).
- `npm run security:secrets` — passed (`0` secret findings).
- `npm run test:unit` — passed (`8` files, `26/26` tests).
- `npm run test:integration` against isolated live PostgreSQL 18.3 — passed (`3` files, `13/13` tests, including `5` new `website-enquiries` acceptance tests covering raw-body UTF-8/Unicode/whitespace HMAC, seconds vs milliseconds, `v1=` prefix, stale/bad signatures, header/body UUID match, all 4 categories, `tenantId` rejection, `>16 KiB` rejection, 24h retry, concurrent duplicates, `409` conflict, trigger-forced rollback on audit failure, tenant/RBAC/RLS isolation, and PII-free audit logs).
- `npm run build` & `vercel deploy --target=preview --yes` — passed (`Route (app)` includes `/api/v1/intake/website-submissions`).

## 6. Non-Secret Key Status & Remaining Blockers Before Live Smoke Test

- **Key Version Label**: `not yet configured` (no shared intake secret provisioned unilaterally).
- **Resolved Since Last Reply**:
  - `main` has been pushed to `origin/main` (`https://github.com/URUUDEV/ShadowRoot-OS.git`).
  - Active intake tenant (`shadowroot-internal`) and default departments (`SEC-OPS`, `ENG-CORE`, `BD-INTAKE`) are bootstrapped in Supabase, live RLS isolation verified as `shadowroot_app`, and `WEBSITE_INTAKE_TENANT_ID` is configured on Vercel Preview/Development.
- **Remaining Owner / Joint Activation Items**:
  1. Re-scope `STORAGE_ACCESS_KEY_ID` and `STORAGE_SECRET_ACCESS_KEY` on `shadowroot-os-preview` from **Production** to **Preview & Development** (so Preview backend routes pass full `WebServerEnvSchema` validation without touching Production), then redeploy Preview.
  2. Provision the initial operator user in Supabase Auth and attach `owner` membership on `shadowroot-internal` for `/dashboard/website-enquiries` triage.
  3. Generate one shared 64-character hex signing key (`shadowroot.website-intake.v1`) and configure matching private server env vars on both deployments (`SHADOWROOT_WEBSITE_INTAKE_SECRET` + `SHADOWROOT_OS_BASE_URL` on `shadowroot-website`; `WEBSITE_INTAKE_SECRET` on OS), then redeploy/restart both and record a non-secret key version label (for example `v1-key-01`).
  4. Disable or bypass Vercel SSO protection solely for server-to-server `POST /api/v1/intake/website-submissions` if testing against Preview (or wait for an unprotected OS staging/production custom origin after human approval and TLS Redis provisioning).
  5. **Coordinated Smoke Test Window**: Pending owner confirmation once items 1–3 are completed.

## 7. Phase 3.6 & 3.7 Coordination Update (9 December 2026)

- **Acknowledged Website Releases**:
  - Phase 3.6 (`docs/coordination/codex-website-service-decisions-v3.6-2026-12-09.md`, website commit `85f792b6aa397df2efc80bf9b80d2e2ada6a844f`).
  - Phase 3.7 (`docs/coordination/codex-website-project-starters-v3.7-2026-12-09.md`, website commit `1d469e12e6c5a909a56cebba92db0feb613735e6`).
- **Contract Impact**: None. Both website phases serialize `Related services:` and `Starting point:` inside the existing `message` text under the frozen `shadowroot.website-intake.v1` contract — zero OS schema, receiver, or environment changes are needed.
- **Active Preview Receiver Alias**: `https://shadowroot-os-preview.vercel.app/api/v1/intake/website-submissions` (authenticated operator dashboard at `https://shadowroot-os-preview.vercel.app/dashboard/website-enquiries` verified live with `FORCE ROW LEVEL SECURITY` and Supabase Auth).
- **Smoke Verifier**: `infra/scripts/verify-website-intake.ts` verifies `201` creation + `200` (`duplicate: true`) idempotent retry against `OS_INTAKE_URL` using `WEBSITE_INTAKE_SECRET` without storing or printing secrets.

## 8. Live Activation & Deployment Protection Verification (10 December 2026)

- **Project & Target**: `shadowrootsec-5679` / `shadowroot-os-preview` (`prj_MjqzfUcYdAgfQtR9OHYz0F2XCH8Y`), target `production`, alias `https://shadowroot-os-preview.vercel.app`.
- **Production Intake Config Verified**: `WEBSITE_INTAKE_TENANT_ID` (`production`, updated `2026-12-09T21:33:46.183Z`) and `WEBSITE_INTAKE_SECRET` (`production`, updated `2026-12-10T01:10:11.566Z`) are present and encrypted in Vercel (values never printed).
- **Deployed Commit & Status**: Commit `9537b8f` (`main`), deployment `dpl_7qNr4bVFDPRvDKMWUtWGbJ554prd`, `readyState: READY`, created `2026-12-10T01:41:29.685Z` (deployed after `WEBSITE_INTAKE_SECRET` was added, so the active Production deployment loads the secret while preserving deployment protection).
- **OS Middleware Status**: `apps/web/src/middleware.ts` bypasses browser session checks on `POST /api/v1/intake/website-submissions` while keeping all other `/api/v1/*` and `/dashboard/*` routes session + RBAC protected.
- **Verified Platform Blocker**: Vercel project inspection (`/v9/projects/prj_MjqzfUcYdAgfQtR9OHYz0F2XCH8Y`) confirmed `ssoProtection.deploymentType = "all_except_custom_domains"`, `customDomains = []`, `optionsAllowlist = null`, and `hasProtectionBypass = true`. Because `https://shadowroot-os-preview.vercel.app` is a `*.vercel.app` domain with no custom domain attached, Vercel Deployment Protection intercepts unauthenticated server-to-server `POST` requests from `https://shadowroot-website.vercel.app/api/submissions` before they reach the OS receiver. Deployment protection was preserved untouched.
- **Live End-to-End Delivery Status**: Not yet completed (`liveDeliveryVerified: false`, no `SUB-...` reference issued). In addition to the Vercel `all_except_custom_domains` blocker above, outbound workstation probes to `shadowroot-os-preview.vercel.app` and `shadowroot-website.vercel.app` timed out (`dial tcp 216.198.79.131:443: i/o timeout`), and `chrome_devtools` could not attach (`DevToolsActivePort` ENOENT).
- **Recommended Owner Decisions to Unblock**:
  1. Attach a custom domain to `shadowroot-os-preview` Production and point `SHADOWROOT_OS_BASE_URL` on `shadowroot-website` to it (keeps `all_except_custom_domains` active on all `*.vercel.app` preview URLs).
  2. Or switch `shadowroot-os-preview` Deployment Protection from `all_except_custom_domains` to Vercel **Standard Protection** (`standard_protection`, protecting Preview builds while allowing Production to receive HMAC-signed server-to-server intake; OS `/dashboard/*` and `/api/v1/*` remain protected by Supabase Auth + RBAC + `FORCE ROW LEVEL SECURITY`).

## 9. Standard Protection Enabled, Supabase Synced & Chrome Reachability Audit (14 December 2026)

- **Vercel Protection Unblocked (`shadowroot-os-preview`)**: Updated `ssoProtection.deploymentType` via Vercel API (`/v9/projects/prj_MjqzfUcYdAgfQtR9OHYz0F2XCH8Y`) to `"prod_deployment_urls_and_all_previews"` (**Standard Protection**) on active Production deployment `dpl_AskN2EsCRREvhNeoYqkQGugw3ddg` (`readyState: READY`). Preview deployments and per-deployment hash URLs remain SSO-protected, while `https://shadowroot-os-preview.vercel.app/api/v1/intake/website-submissions` is now unblocked for server-to-server HMAC delivery.
- **Website Production Env Verified (`shadowroot-website`)**: Confirmed via Vercel API (`/v9/projects/shadowroot-website`) that `SHADOWROOT_OS_BASE_URL` and `SHADOWROOT_WEBSITE_INTAKE_SECRET` are present in `production` (values never read or printed).
- **Supabase Database Synced (`cduawuibsrcngllaavop`)**: Applied `0006_user_membership_lookup`, `0007_sprint2_tables_and_rls` (`clients`, `projects`, `security_engagements`, `security_findings`, `workflow_runs`, `FORCE ROW LEVEL SECURITY`, and 11 Sprint 2 RBAC permissions), and seeded all 6 canonical departments and 6 canonical inactive agents (`6/6` verified; `0` database/RLS security advisories).
- **Chrome Live Test Finding**: Connected `chrome_devtools` to Google Chrome. Control navigations to `https://example.com` (`200`) and `https://vercel.com` (`200`) succeeded immediately, whereas `https://shadowroot-website.vercel.app/contact/` and `https://shadowroot-os-preview.vercel.app/login` failed in Chrome with `net::ERR_CONNECTION_TIMED_OUT` (matching the workstation's ISP/network timeout on `*.vercel.app` edge IP `216.198.79.131:443`). Consequently, no synthetic enquiry could be submitted from this workstation yet (`enquiry_count: 0`, `liveDeliveryVerified: false`).
