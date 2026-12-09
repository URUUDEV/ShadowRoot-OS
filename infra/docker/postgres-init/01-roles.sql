-- ==============================================================================
-- Shadowroot OS — Least-Privilege PostgreSQL Roles Bootstrap
-- Run as cluster admin during database initialization (development & provisioning)
-- ==============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shadowroot_migrator') THEN
    CREATE ROLE shadowroot_migrator LOGIN PASSWORD 'dev_migrator_change_me'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shadowroot_app') THEN
    CREATE ROLE shadowroot_app LOGIN PASSWORD 'dev_app_change_me'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shadowroot_worker') THEN
    CREATE ROLE shadowroot_worker LOGIN PASSWORD 'dev_worker_change_me'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shadowroot_readonly') THEN
    CREATE ROLE shadowroot_readonly NOLOGIN
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;

-- Enforce statement and idle-in-transaction timeouts at role level
ALTER ROLE shadowroot_app SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE shadowroot_app SET statement_timeout = '15s';

ALTER ROLE shadowroot_worker SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE shadowroot_worker SET statement_timeout = '60s';

-- Restrict default PUBLIC privileges
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO shadowroot_migrator;
