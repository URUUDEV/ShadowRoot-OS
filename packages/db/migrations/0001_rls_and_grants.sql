-- ==============================================================================
-- Shadowroot OS — Migration 0001: App Auth Helpers, Least-Privilege Grants & RLS
-- ==============================================================================

-- Ensure runtime roles exist (NOLOGIN fallback if cluster bootstrap script was not pre-run)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shadowroot_migrator') THEN
    CREATE ROLE shadowroot_migrator NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shadowroot_app') THEN
    CREATE ROLE shadowroot_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shadowroot_worker') THEN
    CREATE ROLE shadowroot_worker NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shadowroot_readonly') THEN
    CREATE ROLE shadowroot_readonly NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;
--> statement-breakpoint

CREATE SCHEMA IF NOT EXISTS app_auth;
--> statement-breakpoint

-- Resolves current tenant UUID from transaction-local SET LOCAL context
CREATE OR REPLACE FUNCTION app_auth.tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid;
$$;
--> statement-breakpoint

-- Resolves current user UUID from transaction-local context or Supabase JWT claims
CREATE OR REPLACE FUNCTION app_auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('app.current_user_id', true), ''),
    NULLIF(current_setting('request.jwt.claim.sub', true), '')
  )::uuid;
$$;
--> statement-breakpoint

-- Resolves current actor role ('authenticated' | 'worker')
CREATE OR REPLACE FUNCTION app_auth.actor_role()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(NULLIF(current_setting('app.actor_role', true), ''), '');
$$;
--> statement-breakpoint

-- Revoke default PUBLIC permissions
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
--> statement-breakpoint

GRANT USAGE ON SCHEMA public TO shadowroot_app, shadowroot_worker, shadowroot_readonly;
GRANT USAGE ON SCHEMA app_auth TO shadowroot_app, shadowroot_worker, shadowroot_readonly;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app_auth TO shadowroot_app, shadowroot_worker, shadowroot_readonly;
--> statement-breakpoint

-- Least-privilege table grants for shadowroot_app (Web Server Backend)
GRANT SELECT, INSERT, UPDATE ON public.tenants TO shadowroot_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tenant_memberships TO shadowroot_app;
GRANT SELECT, INSERT, UPDATE ON public.evidence_objects TO shadowroot_app;
GRANT SELECT, INSERT, UPDATE ON public.approval_requests TO shadowroot_app;
-- Audit logs are strictly append-only (no UPDATE, DELETE, TRUNCATE)
GRANT SELECT, INSERT ON public.audit_logs TO shadowroot_app;
--> statement-breakpoint

-- Least-privilege table grants for shadowroot_worker (Dedicated Worker Role)
-- Worker has ZERO access to tenant_memberships and cannot create/modify tenants
GRANT SELECT ON public.tenants TO shadowroot_worker;
GRANT SELECT, INSERT ON public.evidence_objects TO shadowroot_worker;
GRANT SELECT, INSERT, UPDATE ON public.approval_requests TO shadowroot_worker;
GRANT SELECT, INSERT ON public.audit_logs TO shadowroot_worker;
--> statement-breakpoint

-- Read-only role grants
GRANT SELECT ON ALL TABLES IN SCHEMA public TO shadowroot_readonly;
--> statement-breakpoint

-- Enable and FORCE Row-Level Security on every multi-tenant table
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenants FORCE ROW LEVEL SECURITY;

ALTER TABLE public.tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_memberships FORCE ROW LEVEL SECURITY;

ALTER TABLE public.evidence_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_objects FORCE ROW LEVEL SECURITY;

ALTER TABLE public.approval_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_requests FORCE ROW LEVEL SECURITY;

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- RLS Policies (wrapped in scalar SELECT for initPlan caching)
CREATE POLICY tenants_tenant_isolation ON public.tenants
  FOR ALL
  TO shadowroot_app, shadowroot_worker, shadowroot_readonly
  USING (id = (SELECT app_auth.tenant_id()))
  WITH CHECK (id = (SELECT app_auth.tenant_id()));
--> statement-breakpoint

CREATE POLICY tenant_memberships_isolation ON public.tenant_memberships
  FOR ALL
  TO shadowroot_app, shadowroot_readonly
  USING (tenant_id = (SELECT app_auth.tenant_id()))
  WITH CHECK (tenant_id = (SELECT app_auth.tenant_id()));
--> statement-breakpoint

CREATE POLICY evidence_objects_isolation ON public.evidence_objects
  FOR ALL
  TO shadowroot_app, shadowroot_worker, shadowroot_readonly
  USING (tenant_id = (SELECT app_auth.tenant_id()))
  WITH CHECK (tenant_id = (SELECT app_auth.tenant_id()));
--> statement-breakpoint

CREATE POLICY audit_logs_isolation ON public.audit_logs
  FOR ALL
  TO shadowroot_app, shadowroot_worker, shadowroot_readonly
  USING (tenant_id = (SELECT app_auth.tenant_id()))
  WITH CHECK (tenant_id = (SELECT app_auth.tenant_id()));
--> statement-breakpoint

CREATE POLICY approval_requests_select ON public.approval_requests
  FOR SELECT
  TO shadowroot_app, shadowroot_worker, shadowroot_readonly
  USING (tenant_id = (SELECT app_auth.tenant_id()));
--> statement-breakpoint

CREATE POLICY approval_requests_insert ON public.approval_requests
  FOR INSERT
  TO shadowroot_app, shadowroot_worker
  WITH CHECK (
    tenant_id = (SELECT app_auth.tenant_id())
    AND (
      (SELECT app_auth.actor_role()) = 'authenticated'
      OR status = 'PENDING'
    )
  );
--> statement-breakpoint

-- Only human authenticated actors may transition approval_requests to APPROVED
CREATE POLICY approval_requests_update ON public.approval_requests
  FOR UPDATE
  TO shadowroot_app, shadowroot_worker
  USING (tenant_id = (SELECT app_auth.tenant_id()))
  WITH CHECK (
    tenant_id = (SELECT app_auth.tenant_id())
    AND (
      (SELECT app_auth.actor_role()) = 'authenticated'
      OR status IN ('PENDING', 'EXPIRED')
    )
  );
