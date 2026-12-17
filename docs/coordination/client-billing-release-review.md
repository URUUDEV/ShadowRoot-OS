# Client billing workspace — local release review

This phase follows the commercial-proposal build in local commit `427baf0`. The owner selected admin-approved access, private payment instructions and customer email delivery through Resend. The verified sender/domain is still to be supplied. This is a local implementation, not an operational production billing service.

## Customer and administrator flow

1. A customer signs in at `/client/login` using an existing verified account. An administrator links that account UUID to the correct client at `/dashboard/billing`. Email matching never grants workspace access. Enrolled MFA is honoured. Revocation takes effect on subsequent operations and suppresses queued email.
2. An administrator issues an approved, unexpired quotation revision with resolved costs, an associated client/project and explicit Zambia due dates. The client reviews scope, exclusions, terms and the entire schedule before accepting. Acceptance freezes a canonical, hashed snapshot and creates the exact instalment invoices atomically. Repeated acceptance does not create duplicate invoices.
3. Customers see their own projects, invoices, verified receipts, support requests and email preferences. Invoice print/save-PDF uses the same client-scoped records. Payment instructions remain private. A submitted transaction reference is only a payment report: it does not mark an invoice paid.
4. An administrator with privileged MFA verifies the payment against a statement and allocates the exact amount to outstanding invoices. The server prevents duplicate transaction verification, over-allocation and concurrent duplicate receipts. A verified deposit is required before work starts; extended plans also require an administrator-confirmed external signed agreement. Completion requires the account to be fully paid. Existing project-status endpoints and database triggers enforce these gates for billing-controlled projects.
5. Internal reminders cover seven/three days before, due day and three/seven days overdue, using Zambia calendar dates. They do not suspend service. Customer emails require the client's opt-in; payment and access changes are audited. Financial amendments, credit notes and refunds require a separate reviewed workflow: this phase deliberately locks accepted prices and schedules rather than rewriting history.

## Resend configuration — prepared, disabled

Use OS server-side environment settings only. Keep all real keys out of source, chat and public website configuration. The public website's signed intake contract and existing secrets do not change.

| Setting | Required value |
| --- | --- |
| `BILLING_EMAIL_ENABLED` | Keep `false` until release checks and sender verification complete; set `true` only for deliberate activation. |
| `BILLING_EMAIL_TENANT_ID` | Exact internal billing tenant UUID, selected server-side. |
| `BILLING_EMAIL_FROM` | Plain email address on the user-supplied verified domain, e.g. `billing@YOUR-DOMAIN`. The renderer adds the Shadowroot display name. |
| `BILLING_EMAIL_REPLY_TO` | `shadowrootsec@gmail.com`, unless the owner supplies another monitored address. |
| `BILLING_PORTAL_BASE_URL` | Released HTTPS OS origin, with no path, credentials, query or fragment. |
| `RESEND_API_KEY` | Private Resend sending key scoped to the verified sender domain where available. |
| `RESEND_WEBHOOK_SECRET` | Private `whsec_...` secret for this OS webhook endpoint. |
| `CRON_SECRET` | Independently generated random secret, at least 32 characters. |

Add the domain in Resend, publish the exact DNS records it provides, and wait for verification. Check SPF/DKIM and align DMARC with the domain's existing mail configuration; do not replace unrelated DNS records blindly. Gmail is the reply-to address, not the authenticated sender. Follow [Resend domain setup](https://resend.com/docs/dashboard/domains/introduction).

Create a webhook at `https://YOUR-OS-ORIGIN/api/webhooks/resend` for `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained` and `email.failed`. The route verifies the exact raw request with Svix before accepting events, deduplicates event IDs and reconciles events received before the send response. Bounces and complaints suppress later mail to that tenant/recipient. See [raw webhook verification](https://resend.com/docs/webhooks/verify-webhooks-requests).

Delivery uses a durable outbox, frozen email content, a stable provider idempotency key, database claims and bounded retries. Provider acceptance is distinct from delivery. Automatic retries stop after eight attempts or 23 hours from first attempt; `UNCERTAIN` requires administrator investigation in Resend before any manual retry. Resend's [idempotency window is 24 hours](https://resend.com/docs/dashboard/emails/idempotency-keys). Opt-out suppresses queued messages; a request already handed to the provider cannot be recalled. Paid or changed reminder balances are suppressed before sending.

## Scheduler — configuration example, not activated

The protected `GET /api/internal/billing-mail` queues due reminders and dispatches at most five messages per request. It fails closed without the private bearer secret and complete enabled email configuration. Admins can also queue/review reminders and dispatch from the billing page.

After activation approval, configure a trusted scheduler to invoke the released endpoint every 15 minutes with `Authorization: Bearer <CRON_SECRET>`. If using Vercel Cron, merge the following into the existing web deployment configuration, rather than overwriting other settings, and confirm the target plan supports that schedule:

```json
{"crons":[{"path":"/api/internal/billing-mail","schedule":"*/15 * * * *"}]}
```

Do not store the bearer value in this file. Set `CRON_SECRET` privately in the deployment environment. No scheduler entry is active in this build. Monitor response status, outbox age, uncertain deliveries and suppression; do not log message bodies, recipient addresses, transaction references or secrets. The single-tenant mail configuration must match the intended OS tenant.

## Migration and rollout gate

Review and apply pending migrations in order, including `0012_commercial_proposals.sql` and `0015_client_billing.sql`, using the repository's existing migration process and a verified backup/recovery plan. Check the actual environment journal first. Migration 0015 follows the runtime repair (0013) and internal acceptance (0014). It adds FORCE-RLS billing tables, restricted runtime grants, immutable financial-history triggers and project-start gates. Client context has no access to operator-only tables; mail dispatch has no financial-write privileges.

The verified linked project is `shadowroot-os-preview`, root `apps/web`. Do not assume this is the eventual production domain. The owner's earlier brief states: “Do not activate production payment processing or deploy irreversible changes without approval.” That approval remains pending. No migration has been applied to an existing environment, no OS deployment or push has occurred, and no live email/payment has been created in this phase. Public website 3.17 remains unchanged; publish portal links only after the OS release succeeds.

Before enabling email, verify a real test account's sign-in and assigned workspace on the released OS, select a controlled recipient, confirm acceptance/invoice isolation, approve a test delivery, check its signed delivery event and opt-out, then activate the scheduler. Do not use customer records or send unsolicited test mail. Sender/domain details alone do not activate anything.

## Verification evidence

Typecheck and lint pass. Full local suites pass: **44 unit tests and 35 integration tests**, including acceptance idempotency, canonical snapshots, tenant/client isolation, immutable records, manual reconciliation concurrency, MFA, project-start restrictions, signed webhooks, retry keys, suppression and revocation. Integration tests use isolated PostgreSQL clusters; they do not connect to the existing database. Production build passes.

Synthetic browser fixtures exercise the actual React components through mocked transport: acceptance, payment reporting, administrator verification, receipt display and support. Six representative views pass WCAG axe scans and overflow checks at 390px and 1440px. The invoice fixture denies an unrelated invoice ID and generates a reviewed print preview. This is not verification of a real Supabase login, live Resend delivery or production database state.

Local review assets are in the Codex workspace `outputs/Shadowroot-Billing-*`: client/admin screenshots, accessible email preview, synthetic invoice PDF and browser verification JSON. No real payment instructions or personal customer data appear in them. Existing production dependency audit reports two moderate BullMQ/semver advisories; no unrelated dependency upgrade is bundled into this feature.
