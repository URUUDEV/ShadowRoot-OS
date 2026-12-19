CREATE TABLE public.personal_desk_audit (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  operation text NOT NULL CHECK (operation IN ('INSERT', 'UPDATE')),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id, revision)
);
--> statement-breakpoint
ALTER TABLE public.personal_desk_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_desk_audit FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.personal_desk_audit FROM PUBLIC, shadowroot_app, shadowroot_worker, shadowroot_readonly;
GRANT SELECT ON public.personal_desk_audit TO shadowroot_app;
CREATE POLICY personal_desk_audit_read_own ON public.personal_desk_audit
  FOR SELECT TO shadowroot_app
  USING (
    (SELECT app_auth.actor_role()) = 'authenticated'
    AND tenant_id = (SELECT app_auth.tenant_id())
    AND user_id = (SELECT app_auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.tenant_memberships m
      WHERE m.tenant_id = personal_desk_audit.tenant_id
        AND m.user_id = personal_desk_audit.user_id
        AND m.status = 'ACTIVE'
    )
  );
CREATE POLICY personal_desk_audit_trigger_insert ON public.personal_desk_audit
  FOR INSERT TO shadowroot_migrator
  WITH CHECK (
    (SELECT app_auth.actor_role()) = 'authenticated'
    AND tenant_id = (SELECT app_auth.tenant_id())
    AND user_id = (SELECT app_auth.uid())
  );
--> statement-breakpoint
CREATE FUNCTION app_auth.audit_personal_desk_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $audit$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM app_auth.tenant_id()
     OR NEW.user_id IS DISTINCT FROM app_auth.uid()
     OR app_auth.actor_role() IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'Personal desk write must use its owner context' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.revision <> OLD.revision + 1 THEN
      RAISE EXCEPTION 'Invalid personal desk revision' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.revision <> 1 THEN
    RAISE EXCEPTION 'Invalid initial personal desk revision' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.personal_desk_audit (tenant_id, user_id, revision, operation)
  VALUES (NEW.tenant_id, NEW.user_id, NEW.revision, TG_OP);
  RETURN NEW;
END;
$audit$;
REVOKE ALL ON FUNCTION app_auth.audit_personal_desk_write() FROM PUBLIC;
CREATE TRIGGER personal_desk_audit_write AFTER INSERT OR UPDATE ON public.personal_operating_desks
  FOR EACH ROW EXECUTE FUNCTION app_auth.audit_personal_desk_write();
