-- =============================================================================
-- SafeRoam — PostgreSQL Deployment Setup Script
-- Run this ONCE on a fresh PostgreSQL 16+ server before first deployment.
-- =============================================================================
-- IMPORTANT: Run statements ONE AT A TIME.
-- CREATE DATABASE cannot run inside a transaction block.
-- In psql use \i setup.sql; in pgAdmin paste & execute each block separately.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. CREATE APPLICATION USER
--    Generate a strong secret in the deployment secret manager.
--    Store the password in environment secrets (never in source control).
-- -----------------------------------------------------------------------------
-- Create the application role through Railway/PostgreSQL administration.
-- Never place a real or example password in a checked-in SQL script.


-- -----------------------------------------------------------------------------
-- 2. CREATE DATABASE
--    Must be executed OUTSIDE a transaction — run it alone.
-- -----------------------------------------------------------------------------
CREATE DATABASE saferoam OWNER saferoam;


-- -----------------------------------------------------------------------------
-- 3. GRANT DATABASE-LEVEL PRIVILEGES
-- -----------------------------------------------------------------------------
GRANT ALL PRIVILEGES ON DATABASE saferoam TO saferoam;


-- -----------------------------------------------------------------------------
-- 4. CONNECT TO THE NEW DATABASE, THEN GRANT SCHEMA PRIVILEGES
--    In psql:   \c saferoam
--    In pgAdmin: switch the top-left database dropdown to "saferoam"
-- -----------------------------------------------------------------------------
-- (connect to saferoam first, then run:)
GRANT ALL ON SCHEMA public TO saferoam;
ALTER DATABASE saferoam SET search_path TO public;


-- -----------------------------------------------------------------------------
-- 5. EXTENSIONS  (run as superuser inside the saferoam database)
--    uuid-ossp — fallback UUID generation (TypeORM uses gen_random_uuid())
--    pgcrypto  — optional: additional crypto primitives
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";


-- =============================================================================
-- Production hardening — run after the above on production servers only
-- =============================================================================

-- Revoke public schema CREATE from all users except saferoam
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CREATE ON SCHEMA public TO saferoam;

-- Limit max connections for the app user (tune to your pool size)
ALTER USER saferoam CONNECTION LIMIT 100;

-- Set statement timeout to prevent runaway queries (5 seconds)
ALTER ROLE saferoam SET statement_timeout = '5s';

-- Log slow queries (> 500ms) — useful for performance tuning
ALTER DATABASE saferoam SET log_min_duration_statement = 500;


-- =============================================================================
-- After running this script:
--   1. Set DATABASE_URL in your .env / deployment secrets:
--      postgresql://saferoam:<generated-password>@localhost:5432/saferoam
--   2. Start the API server:
--      pnpm --filter @saferoam/api dev        (local)
--      pnpm --filter @saferoam/api build      (production build)
--   3. TypeORM (synchronize: true in dev) will auto-create all tables.
--      In production, switch synchronize to false and run migrations:
--      pnpm --filter @saferoam/api migration:run
-- =============================================================================
