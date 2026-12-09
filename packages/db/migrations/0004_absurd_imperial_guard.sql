CREATE TABLE "website_enquiries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"payload_hash" text NOT NULL,
	"reference" text NOT NULL,
	"kind" text NOT NULL,
	"service" text NOT NULL,
	"brief" jsonb NOT NULL,
	"consent_version" text NOT NULL,
	"status" text DEFAULT 'NEW' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "website_enquiries" ADD CONSTRAINT "website_enquiries_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "website_enquiries_submission_uq" ON "website_enquiries" USING btree ("tenant_id","submission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "website_enquiries_reference_uq" ON "website_enquiries" USING btree ("reference");--> statement-breakpoint
CREATE INDEX "website_enquiries_inbox_idx" ON "website_enquiries" USING btree ("tenant_id","created_at");
--> statement-breakpoint
ALTER TABLE public.website_enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_enquiries FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.website_enquiries FROM PUBLIC;
REVOKE ALL ON public.website_enquiries FROM shadowroot_app;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','shadowroot_worker','shadowroot_readonly'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON public.website_enquiries FROM %I', r); END IF;
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON public.website_enquiries TO shadowroot_app;
CREATE POLICY website_enquiries_tenant_isolation ON public.website_enquiries FOR ALL TO shadowroot_app
  USING (tenant_id = (SELECT app_auth.tenant_id())) WITH CHECK (tenant_id = (SELECT app_auth.tenant_id()));
ALTER TABLE public.website_enquiries ADD CONSTRAINT website_enquiries_status_chk CHECK (status IN ('NEW','REVIEWING','CONTACTED','CLOSED','SPAM'));
INSERT INTO public.permissions (key, resource, action, description, requires_mfa) VALUES
 ('enquiries:read','enquiries','read','View website enquiry contact information',false),
 ('enquiries:write','enquiries','write','Review website enquiry status',false) ON CONFLICT (key) DO NOTHING;
