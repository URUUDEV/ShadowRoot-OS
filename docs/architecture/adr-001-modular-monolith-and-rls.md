# ADR-001: Modular Monolith with PostgreSQL FORCE RLS and Dual-Role Isolation

- **Status**: Accepted (Sprint 1)
- **Date**: 2026-11-27

## Context

Shadowroot OS must simultaneously serve as an internal company OS, AI workforce governance platform, cybersecurity operations system, and multi-tenant SaaS product. Early microservices would introduce distributed transaction complexity, cross-service auth drift, and unnecessary operational overhead, while weak single-role database access would make tenant leaks or agent privilege escalation catastrophic.

## Decision

1. **Modular Monolith (`packages/core`)**: Keep all Sprint 1 business domains inside clearly separated modules sharing one strongly-typed PostgreSQL database via Drizzle ORM, paired with one dedicated containerised worker runtime (`apps/worker`) for long-running jobs.
2. **Supabase Auth + External/Managed PostgreSQL Portability**: Use `app_auth.tenant_id()` and `app_auth.uid()` SQL functions reading transaction-local `SET LOCAL` GUCs (`app.current_tenant_id`, `app.current_user_id`, `app.actor_role`) with fallback to Supabase `request.jwt.claim.sub`. This guarantees identical RLS enforcement whether running on Supabase Postgres, AWS RDS, Neon, or local PostgreSQL 18.
3. **Separate Application & Worker Roles (`NOBYPASSRLS`)**: `shadowroot_app` (web backend) and `shadowroot_worker` (background workers) use separate credentials and distinct PostgreSQL privileges, preventing workers from touching RBAC, memberships, or human-only agent permission tables.

## Consequences

- Every query outside `withTenantContext()` sees zero rows under `FORCE ROW LEVEL SECURITY`.
- Future service extraction (e.g., dedicated security scanner or knowledge service) can occur cleanly along existing `packages/core/src/modules/*` boundaries without rewriting tenant isolation guarantees.
