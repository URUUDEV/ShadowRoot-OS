-- ==============================================================================
-- Shadowroot OS — Migration 0009: Phase 2 Worker Tool Policy Enforcement Grants
-- Allows shadowroot_worker to READ human-assigned agent_permissions within the
-- active tenant transaction (INSERT, UPDATE, DELETE remain strictly denied).
-- ==============================================================================

GRANT SELECT ON public.agent_permissions TO shadowroot_worker;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'agent_permissions'
      AND policyname = 'agent_permissions_worker_read'
  ) THEN
    CREATE POLICY agent_permissions_worker_read ON public.agent_permissions
      FOR SELECT
      TO shadowroot_worker
      USING (
        tenant_id = (SELECT app_auth.tenant_id())
        AND (SELECT app_auth.actor_role()) = 'worker'
      );
  END IF;
END $$;
