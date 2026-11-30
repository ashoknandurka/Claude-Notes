# Chapter 15 — Production Database Engineering

> **Goal of this chapter:** run PostgreSQL like a production system. You will design least-privilege roles,
> isolate tenants with row-level security, put PgBouncer in front of the database, build a streaming replica,
> read from it safely, fail over to it, recover the old primary, upgrade to a new major version with logical
> replication, tune configuration and choose a scaling strategy. Everything was run in a Docker lab (PostgreSQL
> 17 and 18, PgBouncer 1.26.1): [examples/15-production/](examples/15-production/) and
> [sql/15-roles.sql](sql/15-roles.sql). Along the way the lab produced real failures worth remembering: a tenant
> filter that crashed after one request, settings leaking between users through a pooler, 5 seconds of hung
> commits, a split brain, and a subscription stuck on a table it did not have.
>
> **Prerequisites:** [09-Transactions.md](09-Transactions.md) (locks, MVCC),
> [12-Query-Optimization.md](12-Query-Optimization.md) (§ 12.14 pooling),
> [13-PostgreSQL-with-Node.js.md](13-PostgreSQL-with-Node.js.md).
> **Next:** [16-Backup-Security-and-Monitoring.md](16-Backup-Security-and-Monitoring.md)

---

## Table of contents

- [15.1 Setup](#151-setup)
- [15.2 What changes in production](#152-what-changes-in-production)
- [15.3 Roles: users, groups and ownership](#153-roles-users-groups-and-ownership)
- [15.4 A least-privilege setup](#154-a-least-privilege-setup)
- [15.5 Testing the privileges](#155-testing-the-privileges)
- [15.6 Default privileges and the migration role](#156-default-privileges-and-the-migration-role)
- [15.7 Role settings, connection limits and predefined roles](#157-role-settings-connection-limits-and-predefined-roles)
- [15.8 Row-level security for multi-tenant apps](#158-row-level-security-for-multi-tenant-apps)
- [15.9 Connection management with PgBouncer](#159-connection-management-with-pgbouncer)
- [15.10 Transaction pooling pitfalls](#1510-transaction-pooling-pitfalls)
- [15.11 Streaming replication](#1511-streaming-replication)
- [15.12 Monitoring replicas and replication slots](#1512-monitoring-replicas-and-replication-slots)
- [15.13 Reading from replicas in Node.js](#1513-reading-from-replicas-in-nodejs)
- [15.14 Synchronous replication](#1514-synchronous-replication)
- [15.15 Failover and high availability](#1515-failover-and-high-availability)
- [15.16 Logical replication and zero-downtime upgrades](#1516-logical-replication-and-zero-downtime-upgrades)
- [15.17 Configuration and tuning](#1517-configuration-and-tuning)
- [15.18 Scaling strategies](#1518-scaling-strategies)
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

---

## 15.1 Setup

🟢 **Essential**

```mermaid
flowchart LR
    App[Node.js API<br/>pg.Pool] --> B[PgBouncer pgb:6432<br/>transaction pooling]
    B --> P[(Primary pgp<br/>PostgreSQL 17)]
    P -- streaming WAL --> R[(Replica pgr<br/>hot standby)]
    App -. read-only queries .-> R
    R -- logical replication --> N[(New server n18<br/>PostgreSQL 18)]
```

The lab, step by step, is in [examples/15-production/README.md](examples/15-production/README.md). In short:

```bash
docker network create pgnet
docker run -d --name pgp --network pgnet -e POSTGRES_PASSWORD=pw postgres:17
docker exec -i pgp psql -U postgres < sql/15-roles.sql        # roles, privileges, RLS, database shop
```

The `shop` database has a schema `app` with `customers`, `products` and a multi-tenant `notes` table. In this
chapter, "primary" is the server that accepts writes, and "replica" (standby) a read-only copy.

---

## 15.2 What changes in production

🟢 **Essential**

```text
┌───────────────────┬─────────────────┬──────────────────────────────┐
│ Concern           │ Development     │ Production                   │
╞═══════════════════╪═════════════════╪══════════════════════════════╡
│ Who connects      │ One superuser   │ One login role per service,  │
│                   │                 │ least privilege              │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ Connections       │ A few           │ Hundreds of clients, limited │
│                   │                 │ server processes: pooling    │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ Failure of the    │ Restart it      │ Replica + automatic          │
│ server            │                 │ failover; minutes of         │
│                   │                 │ downtime at most             │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ Reads             │ One server      │ Replicas for reads that      │
│                   │                 │ tolerate a little delay      │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ Upgrades          │ Recreate the    │ Logical replication or       │
│                   │ container       │ pg_upgrade with a plan       │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ Configuration     │ Defaults        │ Sized for memory, disk and   │
│                   │                 │ workload                     │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ Tenants /         │ Filter in the   │ Defense in depth: row-level  │
│ customers         │ app             │ security                     │
└───────────────────┴─────────────────┴──────────────────────────────┘
```

### 🍃 MongoDB comparison

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ MongoDB                     │ PostgreSQL                           │
╞═════════════════════════════╪══════════════════════════════════════╡
│ Users and built-in roles    │ Roles with GRANTs on databases,      │
│ (read, readWrite, dbAdmin)  │ schemas, tables, columns             │
├─────────────────────────────┼──────────────────────────────────────┤
│ Replica set: primary +      │ Streaming replication; failover by a │
│ secondaries, automatic      │ tool (Patroni) or cloud service      │
│ election                    │                                      │
├─────────────────────────────┼──────────────────────────────────────┤
│ readPreference: secondary   │ A second pool pointed at a replica   │
├─────────────────────────────┼──────────────────────────────────────┤
│ writeConcern: majority      │ synchronous_commit +                 │
│                             │ synchronous_standby_names            │
├─────────────────────────────┼──────────────────────────────────────┤
│ Driver connection pool      │ pg.Pool, plus PgBouncer when there   │
│                             │ are many app instances               │
├─────────────────────────────┼──────────────────────────────────────┤
│ Sharding built in (mongos)  │ Partitioning built in; sharding via  │
│                             │ extensions (Citus) or the app        │
├─────────────────────────────┼──────────────────────────────────────┤
│ Rolling upgrades of replica │ pg_upgrade, or logical replication   │
│ set members                 │ to a new major version               │
└─────────────────────────────┴──────────────────────────────────────┘
```

The biggest mindset change for MongoDB users: a PostgreSQL replica set does not elect a new primary on its own.
Something outside PostgreSQL must detect the failure, promote a replica and redirect clients (section 15.15).

---

## 15.3 Roles: users, groups and ownership

🟢 **Essential**

PostgreSQL has one concept, the **role**. A role with `LOGIN` is a user; a role without it is a group. Roles can
be members of other roles and inherit their privileges.

```mermaid
flowchart TD
    api_user[api_user<br/>LOGIN] --> shop_rw[shop_rw<br/>NOLOGIN]
    report_user[report_user<br/>LOGIN] --> shop_ro[shop_ro<br/>NOLOGIN]
    migrator[migrator<br/>LOGIN] --> shop_owner[shop_owner<br/>NOLOGIN, owns schema app]
    shop_rw -->|SELECT, INSERT, UPDATE, DELETE| T[(app tables)]
    shop_ro -->|SELECT| T
    shop_owner -->|owner: ALTER, DROP, GRANT| T
```

```text
┌────────────────────────────┬───────────────────────────────────────┐
│ Concept                    │ Meaning                               │
╞════════════════════════════╪═══════════════════════════════════════╡
│ LOGIN / NOLOGIN            │ Can open a session or not             │
├────────────────────────────┼───────────────────────────────────────┤
│ Membership (IN ROLE, GRANT │ The member inherits the group's       │
│ role TO user)              │ privileges                            │
├────────────────────────────┼───────────────────────────────────────┤
│ Owner                      │ The role that created an object; can  │
│                            │ ALTER, DROP and GRANT it; bypasses    │
│                            │ RLS                                   │
├────────────────────────────┼───────────────────────────────────────┤
│ SUPERUSER                  │ Bypasses every check; never for       │
│                            │ applications                          │
├────────────────────────────┼───────────────────────────────────────┤
│ CREATEDB, CREATEROLE,      │ Powerful attributes, give sparingly   │
│ REPLICATION, BYPASSRLS     │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ PUBLIC                     │ Pseudo-role meaning "every role"      │
└────────────────────────────┴───────────────────────────────────────┘
```

Privileges are granted on objects:

```text
┌──────────┬─────────────────────────────────────────────────────────┐
│ Object   │ Typical privileges                                      │
╞══════════╪═════════════════════════════════════════════════════════╡
│ Database │ CONNECT, CREATE, TEMPORARY                              │
├──────────┼─────────────────────────────────────────────────────────┤
│ Schema   │ USAGE (look inside), CREATE (create objects)            │
├──────────┼─────────────────────────────────────────────────────────┤
│ Table    │ SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES,   │
│          │ TRIGGER                                                 │
├──────────┼─────────────────────────────────────────────────────────┤
│ Column   │ SELECT, INSERT, UPDATE on listed columns                │
├──────────┼─────────────────────────────────────────────────────────┤
│ Sequence │ USAGE (nextval), SELECT, UPDATE                         │
├──────────┼─────────────────────────────────────────────────────────┤
│ Function │ EXECUTE (granted to PUBLIC by default)                  │
└──────────┴─────────────────────────────────────────────────────────┘
```

You need privileges **at every level**: `CONNECT` on the database, `USAGE` on the schema, then the table privilege.

### 🍃 MongoDB comparison

MongoDB's `readWrite` role on a database is roughly `shop_rw` here. PostgreSQL goes further: column-level grants,
per-row policies, and ownership as a separate concept from access.

---

## 15.4 A least-privilege setup

🟢 **Essential**

The design in [sql/15-roles.sql](sql/15-roles.sql):

```text
┌──────────────┬────────────────────┬────────────────────────────────┐
│ Role         │ Kind               │ Purpose                        │
╞══════════════╪════════════════════╪════════════════════════════════╡
│ shop_owner   │ Group, NOLOGIN     │ Owns the database, schema app  │
│              │                    │ and every table                │
├──────────────┼────────────────────┼────────────────────────────────┤
│ migrator     │ Login, member of   │ Runs migrations (SET ROLE      │
│              │ shop_owner         │ shop_owner first)              │
├──────────────┼────────────────────┼────────────────────────────────┤
│ shop_rw      │ Group              │ Read and write data; no DDL    │
├──────────────┼────────────────────┼────────────────────────────────┤
│ api_user     │ Login, in shop_rw  │ The API; max 20 connections, 5 │
│              │                    │ s statement timeout            │
├──────────────┼────────────────────┼────────────────────────────────┤
│ shop_ro      │ Group              │ Read only, no email column     │
├──────────────┼────────────────────┼────────────────────────────────┤
│ report_user  │ Login, in shop_ro  │ Reports; max 5 connections,    │
│              │                    │ read-only sessions             │
└──────────────┴────────────────────┴────────────────────────────────┘
```

```sql
-- 1. Group roles (NOLOGIN): they hold privileges; people and services are members.
CREATE ROLE shop_owner NOLOGIN;          -- owns the schema and every table
CREATE ROLE shop_rw    NOLOGIN;          -- read/write application access
CREATE ROLE shop_ro    NOLOGIN;          -- read-only access (reports, analysts)

-- 2. Login roles (users). Each service gets its own: you can see, limit and revoke it separately.
CREATE ROLE migrator    LOGIN PASSWORD 'migrator-pw' IN ROLE shop_owner;   -- runs migrations
CREATE ROLE api_user    LOGIN PASSWORD 'api-pw'      IN ROLE shop_rw CONNECTION LIMIT 20;
CREATE ROLE report_user LOGIN PASSWORD 'report-pw'   IN ROLE shop_ro CONNECTION LIMIT 5;

-- 3. The database, owned by the owner role; nobody else may connect unless granted.
CREATE DATABASE shop OWNER shop_owner;
\c shop
REVOKE ALL ON DATABASE shop FROM PUBLIC;
GRANT CONNECT ON DATABASE shop TO shop_rw, shop_ro, migrator;

-- 4. A dedicated schema instead of public.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA app AUTHORIZATION shop_owner;
GRANT USAGE ON SCHEMA app TO shop_rw, shop_ro;

-- 5. Default privileges: tables and sequences that shop_owner creates LATER get these grants automatically.
ALTER DEFAULT PRIVILEGES FOR ROLE shop_owner IN SCHEMA app
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO shop_rw;
ALTER DEFAULT PRIVILEGES FOR ROLE shop_owner IN SCHEMA app
    GRANT USAGE, SELECT ON SEQUENCES TO shop_rw;
ALTER DEFAULT PRIVILEGES FOR ROLE shop_owner IN SCHEMA app
    GRANT SELECT ON TABLES TO shop_ro;

-- ... tables created after SET ROLE shop_owner ...

-- 7. Column privileges: reports may not read email addresses.
REVOKE SELECT ON app.customers FROM shop_ro;
GRANT SELECT (id, full_name, created_at) ON app.customers TO shop_ro;
```

Since PostgreSQL 15, ordinary users can no longer create objects in `public` by default; revoking everything on it
(and using your own schema) makes the intent explicit.

### Reading `\du` and `\dp`

```text
                              List of roles
  Role name  |                         Attributes
-------------+------------------------------------------------------------
 api_user    | 20 connections
 migrator    |
 postgres    | Superuser, Create role, Create DB, Replication, Bypass RLS
 report_user | 5 connections
 shop_owner  | Cannot login
 shop_ro     | Cannot login
 shop_rw     | Cannot login
```

```text
 Schema |       Name       |   Type   |       Access privileges        |   Column privileges
--------+------------------+----------+--------------------------------+------------------------
 app    | customers        | table    | shop_owner=arwdDxtm/shop_owner+| id:                   +
        |                  |          | shop_rw=arwd/shop_owner        |   shop_ro=r/shop_owner+
        |                  |          |                                | full_name:            +
        |                  |          |                                |   shop_ro=r/shop_owner+
        |                  |          |                                | created_at:           +
        |                  |          |                                |   shop_ro=r/shop_owner
 app    | customers_id_seq | sequence | shop_owner=rwU/shop_owner     +|
        |                  |          | shop_rw=rU/shop_owner          |
 app    | products         | table    | shop_owner=arwdDxtm/shop_owner+|
        |                  |          | shop_rw=arwd/shop_owner       +|
        |                  |          | shop_ro=r/shop_owner           |
```

`shop_rw=arwd/shop_owner` reads "shop_rw has a, r, w, d, granted by shop_owner":

```text
┌────────┬─────────────────┬────────┬──────────────────┐
│ Letter │ Privilege       │ Letter │ Privilege        │
╞════════╪═════════════════╪════════╪══════════════════╡
│ r      │ SELECT (read)   │ D      │ TRUNCATE         │
├────────┼─────────────────┼────────┼──────────────────┤
│ a      │ INSERT (append) │ x      │ REFERENCES       │
├────────┼─────────────────┼────────┼──────────────────┤
│ w      │ UPDATE (write)  │ t      │ TRIGGER          │
├────────┼─────────────────┼────────┼──────────────────┤
│ d      │ DELETE          │ m      │ MAINTAIN (PG 17) │
├────────┼─────────────────┼────────┼──────────────────┤
│ U      │ USAGE           │ C      │ CREATE           │
├────────┼─────────────────┼────────┼──────────────────┤
│ c      │ CONNECT         │ X      │ EXECUTE          │
└────────┴─────────────────┴────────┴──────────────────┘
```

---

## 15.5 Testing the privileges

🟢 **Essential**

Never trust a privilege setup you have not tried. As `api_user`:

```sql
SELECT current_user, current_setting('search_path') AS search_path, current_setting('statement_timeout') AS st;
INSERT INTO products (sku, name, price) VALUES ('CB-005', 'USB-C Cable', 9.99) RETURNING id;
UPDATE products SET stock = stock - 1 WHERE sku = 'KB-001';
DROP TABLE products;
CREATE TABLE hack (id int);
TRUNCATE products;
SELECT pg_sleep(6);
```

```text
 current_user | search_path | st
--------------+-------------+----
 api_user     | app         | 5s

 id
----
  3

UPDATE 1
ERROR:  must be owner of table products
ERROR:  permission denied for schema app
LINE 1: CREATE TABLE hack (id int);
ERROR:  permission denied for table products
ERROR:  canceling statement due to statement timeout
```

As `report_user`:

```text
SELECT id, full_name FROM customers;            -> 2 rows
SELECT email FROM customers;                    -> ERROR:  permission denied for table customers
SELECT * FROM customers;                        -> ERROR:  permission denied for table customers
UPDATE products SET price = 0;                  -> ERROR:  cannot execute UPDATE in a read-only transaction
BEGIN READ WRITE; INSERT INTO products ...;     -> ERROR:  permission denied for table products
```

Two layers protect the reports: the role setting `default_transaction_read_only = on` (which a user can override
with `BEGIN READ WRITE`), and the missing `INSERT` privilege (which it cannot). `SELECT *` fails because it
includes `email`.

A role without `CONNECT`:

```text
psql: error: connection to server at "localhost" (127.0.0.1), port 5432 failed:
FATAL:  permission denied for database "shop"
DETAIL:  User does not have CONNECT privilege.
```

---

## 15.6 Default privileges and the migration role

🟡 **Important**

`GRANT ... ON ALL TABLES IN SCHEMA` affects only **existing** tables. Tables created by the next migration get
privileges from `ALTER DEFAULT PRIVILEGES`, and only if they are created **by the role named in `FOR ROLE`**.

```sql
-- connected as migrator
CREATE TABLE coupons (code text PRIMARY KEY);        -- owner: migrator
SET ROLE shop_owner;
CREATE TABLE gift_cards (code text PRIMARY KEY);     -- owner: shop_owner
```

```text
 tablename  | tableowner
------------+------------
 coupons    | migrator
 gift_cards | shop_owner
```

As `api_user`:

```text
SELECT count(*) FROM gift_cards;    ->  0
SELECT count(*) FROM coupons;       ->  ERROR:  permission denied for table coupons
```

`coupons` received no default privileges, so the API cannot use it: an outage caused by a successful migration.
Rules:

- Migrations run `SET ROLE shop_owner;` first (Prisma/Drizzle: put it in the connection's options, e.g.
  `options=-c role=shop_owner` in the URL, or as the first statement of each migration).
- Or let the migration user **be** the owner role (simpler, less separation).
- Check with `\ddp` (default privileges) and `\dp` after every new table in staging.

```text
                Default access privileges
   Owner    | Schema |   Type   |    Access privileges
------------+--------+----------+-------------------------
 shop_owner | app    | sequence | shop_rw=rU/shop_owner
 shop_owner | app    | table    | shop_rw=arwd/shop_owner+
            |        |          | shop_ro=r/shop_owner
```

---

## 15.7 Role settings, connection limits and predefined roles

🟡 **Important**

```sql
ALTER ROLE api_user    SET statement_timeout = '5s';
ALTER ROLE api_user    SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE report_user SET statement_timeout = '60s';
ALTER ROLE report_user SET default_transaction_read_only = on;
ALTER ROLE migrator    SET lock_timeout = '5s';
```

Role settings apply to **new** sessions of that role, wherever they come from: they protect the database even when
an application forgets its own timeouts. (`ALTER DATABASE shop SET ...` does the same per database.)

`CONNECTION LIMIT` caps one role, so a runaway report job cannot use every connection:

```text
$ pgbench -h localhost -U report_user -n -f sleep.sql -c 6 -t 1 shop
pgbench: error: connection to server at "localhost" (127.0.0.1), port 5432 failed:
FATAL:  too many connections for role "report_user"
pgbench: error: could not create connection for client 5
```

### Predefined roles

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ Role                        │ Grants                               │
╞═════════════════════════════╪══════════════════════════════════════╡
│ pg_read_all_data /          │ Read / write every table (PG 14+);   │
│ pg_write_all_data           │ good for backups and analysts        │
├─────────────────────────────┼──────────────────────────────────────┤
│ pg_monitor                  │ Read monitoring views and statistics │
│                             │ (pg_stat_activity of all users)      │
├─────────────────────────────┼──────────────────────────────────────┤
│ pg_signal_backend           │ pg_cancel_backend /                  │
│                             │ pg_terminate_backend on              │
│                             │ non-superusers                       │
├─────────────────────────────┼──────────────────────────────────────┤
│ pg_maintain                 │ VACUUM, ANALYZE, REINDEX, REFRESH    │
│                             │ MATERIALIZED VIEW on all tables (PG  │
│                             │ 17)                                  │
├─────────────────────────────┼──────────────────────────────────────┤
│ pg_checkpoint               │ Run CHECKPOINT                       │
├─────────────────────────────┼──────────────────────────────────────┤
│ pg_create_subscription      │ Create logical replication           │
│                             │ subscriptions (PG 16)                │
└─────────────────────────────┴──────────────────────────────────────┘
```

`GRANT pg_monitor TO monitoring_user;` is how a monitoring agent (chapter 16) should connect: never as a superuser.

### Authentication: pg_hba.conf

Who may connect from where, and how, is decided **before** privileges, by `pg_hba.conf` (first matching line wins):

```text
# TYPE  DATABASE     USER         ADDRESS        METHOD
local   all          all                         trust            <- the Docker image's default (local socket)
host    all          all          127.0.0.1/32   trust            <- default: anyone on localhost, no password
host    all          all          all            scram-sha-256    <- default: everyone else, with password
host    replication  replicator   samenet        scram-sha-256    <- added in section 15.11
```

⚠️ The official Docker image trusts every connection from inside the container. Fine for a lab; on a real server,
use `scram-sha-256` everywhere, restrict addresses to your application subnets, and require TLS (`hostssl`).
Chapter 16 covers hardening.

---

## 15.8 Row-level security for multi-tenant apps

🟡 **Important**

In a shared-schema multi-tenant app, every query must filter by tenant. One forgotten `WHERE tenant_id = $1` leaks
another customer's data. **Row-level security (RLS)** makes PostgreSQL add the filter to every query.

```sql
ALTER TABLE app.notes ENABLE ROW LEVEL SECURITY;
-- The application sets app.tenant_id per transaction. Missing setting -> NULL -> no rows.
-- NULLIF: after a transaction that used SET LOCAL ends, the setting reads as '' (not NULL),
-- and ''::int would raise an error.
CREATE POLICY notes_tenant_isolation ON app.notes
    USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::int)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::int);
```

- `USING` filters the rows a query can **see** (SELECT, UPDATE, DELETE).
- `WITH CHECK` validates rows being **written** (INSERT, UPDATE).
- `current_setting('app.tenant_id', true)`: a custom setting; `true` means "return NULL instead of an error if it
  was never set".

As `api_user` (data: tenant 1 has 2 notes, tenant 2 has 1):

```text
SELECT count(*) FROM notes;                                 -> 0   (no tenant set: nothing visible)

BEGIN;
SELECT set_config('app.tenant_id', '1', true);              -- true = local to this transaction
SELECT id, tenant_id, body FROM notes ORDER BY id;
 id | tenant_id |         body
----+-----------+-----------------------
  1 |         1 | Tenant 1: launch plan
  2 |         1 | Tenant 1: pricing
INSERT INTO notes (tenant_id, body) VALUES (2, 'sneaky write into tenant 2');
ERROR:  new row violates row-level security policy for table "notes"
ROLLBACK;

BEGIN;
SET LOCAL app.tenant_id = '2';
SELECT id, tenant_id, body FROM notes;                      -> only "Tenant 2: secret roadmap"
UPDATE notes SET body = 'overwritten' WHERE tenant_id = 1;  -> UPDATE 0
COMMIT;
```

### Who bypasses RLS

```text
owner (SET ROLE shop_owner):        sees 3 rows
owner after FORCE ROW LEVEL SECURITY: sees 0 rows
superuser (postgres):               sees 3 rows
```

Table owners, superusers and roles with `BYPASSRLS` ignore policies. That is why the API must **not** connect as
the owner. `ALTER TABLE ... FORCE ROW LEVEL SECURITY` applies policies to the owner too.

### 🐛 Real bug: the policy crashed after the first request

The first version of the policy used `current_setting('app.tenant_id', true)::int`, and a test with a pool of one
connection failed on the **second** request:

```text
error: invalid input syntax for type integer: ""
  code: '22P02'
```

Once a session has used a custom setting (even with `SET LOCAL`), after the transaction it reads as an **empty
string**, not NULL:

```sql
BEGIN; SET LOCAL app.tenant_id = '1'; COMMIT;
SELECT current_setting('app.tenant_id', true) = '' AS is_empty_string,
       current_setting('app.tenant_id', true) IS NULL AS is_null;
```

```text
 is_empty_string | is_null
-----------------+---------
 t               | f
```

`''::int` raises an error, so every request on a reused pooled connection without a tenant failed with a 500
instead of seeing zero rows. `NULLIF(..., '')` fixes it.

### ⚠️ Session settings leak through the pool

[rls-pool.ts](examples/15-production/rls-pool.ts) uses a pool with one connection, so reuse is guaranteed:

```ts
// ❌ Request A sets the tenant for the SESSION (the pooled connection), then returns it to the pool
async function requestA() {
  const c = await pool.connect();
  try {
    await c.query(`SET app.tenant_id = '1'`);
    return (await c.query('SELECT count(*)::int AS n FROM notes')).rows[0].n;
  } finally { c.release(); }
}
// Request B forgot to set a tenant: it should see nothing
async function requestB() {
  return (await pool.query('SELECT body FROM notes ORDER BY id')).rows.map((r) => r.body);
}

// ✅ Tenant scoped to a transaction: set_config(..., true) disappears at COMMIT/ROLLBACK
async function withTenant<T>(tenantId: number, fn: (c: pg.PoolClient) => Promise<T>) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [String(tenantId)]);
    const result = await fn(c);
    await c.query('COMMIT');
    return result;
  } catch (e) { await c.query('ROLLBACK'); throw e; }
  finally { c.release(); }
}
```

```text
A (tenant 1) sees 2 notes
B (no tenant) sees [ 'Tenant 1: launch plan', 'Tenant 1: pricing' ]

withTenant(2) sees [ 'Tenant 2: secret roadmap' ]
next request (no tenant) sees []
```

Request B saw **tenant 1's data** because the session-level `SET` stayed on the pooled connection. With
`set_config(..., true)` inside a transaction, the setting dies with the transaction. Always scope tenant context to
a transaction (and pass the value as a parameter, as above).

```text
┌──────────────────────────────────────────┬─────────────────────────┐
│ RLS rule                                 │ Why                     │
╞══════════════════════════════════════════╪═════════════════════════╡
│ App connects as a non-owner role without │ Owners and superusers   │
│ BYPASSRLS                                │ skip policies           │
├──────────────────────────────────────────┼─────────────────────────┤
│ Tenant set with set_config(..., true)    │ No leaks between pooled │
│ inside a transaction                     │ requests                │
├──────────────────────────────────────────┼─────────────────────────┤
│ NULLIF(current_setting(..., true), '')   │ Empty string after      │
│ in policies                              │ first use               │
├──────────────────────────────────────────┼─────────────────────────┤
│ Index tenant_id (usually first column of │ Every query now filters │
│ composite indexes)                       │ on it                   │
├──────────────────────────────────────────┼─────────────────────────┤
│ Policies for every command you allow     │ No policy means no      │
│ (FOR SELECT / INSERT ...)                │ access for that command │
├──────────────────────────────────────────┼─────────────────────────┤
│ Test with the real app role, not psql as │ Superuser tests always  │
│ postgres                                 │ pass                    │
└──────────────────────────────────────────┴─────────────────────────┘
```

### 🍃 MongoDB comparison

MongoDB has no row-level policies in the server (Atlas offers some at the API layer): tenant filters live in every
query or in a Mongoose plugin. RLS moves that rule into the database, where a forgotten filter cannot bypass it.

---

## 15.9 Connection management with PgBouncer

🟢 **Essential**

Each PostgreSQL connection is a process with its own memory (chapter 12.14). `max_connections` defaults to 100,
and raising it into the thousands hurts throughput. But 20 API containers × a pool of 10 = 200 connections, and
serverless functions open connections per instance.

Measured with `pgbench -S` (read-only), `max_connections = 100`:

```text
### direct, 200 clients
pgbench: error: connection to server at "pgp" (172.18.0.2), port 5432 failed: FATAL:  sorry, too many clients already
pgbench: error: could not create connection for client 76

### direct, 50 clients
latency average = 0.986 ms
tps = 50709.468272 (without initial connection time)

### via PgBouncer, 200 clients, pool 10
server connections from pgbouncer: 10
number of failed transactions: 0 (0.000%)
latency average = 9.502 ms
tps = 21047.457092 (without initial connection time)
```

PgBouncer served **200 clients with 10 server connections** and no failures. Note what it is **not**: faster. The
extra hop and a single-threaded pooler add cost. (The two tps figures used different client counts, 200 vs 50, so
they do not measure that cost.) PgBouncer solves the
**number of connections**, not query speed.

```mermaid
flowchart LR
    C1[client 1] & C2[client 2] & C3[client ...200] --> PB[PgBouncer<br/>max_client_conn 1000]
    PB --> S1[(server conn 1)] & S2[(...)] & S10[(server conn 10)]
    S1 & S2 & S10 --> PG[(PostgreSQL<br/>max_connections 100)]
```

The configuration ([pgbouncer.ini](examples/15-production/pgbouncer/pgbouncer.ini)):

```ini
[databases]
bench = host=pgp port=5432 dbname=bench
shop  = host=pgp port=5432 dbname=shop

[pgbouncer]
listen_addr = 0.0.0.0
listen_port = 6432
auth_type = scram-sha-256
auth_file = /etc/pgbouncer/userlist.txt
pool_mode = transaction
default_pool_size = 10
max_client_conn = 1000
max_prepared_statements = 200
admin_users = postgres
ignore_startup_parameters = extra_float_digits
```

```text
┌──────────────┬────────────────┬───────────────────┬────────────────┐
│ pool_mode    │ A server       │ Session features  │ Use            │
│              │ connection is  │ work?             │                │
│              │ assigned for   │                   │                │
╞══════════════╪════════════════╪═══════════════════╪════════════════╡
│ session      │ The whole      │ Yes               │ Few benefits;  │
│              │ client session │                   │ legacy apps    │
├──────────────┼────────────────┼───────────────────┼────────────────┤
│ transaction  │ One            │ No (see 15.10)    │ Web apps,      │
│              │ transaction    │                   │ serverless:    │
│              │                │                   │ the usual      │
│              │                │                   │ choice         │
├──────────────┼────────────────┼───────────────────┼────────────────┤
│ statement    │ One statement  │ No;               │ Rare           │
│              │                │ multi-statement   │                │
│              │                │ transactions      │                │
│              │                │ refused           │                │
└──────────────┴────────────────┴───────────────────┴────────────────┘
```

The application only changes its connection string (port 6432). The admin console shows the pools:

```sql
-- psql "postgresql://postgres:pw@pgb:6432/pgbouncer"
SHOW POOLS;    -- cl_active, cl_waiting, sv_active, sv_idle per database/user
SHOW STATS;    -- requests, bytes, average query time
```

`cl_waiting > 0` for long means clients queue for a server connection: increase `default_pool_size` (if the
database has capacity) or make transactions shorter.

Managed alternatives: RDS Proxy, Supabase Supavisor, Neon's pooler, Azure's built-in PgBouncer. PgCat and Odyssey
are multi-threaded poolers.

---

## 15.10 Transaction pooling pitfalls

🟡 **Important**

In transaction mode, consecutive transactions of one client may run on **different** server connections, and one
server connection serves **many** clients. Anything stored in the session survives into someone else's
transaction. The lab used a database entry with `pool_size=1` to make sharing visible:

```text
### client 1 (tenant 1) uses session SET
SET app.tenant_id = '1'
SELECT count(*) FROM app.notes   -> 2

### client 2 (a different connection, never set a tenant)
 tenant | pg_backend_pid
--------+----------------
 1      |            526
         body
-----------------------
 Tenant 1: launch plan
 Tenant 1: pricing
```

Client 2 inherited client 1's tenant and read its data. In transaction mode PgBouncer does not reset session
state between clients.

```text
### advisory lock taken by client 3, then client 3 disconnects
lock 42 still held by pid 526
```

The session-level advisory lock outlived the client that took it, held by a pooled server connection: a lock
nobody can release.

```text
┌────────────────────┬───────────────────────┬───────────────────────┐
│ Feature            │ In transaction mode   │ Use instead           │
╞════════════════════╪═══════════════════════╪═══════════════════════╡
│ SET (session)      │ Leaks to other        │ SET LOCAL /           │
│                    │ clients               │ set_config(..., true) │
│                    │                       │ in a transaction      │
├────────────────────┼───────────────────────┼───────────────────────┤
│ pg_advisory_lock   │ Stays held on the     │ pg_advisory_xact_lock │
│                    │ server connection     │ (released at commit)  │
├────────────────────┼───────────────────────┼───────────────────────┤
│ LISTEN             │ Notifications go to a │ Direct connection for │
│                    │ random later client   │ listeners             │
├────────────────────┼───────────────────────┼───────────────────────┤
│ Temporary tables   │ Visible to other      │ Real tables, or CTEs  │
│                    │ clients, or gone      │                       │
├────────────────────┼───────────────────────┼───────────────────────┤
│ WITH HOLD cursors  │ Break                 │ Keyset pagination     │
├────────────────────┼───────────────────────┼───────────────────────┤
│ Named prepared     │ Need max_prepared_sta │ See below             │
│ statements         │ tements > 0 (1.21+)   │                       │
├────────────────────┼───────────────────────┼───────────────────────┤
│ Role settings      │ Work: applied when    │                       │
│ (statement_timeout │ the server connection │                       │
│ per user)          │ opens                 │                       │
└────────────────────┴───────────────────────┴───────────────────────┘
```

### Prepared statements

`pg` sends named prepared statements when a query has a `name` (chapter 13.6). 200 concurrent named queries through
PgBouncer:

```text
### max_prepared_statements = 200
ok 200, failed 0
### max_prepared_statements = 0
ok 73, failed 127 - prepared statement "account-by-id" already exists
```

Since PgBouncer 1.21, `max_prepared_statements` makes PgBouncer track protocol-level prepared statements per server
connection. With it disabled (the default before 1.21), statements collide across clients. SQL-level
`PREPARE`/`EXECUTE` is never tracked.

---

## 15.11 Streaming replication

🟢 **Essential**

The primary writes every change to the **WAL** (write-ahead log, chapter 1.5). A replica receives the WAL stream
and replays it: a byte-for-byte copy of the whole cluster, readable while it replays (hot standby).

```mermaid
sequenceDiagram
    participant App
    participant P as Primary
    participant W as walsender
    participant R as Replica (walreceiver + startup)
    App->>P: COMMIT
    P->>P: write WAL, flush
    P-->>App: OK (asynchronous replication)
    W->>R: stream WAL records
    R->>R: write, flush, replay
    Note over R: queries see changes after replay
```

### Building a replica

```bash
# 1. On the primary: a replication role, a slot, and a pg_hba.conf line
docker exec pgp psql -U postgres -c "CREATE ROLE replicator WITH REPLICATION LOGIN PASSWORD 'repl-pw'" \
  -c "SELECT pg_create_physical_replication_slot('replica1')"
docker exec pgp sh -c "echo 'host replication replicator samenet scram-sha-256' >> /var/lib/postgresql/data/pg_hba.conf"
docker exec pgp psql -U postgres -c 'SELECT pg_reload_conf()'

# 2. Copy the primary with pg_basebackup; -R writes the standby configuration
docker run --rm --network pgnet -v pgr-data:/var/lib/postgresql/data -e PGPASSWORD=repl-pw postgres:17 sh -c \
  'pg_basebackup -h pgp -U replicator -D /var/lib/postgresql/data -R -X stream -S replica1 -P &&
   chown -R postgres:postgres /var/lib/postgresql/data && chmod 700 /var/lib/postgresql/data'

# 3. Start PostgreSQL on the copy
docker run -d --name pgr --network pgnet -v pgr-data:/var/lib/postgresql/data postgres:17
```

```text
192381/192381 kB (100%), 1/1 tablespace
standby.signal
postgresql.auto.conf
primary_conninfo = 'user=replicator password=''repl-pw'' channel_binding=prefer host=pgp port=5432 ...'
primary_slot_name = 'replica1'
```

```text
LOG:  entering standby mode
LOG:  consistent recovery state reached at 0/A000120
LOG:  started streaming WAL from primary at 0/B000000 on timeline 1
```

`standby.signal` makes the server start as a replica; `primary_conninfo` says where to stream from. ⚠️ `-R` writes
the replication **password in plain text** into `postgresql.auto.conf`; in production use a `.pgpass` file or
certificate authentication.

The default `wal_level = replica` and `max_wal_senders = 10` already allow streaming; no restart was needed.

### What the replica does

```sql
-- on the replica
SELECT pg_is_in_recovery(), (SELECT count(*) FROM app.products) AS products;
INSERT INTO app.products (sku, name, price) VALUES ('X', 'x', 1);
```

```text
 pg_is_in_recovery | products
-------------------+----------
 t                 |        3

ERROR:  cannot execute INSERT in a read-only transaction
```

A row inserted on the primary a moment earlier was already there. Physical replication copies **everything**
(all databases, roles, indexes, DDL), and the replica must run the same major version.

---

## 15.12 Monitoring replicas and replication slots

🟡 **Important**

On the primary:

```sql
SELECT application_name, client_addr, state, sync_state, sent_lsn, replay_lsn, write_lag, replay_lag
FROM pg_stat_replication;
```

```text
 application_name | client_addr |   state   | sync_state | sent_lsn  | replay_lsn |    write_lag    |   replay_lag
------------------+-------------+-----------+------------+-----------+------------+-----------------+-----------------
 walreceiver      | 172.18.0.4  | streaming | async      | 0/B000000 | 0/B000000  | 00:00:00.000157 | 00:00:00.000157
```

On the replica:

```sql
SELECT now() - pg_last_xact_replay_timestamp() AS replay_delay,
       pg_last_wal_receive_lsn() AS received, pg_last_wal_replay_lsn() AS replayed;
```

```text
  replay_delay   | received  | replayed
-----------------+-----------+-----------
 00:00:00.498757 | 0/B002278 | 0/B002278
```

LSNs (log sequence numbers) are positions in the WAL; `pg_wal_lsn_diff(a, b)` gives the distance in bytes.
`replay_delay` grows when the primary is idle too (it measures the last replayed transaction), so alert on bytes of
lag, or on delay only while there is write traffic.

### Replication slots: a safety net that can fill the disk

A **slot** makes the primary keep WAL until the replica has received it, so a replica that disconnects can catch
up instead of needing a new base backup. The cost: with the replica stopped and 15 seconds of `pgbench` writes:

```text
 slot_name | active | retained_wal | wal_status
-----------+--------+--------------+------------
 replica1  | f      | 153 MB       | reserved

 max_slot_wal_keep_size
------------------------
 -1
```

153 MB in 15 seconds; a replica gone for a weekend can fill the primary's disk and **stop the primary**.
After the replica restarted, `retained_wal` went back to `0 bytes`.

```text
┌────────────────────────────┬───────────────────────────────────────┐
│ Setting / check            │ Recommendation                        │
╞════════════════════════════╪═══════════════════════════════════════╡
│ max_slot_wal_keep_size     │ Set a limit (e.g. 50GB): the slot is  │
│                            │ invalidated instead of filling the    │
│                            │ disk                                  │
├────────────────────────────┼───────────────────────────────────────┤
│ Inactive slots (active =   │ Alert; drop slots of replicas that    │
│ f)                         │ are gone: pg_drop_replication_slot()  │
├────────────────────────────┼───────────────────────────────────────┤
│ wal_status = 'unreserved'  │ The replica needs a new base backup   │
│ / 'lost'                   │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ wal_keep_size              │ Alternative to slots: keep a fixed    │
│                            │ amount of WAL                         │
└────────────────────────────┴───────────────────────────────────────┘
```

---

## 15.13 Reading from replicas in Node.js

🟡 **Important**

`node-postgres` connects to one host. Read scaling means a second pool:

```ts
const primary = new pg.Pool({ connectionString: process.env.PRIMARY_URL, max: 5 });
const replica = new pg.Pool({ connectionString: process.env.REPLICA_URL, max: 5 });
```

Replication is asynchronous by default, so a replica can lag. The lab paused replay to make the lag visible
([read-replica.ts](examples/15-production/read-replica.ts)):

```ts
await replica.query('SELECT pg_wal_replay_pause()');        // simulate lag

await primary.query(`UPDATE app.products SET stock = stock - 1 WHERE sku = 'KB-001'`);
console.log('primary stock:', await stockOn(primary));
console.log('replica stock:', await stockOn(replica));
```

```text
primary stock: 24
replica stock: 25 (stale: the user just bought one and sees the old number)
```

### Read-your-writes

After a write, remember the primary's WAL position; read from the replica only once it has replayed that far:

```ts
const { rows: [{ lsn }] } = await primary.query('SELECT pg_current_wal_lsn() AS lsn');
async function readStock(minLsn: string) {
  const { rows: [{ caught_up }] } = await replica.query(
    'SELECT pg_last_wal_replay_lsn() >= $1::pg_lsn AS caught_up', [minLsn]);
  return caught_up ? { from: 'replica', stock: await stockOn(replica) } : { from: 'primary', stock: await stockOn(primary) };
}
```

```text
read-your-writes while paused: { from: 'primary', stock: 24 }
read-your-writes after resume: { from: 'replica', stock: 24 }
```

```text
┌─────────────────────────┬────────────────────┬─────────────────────┐
│ Strategy                │ How                │ Trade-off           │
╞═════════════════════════╪════════════════════╪═════════════════════╡
│ Primary for everything  │ Route by request   │ Simple; most common │
│ a user just changed     │ type               │                     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ Sticky primary after a  │ Cookie / session   │ No LSN tracking     │
│ write                   │ flag for N seconds │                     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ LSN check (above)       │ Store the LSN in   │ Precise; one extra  │
│                         │ the session        │ query               │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ Replicas only for       │ Separate pool for  │ No consistency      │
│ analytics, exports,     │ background jobs    │ surprises in the UI │
│ search                  │                    │                     │
└─────────────────────────┴────────────────────┴─────────────────────┘
```

⚠️ Long queries on a replica can conflict with replay (the primary vacuumed rows the query still needs):
`ERROR: canceling statement due to conflict with recovery`. `hot_standby_feedback = on` on the replica avoids most
cancellations, at the cost of some bloat on the primary.

---

## 15.14 Synchronous replication

🔵 **Optional** · 🟡 **Important** when losing a committed transaction is unacceptable

With asynchronous replication, a primary that crashes may take its last commits with it. Synchronous replication
makes `COMMIT` wait until a standby confirms.

```sql
ALTER SYSTEM SET synchronous_standby_names = '*';    -- any one standby
SELECT pg_reload_conf();
```

```text
walreceiver|sync
INSERT ...  Time: 3.552 ms            (a commit now includes a round trip to the standby)
```

Then the only standby was stopped:

```text
--- replica stopped; commit with a 5 s client timeout:
exit=124                                         <- the client gave up; the commit never returned
742|active|IPC/SyncRep|INSERT INTO pgbench_history (tid, bid, a
```

The commit **hangs** (`wait_event = SyncRep`) until a standby comes back. Other sessions do not see the row while
it waits. Cancelling the wait:

```text
session B sees 0 rows while A waits
cancel: true
[session A] WARNING:  canceling wait for synchronous replication due to user request
[session A] DETAIL:  The transaction has already committed locally, but might not have been replicated to the standby.
[session A] INSERT 0 1
after cancel, session B sees 1 row(s)
```

The transaction was already committed locally; cancelling only stops the waiting. That is why a client timeout
during a commit means "unknown outcome", not "failed".

```text
┌─────────────────────┬─────────────────────────┬────────────────────┐
│ synchronous_commit  │ COMMIT returns when     │ Risk               │
╞═════════════════════╪═════════════════════════╪════════════════════╡
│ off                 │ Before local flush      │ Last ~600 ms of    │
│                     │                         │ commits lost on    │
│                     │                         │ crash (no          │
│                     │                         │ corruption)        │
├─────────────────────┼─────────────────────────┼────────────────────┤
│ local               │ Flushed locally         │ Lost on failover   │
│                     │                         │ if not replicated  │
├─────────────────────┼─────────────────────────┼────────────────────┤
│ remote_write        │ Standby received it (OS │ Lost if both crash │
│                     │ buffer)                 │                    │
├─────────────────────┼─────────────────────────┼────────────────────┤
│ on (default)        │ Standby flushed it,     │ Commit waits for   │
│                     │ when synchronous_standb │ the standby        │
│                     │ y_names is set          │                    │
├─────────────────────┼─────────────────────────┼────────────────────┤
│ remote_apply        │ Standby replayed it     │ Slowest;           │
│                     │ (visible there)         │ read-your-writes   │
│                     │                         │ on that standby    │
└─────────────────────┴─────────────────────────┴────────────────────┘
```

Use at least two synchronous candidates (`synchronous_standby_names = 'ANY 1 (r1, r2)'`) so that losing one standby
does not stop all writes. `synchronous_commit` can be set per transaction: `SET LOCAL synchronous_commit = local`
for unimportant writes, `remote_apply` for a write that must be visible on replicas.

---

## 15.15 Failover and high availability

🟡 **Important**

### Promoting a replica

```text
### primary stopped
promote: true                           (SELECT pg_promote(wait => true) on the replica)
in recovery: false

LOG:  received promote request
LOG:  selected new timeline ID: 2
LOG:  database system is ready to accept connections
```

```sql
INSERT INTO app.products (sku, name, price) VALUES ('DK-004', 'Standing Desk', 449.00) RETURNING id, sku;
```

```text
 id |  sku
----+--------
 36 | DK-004
```

The new primary works, on a new **timeline** (a new branch of WAL history). The id jumped from 3 to **36**:
sequences log values ahead in batches of 32, and a promoted replica continues after the logged value. Never assume
ids are gapless (chapter 9.20).

### Clients must find the new primary

libpq clients (psql, many drivers) accept several hosts and pick the writable one:

```text
psql "postgresql://postgres@pgp:5432,pgr:5432/shop?target_session_attrs=read-write"
before failover: connected to 172.18.0.2/32, in recovery: false
after failover:  connected to 172.18.0.4/32, in recovery: false
```

`node-postgres` does not support multiple hosts. Use one stable endpoint that moves to the new primary: a DNS name
or virtual IP managed by the HA tool, HAProxy, PgBouncer, or the cloud provider's endpoint. Expect connection
errors (`ECONNREFUSED`, `57P01 admin_shutdown`, `connection terminated unexpectedly`) for a few seconds during
failover: the pool drops broken connections; retry idempotent requests.

### ⚠️ Split brain

When the old primary came back, nothing stopped it from accepting writes:

```text
pgp: in recovery=false, accepts write: 1
pgr: in recovery=false, accepts write: 1
old primary accepted id 4
```

Two primaries, two diverging histories. Any client still connected to the old one writes data that the new one
never sees. HA tools prevent this with **fencing**: the old primary is shut down or blocked before a new one is
promoted.

### Rejoining the old primary: pg_rewind

`pg_rewind` turns the old primary into a replica of the new one by copying back only the changed blocks:

```text
pg_rewind: error: target server needs to use either data checksums or "wal_log_hints = on"
```

Prerequisites: data checksums (`initdb --data-checksums`; on by default in PostgreSQL 18) or `wal_log_hints = on`.
With `wal_log_hints = on`, the first attempt still failed:

```text
pg_rewind: error: could not open file "/var/lib/postgresql/data/pg_wal/000000010000000000000002": No such file or directory
pg_rewind: error: could not find previous WAL record at 0/2000120
```

The old primary had already recycled the WAL from before the divergence. With `wal_keep_size = 512MB` (or a WAL
archive, chapter 16):

```text
pg_rewind: servers diverged at WAL location 0/3000000 on timeline 1
pg_rewind: rewinding from last common checkpoint at 0/2000080 on timeline 1
pg_rewind: Done!
```

After adding `standby.signal` and `primary_conninfo`, the old primary started as a replica:

```text
a1 in recovery: true
1 before failover
2 on new primary a2
3 after rejoin
```

Row 99, written to the old primary during the split brain, is **gone**: rewinding discards the losing side's
writes. (In the failed attempt, the server started in recovery with its divergent data, still showing row 99 and
missing rows 2 and 3: always check `pg_rewind`'s exit status.)

### HA in practice

```text
┌─────────────────────────────────┬──────────────────────────────────┐
│ Option                          │ What it does                     │
╞═════════════════════════════════╪══════════════════════════════════╡
│ Managed service (RDS, Cloud     │ Replicas, failover, endpoints,   │
│ SQL, Azure, Aurora, Supabase,   │ backups handled for you          │
│ Neon)                           │                                  │
├─────────────────────────────────┼──────────────────────────────────┤
│ Patroni (+ etcd/Consul)         │ The standard self-hosted HA:     │
│                                 │ leader election, fencing,        │
│                                 │ promotion, pg_rewind             │
├─────────────────────────────────┼──────────────────────────────────┤
│ CloudNativePG (Kubernetes       │ HA clusters on Kubernetes        │
│ operator)                       │                                  │
├─────────────────────────────────┼──────────────────────────────────┤
│ repmgr, pg_auto_failover        │ Simpler self-hosted alternatives │
├─────────────────────────────────┼──────────────────────────────────┤
│ Manual promotion with a runbook │ Acceptable for small systems     │
│                                 │ with relaxed RTO                 │
└─────────────────────────────────┴──────────────────────────────────┘
```

Two numbers drive the design: **RPO** (how much committed data you may lose: asynchronous means seconds, synchronous
means zero) and **RTO** (how long you may be down: automatic failover means 30-60 s, manual means however long it
takes to wake someone up).

---

## 15.16 Logical replication and zero-downtime upgrades

🔵 **Optional** · 🟡 **Important** for major-version upgrades and migrations

**Logical replication** sends row changes (INSERT/UPDATE/DELETE) for chosen tables, decoded from the WAL. Unlike
physical replication, publisher and subscriber can run **different major versions**, and the subscriber is a
normal writable database. The lab upgraded the `shop` data from PostgreSQL 17 to 18 this way.

```bash
# 1. Publisher needs wal_level = logical (restart)
docker exec pgr psql -U postgres -c "ALTER SYSTEM SET wal_level = logical" && docker restart pgr

# 2. New server, schema only (logical replication copies data, not DDL)
docker exec n18 psql -U postgres -c 'CREATE DATABASE shop'
docker exec pgr pg_dump -U postgres -d shop --schema-only --no-owner --no-privileges | docker exec -i n18 psql -U postgres -d shop
```

```sql
-- 3. On the old server
CREATE PUBLICATION shop_upgrade FOR TABLES IN SCHEMA app;
-- 4. On the new server: copies existing rows, then streams changes
CREATE SUBSCRIPTION shop_upgrade CONNECTION 'host=pgr dbname=shop user=postgres password=pw' PUBLICATION shop_upgrade;
```

```text
NOTICE:  created replication slot "shop_upgrade" on publisher
CREATE SUBSCRIPTION

  table_name   | state
---------------+-------
 app.customers | r
 app.notes     | r
 app.products  | r
```

State `r` means ready: the initial copy is done and changes stream continuously.

### What logical replication does not do (all observed)

```text
### sequences
old server products_id_seq: 37
new server products_id_seq: 1 (is_called false)
```

**Sequences are not replicated.** After cutover, the first insert would try id 1 and collide.

```text
### table without primary key
UPDATE app.audit_log SET msg = 'changed'
ERROR:  cannot update table "audit_log" because it does not have a replica identity and publishes updates
HINT:  To enable updating the table, set REPLICA IDENTITY using ALTER TABLE.
```

That error happened **on the old (production) server**: once a table without a primary key is published, updates
and deletes on it fail there. Give every table a primary key (or `REPLICA IDENTITY FULL`).

```text
### DDL is not replicated
ERROR:  logical replication target relation "app.audit_log" does not exist          (subscriber log)
```

Because the publication is `FOR TABLES IN SCHEMA app`, the new table was published automatically, and the
subscriber stopped applying **all** changes until the table was created there too. A new table's existing rows
arrive only after a refresh:

```text
coupons on subscriber before refresh: 0
coupons on subscriber after REFRESH PUBLICATION: 1             (ALTER SUBSCRIPTION shop_upgrade REFRESH PUBLICATION)
```

A column added only on the publisher stopped replication as well, until it was added on the subscriber; then the
queued row arrived intact:

```text
ERROR:  logical replication target relation "app.products" is missing replicated column: "size"
after adding it on the subscriber: MARK-2 size=XL
```

Rule during a migration window: **freeze DDL**, or apply every DDL change to the subscriber **first**.

### Cutover

1. Wait until the subscriber has caught up (slot lag `0 bytes` on the publisher).
2. Stop writes on the old server (maintenance mode, or revoke write privileges).
3. Copy sequence values ([copy-sequences.sql](examples/15-production/copy-sequences.sql)):

```sql
-- Run on the OLD server after writes have stopped: prints one setval() per sequence for the NEW server.
SELECT format('SELECT setval(%L, %s, true);', schemaname || '.' || sequencename, last_value)
FROM pg_sequences
WHERE schemaname = 'app' AND last_value IS NOT NULL;
```

```text
SELECT setval('app.customers_id_seq', 2, true);
SELECT setval('app.products_id_seq', 40, true);
SELECT setval('app.notes_id_seq', 3, true);
```

4. Point the application at the new server, then remove the subscription and the publisher's slot:

```sql
-- new server
ALTER SUBSCRIPTION shop_upgrade DISABLE;
ALTER SUBSCRIPTION shop_upgrade SET (slot_name = NONE);
DROP SUBSCRIPTION shop_upgrade;
-- old server
SELECT pg_drop_replication_slot('shop_upgrade');
```

```text
-- first insert on PostgreSQL 18
 id |  sku
----+-------
 41 | NEW-1
```

Write downtime is the duration of steps 2-4 (not timed in this lab; rehearse it to learn yours). Roles and privileges are not part of the copy either:
`pg_dumpall --roles-only` moves them.

```text
┌──────────────────┬─────────────────────┬───────────────────────────┐
│ Upgrade method   │ Downtime            │ Notes                     │
╞══════════════════╪═════════════════════╪═══════════════════════════╡
│ pg_dump /        │ Long (proportional  │ Simplest; fine for small  │
│ pg_restore       │ to size)            │ databases                 │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ pg_upgrade       │ Minutes             │ In place; replicas must   │
│ --link           │                     │ be rebuilt or upgraded    │
│                  │                     │ too                       │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Logical          │ Seconds             │ Most work; sequences, DDL │
│ replication      │                     │ and roles by hand         │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Managed          │ Seconds to a minute │ Logical replication done  │
│ blue/green (RDS) │                     │ for you                   │
└──────────────────┴─────────────────────┴───────────────────────────┘
```

Other uses of logical replication: copying a subset of tables to an analytics database, consolidating several
databases into one, and change data capture (Debezium reads the same decoded stream).

---

## 15.17 Configuration and tuning

🟡 **Important**

Every setting has a **context** that says how it changes:

```text
              name              | setting | unit |  context
--------------------------------+---------+------+------------
 autovacuum_vacuum_scale_factor | 0.2     |      | sighup
 checkpoint_timeout             | 300     | s    | sighup
 effective_cache_size           | 524288  | 8kB  | user
 io_method                      | worker  |      | postmaster
 log_min_duration_statement     | -1      | ms   | superuser
 maintenance_work_mem           | 65536   | kB   | user
 max_connections                | 100     |      | postmaster
 max_wal_size                   | 1024    | MB   | sighup
 random_page_cost               | 4       |      | user
 shared_buffers                 | 16384   | 8kB  | postmaster
 wal_level                      | replica |      | postmaster
 work_mem                       | 4096    | kB   | user
```

(PostgreSQL 18 defaults; `io_method` is new in 18. `shared_buffers` = 16384 × 8 kB = 128 MB.)

```text
┌──────────────────┬─────────────────────────────────────────────────┐
│ Context          │ Change takes effect                             │
╞══════════════════╪═════════════════════════════════════════════════╡
│ postmaster       │ Only after a server restart                     │
├──────────────────┼─────────────────────────────────────────────────┤
│ sighup           │ After SELECT pg_reload_conf() (or a SIGHUP)     │
├──────────────────┼─────────────────────────────────────────────────┤
│ superuser / user │ Per session with SET; also per role or database │
└──────────────────┴─────────────────────────────────────────────────┘
```

`ALTER SYSTEM` writes `postgresql.auto.conf`. A reload applies what it can and reports the rest:

```sql
ALTER SYSTEM SET shared_buffers = '512MB';
ALTER SYSTEM SET log_min_duration_statement = '250ms';
SELECT pg_reload_conf();
SELECT name, setting, pending_restart FROM pg_settings WHERE name IN ('shared_buffers','log_min_duration_statement');
SELECT name, setting, applied, error FROM pg_file_settings WHERE sourcefile LIKE '%auto.conf';
```

```text
            name            | setting | pending_restart
----------------------------+---------+-----------------
 log_min_duration_statement | 250     | f
 shared_buffers             | 16384   | t

            name            | setting | applied |            error
----------------------------+---------+---------+------------------------------
 shared_buffers             | 512MB   | f       | setting could not be applied
 log_min_duration_statement | 250ms   | t       |
```

After a restart: `shared_buffers = 512MB`. Scope settings as narrowly as possible:
`ALTER DATABASE shop SET work_mem = '32MB'` gave `work_mem = 32MB` only in `shop`.

### Starting values for a dedicated server

```text
┌────────────────────────────┬───────────────┬───────────────────────┐
│ Setting                    │ Starting      │ Why                   │
│                            │ point         │                       │
╞════════════════════════════╪═══════════════╪═══════════════════════╡
│ shared_buffers             │ 25% of RAM    │ PostgreSQL's cache;   │
│                            │               │ the OS cache does the │
│                            │               │ rest                  │
├────────────────────────────┼───────────────┼───────────────────────┤
│ effective_cache_size       │ 50-75% of RAM │ Planner hint only:    │
│                            │               │ how much is probably  │
│                            │               │ cached                │
├────────────────────────────┼───────────────┼───────────────────────┤
│ work_mem                   │ 16-64MB       │ Per sort/hash, per    │
│                            │               │ connection (chapter   │
│                            │               │ 12.7)                 │
├────────────────────────────┼───────────────┼───────────────────────┤
│ maintenance_work_mem       │ 512MB-2GB     │ VACUUM, CREATE INDEX  │
│                            │               │ speed                 │
├────────────────────────────┼───────────────┼───────────────────────┤
│ max_connections            │ 100-300 with  │ Processes cost memory │
│                            │ a pooler      │ and contention        │
├────────────────────────────┼───────────────┼───────────────────────┤
│ random_page_cost           │ 1.1-2 on SSD  │ Default 4 assumes     │
│                            │               │ spinning disks        │
│                            │               │ (chapter 12.8)        │
├────────────────────────────┼───────────────┼───────────────────────┤
│ max_wal_size               │ 4-16GB        │ Fewer forced          │
│                            │               │ checkpoints under     │
│                            │               │ write load            │
├────────────────────────────┼───────────────┼───────────────────────┤
│ checkpoint_completion_targ │ 0.9 (default) │ Spreads checkpoint    │
│ et                         │               │ I/O                   │
├────────────────────────────┼───────────────┼───────────────────────┤
│ wal_compression            │ lz4 or zstd   │ Less WAL volume,      │
│                            │               │ faster replication    │
├────────────────────────────┼───────────────┼───────────────────────┤
│ max_slot_wal_keep_size     │ e.g. 10-50GB  │ Slots cannot fill the │
│                            │               │ disk                  │
├────────────────────────────┼───────────────┼───────────────────────┤
│ log_min_duration_statement │ 250-1000ms    │ Log slow queries      │
│                            │               │ (chapter 16)          │
├────────────────────────────┼───────────────┼───────────────────────┤
│ idle_in_transaction_sessio │ 1-10 min      │ Kill forgotten        │
│ n_timeout                  │               │ transactions          │
└────────────────────────────┴───────────────┴───────────────────────┘
```

Tools such as PGTune produce a first configuration from RAM, CPUs and workload; then measure (chapter 12) and
adjust one setting at a time. Managed services expose the same settings as "parameter groups" or "flags".

---

## 15.18 Scaling strategies

🟡 **Important**

Scale in this order; each step is more complex than the previous one.

```mermaid
flowchart TD
    A[Slow or overloaded] --> B{Measured the cause?<br/>pg_stat_statements}
    B -->|queries| C[Indexes, query rewrites, N+1<br/>chapter 12]
    B -->|connections| D[Pooling: PgBouncer]
    B -->|CPU / memory / IO| E[Bigger server: vertical scaling]
    E --> F{Read-heavy?}
    F -->|yes| G[Read replicas + caching]
    F -->|no, write-heavy| H[Partitioning, batching, archiving old data]
    H --> I[Sharding: Citus, or by tenant in the app]
```

```text
┌─────────────────────┬─────────────────────┬────────────────────────┐
│ Strategy            │ Helps with          │ Cost / limits          │
╞═════════════════════╪═════════════════════╪════════════════════════╡
│ Query and index     │ Most performance    │ Engineering time; the  │
│ fixes               │ problems            │ cheapest by far        │
├─────────────────────┼─────────────────────┼────────────────────────┤
│ Connection pooling  │ Too many            │ Transaction-mode       │
│                     │ connections         │ restrictions (15.10)   │
├─────────────────────┼─────────────────────┼────────────────────────┤
│ Vertical scaling    │ CPU, RAM, IOPS      │ Price; one machine's   │
│                     │                     │ ceiling (very high     │
│                     │                     │ today)                 │
├─────────────────────┼─────────────────────┼────────────────────────┤
│ Read replicas       │ Read throughput,    │ Replication lag;       │
│                     │ analytics isolation │ writes do not scale    │
├─────────────────────┼─────────────────────┼────────────────────────┤
│ Caching (Redis,     │ Repeated reads      │ Invalidation,          │
│ HTTP, materialized  │                     │ staleness              │
│ views)              │                     │                        │
├─────────────────────┼─────────────────────┼────────────────────────┤
│ Partitioning        │ Huge tables,        │ Partition key in       │
│ (chapter 12.18)     │ retention (drop old │ queries and keys       │
│                     │ partitions)         │                        │
├─────────────────────┼─────────────────────┼────────────────────────┤
│ Archiving / moving  │ Table size, vacuum  │ Separate queries for   │
│ cold data           │ cost                │ old data               │
├─────────────────────┼─────────────────────┼────────────────────────┤
│ Sharding (Citus,    │ Write throughput    │ Cross-shard queries,   │
│ app-level by        │ beyond one machine  │ transactions,          │
│ tenant)             │                     │ operations             │
└─────────────────────┴─────────────────────┴────────────────────────┘
```

Single PostgreSQL servers routinely handle tens of thousands of transactions per second and multi-terabyte
databases. Most applications never need sharding; they need indexes, pooling and a replica.

### Concurrency at scale (recap)

```text
┌───────────────────────┬─────────────────────────────────┬──────────┐
│ Problem               │ Solution                        │ Chapter  │
╞═══════════════════════╪═════════════════════════════════╪══════════╡
│ Hot row (one counter  │ Batch, or split into N rows and │ 9        │
│ updated by everyone)  │ sum                             │          │
├───────────────────────┼─────────────────────────────────┼──────────┤
│ Job queue             │ SELECT ... FOR UPDATE SKIP      │ 9.15     │
│                       │ LOCKED                          │          │
├───────────────────────┼─────────────────────────────────┼──────────┤
│ Run a job once across │ pg_advisory_xact_lock /         │ 9.18     │
│ instances             │ pg_try_advisory_lock            │          │
├───────────────────────┼─────────────────────────────────┼──────────┤
│ Lost updates          │ Atomic UPDATE ... WHERE, FOR    │ 9.14,    │
│                       │ UPDATE, SERIALIZABLE + retry    │ 14.7     │
├───────────────────────┼─────────────────────────────────┼──────────┤
│ Migrations blocking   │ lock_timeout, CONCURRENTLY,     │ 9.16,    │
│ traffic               │ expand/contract                 │ 14.15    │
├───────────────────────┼─────────────────────────────────┼──────────┤
│ Long transactions     │ idle_in_transaction_session_tim │ 12.17    │
│ blocking vacuum       │ eout, monitoring                │          │
└───────────────────────┴─────────────────────────────────┴──────────┘
```

---

## Common mistakes

```text
┌──────────────────────────┬────────────────┬────────────────────────┐
│ Mistake                  │ Consequence    │ Fix                    │
╞══════════════════════════╪════════════════╪════════════════════════╡
│ Application connects as  │ Any bug or     │ Dedicated non-owner    │
│ superuser or table owner │ injection can  │ login role per service │
│                          │ drop tables;   │                        │
│                          │ RLS bypassed   │                        │
├──────────────────────────┼────────────────┼────────────────────────┤
│ One shared login for all │ Cannot limit,  │ One role per service   │
│ services                 │ audit or       │                        │
│                          │ revoke one     │                        │
│                          │ service        │                        │
├──────────────────────────┼────────────────┼────────────────────────┤
│ Migrator creates tables  │ No default     │ SET ROLE shop_owner in │
│ as itself                │ privileges:    │ migrations             │
│                          │ permission     │                        │
│                          │ denied in the  │                        │
│                          │ API            │                        │
├──────────────────────────┼────────────────┼────────────────────────┤
│ GRANT ON ALL TABLES      │ New tables     │ ALTER DEFAULT          │
│ once, never again        │ inaccessible   │ PRIVILEGES             │
├──────────────────────────┼────────────────┼────────────────────────┤
│ current_setting(...)::in │ Errors after   │ NULLIF(current_setting │
│ t in RLS policies        │ the first      │ (..., true), '')       │
│                          │ request on a   │                        │
│                          │ connection     │                        │
├──────────────────────────┼────────────────┼────────────────────────┤
│ Session SET for tenant   │ Tenant leaks   │ set_config(..., true)  │
│ context                  │ to the next    │ in a transaction       │
│                          │ request on     │                        │
│                          │ that           │                        │
│                          │ connection     │                        │
├──────────────────────────┼────────────────┼────────────────────────┤
│ Session features through │ Leaked         │ Transaction-scoped     │
│ transaction pooling      │ settings,      │ equivalents; direct    │
│                          │ orphaned       │ connections            │
│                          │ advisory       │                        │
│                          │ locks, lost    │                        │
│                          │ LISTEN         │                        │
├──────────────────────────┼────────────────┼────────────────────────┤
│ PgBouncer < 1.21 or      │ "prepared      │ Upgrade / enable it,   │
│ max_prepared_statements  │ statement      │ or unnamed queries     │
│ = 0 with named           │ already        │                        │
│ statements               │ exists"        │                        │
├──────────────────────────┼────────────────┼────────────────────────┤
│ Raising max_connections  │ Memory         │ Pooling                │
│ to thousands             │ pressure,      │                        │
│                          │ lower          │                        │
│                          │ throughput     │                        │
├──────────────────────────┼────────────────┼────────────────────────┤
│ Replication slot of a    │ WAL fills the  │ max_slot_wal_keep_size │
│ dead replica             │ disk, primary  │ ; alert on inactive    │
│                          │ stops          │ slots                  │
├──────────────────────────┼────────────────┼────────────────────────┤
│ Reading your own write   │ User sees      │ Primary after writes,  │
│ from a replica           │ stale data     │ or LSN check           │
├──────────────────────────┼────────────────┼────────────────────────┤
│ One synchronous standby  │ Writes hang    │ ANY 1 (r1, r2), or     │
│                          │ when it is     │ async + good           │
│                          │ down           │ monitoring             │
├──────────────────────────┼────────────────┼────────────────────────┤
│ Promoting without        │ Split brain:   │ Patroni / managed      │
│ fencing the old primary  │ diverging data │ failover               │
├──────────────────────────┼────────────────┼────────────────────────┤
│ No wal_log_hints /       │ pg_rewind      │ Enable checksums at    │
│ checksums                │ impossible;    │ initdb or              │
│                          │ rebuild        │ wal_log_hints          │
│                          │ replicas from  │                        │
│                          │ scratch        │                        │
├──────────────────────────┼────────────────┼────────────────────────┤
│ Logical replication      │ Duplicate key  │ setval() during        │
│ without sequence sync    │ errors after   │ cutover                │
│                          │ cutover        │                        │
├──────────────────────────┼────────────────┼────────────────────────┤
│ DDL during logical       │ Subscription   │ Freeze DDL or apply to │
│ replication              │ stops          │ subscriber first       │
├──────────────────────────┼────────────────┼────────────────────────┤
│ Tables without primary   │ Updates fail   │ Primary key on every   │
│ keys                     │ once published │ table                  │
├──────────────────────────┼────────────────┼────────────────────────┤
│ Tuning many settings at  │ No idea what   │ One change at a time,  │
│ once without measuring   │ helped or hurt │ measured               │
└──────────────────────────┴────────────────┴────────────────────────┘
```

---

## Best practices

1. **One login role per service**, inheriting from NOLOGIN group roles; owners separate from users.
2. **Least privilege**: CONNECT, schema USAGE, table privileges only as needed; column grants for sensitive data.
3. **Default privileges** for the owner role, and migrations that `SET ROLE` to it; verify with `\dp` in staging.
4. **Role-level safety settings**: `statement_timeout`, `idle_in_transaction_session_timeout`, `lock_timeout`,
   connection limits, read-only defaults for reporting roles.
5. **RLS for multi-tenant data**, with transaction-scoped tenant context and tests run as the application role.
6. **A pooler** when connections × instances approach `max_connections`; transaction mode with its rules.
7. **At least one replica** with monitoring of lag and slots; `max_slot_wal_keep_size` set.
8. **Route reads deliberately**: primary for read-your-writes, replicas for tolerant reads.
9. **Automated failover with fencing** (managed service or Patroni), tested regularly; clients use one stable
   endpoint and retry.
10. **Enable data checksums** on new clusters (default in PostgreSQL 18).
11. **Plan major upgrades**: logical replication with a rehearsed cutover script, or `pg_upgrade` in a window.
12. **Tune from measurements**, starting from sensible defaults for RAM and storage.
13. **Scale in order**: queries, pooling, bigger machine, replicas, partitioning, and only then sharding.

---

## Key takeaways

- Roles are users and groups; privileges are needed at database, schema, table (and column) level.
- `ALTER DEFAULT PRIVILEGES FOR ROLE x` only applies to objects **x** creates: a migrator creating tables as itself
  broke the API (`permission denied for table coupons`).
- Role settings (timeouts, read-only) and `CONNECTION LIMIT` protect the database from misbehaving clients.
- RLS adds a tenant filter to every query; owners and superusers bypass it; `FORCE` applies it to owners.
- Custom settings read as `''` after first use in a session: `NULLIF` in policies. Session `SET` leaked tenant 1's
  data to the next request; `set_config(..., true)` in a transaction did not.
- PgBouncer served 200 clients with 10 server connections (direct connections failed at ~75), but it does not make
  queries faster.
- Transaction pooling leaks session state between clients (settings, advisory locks); prepared statements need
  `max_prepared_statements` (1.21+).
- `pg_basebackup -R` builds a streaming replica in minutes; replicas are read-only copies of the whole cluster.
- An inactive slot retained 153 MB of WAL in 15 seconds: limit with `max_slot_wal_keep_size`.
- A replica returned stock 25 while the primary had 24; an LSN check gives read-your-writes.
- Synchronous commit hung with its only standby down; a cancelled wait had "already committed locally".
- Promotion works in seconds, but sequences jump (3 to 36), clients need a moving endpoint, and an unfenced old
  primary causes split brain; `pg_rewind` needs checksums or `wal_log_hints` plus retained WAL, and discards the
  losing side's writes.
- Logical replication moved the data from 17 to 18 with writes stopped only for the cutover, but does not copy sequences, DDL or roles, and
  stops on missing tables or columns.
- Settings have contexts (restart, reload, session); `pending_restart` and `pg_file_settings` show what applied.

---

## Practical exercise

Use the lab from [examples/15-production/README.md](examples/15-production/README.md).

1. **Analyst access.** Create a login `analyst` for a data analyst: read every table in `app`, never see customer
   emails, no write access even with `BEGIN READ WRITE`, queries limited to 30 seconds, at most 3 connections. Prove
   each rule.
2. **Support staff and RLS.** Support staff must read the notes of **every** tenant, but must not change any. Add
   this without weakening the tenant policy for the API.
3. **Size the connections.** 12 API containers with `pg.Pool({ max: 10 })`, 4 workers with `max: 5`, a cron
   service with `max: 2`; the database has `max_connections = 100`. What happens at peak? Design the PgBouncer setup
   and pool sizes.
4. **Replication health query.** Write one query for the primary that lists (a) replication slots that are inactive
   or retain more than 1 GB, and (b) replicas more than 10 MB or 30 seconds behind. Test it with a forgotten slot.
5. **Upgrade plan.** Write the runbook for moving a 300 GB production database from PostgreSQL 17 to 18 with less
   than one minute of write downtime. Include what to check before cutover and how to roll back.

<details>
<summary><strong>Show solutions</strong></summary>

**1.** Reuse the read-only group:

```sql
CREATE ROLE analyst LOGIN PASSWORD 'analyst-pw' IN ROLE shop_ro CONNECTION LIMIT 3;
ALTER ROLE analyst SET statement_timeout = '30s';
ALTER ROLE analyst SET default_transaction_read_only = on;
ALTER ROLE analyst SET search_path = app;
```

```text
SELECT full_name FROM customers ORDER BY id;     -> Asha Rao, Ben Carter
SELECT email FROM customers;                     -> ERROR:  permission denied for table customers
SELECT current_setting('statement_timeout') AS timeout, current_setting('transaction_read_only') AS read_only;
 timeout | read_only
---------+-----------
 30s     | on
```

`BEGIN READ WRITE` would bypass the read-only default, but `shop_ro` has no write privileges (section 15.5), and
the connection limit is enforced as in section 15.7. Because `shop_ro` has default privileges, the analyst also
gets future tables automatically.

**2.** Policies of the same command are combined with OR (permissive). Add a SELECT-only policy for a support
role:

```sql
CREATE ROLE support_staff LOGIN PASSWORD 'support-pw' IN ROLE shop_rw;
CREATE POLICY notes_support_read ON app.notes FOR SELECT TO support_staff USING (true);
```

```text
SELECT tenant_id, body FROM app.notes ORDER BY id;
 tenant_id |           body
-----------+--------------------------
         1 | Tenant 1: launch plan
         1 | Tenant 1: pricing
         2 | Tenant 2: secret roadmap

UPDATE app.notes SET body = 'edited by support' WHERE tenant_id = 2;
UPDATE 0
```

The UPDATE is still filtered by the tenant policy (no tenant set: no rows). The API role is unaffected, because
the new policy applies only `TO support_staff`. (Better still: give support a role in `shop_ro`, so writes are
impossible by privilege, not just by policy.)

**3.** Peak demand: 12 × 10 + 4 × 5 + 2 = **142** connections, more than 100 (minus 3 reserved for superusers):
the last services get `sorry, too many clients already` exactly when traffic is highest, and autoscaling makes it
worse. Design:

- PgBouncer (two instances behind a load balancer for availability) in transaction mode, `max_client_conn = 2000`.
- `default_pool_size` per database/user so that the sum stays well below `max_connections`, for example 40 for the
  API user, 10 for workers, 2 for cron (52 server connections), leaving room for migrations, monitoring and admins.
  The right number is close to what the server can run at once (a few times the CPU cores), not the number of
  clients.
- App pools stay at 10, since they now connect to PgBouncer.
- Workers that use `LISTEN` or session advisory locks connect directly with a small pool.
- Role limits as a safety net: `ALTER ROLE api_user CONNECTION LIMIT 60`.

**4.**

```sql
SELECT 'slot' AS kind, slot_name AS name, active,
       pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS behind
FROM pg_replication_slots
WHERE NOT active OR pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn) > 1024 * 1024 * 1024
UNION ALL
SELECT 'replica', application_name || ' ' || client_addr, true,
       pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn))
FROM pg_stat_replication
WHERE pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn) > 10 * 1024 * 1024 OR replay_lag > interval '30 seconds';
```

Test: `SELECT pg_create_physical_replication_slot('forgotten_replica', true);`, 5 seconds of `pgbench`, then:

```text
 kind |       name        | active | behind
------+-------------------+--------+--------
 slot | forgotten_replica | f      | 63 MB
```

Drop the test slot afterwards (`SELECT pg_drop_replication_slot('forgotten_replica');`). In production, run this
from your monitoring system (chapter 16) every minute as a `pg_monitor` role.

**5.** Runbook outline (section 15.16):

1. **Prepare:** every table has a primary key; `wal_level = logical` on the old server (restart, scheduled);
   enough disk for WAL retention during the initial copy; set `max_slot_wal_keep_size`.
2. **Build the new server:** PostgreSQL 18 with production configuration, checksums on; `pg_dumpall --roles-only`
   and `pg_dump --schema-only` applied; extensions installed.
3. **Replicate:** publication `FOR ALL TABLES`; subscription; wait until every table is `r` (300 GB: hours). Freeze
   DDL from now on.
4. **Validate:** row counts per table, checksums of sample queries, application smoke tests against the new server
   in read-only mode; run `ANALYZE` on the new server (statistics are not replicated).
5. **Cutover (the < 1 minute part):** put the app in maintenance mode or revoke write privileges on the old server;
   wait for slot lag `0 bytes`; copy sequences with `setval()`; switch the connection endpoint (PgBouncer or DNS);
   enable writes on the new server.
6. **Rollback option:** before enabling writes on the new server, create a reverse publication there and a
   subscription on the old server (with `copy_data = false`), so the old server keeps receiving changes for a few
   days; rolling back is then another cutover.
7. **Clean up:** drop subscriptions and slots; decommission the old server after the rollback window.

</details>

---

## Related files

- Previous: [14-ORM-and-Migrations.md](14-ORM-and-Migrations.md)
- Next: [16-Backup-Security-and-Monitoring.md](16-Backup-Security-and-Monitoring.md)
- Lab and scripts: [examples/15-production/](examples/15-production/), [sql/15-roles.sql](sql/15-roles.sql)
- Architecture, processes and WAL: [01-PostgreSQL-Fundamentals.md § 1.5](01-PostgreSQL-Fundamentals.md#15-postgresql-architecture)
- Locks, advisory locks, SKIP LOCKED, sequences: [09-Transactions.md](09-Transactions.md)
- Connection pooling basics and partitioning: [12-Query-Optimization.md § 12.14](12-Query-Optimization.md#1214-connection-pooling), [§ 12.18](12-Query-Optimization.md#1218-partitioning-overview)
- pg pools and transactions in Node.js: [13-PostgreSQL-with-Node.js.md](13-PostgreSQL-with-Node.js.md)
- Migrations, expand/contract: [14-ORM-and-Migrations.md § 14.15](14-ORM-and-Migrations.md#1415-renames-and-destructive-changes)

**Sources**

- Database roles and privileges — <https://www.postgresql.org/docs/17/user-manag.html>, <https://www.postgresql.org/docs/17/ddl-priv.html>
- ALTER DEFAULT PRIVILEGES — <https://www.postgresql.org/docs/17/sql-alterdefaultprivileges.html>
- Predefined roles — <https://www.postgresql.org/docs/17/predefined-roles.html>
- pg_hba.conf — <https://www.postgresql.org/docs/17/auth-pg-hba-conf.html>
- Row security policies — <https://www.postgresql.org/docs/17/ddl-rowsecurity.html>
- PgBouncer configuration and features — <https://www.pgbouncer.org/config.html>, <https://www.pgbouncer.org/features.html>
- High availability, log shipping and replication — <https://www.postgresql.org/docs/17/high-availability.html>
- pg_basebackup — <https://www.postgresql.org/docs/17/app-pgbasebackup.html>
- Replication settings (slots, synchronous_commit) — <https://www.postgresql.org/docs/17/runtime-config-replication.html>
- pg_rewind — <https://www.postgresql.org/docs/17/app-pgrewind.html>
- Logical replication (restrictions, upgrades) — <https://www.postgresql.org/docs/17/logical-replication.html>
- libpq multiple hosts and target_session_attrs — <https://www.postgresql.org/docs/17/libpq-connect.html>
- Server configuration (contexts, ALTER SYSTEM) — <https://www.postgresql.org/docs/17/config-setting.html>
- Patroni — <https://patroni.readthedocs.io/>
- Citus — <https://docs.citusdata.com/>
