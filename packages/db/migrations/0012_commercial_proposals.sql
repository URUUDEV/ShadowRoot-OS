-- Additive commercial workflow; run only after release/migration approval.
CREATE TABLE public.commercial_catalogues (
 tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE RESTRICT,
 version integer NOT NULL CHECK(version>0), document jsonb NOT NULL,
 updated_by uuid NOT NULL REFERENCES public.users(id),updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE public.enquiry_proposals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
 enquiry_id uuid NOT NULL REFERENCES public.website_enquiries(id) ON DELETE RESTRICT,
 reference text NOT NULL UNIQUE,revision integer NOT NULL CHECK(revision>0),
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','SUBMITTED','UNDER_REVIEW','APPROVED','ISSUED','REJECTED','EXPIRED','CANCELLED')),
 approved_revision integer,approved_by uuid REFERENCES public.users(id),approved_at timestamptz,updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT enquiry_proposals_enquiry_uq UNIQUE(tenant_id,enquiry_id),
 CHECK ((status IN ('APPROVED','ISSUED') AND approved_revision=revision AND approved_by IS NOT NULL AND approved_at IS NOT NULL) OR (status NOT IN ('APPROVED','ISSUED') AND approved_revision IS NULL AND approved_by IS NULL AND approved_at IS NULL))
);
--> statement-breakpoint
CREATE TABLE public.proposal_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
 proposal_id uuid NOT NULL REFERENCES public.enquiry_proposals(id) ON DELETE RESTRICT,
 revision integer NOT NULL CHECK(revision>0),snapshot jsonb NOT NULL,created_by uuid NOT NULL REFERENCES public.users(id),created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT proposal_versions_revision_uq UNIQUE(proposal_id,revision)
);
--> statement-breakpoint
CREATE INDEX proposal_versions_tenant_idx ON public.proposal_versions(tenant_id);
--> statement-breakpoint
CREATE UNIQUE INDEX website_enquiries_id_tenant_uq ON public.website_enquiries(id,tenant_id);
CREATE UNIQUE INDEX enquiry_proposals_id_tenant_uq ON public.enquiry_proposals(id,tenant_id);
ALTER TABLE public.enquiry_proposals ADD CONSTRAINT proposal_enquiry_tenant_fk FOREIGN KEY(enquiry_id,tenant_id) REFERENCES public.website_enquiries(id,tenant_id);
ALTER TABLE public.proposal_versions ADD CONSTRAINT version_proposal_tenant_fk FOREIGN KEY(proposal_id,tenant_id) REFERENCES public.enquiry_proposals(id,tenant_id);
--> statement-breakpoint
-- Tenant-scoped and admin-only even for raw app-role queries. No worker/public grants.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['commercial_catalogues','enquiry_proposals','proposal_versions'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('GRANT SELECT,INSERT ON public.%I TO shadowroot_app',t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO shadowroot_app USING (tenant_id=(SELECT app_auth.tenant_id()) AND EXISTS(SELECT 1 FROM public.tenant_memberships m WHERE m.tenant_id=(SELECT app_auth.tenant_id()) AND m.user_id=(SELECT app_auth.uid()) AND m.status=''ACTIVE'' AND m.role IN (''owner'',''admin''))) WITH CHECK (tenant_id=(SELECT app_auth.tenant_id()) AND EXISTS(SELECT 1 FROM public.tenant_memberships m WHERE m.tenant_id=(SELECT app_auth.tenant_id()) AND m.user_id=(SELECT app_auth.uid()) AND m.status=''ACTIVE'' AND m.role IN (''owner'',''admin'')))',t||'_admin_scope',t);
 END LOOP;
END $$;
--> statement-breakpoint
GRANT UPDATE ON public.commercial_catalogues,public.enquiry_proposals TO shadowroot_app;
-- Immutable version rows: runtime roles have no UPDATE or DELETE grant.
