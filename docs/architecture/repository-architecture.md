# Shadowroot OS — Repository Architecture

## Monorepo Layout (`npm` Workspaces)

```text
SHADOW OS/
├── .github/workflows/           # CI, preview, staging, and human-gated production pipelines
├── apps/
│   ├── web/                     # Next.js 16 App Router dashboard + authenticated /api/v1/* handlers
│   └── worker/                  # Dedicated BullMQ + LangGraph worker container (non-root Dockerfile)
├── packages/
│   ├── config/                  # Strict Zod public/server env loaders + TLS & cross-env isolation checks
│   ├── observability/           # OpenTelemetry tracing/metrics + recursive secret/evidence redaction
│   ├── db/                      # Drizzle schema (16 tables), pooled/worker/migrator clients, RLS & migrations
│   ├── auth/                    # Supabase Auth SSR/browser helpers + JWKS/HS256 JWT + AAL2 MFA checks
│   ├── core/                    # Modular monolith business domains, RBAC, MFA policy, rate limiter
│   ├── queue/                   # BullMQ typed queues + rediss:// TLS connection builders
│   ├── storage/                 # Private S3/R2 object storage interface (short-lived presigned URLs)
│   └── ai-gateway/              # Provider-independent AI model gateway + pre-routing classification
├── infra/
│   ├── docker/                  # Isolated docker-compose stack (pgvector:pg18, Redis, MinIO, OTel, worker)
│   └── scripts/                 # Secret scanner & static/live deployment validator
└── docs/                        # Architecture, ADRs, operations, security results, sprint reports
```

## Dependency Direction & Boundary Rules

1. **Browser / UI code** (`apps/web/src/app/**`, `apps/web/src/components/**`) may only import `@shadowroot/auth/browser`, `@shadowroot/config/public`, and UI modules. ESLint (`no-restricted-imports`) blocks importing `@shadowroot/db`, `@shadowroot/queue`, `@shadowroot/storage`, or `@shadowroot/ai-gateway` in client/UI modules.
2. **Server-side API & RSC code** (`apps/web/src/lib/server-services.ts`, `apps/web/src/lib/domain-services.ts`, `apps/web/src/app/api/**`) uses `import "server-only"` and executes all mutations through `@shadowroot/core` inside `withTenantContext()`.
3. **Database vs Worker Separation**: `apps/web` connects as `shadowroot_app`; `apps/worker` connects as `shadowroot_worker`; schema migrations run exclusively as `shadowroot_migrator`.
