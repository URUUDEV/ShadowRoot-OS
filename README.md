# Shadowroot OS

**Enterprise AI-Agentic Company Operating System & Cybersecurity Operations Platform**  
*Shadowroot Security Technology — Sprint 1 Foundation*

## Overview

Shadowroot OS is a multi-tenant, controlled-autonomy operating system built as a TypeScript modular monolith on **Next.js**, **PostgreSQL (Drizzle ORM + FORCE Row-Level Security)**, **Supabase Auth (with TOTP AAL2 MFA)**, **Redis / BullMQ**, **LangGraph**, and **OpenTelemetry**.

Sprint 1 establishes:
- Hybrid-cloud & environment-isolated infrastructure foundations (`development`, `staging`, `production`).
- Versioned PostgreSQL schema (`0000`–`0003`) with `shadowroot_migrator`, `shadowroot_app`, `shadowroot_worker`, and `shadowroot_readonly` least-privilege roles.
- Modular monolith domain services (`packages/core`) covering authentication, tenancy, memberships, RBAC + department-scoped permissions, departments, agent registry (`L1`–`L4`, runtime locked inactive in Sprint 1), tasks + `task_events`, human approvals, and immutable `audit_logs`.
- Enterprise dashboard shell (`apps/web`) with all 14 navigation routes, live Sprint 1 views, and honest architectural module specifications for Phase 2+.
- Dedicated containerised worker foundation (`apps/worker`) and provider-independent fail-closed AI Model Gateway (`packages/ai-gateway`).

## Quickstart & Verification

```bash
npm install
npm run typecheck
npm run lint
npm run security:secrets
npm test
npm run build
```

See [docs/operations/local-setup.md](docs/operations/local-setup.md) and [docs/architecture/repository-architecture.md](docs/architecture/repository-architecture.md) for complete setup and architectural details.

## Website enquiry intake

See [website enquiries setup](docs/operations/website-enquiries.md) for the signed website bridge, private operator inbox, database migration and activation steps.
