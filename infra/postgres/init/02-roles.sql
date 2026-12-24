-- Restricted application role (LOCAL DEVELOPMENT ONLY; the password is not a secret).
-- The API connects as this role. It owns nothing, so Row Level Security always applies to it.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'chemist_app') THEN
    CREATE ROLE chemist_app LOGIN PASSWORD 'chemist_app' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$;
