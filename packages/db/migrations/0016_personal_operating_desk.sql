CREATE TABLE public.personal_operating_desks (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);
--> statement-breakpoint
ALTER TABLE public.personal_operating_desks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_operating_desks FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.personal_operating_desks TO shadowroot_app;
CREATE POLICY personal_operating_desks_account_scope ON public.personal_operating_desks
  FOR ALL TO shadowroot_app
  USING (
    (SELECT app_auth.actor_role()) = 'authenticated'
    AND tenant_id = (SELECT app_auth.tenant_id())
    AND user_id = (SELECT app_auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.tenant_memberships m
      WHERE m.tenant_id = personal_operating_desks.tenant_id
        AND m.user_id = personal_operating_desks.user_id
        AND m.status = 'ACTIVE'
    )
  );
