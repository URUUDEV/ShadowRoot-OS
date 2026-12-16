-- Reconcile databases that still carry the Sprint 1 runtime lock.
-- The migration runner applies both statements in one transaction.
ALTER TABLE public.agents
  DROP CONSTRAINT IF EXISTS agents_sprint1_runtime_disabled_chk,
  DROP CONSTRAINT IF EXISTS agents_sprint2_controlled_autonomy_chk,
  ADD CONSTRAINT agents_sprint2_controlled_autonomy_chk
    CHECK (NOT is_runtime_enabled OR autonomy_level IN ('L1', 'L2'));
