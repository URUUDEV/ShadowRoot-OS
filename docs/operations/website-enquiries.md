# Website enquiries integration

The public website submits to its same-origin `POST /api/enquiries`. Its Node server validates the brief and sends a signed request to the OS route `POST /api/integrations/website/enquiries`. The OS transaction creates a tenant-scoped enquiry and immutable receipt event. The website reports receipt only after the database commits. It does not report email delivery.

## Configure and activate

1. Run the existing Drizzle migration command with the intended environment's `DATABASE_DIRECT_URL`. Migration `0004_absurd_imperial_guard` adds the table, FORCE RLS, explicit grants and inbox permission catalogue entries. Do not apply to another environment's database.
2. Configure the existing OS backing services and login according to local-setup.md. For the Next.js workspace command, supply environment variables to the process or place its private environment file at apps/web/.env.local; a repository-root .env.local is not automatically loaded from the web workspace. Set server-only `WEBSITE_INTAKE_TENANT_ID` to the real, active business tenant UUID. Never accept tenant IDs from the browser.
3. Generate a random 32-byte secret. Set it as `WEBSITE_INTAKE_SECRET` on the OS and `OS_INTAKE_SECRET` on the website server. These are not Supabase service-role keys and must not use a `NEXT_PUBLIC_` prefix.
4. Set the website `OS_INTAKE_URL` to the OS intake route and `SITE_ORIGIN` to the exact HTTPS website origin (no trailing slash). HTTP is supported only for local loopback development. Run the website Node server behind the existing reverse proxy; a static `dist/` upload alone does not host the submission API.
5. Sign in as an owner/admin and open `/dashboard/website-enquiries`. Submit a clearly marked controlled test brief from the website. Confirm its receipt, contact details and status changes in the intended tenant before public activation.

The route returns 503 until its secret and tenant are configured. Missing or invalid signatures and timestamps are rejected before database access. Requests are bounded to 16 KiB. HMAC-SHA256 covers the timestamp and exact body; requests expire after five minutes. The public API validates a signed form token (1.5 seconds–1 hour), contact permission, honeypot, lengths, service/timeline/channel values, origin and JSON type. Per-process rate limits supplement hosting-level limits; put edge rate limiting in place when running multiple website instances. The server uses its socket peer address, not untrusted forwarded headers; behind a reverse proxy this limit is shared by that proxy's visitors.

## Delivery and duplicates

The browser keeps one submission UUID for retries of an unchanged brief. The OS enforces a unique `(tenant_id, submission_id)` index, compares the canonical payload hash and returns the original receipt for duplicates. Changed content with an already-used ID is a conflict. Closing/reloading the page loses the pending UUID and draft; visitors should retry before reloading if receipt is uncertain. There is no browser persistence of enquiry answers, separate website outbox or automated notification email.

## Operator access and handling

`enquiries:read` and `enquiries:write` are separate from task permissions. Owners and admins have these permissions by default; custom roles must receive them explicitly. Other built-in roles, workers, public and Supabase client roles receive no inbox access. Table rows use the existing transaction-local tenant context. The API cannot list enquiries via the public integration credential. Status updates are audited without including brief/contact text in audit metadata. Inbox text is untrusted and rendered as text, never HTML or agent instructions.

The inbox shows the latest 100 records with status filtering and a refresh control. It is a review inbox, not automatic lead conversion, agent execution, quoting, enrolment or booking. WhatsApp/email remain manual alternatives. No contact messages or notification emails are sent automatically.

No automatic retention/deletion policy is enabled. The business owner must assign record ownership, decide a retention period and operationalize access/correction/deletion requests before public launch. Do not put credentials or confidential attachments into enquiry fields. Keep `.env` and secrets outside static exports and archives. To disable new intake, remove `WEBSITE_INTAKE_SECRET` and restart/redeploy the OS; existing records remain in the private inbox.

## Verification

`npm run typecheck`, `npm run lint`, `npm run test:integration -- website-enquiries --pool=threads` and the normal build check the change. The integration suite uses the existing isolated PostgreSQL harness and tests signatures/expiry, validation, concurrent retries/conflicts, tenant/RBAC/RLS isolation, status audit metadata and Academy categorization. `TEST_DATABASE_ADMIN_URL` must point only to a disposable test database when supplied.
