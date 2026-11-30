-- Chapter 9 (Transactions): sample data for the transaction and locking examples.
-- Load or reset (run from the postgreSQL/ folder, container from 00-README section 6):
--   docker exec -i pg-learn psql -U dev -d learn < sql/09-transactions.sql
-- Then open TWO terminals, each connected with:
--   docker exec -it pg-learn psql -U dev -d bank
-- WARNING: drops and recreates the database bank.

DROP DATABASE IF EXISTS bank;
CREATE DATABASE bank;
\c bank

-- Money transfers (atomicity, lost updates, deadlocks)
CREATE TABLE accounts (
    id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner    text          NOT NULL,
    balance  numeric(12,2) NOT NULL CHECK (balance >= 0),
    version  integer       NOT NULL DEFAULT 1           -- for optimistic locking (9.8)
);

CREATE TABLE transfers (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    from_account  bigint        NOT NULL REFERENCES accounts(id),
    to_account    bigint        NOT NULL REFERENCES accounts(id),
    amount        numeric(12,2) NOT NULL CHECK (amount > 0),
    created_at    timestamptz   NOT NULL DEFAULT now()
);

INSERT INTO accounts (owner, balance) VALUES
    ('Asha', 1000.00),   -- 1
    ('Ben',   500.00),   -- 2
    ('Chen',  250.00);   -- 3

-- Limited stock (overselling)
CREATE TABLE products (
    id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name   text    NOT NULL,
    stock  integer NOT NULL CHECK (stock >= 0)
);

INSERT INTO products (name, stock) VALUES ('Concert ticket', 1), ('T-shirt', 100);

-- On-call doctors (write skew under REPEATABLE READ)
CREATE TABLE doctors (
    name     text    PRIMARY KEY,
    on_call  boolean NOT NULL
);

INSERT INTO doctors VALUES ('Alice', true), ('Bob', true);

-- A background job queue (SELECT ... FOR UPDATE SKIP LOCKED)
CREATE TABLE jobs (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind         text        NOT NULL,
    payload      jsonb       NOT NULL DEFAULT '{}',
    status       text        NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
    locked_by    text,
    created_at   timestamptz NOT NULL DEFAULT now(),
    finished_at  timestamptz
);

CREATE INDEX jobs_queued_idx ON jobs (created_at) WHERE status = 'queued';

INSERT INTO jobs (kind, payload, created_at)
SELECT 'send_email', jsonb_build_object('to', 'user' || g || '@example.com'),
       timestamptz '2026-11-28 09:00+00' + g * interval '1 second'
FROM generate_series(1, 6) AS g;
