-- ==============================================================================
-- Shadowroot OS — Migration 0010: Enable Dedicated shadowroot_worker Role Login
-- Ensures shadowroot_worker can authenticate over pooled connections with
-- bounded connection concurrency while preserving NOBYPASSRLS and NOCREATEROLE.
-- ==============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shadowroot_worker') THEN
    ALTER ROLE shadowroot_worker WITH LOGIN NOCREATEDB NOCREATEROLE NOBYPASSRLS CONNECTION LIMIT 10;
  END IF;
END $$;
