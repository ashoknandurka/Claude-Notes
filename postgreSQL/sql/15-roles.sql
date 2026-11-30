-- Chapter 15 (Production Database Engineering): roles, privileges and row-level security.
-- Load or reset (run from the postgreSQL/ folder, container from 00-README section 6):
--   docker exec -i pg-learn psql -U dev -d learn < sql/15-roles.sql
-- WARNING: drops and recreates the database shop and the roles below. Passwords are examples only.

DROP DATABASE IF EXISTS shop WITH (FORCE);
DROP ROLE IF EXISTS api_user, report_user, migrator, shop_rw, shop_ro, shop_owner;

-- 1. Group roles (NOLOGIN): they hold privileges; people and services are members.
CREATE ROLE shop_owner NOLOGIN;          -- owns the schema and every table
CREATE ROLE shop_rw    NOLOGIN;          -- read/write application access
CREATE ROLE shop_ro    NOLOGIN;          -- read-only access (reports, analysts)

-- 2. Login roles (users). Each service gets its own: you can see, limit and revoke it separately.
CREATE ROLE migrator    LOGIN PASSWORD 'migrator-pw' IN ROLE shop_owner;   -- runs migrations
CREATE ROLE api_user    LOGIN PASSWORD 'api-pw'      IN ROLE shop_rw CONNECTION LIMIT 20;
CREATE ROLE report_user LOGIN PASSWORD 'report-pw'   IN ROLE shop_ro CONNECTION LIMIT 5;

-- Per-role settings apply to every new session of that role.
ALTER ROLE api_user    SET statement_timeout = '5s';
ALTER ROLE api_user    SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE report_user SET statement_timeout = '60s';
ALTER ROLE report_user SET default_transaction_read_only = on;
ALTER ROLE migrator    SET lock_timeout = '5s';

-- 3. The database, owned by the owner role; nobody else may connect unless granted.
CREATE DATABASE shop OWNER shop_owner;
\c shop
REVOKE ALL ON DATABASE shop FROM PUBLIC;
GRANT CONNECT ON DATABASE shop TO shop_rw, shop_ro, migrator;

-- 4. A dedicated schema instead of public.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA app AUTHORIZATION shop_owner;
GRANT USAGE ON SCHEMA app TO shop_rw, shop_ro;
ALTER ROLE api_user    SET search_path = app;
ALTER ROLE report_user SET search_path = app;
ALTER ROLE migrator    SET search_path = app;

-- 5. Default privileges: tables and sequences that shop_owner creates LATER get these grants automatically.
ALTER DEFAULT PRIVILEGES FOR ROLE shop_owner IN SCHEMA app
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO shop_rw;
ALTER DEFAULT PRIVILEGES FOR ROLE shop_owner IN SCHEMA app
    GRANT USAGE, SELECT ON SEQUENCES TO shop_rw;
ALTER DEFAULT PRIVILEGES FOR ROLE shop_owner IN SCHEMA app
    GRANT SELECT ON TABLES TO shop_ro;

-- 6. Tables, created as the owner (what a migration does after SET ROLE shop_owner).
SET ROLE shop_owner;

CREATE TABLE app.customers (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email      text NOT NULL UNIQUE,
    full_name  text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.products (
    id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sku   text NOT NULL UNIQUE,
    name  text NOT NULL,
    price numeric(10,2) NOT NULL CHECK (price >= 0),
    stock integer NOT NULL DEFAULT 0 CHECK (stock >= 0)
);

INSERT INTO app.customers (email, full_name) VALUES
    ('asha@example.com', 'Asha Rao'), ('ben@example.com', 'Ben Carter');
INSERT INTO app.products (sku, name, price, stock) VALUES
    ('KB-001', 'Mechanical Keyboard', 89.99, 25), ('MS-002', 'Wireless Mouse', 24.50, 120);

-- 7. Column privileges: reports may not read email addresses.
REVOKE SELECT ON app.customers FROM shop_ro;
GRANT SELECT (id, full_name, created_at) ON app.customers TO shop_ro;

-- 8. Row-level security: a multi-tenant table where each request sees only its tenant's rows.
CREATE TABLE app.notes (
    id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id int  NOT NULL,
    body      text NOT NULL
);
INSERT INTO app.notes (tenant_id, body) VALUES
    (1, 'Tenant 1: launch plan'), (1, 'Tenant 1: pricing'), (2, 'Tenant 2: secret roadmap');

ALTER TABLE app.notes ENABLE ROW LEVEL SECURITY;
-- The application sets app.tenant_id per transaction. Missing setting -> NULL -> no rows.
-- NULLIF: after a transaction that used SET LOCAL ends, the setting reads as '' (not NULL),
-- and ''::int would raise an error.
CREATE POLICY notes_tenant_isolation ON app.notes
    USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::int)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::int);

RESET ROLE;
