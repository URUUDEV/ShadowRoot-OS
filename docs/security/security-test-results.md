# Shadowroot OS — Sprint 1 Security Test Results

**Execution Date**: 2026-11-30  
**Runtime**: Node.js `v24.14.1` · Local PostgreSQL `18.3` (`x86_64-windows`) · Vitest `5.1.2`

## 1. Automated Test Execution Summary

| Suite | Command | Test Files | Tests Passed | Status |
| --- | --- | --- | --- | --- |
| Unit Security & Policy Suite | `npm run test:unit` | 8 | 24 / 24 | **PASS** |
| Live PostgreSQL 18.3 DB Roles & RLS Suite | `npm run test:integration` (`db-roles-rls.integration.test.ts`) | 1 | 3 / 3 | **PASS** |
| Live PostgreSQL 18.3 Domain Security & Tenant Isolation Suite | `npm run test:integration` (`sprint1-security-and-isolation.integration.test.ts`) | 1 | 5 / 5 | **PASS** |
| Secret Detection Scan | `npm run security:secrets` | Repo scan | 0 findings | **PASS** |
| Dependency Vulnerability Audit | `npm audit --audit-level=high` | 313 packages | 0 high / 0 critical | **PASS** |
| Static Deployment Contract Validation | `npm run infra:validate -- --env staging\|production --mode static` | 2 envs | 2 / 2 | **PASS** |

## 2. Live Database & Tenant-Isolation Controls Proven

Executed against real ephemeral PostgreSQL `18.3` instances initialized with `infra/docker/postgres-init/01-roles.sql` and Drizzle migrations `0000`–`0003`:

1. **Strict Cross-Tenant Isolation (`FORCE ROW LEVEL SECURITY`)**:
   - Tenant Alpha (`shadowroot_app` via `withTenantContext`) queried `departments`, `agents`, `tasks`, `evidence_objects`, and `audit_logs` and received **0 rows** belonging to Tenant Beta.
   - Direct cross-tenant lookup by UUID (`getAgentDetail`, `getTaskDetail` from Tenant Beta targeting Tenant Alpha IDs) returned `NotFoundError`.
   - Unscoped queries outside `withTenantContext()` returned **0 rows**.
2. **Agent Permission Self-Escalation Prevention (Dual Layer)**:
   - Application layer: `assignAgentPermission` invoked with `actorType: "agent"` threw `SelfEscalationForbiddenError`.
   - PostgreSQL layer: Direct `INSERT INTO agent_permissions` via `shadowroot_worker` failed with PostgreSQL `permission denied`.
3. **Sprint 1 Inactive Agent Runtime Lock**:
   - Direct `UPDATE agents SET is_runtime_enabled = true` inside an authorized tenant transaction failed with PostgreSQL check constraint `agents_sprint1_runtime_disabled_chk`.
   - Unit test confirmed `AgentToolPolicyEnforcer` blocks execution whenever `isRuntimeEnabled === false` and enforces `L1`–`L4` risk rules.
4. **RBAC, Department-Level Resource Scope & AAL2 MFA Enforcement**:
   - `viewer` role calling `createDepartment` failed with `ForbiddenError`.
   - Custom role scoped exclusively to `SEC-OPS` succeeded on `createTask` in `SEC-OPS` and failed with `ForbiddenError` in `ENG-CORE`.
   - Owner session at `aal1` calling `assignAgentPermission` or `decideApprovalRequest` failed with `MfaRequiredError`; `aal2` session succeeded.
5. **Human Approval Gate & Immutable Ledgers**:
   - `CRITICAL` task assigned to an `L4` agent automatically generated a `PENDING` approval and rejected `COMPLETED` status transition until an `aal2` human approved it.
   - `DELETE FROM audit_logs` and `DELETE FROM task_events` as `shadowroot_app` failed with PostgreSQL `permission denied`.
   - `DROP TABLE tenants` as `shadowroot_app` failed with PostgreSQL `must be owner` / `permission denied`.
   - `shadowroot_worker` was blocked from reading `tenant_memberships`, inserting `tenants`, and self-approving `approval_requests`.

## 3. Infrastructure & AI Privacy Security Tests Proven (Unit)

- **Browser Secret Guard**: `loadPublicEnv` and `createShadowrootBrowserAuthClient` throw `SecurityConfigurationError` when `service_role` JWTs, `sb_secret_`, DSNs, or API keys appear in `NEXT_PUBLIC_*`.
- **TLS & Environment Isolation**: `loadWebServerEnv` and `loadWorkerEnv` reject `sslmode=disable`, plain `redis://`, `http://` storage, identical app/worker DB usernames, or `.prod.` host markers in non-production/preview runtimes.
- **AI Gateway Data Classification & Fail-Closed Routing**: `classifyModelPayload` automatically upgrades payloads containing evidence paths or CVE indicators to `CLIENT_SECURITY_EVIDENCE`; `CentralModelGateway` blocks external providers unless explicitly permitted + allowlisted + zero-data-retention, and throws `PrivacyPolicyFallbackDeniedError` when local providers fail (never falling back to disallowed external providers).
- **Private Storage Guard**: `S3PrivateObjectStorage` blocks path traversal, cross-tenant presigned downloads, and presigned URL TTLs `> 900s`, and enforces SSE headers.
- **Telemetry Redaction**: `redactSensitiveAttributes` and `redactString` scrub DSNs, bearer tokens, secret keys, and evidence payloads.
