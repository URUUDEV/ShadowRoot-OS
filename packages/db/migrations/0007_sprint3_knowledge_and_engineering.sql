-- ==============================================================================
-- Shadowroot OS — Migration 0007: Sprint 3 Modules (Knowledge Base with
-- pgvector HNSW + Full-Text Hybrid Retrieval & Engineering SDLC Governance)
-- ==============================================================================

-- 1. Knowledge Documents
CREATE TABLE IF NOT EXISTS "public"."knowledge_documents" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE CASCADE,
  "doc_code" text NOT NULL,
  "title" text NOT NULL,
  "category" text NOT NULL DEFAULT 'RUNBOOK',
  "classification" text NOT NULL DEFAULT 'INTERNAL',
  "status" text NOT NULL DEFAULT 'VERIFIED',
  "department_id" uuid REFERENCES "public"."departments"("id") ON DELETE SET NULL,
  "project_id" uuid REFERENCES "public"."projects"("id") ON DELETE SET NULL,
  "tags" text[] NOT NULL DEFAULT '{}'::text[],
  "summary" text,
  "redacted_body" text NOT NULL,
  "chunk_count" integer NOT NULL DEFAULT 0,
  "redaction_applied" boolean NOT NULL DEFAULT false,
  "author_user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "knowledge_docs_category_chk" CHECK ("category" IN ('RUNBOOK', 'ARCHITECTURE', 'PLAYBOOK', 'POLICY', 'POSTMORTEM')),
  CONSTRAINT "knowledge_docs_class_chk" CHECK ("classification" IN ('PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'CLIENT_SECURITY_EVIDENCE')),
  CONSTRAINT "knowledge_docs_status_chk" CHECK ("status" IN ('DRAFT', 'VERIFIED', 'ARCHIVED'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "knowledge_docs_tenant_code_uq" ON "public"."knowledge_documents" USING btree ("tenant_id", "doc_code");
CREATE INDEX IF NOT EXISTS "knowledge_docs_tenant_cat_idx" ON "public"."knowledge_documents" USING btree ("tenant_id", "category");
CREATE INDEX IF NOT EXISTS "knowledge_docs_dept_idx" ON "public"."knowledge_documents" USING btree ("department_id");
CREATE INDEX IF NOT EXISTS "knowledge_docs_project_idx" ON "public"."knowledge_documents" USING btree ("project_id");
CREATE INDEX IF NOT EXISTS "knowledge_docs_author_idx" ON "public"."knowledge_documents" USING btree ("author_user_id");
--> statement-breakpoint

-- 2. Knowledge Chunks (real[] base + automatic pgvector(256) HNSW column when vector extension is present)
CREATE TABLE IF NOT EXISTS "public"."knowledge_chunks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE CASCADE,
  "document_id" uuid NOT NULL REFERENCES "public"."knowledge_documents"("id") ON DELETE CASCADE,
  "chunk_index" integer NOT NULL,
  "content" text NOT NULL,
  "token_estimate" integer NOT NULL,
  "embedding" real[] NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "knowledge_chunks_doc_idx_uq" ON "public"."knowledge_chunks" USING btree ("document_id", "chunk_index");
CREATE INDEX IF NOT EXISTS "knowledge_chunks_tenant_doc_idx" ON "public"."knowledge_chunks" USING btree ("tenant_id", "document_id");
CREATE INDEX IF NOT EXISTS "knowledge_chunks_fts_idx" ON "public"."knowledge_chunks" USING gin (to_tsvector('english', "content"));
--> statement-breakpoint

DO $$
DECLARE
  v_vec_schema text;
BEGIN
  SELECT n.nspname INTO v_vec_schema
  FROM pg_type t
  JOIN pg_namespace n ON n.oid = t.typnamespace
  WHERE t.typname = 'vector'
  LIMIT 1;

  IF v_vec_schema IS NOT NULL THEN
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO shadowroot_app, shadowroot_worker', v_vec_schema);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shadowroot_readonly') THEN
      EXECUTE format('GRANT USAGE ON SCHEMA %I TO shadowroot_readonly', v_vec_schema);
    END IF;
    EXECUTE format('ALTER TABLE public.knowledge_chunks ADD COLUMN IF NOT EXISTS embedding_vec %I.vector(256)', v_vec_schema);
    EXECUTE format('CREATE INDEX IF NOT EXISTS knowledge_chunks_embedding_hnsw_idx ON public.knowledge_chunks USING hnsw (embedding_vec %I.vector_cosine_ops)', v_vec_schema);
    EXECUTE format(
      $fn$
      CREATE OR REPLACE FUNCTION app_auth.sync_knowledge_chunk_embedding_vec()
      RETURNS trigger
      LANGUAGE plpgsql
      SECURITY INVOKER
      SET search_path = ''
      AS $body$
      BEGIN
        IF NEW.embedding IS NOT NULL AND array_length(NEW.embedding, 1) = 256 THEN
          NEW.embedding_vec := ('[' || array_to_string(NEW.embedding, ',') || ']')::%I.vector(256);
        END IF;
        RETURN NEW;
      END;
      $body$;
      $fn$,
      v_vec_schema
    );
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger
      WHERE tgname = 'trg_knowledge_chunks_sync_vec'
        AND tgrelid = 'public.knowledge_chunks'::regclass
    ) THEN
      CREATE TRIGGER trg_knowledge_chunks_sync_vec
        BEFORE INSERT OR UPDATE OF embedding ON public.knowledge_chunks
        FOR EACH ROW
        EXECUTE FUNCTION app_auth.sync_knowledge_chunk_embedding_vec();
    END IF;
  END IF;
END $$;
--> statement-breakpoint

-- 3. Engineering Repositories
CREATE TABLE IF NOT EXISTS "public"."engineering_repositories" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE CASCADE,
  "repo_code" text NOT NULL,
  "name" text NOT NULL,
  "repo_url" text NOT NULL,
  "default_branch" text NOT NULL DEFAULT 'main',
  "project_id" uuid REFERENCES "public"."projects"("id") ON DELETE SET NULL,
  "department_id" uuid REFERENCES "public"."departments"("id") ON DELETE SET NULL,
  "tier" text NOT NULL DEFAULT 'CORE_PLATFORM',
  "ci_status" text NOT NULL DEFAULT 'PASSING',
  "security_gate_status" text NOT NULL DEFAULT 'VERIFIED',
  "protected_prod_branch" boolean NOT NULL DEFAULT true,
  "last_commit_sha" text,
  "lead_user_id" uuid REFERENCES "public"."users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "eng_repos_tier_chk" CHECK ("tier" IN ('CORE_PLATFORM', 'CLIENT_DELIVERY', 'SECURITY_TOOLING', 'INFRASTRUCTURE')),
  CONSTRAINT "eng_repos_ci_chk" CHECK ("ci_status" IN ('PASSING', 'FAILING', 'DEGRADED', 'PENDING')),
  CONSTRAINT "eng_repos_sec_gate_chk" CHECK ("security_gate_status" IN ('VERIFIED', 'REVIEW_REQUIRED', 'BLOCKED'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "eng_repos_tenant_code_uq" ON "public"."engineering_repositories" USING btree ("tenant_id", "repo_code");
CREATE INDEX IF NOT EXISTS "eng_repos_tenant_ci_idx" ON "public"."engineering_repositories" USING btree ("tenant_id", "ci_status");
CREATE INDEX IF NOT EXISTS "eng_repos_project_idx" ON "public"."engineering_repositories" USING btree ("project_id");
CREATE INDEX IF NOT EXISTS "eng_repos_dept_idx" ON "public"."engineering_repositories" USING btree ("department_id");
CREATE INDEX IF NOT EXISTS "eng_repos_lead_idx" ON "public"."engineering_repositories" USING btree ("lead_user_id");
--> statement-breakpoint

-- 4. Engineering Releases
CREATE TABLE IF NOT EXISTS "public"."engineering_releases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE CASCADE,
  "repository_id" uuid NOT NULL REFERENCES "public"."engineering_repositories"("id") ON DELETE CASCADE,
  "release_tag" text NOT NULL,
  "target_environment" text NOT NULL,
  "commit_sha" text NOT NULL,
  "status" text NOT NULL DEFAULT 'VERIFYING',
  "checks_passed" boolean NOT NULL DEFAULT true,
  "secret_scan_passed" boolean NOT NULL DEFAULT true,
  "approval_request_id" uuid REFERENCES "public"."approval_requests"("id") ON DELETE SET NULL,
  "summary" text NOT NULL,
  "initiated_by_user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "deployed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "eng_releases_env_chk" CHECK ("target_environment" IN ('DEVELOPMENT', 'STAGING', 'PRODUCTION')),
  CONSTRAINT "eng_releases_status_chk" CHECK ("status" IN ('DRAFT', 'VERIFYING', 'AWAITING_APPROVAL', 'APPROVED', 'DEPLOYED', 'ROLLED_BACK'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "eng_releases_repo_tag_uq" ON "public"."engineering_releases" USING btree ("repository_id", "release_tag");
CREATE INDEX IF NOT EXISTS "eng_releases_tenant_env_idx" ON "public"."engineering_releases" USING btree ("tenant_id", "target_environment");
CREATE INDEX IF NOT EXISTS "eng_releases_approval_idx" ON "public"."engineering_releases" USING btree ("approval_request_id");
CREATE INDEX IF NOT EXISTS "eng_releases_initiator_idx" ON "public"."engineering_releases" USING btree ("initiated_by_user_id");
--> statement-breakpoint

-- 5. Seed Sprint 3 canonical RBAC permissions
INSERT INTO public.permissions (key, resource, action, description, requires_mfa) VALUES
  ('knowledge:read', 'knowledge', 'read', 'View and query tenant runbooks and semantic knowledge base', false),
  ('knowledge:write', 'knowledge', 'write', 'Ingest, redact, and update tenant knowledge documents', false),
  ('engineering:read', 'engineering', 'read', 'View engineering repositories and release gates', false),
  ('engineering:write', 'engineering', 'write', 'Register repositories and prepare non-production releases', false),
  ('engineering:release_deploy', 'engineering', 'release_deploy', 'Promote or roll back governed engineering releases (AAL2 required)', true)
ON CONFLICT (key) DO NOTHING;
--> statement-breakpoint

-- 6. Enable & FORCE Row-Level Security + Least-Privilege Grants
DO $$
DECLARE
  t text;
  r text;
  pol text;
BEGIN
  FOREACH t IN ARRAY ARRAY['knowledge_documents', 'knowledge_chunks', 'engineering_repositories', 'engineering_releases'] LOOP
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

-- Allow shadowroot_app to re-index chunks on document update
GRANT DELETE ON public.knowledge_chunks TO shadowroot_app;
--> statement-breakpoint

-- Allow shadowroot_worker tenant-scoped read-only access to knowledge base (ZERO access to engineering tables)
GRANT SELECT ON public.knowledge_documents, public.knowledge_chunks TO shadowroot_worker;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'knowledge_documents' AND policyname = 'knowledge_documents_worker_read'
  ) THEN
    CREATE POLICY knowledge_documents_worker_read ON public.knowledge_documents
      FOR SELECT
      TO shadowroot_worker
      USING (
        tenant_id = (SELECT app_auth.tenant_id())
        AND (SELECT app_auth.actor_role()) = 'worker'
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'knowledge_chunks' AND policyname = 'knowledge_chunks_worker_read'
  ) THEN
    CREATE POLICY knowledge_chunks_worker_read ON public.knowledge_chunks
      FOR SELECT
      TO shadowroot_worker
      USING (
        tenant_id = (SELECT app_auth.tenant_id())
        AND (SELECT app_auth.actor_role()) = 'worker'
      );
  END IF;
END $$;
