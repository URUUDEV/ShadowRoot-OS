# Shadowroot OS — Technical Architecture (Sprint 1)

## 1. Modular Monolith Architecture

Shadowroot OS begins as a strict modular monolith inside `packages/core/src/modules/`:

| Domain Module | Responsibility | Primary Tables |
| --- | --- | --- |
| `authentication` | Supabase Auth verification, AAL1/AAL2 MFA extraction, session resolution | `users` |
| `tenancy` | Tenant overview, privileged MFA policy, AI privacy settings | `tenants` |
| `memberships` | Active tenant membership lookup, role & custom role assignment | `tenant_memberships` |
| `permissions` | Built-in & custom RBAC evaluation, department resource scope, MFA enforcement | `permissions`, `roles`, `role_permissions` |
| `departments` | Organizational units scoping agents, tasks, and RBAC rules | `departments` |
| `agent-registry` | Inactive Sprint 1 AI workforce registry, versioning, human-only permissions, evaluations | `agents`, `agent_versions`, `agent_permissions`, `agent_evaluations` |
| `tasks` | Task lifecycle, priority/L4 approval gating, append-only task event log | `tasks`, `task_events` |
| `approvals` | Human-in-the-loop approval requests and AAL2 decision enforcement | `approval_requests` |
| `audit-logging` | Redacted, append-only security & governance audit ledger | `audit_logs` |
| `workflows` / `security-operations` / `clients` / `projects` / `integrations` / `observability` | Explicitly defined Sprint 2–4 module boundaries + `AgentToolPolicyEnforcer` | Future extensions |

## 2. Tenant Isolation & Database Security Architecture

- **Zero Trust in Client Tenant Claims**: API routes and Server Components resolve `activeTenantId` exclusively by authenticating the user via `supabase.auth.getUser()` and verifying an `ACTIVE` row in `tenant_memberships`.
- **Transaction-Local RLS (`SET LOCAL`)**: Every domain operation executes inside `withTenantContext()` (`packages/db/src/rls.ts`), which opens a PostgreSQL transaction and sets `app.current_tenant_id`, `app.current_user_id`, and `app.actor_role` with `is_local = true` for compatibility with transaction-mode poolers (`PgBouncer` / `Supavisor`, `prepare: false`).
- **Database-Enforced Least Privilege (`0001_rls_and_grants.sql` & `0003_sprint1_core_rls_and_grants.sql`)**:
  - `FORCE ROW LEVEL SECURITY` is enabled on all tenant-owned tables.
  - `audit_logs` and `task_events` grant only `SELECT, INSERT` to application/worker roles (`DELETE`, `UPDATE`, `TRUNCATE` denied).
  - `shadowroot_worker` has zero permissions on `tenant_memberships`, `roles`, `role_permissions`, and `agent_permissions`.
  - `agents.is_runtime_enabled` is locked `false` in Sprint 1 via `CHECK (is_runtime_enabled = false)`.

## 3. Controlled Autonomy Model (`L1`–`L4`)

| Level | Policy | Sprint 1 Behavior |
| --- | --- | --- |
| **L1** | Observe and analyse | Registered metadata only; tool enforcer permits read-only only once enabled |
| **L2** | Prepare recommendations and changes | Registered metadata only; mutations blocked |
| **L3** | Execute explicitly permitted low-risk actions | Requires explicit human-granted `agent_permissions` row |
| **L4** | Critical actions requiring explicit human approval | Assigning an L4 agent to a task auto-creates a `PENDING` approval gate |

Agents cannot assign themselves or other agents permissions: `assignAgentPermission()` rejects non-human actors with `SelfEscalationForbiddenError`, and PostgreSQL RLS + role grants block `shadowroot_worker` at the SQL layer.
