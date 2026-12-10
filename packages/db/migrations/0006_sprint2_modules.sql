-- ==============================================================================
-- Shadowroot OS — Migration 0006: Sprint 2 Modules (Clients, Projects,
-- Security Centre, Controlled L1/L2 Agent Runtime & Workflow Runs)
-- ==============================================================================

-- 1. Clients
CREATE TABLE IF NOT EXISTS "public"."clients" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE CASCADE,
  "client_code" text NOT NULL,
  "name" text NOT NULL,
  "industry" text,
  "tier" text NOT NULL DEFAULT 'ENTERPRISE',
  "status" text NOT NULL DEFAULT 'ACTIVE',
  "primary_contact_name" text,
  "primary_contact_email" text,
  "account_owner_user_id" uuid REFERENCES "public"."users"("id") ON DELETE SET NULL,
  "source_enquiry_id" uuid REFERENCES "public"."website_enquiries"("id") ON DELETE SET NULL,
  "notes" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "clients_tier_chk" CHECK ("tier" IN ('ENTERPRISE', 'GROWTH', 'STANDARD', 'ACADEMY')),
  CONSTRAINT "clients_status_chk" CHECK ("status" IN ('PROSPECT', 'ACTIVE', 'PAUSED', 'ARCHIVED'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "clients_tenant_code_uq" ON "public"."clients" USING btree ("tenant_id", "client_code");
CREATE INDEX IF NOT EXISTS "clients_tenant_status_idx" ON "public"."clients" USING btree ("tenant_id", "status");
--> statement-breakpoint

-- 2. Projects
CREATE TABLE IF NOT EXISTS "public"."projects" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE CASCADE,
  "project_key" text NOT NULL,
  "client_id" uuid REFERENCES "public"."clients"("id") ON DELETE SET NULL,
  "department_id" uuid REFERENCES "public"."departments"("id") ON DELETE SET NULL,
  "source_enquiry_id" uuid REFERENCES "public"."website_enquiries"("id") ON DELETE SET NULL,
  "name" text NOT NULL,
  "description" text,
  "service_line" text NOT NULL DEFAULT 'ENGINEERING',
  "status" text NOT NULL DEFAULT 'SCOPING',
  "priority" text NOT NULL DEFAULT 'MEDIUM',
  "lead_user_id" uuid REFERENCES "public"."users"("id") ON DELETE SET NULL,
  "target_date" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "projects_service_line_chk" CHECK ("service_line" IN ('ENGINEERING', 'CYBERSECURITY', 'AI_AUTOMATION', 'CLOUD_INFRASTRUCTURE', 'ACADEMY', 'ADVISORY')),
  CONSTRAINT "projects_status_chk" CHECK ("status" IN ('SCOPING', 'ACTIVE', 'AT_RISK', 'ON_HOLD', 'COMPLETED', 'ARCHIVED')),
  CONSTRAINT "projects_priority_chk" CHECK ("priority" IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "projects_tenant_key_uq" ON "public"."projects" USING btree ("tenant_id", "project_key");
CREATE INDEX IF NOT EXISTS "projects_tenant_status_idx" ON "public"."projects" USING btree ("tenant_id", "status");
CREATE INDEX IF NOT EXISTS "projects_tenant_client_idx" ON "public"."projects" USING btree ("tenant_id", "client_id");
--> statement-breakpoint

-- 3. Security Engagements
CREATE TABLE IF NOT EXISTS "public"."security_engagements" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE CASCADE,
  "engagement_code" text NOT NULL,
  "client_id" uuid REFERENCES "public"."clients"("id") ON DELETE SET NULL,
  "project_id" uuid REFERENCES "public"."projects"("id") ON DELETE SET NULL,
  "title" text NOT NULL,
  "engagement_type" text NOT NULL DEFAULT 'APPSEC_REVIEW',
  "classification" text NOT NULL DEFAULT 'CLIENT_SECURITY_EVIDENCE',
  "status" text NOT NULL DEFAULT 'ACTIVE',
  "lead_user_id" uuid REFERENCES "public"."users"("id") ON DELETE SET NULL,
  "scope_summary" text,
  "started_at" timestamp with time zone,
  "closed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "security_engagements_type_chk" CHECK ("engagement_type" IN ('PENTEST', 'RED_TEAM', 'SOC_MONITORING', 'INCIDENT_RESPONSE', 'APPSEC_REVIEW', 'CLOUD_AUDIT')),
  CONSTRAINT "security_engagements_class_chk" CHECK ("classification" IN ('INTERNAL', 'CONFIDENTIAL', 'CLIENT_SECURITY_EVIDENCE')),
  CONSTRAINT "security_engagements_status_chk" CHECK ("status" IN ('SCOPING', 'ACTIVE', 'REMEDIATION', 'CLOSED'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "security_engagements_tenant_code_uq" ON "public"."security_engagements" USING btree ("tenant_id", "engagement_code");
CREATE INDEX IF NOT EXISTS "security_engagements_tenant_status_idx" ON "public"."security_engagements" USING btree ("tenant_id", "status");
--> statement-breakpoint

-- 4. Security Findings
CREATE TABLE IF NOT EXISTS "public"."security_findings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE CASCADE,
  "engagement_id" uuid NOT NULL REFERENCES "public"."security_engagements"("id") ON DELETE CASCADE,
  "finding_code" text NOT NULL,
  "title" text NOT NULL,
  "severity" text NOT NULL,
  "status" text NOT NULL DEFAULT 'OPEN',
  "affected_asset" text,
  "cvss_score" text,
  "remediation_guidance" text,
  "evidence_object_id" uuid REFERENCES "public"."evidence_objects"("id") ON DELETE SET NULL,
  "reported_by_user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "security_findings_sev_chk" CHECK ("severity" IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO')),
  CONSTRAINT "security_findings_status_chk" CHECK ("status" IN ('OPEN', 'IN_REMEDIATION', 'VERIFIED', 'ACCEPTED_RISK', 'CLOSED'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "security_findings_tenant_code_uq" ON "public"."security_findings" USING btree ("tenant_id", "finding_code");
CREATE INDEX IF NOT EXISTS "security_findings_tenant_eng_idx" ON "public"."security_findings" USING btree ("tenant_id", "engagement_id");
CREATE INDEX IF NOT EXISTS "security_findings_tenant_sev_idx" ON "public"."security_findings" USING btree ("tenant_id", "severity");
--> statement-breakpoint

-- 5. Workflow Runs (AI Workforce & Command Centre)
CREATE TABLE IF NOT EXISTS "public"."workflow_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE CASCADE,
  "correlation_id" uuid NOT NULL,
  "agent_uuid" uuid NOT NULL REFERENCES "public"."agents"("id") ON DELETE RESTRICT,
  "task_id" uuid REFERENCES "public"."tasks"("id") ON DELETE SET NULL,
  "project_id" uuid REFERENCES "public"."projects"("id") ON DELETE SET NULL,
  "requested_action" text NOT NULL,
  "autonomy_level" text NOT NULL,
  "data_classification" text NOT NULL,
  "input_ref" text NOT NULL,
  "status" text NOT NULL DEFAULT 'QUEUED',
  "bullmq_job_id" text,
  "approval_request_id" uuid REFERENCES "public"."approval_requests"("id") ON DELETE SET NULL,
  "result_summary" text,
  "error_message" text,
  "initiated_by_user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "started_at" timestamp with time zone,
  "completed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "workflow_runs_autonomy_chk" CHECK ("autonomy_level" IN ('L1', 'L2', 'L3', 'L4')),
  CONSTRAINT "workflow_runs_class_chk" CHECK ("data_classification" IN ('PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'CLIENT_SECURITY_EVIDENCE', 'RESTRICTED_PII')),
  CONSTRAINT "workflow_runs_status_chk" CHECK ("status" IN ('QUEUED', 'RUNNING', 'AWAITING_HUMAN_APPROVAL', 'COMPLETED', 'REJECTED', 'FAILED'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "workflow_runs_tenant_corr_uq" ON "public"."workflow_runs" USING btree ("tenant_id", "correlation_id");
CREATE INDEX IF NOT EXISTS "workflow_runs_tenant_status_idx" ON "public"."workflow_runs" USING btree ("tenant_id", "status");
CREATE INDEX IF NOT EXISTS "workflow_runs_tenant_agent_idx" ON "public"."workflow_runs" USING btree ("tenant_id", "agent_uuid");
--> statement-breakpoint

-- 6. Replace Sprint 1 agent lock with Sprint 2 Controlled Autonomy constraint:
-- L1 (observe/analyse) and L2 (prepare recommendations) may be runtime-enabled;
-- L3 and L4 remain hard-locked at the DB layer until explicitly unlocked in future phases.
ALTER TABLE public.agents
  DROP CONSTRAINT IF EXISTS agents_sprint1_runtime_disabled_chk;
ALTER TABLE public.agents
  DROP CONSTRAINT IF EXISTS agents_sprint2_controlled_autonomy_chk;
ALTER TABLE public.agents
  ADD CONSTRAINT agents_sprint2_controlled_autonomy_chk
  CHECK (NOT is_runtime_enabled OR autonomy_level IN ('L1', 'L2'));
--> statement-breakpoint

-- 7. Seed Sprint 2 canonical RBAC permissions
INSERT INTO public.permissions (key, resource, action, description, requires_mfa) VALUES
  ('clients:read', 'clients', 'read', 'View tenant client accounts', false),
  ('clients:write', 'clients', 'write', 'Create and update tenant client accounts', false),
  ('projects:read', 'projects', 'read', 'View tenant projects and delivery status', false),
  ('projects:write', 'projects', 'write', 'Create and update delivery projects', false),
  ('security:read', 'security', 'read', 'View security engagements and findings', false),
  ('security:write', 'security', 'write', 'Create and update security engagements and findings', false),
  ('security:evidence_read', 'security', 'evidence_read', 'View security evidence metadata and request presigned downloads', false),
  ('security:evidence_write', 'security', 'evidence_write', 'Initiate private object storage uploads for security evidence', false),
  ('workflows:read', 'workflows', 'read', 'View AI workforce workflow execution runs', false),
  ('workflows:dispatch', 'workflows', 'dispatch', 'Dispatch controlled AI workforce runs', false),
  ('agents:runtime_toggle', 'agents', 'runtime_toggle', 'Enable or disable controlled L1/L2 agent runtime (AAL2 required)', true)
ON CONFLICT (key) DO NOTHING;
--> statement-breakpoint

-- 8. Row-Level Security & Least-Privilege Role Grants
DO $$
DECLARE
  t text;
  r text;
BEGIN
  FOREACH t IN ARRAY ARRAY['clients', 'projects', 'security_engagements', 'security_findings', 'workflow_runs'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'shadowroot_app', 'shadowroot_worker', 'shadowroot_readonly'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON public.%I FROM %I', t, r);
      END IF;
    END LOOP;
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO shadowroot_app', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shadowroot_readonly') THEN
      EXECUTE format('GRANT SELECT ON public.%I TO shadowroot_readonly', t);
    END IF;
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_tenant_isolation', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO shadowroot_app, shadowroot_readonly USING (tenant_id = (SELECT app_auth.tenant_id())) WITH CHECK (tenant_id = (SELECT app_auth.tenant_id()))',
      t || '_tenant_isolation',
      t
    );
  END LOOP;
END $$;
--> statement-breakpoint

-- Worker least privilege: ZERO access to clients, projects, security_engagements, security_findings;
-- SELECT and UPDATE only on workflow_runs scoped by tenant + worker actor role.
GRANT SELECT, UPDATE ON public.workflow_runs TO shadowroot_worker;
DROP POLICY IF EXISTS workflow_runs_worker_isolation ON public.workflow_runs;
CREATE POLICY workflow_runs_worker_isolation ON public.workflow_runs
  FOR ALL
  TO shadowroot_worker
  USING (
    tenant_id = (SELECT app_auth.tenant_id())
    AND (SELECT app_auth.actor_role()) = 'worker'
  )
  WITH CHECK (
    tenant_id = (SELECT app_auth.tenant_id())
    AND (SELECT app_auth.actor_role()) = 'worker'
  );
