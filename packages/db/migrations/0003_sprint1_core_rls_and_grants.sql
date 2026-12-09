-- ==============================================================================
-- Shadowroot OS — Migration 0003: Sprint 1 Core Tables RLS, Grants & Seed
-- ==============================================================================

-- Optional pgvector extension (enabled automatically when installed in PG image)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector') THEN
    CREATE EXTENSION IF NOT EXISTS vector;
  END IF;
END
$$;
--> statement-breakpoint

-- Hard Sprint 1 governance constraint: real AI agent runtime remains disabled
ALTER TABLE public.agents
  DROP CONSTRAINT IF EXISTS agents_sprint1_runtime_disabled_chk;
ALTER TABLE public.agents
  ADD CONSTRAINT agents_sprint1_runtime_disabled_chk
  CHECK (is_runtime_enabled = false);
--> statement-breakpoint

-- Seed canonical RBAC permissions catalog
INSERT INTO public.permissions (key, resource, action, description, requires_mfa) VALUES
  ('tenants:manage', 'tenants', 'manage', 'Manage tenant configuration and security policies', true),
  ('memberships:read', 'memberships', 'read', 'View tenant user memberships', false),
  ('memberships:manage', 'memberships', 'manage', 'Manage user memberships and role assignments', true),
  ('roles:read', 'roles', 'read', 'View RBAC roles and permission mappings', false),
  ('roles:manage', 'roles', 'manage', 'Create and modify custom RBAC roles', true),
  ('departments:read', 'departments', 'read', 'View organizational departments', false),
  ('departments:write', 'departments', 'write', 'Create and update organizational departments', false),
  ('agents:read', 'agents', 'read', 'View registered AI agents and metadata', false),
  ('agents:register', 'agents', 'register', 'Register new AI agents in the registry', false),
  ('agents:configure', 'agents', 'configure', 'Publish new agent versions and policies', false),
  ('agents:assign_permissions', 'agents', 'assign_permissions', 'Assign or revoke agent permissions (human-only)', true),
  ('agents:evaluate', 'agents', 'evaluate', 'Record agent evaluation scores and verdicts', false),
  ('tasks:read', 'tasks', 'read', 'View tasks and task history', false),
  ('tasks:write', 'tasks', 'write', 'Create and update tasks', false),
  ('tasks:assign', 'tasks', 'assign', 'Assign tasks to human operators or agents', false),
  ('approvals:read', 'approvals', 'read', 'View approval requests', false),
  ('approvals:decide', 'approvals', 'decide', 'Approve or reject critical approval requests', true),
  ('audit:read', 'audit', 'read', 'Inspect immutable tenant audit logs', false)
ON CONFLICT (key) DO NOTHING;
--> statement-breakpoint

-- Security-definer helper for users RLS so users can view teammates in the active tenant
CREATE OR REPLACE FUNCTION app_auth.is_user_in_current_tenant(target_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_memberships tm
    WHERE tm.user_id = target_user_id
      AND tm.tenant_id = app_auth.tenant_id()
  );
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_auth.is_user_in_current_tenant(uuid) TO shadowroot_app, shadowroot_readonly;
--> statement-breakpoint

-- Least-privilege table grants for shadowroot_app
GRANT SELECT ON public.permissions TO shadowroot_app, shadowroot_worker, shadowroot_readonly;
GRANT SELECT, INSERT, UPDATE ON public.users TO shadowroot_app;
GRANT SELECT, INSERT, UPDATE ON public.roles TO shadowroot_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.role_permissions TO shadowroot_app;
GRANT SELECT, INSERT, UPDATE ON public.departments TO shadowroot_app;
GRANT SELECT, INSERT, UPDATE ON public.agents TO shadowroot_app;
GRANT SELECT, INSERT ON public.agent_versions TO shadowroot_app;
GRANT SELECT, INSERT, DELETE ON public.agent_permissions TO shadowroot_app;
GRANT SELECT, INSERT ON public.agent_evaluations TO shadowroot_app;
GRANT SELECT, INSERT, UPDATE ON public.tasks TO shadowroot_app;
-- Task events are append-only (no UPDATE, DELETE, TRUNCATE)
GRANT SELECT, INSERT ON public.task_events TO shadowroot_app, shadowroot_worker;
--> statement-breakpoint

-- Restricted worker grants (ZERO access to roles, role_permissions, agent_permissions, or users)
GRANT SELECT ON public.departments TO shadowroot_worker;
GRANT SELECT ON public.agents TO shadowroot_worker;
GRANT SELECT ON public.tasks TO shadowroot_worker;
--> statement-breakpoint

GRANT SELECT ON ALL TABLES IN SCHEMA public TO shadowroot_readonly;
--> statement-breakpoint

-- Enable and FORCE Row-Level Security on all new Sprint 1 tables
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users FORCE ROW LEVEL SECURITY;

ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agents FORCE ROW LEVEL SECURITY;

ALTER TABLE public.agent_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_versions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.agent_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_permissions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.agent_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_evaluations FORCE ROW LEVEL SECURITY;

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks FORCE ROW LEVEL SECURITY;

ALTER TABLE public.task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- RLS Policies
CREATE POLICY users_tenant_visibility ON public.users
  FOR SELECT
  TO shadowroot_app, shadowroot_readonly
  USING (
    id = (SELECT app_auth.uid())
    OR (SELECT app_auth.is_user_in_current_tenant(id))
  );
--> statement-breakpoint

CREATE POLICY users_self_upsert ON public.users
  FOR INSERT
  TO shadowroot_app
  WITH CHECK (id = (SELECT app_auth.uid()));
--> statement-breakpoint

CREATE POLICY users_self_update ON public.users
  FOR UPDATE
  TO shadowroot_app
  USING (id = (SELECT app_auth.uid()))
  WITH CHECK (id = (SELECT app_auth.uid()));
--> statement-breakpoint

CREATE POLICY roles_tenant_isolation ON public.roles
  FOR ALL
  TO shadowroot_app, shadowroot_readonly
  USING (tenant_id = (SELECT app_auth.tenant_id()))
  WITH CHECK (tenant_id = (SELECT app_auth.tenant_id()));
--> statement-breakpoint

CREATE POLICY role_permissions_tenant_isolation ON public.role_permissions
  FOR ALL
  TO shadowroot_app, shadowroot_readonly
  USING (tenant_id = (SELECT app_auth.tenant_id()))
  WITH CHECK (tenant_id = (SELECT app_auth.tenant_id()));
--> statement-breakpoint

CREATE POLICY departments_tenant_isolation ON public.departments
  FOR ALL
  TO shadowroot_app, shadowroot_worker, shadowroot_readonly
  USING (tenant_id = (SELECT app_auth.tenant_id()))
  WITH CHECK (tenant_id = (SELECT app_auth.tenant_id()));
--> statement-breakpoint

CREATE POLICY agents_tenant_isolation ON public.agents
  FOR ALL
  TO shadowroot_app, shadowroot_worker, shadowroot_readonly
  USING (tenant_id = (SELECT app_auth.tenant_id()))
  WITH CHECK (tenant_id = (SELECT app_auth.tenant_id()));
--> statement-breakpoint

CREATE POLICY agent_versions_tenant_isolation ON public.agent_versions
  FOR ALL
  TO shadowroot_app, shadowroot_readonly
  USING (tenant_id = (SELECT app_auth.tenant_id()))
  WITH CHECK (tenant_id = (SELECT app_auth.tenant_id()));
--> statement-breakpoint

-- Only human authenticated operators may assign permissions to agents
CREATE POLICY agent_permissions_tenant_isolation ON public.agent_permissions
  FOR ALL
  TO shadowroot_app, shadowroot_readonly
  USING (tenant_id = (SELECT app_auth.tenant_id()))
  WITH CHECK (
    tenant_id = (SELECT app_auth.tenant_id())
    AND (SELECT app_auth.actor_role()) = 'authenticated'
    AND granted_by_user_id = (SELECT app_auth.uid())
  );
--> statement-breakpoint

CREATE POLICY agent_evaluations_tenant_isolation ON public.agent_evaluations
  FOR ALL
  TO shadowroot_app, shadowroot_readonly
  USING (tenant_id = (SELECT app_auth.tenant_id()))
  WITH CHECK (tenant_id = (SELECT app_auth.tenant_id()));
--> statement-breakpoint

CREATE POLICY tasks_tenant_isolation ON public.tasks
  FOR ALL
  TO shadowroot_app, shadowroot_worker, shadowroot_readonly
  USING (tenant_id = (SELECT app_auth.tenant_id()))
  WITH CHECK (tenant_id = (SELECT app_auth.tenant_id()));
--> statement-breakpoint

CREATE POLICY task_events_tenant_isolation ON public.task_events
  FOR ALL
  TO shadowroot_app, shadowroot_worker, shadowroot_readonly
  USING (tenant_id = (SELECT app_auth.tenant_id()))
  WITH CHECK (tenant_id = (SELECT app_auth.tenant_id()));
