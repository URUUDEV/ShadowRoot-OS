# Shadowroot OS — Infrastructure Architecture (Sprint 1 Foundation)

## 1. Hybrid-Cloud Architecture Overview

Shadowroot OS separates the public-facing web plane from isolated data and AI execution planes:

```mermaid
flowchart TB
  User["Authenticated User Browser"] -->|HTTPS / TLS 1.3| Vercel["Vercel (Next.js App + Authenticated APIs)"]
  Vercel -->|JWKS / Auth API (Anon Key Only)| SupaAuth["Supabase Auth"]
  Vercel -->|TLS + PgBouncer (shadowroot_app)| PgPool["Managed PostgreSQL Pooler"]
  Vercel -->|rediss:// TLS (Producer)| Redis["Managed Redis (TLS)"]
  Vercel -->|HTTPS Presigned PUT/GET (<= 900s)| Storage["Private Object Storage (S3/R2)"]

  Redis -->|rediss:// TLS (Worker)| Worker["Containerised Workers (LangGraph + BullMQ)"]
  Worker -->|TLS + PgBouncer (shadowroot_worker)| PgPool
  Worker -->|HTTPS Private Storage| Storage
  Worker -->|Classification + Policy Gate| Gateway["Central AI Model Gateway"]

  Gateway -->|Local / Private VPC| LocalLLM["Private / Self-Hosted LLM"]
  Gateway -->|Zero-Retention Approved Only| ExtLLM["External LLM Providers"]

  PgPool -->|Private VPC| ManagedPG["Managed PostgreSQL (RLS + Least Privilege)"]
  Vercel -->|OTLP/HTTPS (Redacted)| OTel["OpenTelemetry Collector"]
  Worker -->|OTLP/HTTPS (Redacted)| OTel
```

## 2. Environment Separation Matrix

| Dimension | Development (Local) | Staging (`staging`) | Production (`production`) |
| --- | --- | --- | --- |
| **Git Branch Trigger** | `feature/*` -> Preview + local | `staging` | `main` (human approval gate) |
| **Frontend Hosting** | `localhost:3000` / Vercel Preview | Vercel Staging Project | Vercel Production Project |
| **PostgreSQL** | Local PG 18 / Docker `data_internal` | Dedicated Managed Staging DB | Dedicated Managed Production DB |
| **DB Pooling & TLS** | Direct/local (`sslmode=disable` local only) | Transaction pooler + `sslmode=verify-full` | Private VPC pooler + `sslmode=verify-full` |
| **Supabase Auth** | Local / Dev Project | Dedicated Staging Supabase Project | Dedicated Production Supabase Project |
| **Redis / BullMQ** | Local Redis (`sr:development`) | Dedicated Staging TLS (`rediss://`, `sr:staging`) | Dedicated Prod TLS (`rediss://`, `sr:production`) |
| **Object Storage** | MinIO (`shadowroot-dev-evidence`) | Private Bucket + SSE-KMS (`staging`) | Private Bucket + CMK + Object Lock (`prod`) |
| **Deployment Gate** | Automated CI checks | Automated live validation + migration | **Protected GitHub Environment + Human Reviewer** |

> **Isolation Enforcement**: `@shadowroot/config` (`assertTlsAndIsolation`) fails startup if any `development`, `preview`, or `staging` runtime contains production hostnames/project identifiers or disables TLS in `staging`/`production`.

## 3. Managed PostgreSQL Connection & Role Architecture

- **Pooling Strategy**:
  - `shadowroot_app` and `shadowroot_worker` connect through a transaction-mode pooler (PgBouncer / Supavisor, port `6543`) using `prepare: false` (`packages/db/src/client.ts`).
  - `shadowroot_migrator` uses a direct session connection (`DATABASE_DIRECT_URL`, port `5432`) strictly during CI/CD or controlled migration runs with `pg_advisory_lock(84729104)`.
- **Role Separation (`NOBYPASSRLS`)**:
  - `shadowroot_migrator`: Schema DDL owner only; never used at application runtime.
  - `shadowroot_app`: `SELECT, INSERT, UPDATE` on `tenants`, `tenant_memberships`, `evidence_objects`, `approval_requests`; `SELECT, INSERT` ONLY on `audit_logs`.
  - `shadowroot_worker`: `SELECT` on `tenants`, `SELECT, INSERT` on `evidence_objects`, `SELECT, INSERT, UPDATE` (cannot set `status = 'APPROVED'`) on `approval_requests`, `SELECT, INSERT` ONLY on `audit_logs`; zero access to `tenant_memberships`.
- **Row-Level Security (`FORCE ROW LEVEL SECURITY`)**:
  - Enabled and forced on all 5 core tables.
  - Scoped inside `withTenantContext()` via `SET LOCAL` (`set_config('app.current_tenant_id', ..., true)`), which automatically resets on transaction commit/rollback for pooler safety.

## 4. Authentication Integration (Supabase Auth)

- Browser clients (`@shadowroot/auth/browser`) receive **only** `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`; any service-role JWT or `sb_secret_` triggers an immediate `SecurityConfigurationError`.
- SSR middleware and API handlers verify users via `supabase.auth.getUser()` or asymmetric JWKS (`verifySupabaseAccessToken` in `packages/auth/src/jwt.ts`), then resolve active `tenant_memberships` before entering `withTenantContext()`.

## 5. Worker Container, Egress & AI Gateway Architecture

- **Container Hardening** (`apps/worker/Dockerfile` & `infra/docker/docker-compose.yml`): Non-root user (`10001:10001`), `read_only` root filesystem, `cap_drop: [ALL]`, `no-new-privileges:true`, separate `data_internal` (`internal: true`) network for Postgres/Redis/MinIO.
- **Arbitrary Action Prevention & Human Approval** (`apps/worker/src/orchestration/approval-gated-graph.ts`): LangGraph rejects any action outside `ALLOWLISTED_AGENT_ACTIONS` (`DisallowedAgentActionError`) and halts all `CRITICAL_ACTIONS` at `AWAITING_HUMAN_APPROVAL` unless a verified `approval_requests` row is `APPROVED` by a human user.
- **Central AI Model Gateway** (`packages/ai-gateway`): Classifies payloads before routing (`classifyModelPayload`), blocks external providers for `CLIENT_SECURITY_EVIDENCE` unless tenant policy + provider allowlist + zero-data-retention are all satisfied, and **fails closed** (`PrivacyPolicyFallbackDeniedError`) if permitted providers fail.

## 6. Proposed Cloud Resource Configuration & Cost Implications (Awaiting Approval)

**No cloud resources have been purchased or provisioned yet.** Before provisioning Staging or Production infrastructure, approve the target monthly footprint below:

| Component | Proposed Service (Staging + Production) | Estimated Staging Cost | Estimated Production Cost |
| --- | --- | --- | --- |
| **Frontend / Server APIs** | Vercel Pro (2 environments) | Included in Pro (\$20/seat/mo) | \$20+/mo + bandwidth |
| **Auth + Managed PostgreSQL** | Supabase Pro (Auth + Managed PG w/ PITR) × 2 projects OR Supabase Auth + AWS RDS/Neon VPC | \$25/mo (Pro project) | \$25–\$100+/mo (compute + PITR add-on) |
| **Containerised Workers** | AWS ECS Fargate / GCP Cloud Run (private VPC, 1–2 vCPU, 2–4 GB RAM) | ~\$20–\$35/mo | ~\$60–\$150/mo |
| **Managed Redis (TLS)** | Upstash Redis Pro / AWS ElastiCache TLS | ~\$10/mo | ~\$30–\$70/mo |
| **Private Object Storage** | AWS S3 (SSE-KMS + Versioning + Object Lock) or Cloudflare R2 | ~\$1–\$5/mo | ~\$5–\$30/mo |
| **Observability (OTLP)** | Grafana Cloud / Honeycomb / Datadog OTel ingestion | Free tier / ~\$0 | ~\$20–\$50/mo |
| **Estimated Total** | | **~\$76–\$95 / month** | **~\$160–\$420 / month** |
