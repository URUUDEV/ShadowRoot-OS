-- Sprint 1 Hotfix: Allow authenticated login session resolution to discover
-- active tenant memberships without bypassing FORCE ROW LEVEL SECURITY.
-- Direct SELECT on public.tenant_memberships and public.tenants still fails
-- closed when app.current_tenant_id is not set; only app_auth.list_user_memberships()
-- returns the authenticated caller's own active memberships before a tenant is chosen.

CREATE OR REPLACE FUNCTION app_auth.list_user_memberships()
RETURNS TABLE (
  tenant_id uuid,
  role text,
  custom_role_id uuid,
  status text,
  slug text,
  name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    tm.tenant_id,
    tm.role::text,
    tm.custom_role_id,
    tm.status::text,
    t.slug::text,
    t.name::text
  FROM public.tenant_memberships AS tm
  INNER JOIN public.tenants AS t
    ON t.id = tm.tenant_id
  WHERE app_auth.actor_role() = 'authenticated'
    AND app_auth.uid() IS NOT NULL
    AND tm.user_id = app_auth.uid()
    AND tm.status = 'ACTIVE'
    AND t.status = 'ACTIVE'
  ORDER BY tm.created_at ASC, t.slug ASC;
$$;

REVOKE ALL ON FUNCTION app_auth.list_user_memberships() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_auth.list_user_memberships() TO shadowroot_app;
