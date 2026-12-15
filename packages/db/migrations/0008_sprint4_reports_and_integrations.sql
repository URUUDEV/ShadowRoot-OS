-- ==============================================================================
-- Shadowroot OS — Migration 0008: Sprint 4 Modules (Immutable Posture &
-- Compliance Reports + Governed Tenant Integrations Registry)
-- ==============================================================================

-- 1. Generated Reports (append-only immutable compliance & executive snapshots)
CREATE TABLE IF NOT EXISTS "public"."generated_reports" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE CASCADE,
  "report_code" text NOT NULL,
  "title" text NOT NULL,
  "report_type" text NOT NULL,
  "classification" text NOT NULL DEFAULT 'CONFIDENTIAL',
  "metrics_snapshot" jsonb NOT NULL,
  "markdown_body" text NOT NULL,
  "sha256_checksum" text NOT NULL,
  "evidence_object_id" uuid REFERENCES "public"."evidence_objects"("id") ON DELETE SET NULL,
  "generated_by_user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "generated_reports_type_chk" CHECK ("report_type" IN ('EXECUTIVE_POSTURE', 'SECURITY_COMPLIANCE', 'AI_WORKFORCE_EVALUATION', 'ENGINEERING_DELIVERY')),
  CONSTRAINT "generated_reports_class_chk" CHECK ("classification" IN ('INTERNAL', 'CONFIDENTIAL', 'CLIENT_SECURITY_EVIDENCE'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "generated_reports_tenant_code_uq" ON "public"."generated_reports" USING btree ("tenant_id", "report_code");
CREATE INDEX IF NOT EXISTS "generated_reports_tenant_type_idx" ON "public"."generated_reports" USING btree ("tenant_id", "report_type");
CREATE INDEX IF NOT EXISTS "generated_reports_evidence_idx" ON "public"."generated_reports" USING btree ("evidence_object_id");
CREATE INDEX IF NOT EXISTS "generated_reports_user_idx" ON "public"."generated_reports" USING btree ("generated_by_user_id");
--> statement-breakpoint

-- 2. Tenant Integrations (reference-only env secret pointers — zero raw secrets stored)
CREATE TABLE IF NOT EXISTS "public"."tenant_integrations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE CASCADE,
  "integration_key" text NOT NULL,
  "name" text NOT NULL,
  "category" text NOT NULL,
  "provider" text NOT NULL,
  "endpoint_url" text,
  "secret_env_key" text,
  "key_version_label" text,
  "zero_data_retention" boolean NOT NULL DEFAULT false,
  "allow_security_evidence" boolean NOT NULL DEFAULT false,
  "status" text NOT NULL DEFAULT 'CONFIGURED',
  "config_metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "last_verified_at" timestamp with time zone,
  "configured_by_user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "tenant_integrations_cat_chk" CHECK ("category" IN ('WEBSITE_INTAKE', 'AI_MODEL_GATEWAY', 'SOURCE_CONTROL', 'SIEM_TELEMETRY', 'CLOUD_POSTURE', 'OBJECT_STORAGE')),
  CONSTRAINT "tenant_integrations_status_chk" CHECK ("status" IN ('ACTIVE', 'CONFIGURED', 'DISABLED', 'DEGRADED')),
  CONSTRAINT "tenant_integrations_secret_env_chk" CHECK ("secret_env_key" IS NULL OR "secret_env_key" ~ '^[A-Z][A-Z0-9_]{2,80}$')
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tenant_integrations_tenant_key_uq" ON "public"."tenant_integrations" USING btree ("tenant_id", "integration_key");
CREATE INDEX IF NOT EXISTS "tenant_integrations_tenant_cat_idx" ON "public"."tenant_integrations" USING btree ("tenant_id", "category");
CREATE INDEX IF NOT EXISTS "tenant_integrations_user_idx" ON "public"."tenant_integrations" USING btree ("configured_by_user_id");
--> statement-breakpoint

-- 3. Seed Sprint 4 canonical RBAC permissions
INSERT INTO public.permissions (key, resource, action, description, requires_mfa) VALUES
  ('reports:read', 'reports', 'read', 'View generated executive, security, and evaluation reports', false),
  ('reports:generate', 'reports', 'generate', 'Compile immutable posture and compliance report snapshots', false),
  ('reports:export', 'reports', 'export', 'Download or issue bounded presigned export links for reports', false),
  ('integrations:read', 'integrations', 'read', 'View tenant connector posture and AI gateway allowlists', false),
  ('integrations:manage', 'integrations', 'manage', 'Register or modify tenant connectors and AI provider policies (AAL2 required)', true)
ON CONFLICT (key) DO NOTHING;
--> statement-breakpoint

-- 4. Enable & FORCE Row-Level Security + Least-Privilege Role Grants
DO $$
DECLARE
  t text;
  r text;
  pol text;
BEGIN
  FOREACH t IN ARRAY ARRAY['generated_reports', 'tenant_integrations'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'shadowroot_app', 'shadowroot_worker', 'shadowroot_readonly'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON public.%I FROM %I', t, r);
      END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shadowroot_readonly') THEN
      EXECUTE format('GRANT SELECT ON public.%I TO shadowroot_readonly', t);
    END IF;
    pol := t || '_tenant_isolation';
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND policyname = pol
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO shadowroot_app, shadowroot_readonly USING (tenant_id = (SELECT app_auth.tenant_id())) WITH CHECK (tenant_id = (SELECT app_auth.tenant_id()))',
        pol,
        t
      );
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint

-- generated_reports is append-only (no UPDATE or DELETE granted to shadowroot_app)
GRANT SELECT, INSERT ON public.generated_reports TO shadowroot_app;
GRANT SELECT, INSERT, UPDATE ON public.tenant_integrations TO shadowroot_app;
