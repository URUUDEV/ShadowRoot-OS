ALTER TABLE public.proposal_versions
  ADD CONSTRAINT proposal_versions_tenant_revision_uq UNIQUE (tenant_id, proposal_id, revision);
--> statement-breakpoint
CREATE TABLE public.proposal_acceptances (
  proposal_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  revision integer NOT NULL,
  accepted_at timestamptz NOT NULL,
  evidence_reference text NOT NULL CHECK (length(btrim(evidence_reference)) BETWEEN 1 AND 300),
  recorded_by uuid NOT NULL REFERENCES public.users(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT proposal_acceptance_version_fk FOREIGN KEY (tenant_id, proposal_id, revision)
    REFERENCES public.proposal_versions(tenant_id, proposal_id, revision)
);
--> statement-breakpoint
ALTER TABLE public.proposal_acceptances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_acceptances FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.proposal_acceptances TO shadowroot_app;
CREATE POLICY proposal_acceptance_admin_scope ON public.proposal_acceptances
  TO shadowroot_app
  USING (tenant_id = (SELECT app_auth.tenant_id()) AND EXISTS (
    SELECT 1 FROM public.tenant_memberships m
    WHERE m.tenant_id = (SELECT app_auth.tenant_id())
      AND m.user_id = (SELECT app_auth.uid())
      AND m.status = 'ACTIVE' AND m.role IN ('owner', 'admin')
  ))
  WITH CHECK (tenant_id = (SELECT app_auth.tenant_id())
    AND recorded_by = (SELECT app_auth.uid()) AND EXISTS (
    SELECT 1 FROM public.tenant_memberships m
    WHERE m.tenant_id = (SELECT app_auth.tenant_id())
      AND m.user_id = (SELECT app_auth.uid())
      AND m.status = 'ACTIVE' AND m.role IN ('owner', 'admin')
  ));
