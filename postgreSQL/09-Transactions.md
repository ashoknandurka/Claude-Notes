# Chapter 9 — Transactions, Concurrency and Locking

> **Goal of this chapter:** make your application correct when many requests run at the same
> time. You will learn what a transaction guarantees (ACID), how errors and savepoints behave, how
> MVCC snapshots work, the concurrency anomalies (lost updates, write skew...) and which isolation
> level prevents each, every practical way to avoid lost updates, row locks (`FOR UPDATE`,
> `SKIP LOCKED` job queues), table locks and the migration "lock queue" trap, deadlocks, advisory
> locks, timeouts, sequences and identity columns, and how to write transaction code with retries
> in Node.js.
>
> **Prerequisites:** [01-PostgreSQL-Fundamentals.md](01-PostgreSQL-Fundamentals.md) (MVCC overview),
> [02-SQL-Essentials.md](02-SQL-Essentials.md), [05-Constraints-and-Relationships.md](05-Constraints-and-Relationships.md).
> **Next:** [10-JSON-and-JSONB.md](10-JSON-and-JSONB.md)

---

## Table of contents

**Transactions**
- [9.1 Setup: two sessions](#91-setup-two-sessions)
- [9.2 What a transaction is](#92-what-a-transaction-is)
- [9.3 BEGIN, COMMIT, ROLLBACK](#93-begin-commit-rollback)
- [9.4 ACID in practice](#94-acid-in-practice)
- [9.5 Errors abort the whole transaction](#95-errors-abort-the-whole-transaction)
- [9.6 Savepoints](#96-savepoints)
- [9.7 Transactional DDL](#97-transactional-ddl)
- [9.8 MVCC in practice: snapshots and row versions](#98-mvcc-in-practice-snapshots-and-row-versions)

**Concurrency**
- [9.9 Concurrency anomalies](#99-concurrency-anomalies)
- [9.10 Isolation levels in PostgreSQL](#910-isolation-levels-in-postgresql)
- [9.11 READ COMMITTED (the default)](#911-read-committed-the-default)
- [9.12 REPEATABLE READ](#912-repeatable-read)
- [9.13 SERIALIZABLE](#913-serializable)
- [9.14 The lost update problem: five solutions](#914-the-lost-update-problem-five-solutions)

**Locking**
- [9.15 Row-level locks, NOWAIT and SKIP LOCKED](#915-row-level-locks-nowait-and-skip-locked)
- [9.16 Table-level locks and the DDL lock queue](#916-table-level-locks-and-the-ddl-lock-queue)
- [9.17 Deadlocks](#917-deadlocks)
- [9.18 Advisory locks](#918-advisory-locks)
- [9.19 Timeouts and long-running transactions](#919-timeouts-and-long-running-transactions)

**IDs and application code**
- [9.20 Sequences and identity columns in depth](#920-sequences-and-identity-columns-in-depth)
- [9.21 Transactions in Node.js: a retry-safe helper](#921-transactions-in-nodejs-a-retry-safe-helper)
- [9.22 Designing transactions for real applications](#922-designing-transactions-for-real-applications)

**Wrap-up**
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

---

## 9.1 Setup: two sessions

🟢 **Essential**

Concurrency can only be understood by watching **two sessions at once**. Load the sample data, then
open **two terminals** side by side, both connected to the same database:

```bash
docker exec -i pg-learn psql -U dev -d learn < sql/09-transactions.sql   # load / reset
docker exec -it pg-learn psql -U dev -d bank                             # terminal A
docker exec -it pg-learn psql -U dev -d bank                             # terminal B
```

Script: [sql/09-transactions.sql](sql/09-transactions.sql).

```text
┌────────────┬─────────────────────────────┬─────────────────────────┐
│ Table      │ Contents                    │ Used for                │
╞════════════╪═════════════════════════════╪═════════════════════════╡
│ accounts   │ Asha 1000.00, Ben 500.00,   │ Transfers, lost         │
│            │ Chen 250.00; CHECK (balance │ updates, deadlocks,     │
│            │ >= 0); version column       │ optimistic locking      │
├────────────┼─────────────────────────────┼─────────────────────────┤
│ transfers  │ Transfer history (FK to     │ Atomicity, FK lock      │
│            │ accounts)                   │ interaction             │
├────────────┼─────────────────────────────┼─────────────────────────┤
│ products   │ Concert ticket (stock 1),   │ Overselling, lost       │
│            │ T-shirt (stock 100); CHECK  │ updates                 │
│            │ (stock >= 0)                │                         │
├────────────┼─────────────────────────────┼─────────────────────────┤
│ doctors    │ Alice and Bob, both on call │ Write skew              │
├────────────┼─────────────────────────────┼─────────────────────────┤
│ jobs       │ 6 queued email jobs         │ SKIP LOCKED job queues  │
└────────────┴─────────────────────────────┴─────────────────────────┘
```

> **How the timelines in this chapter were produced:** each concurrency scenario was run with two
> real connections (A and B) stepping through the statements in exactly the order shown, plus a third
> "watcher" connection that reported which session was waiting for a lock. You can reproduce every one
> by typing the statements into your two terminals in the same order. Reset the data by reloading the
> script between scenarios.

---

# Part 1 — Transactions

## 9.2 What a transaction is

🟢 **Essential**

A **transaction** is a group of statements that PostgreSQL treats as **one indivisible unit**: either
all of their changes become permanent together, or none of them do.

The classic example is a bank transfer: subtract 100 from Asha, add 100 to Ben. If the server crashes
or an error occurs after the first statement, money must not disappear.

### Autocommit: every statement is a transaction

Outside an explicit transaction block, PostgreSQL wraps **each statement** in its own transaction and
commits it immediately (**autocommit**). That is why a single `UPDATE` affecting 1,000 rows either
updates all 1,000 or none, even without `BEGIN`.

```mermaid
flowchart LR
    subgraph Auto["Autocommit (no BEGIN)"]
        S1["UPDATE ..."] --> C1["commit"]
        S2["UPDATE ..."] --> C2["commit"]
    end
    subgraph Explicit["Explicit transaction"]
        B["BEGIN"] --> U1["UPDATE ..."] --> U2["UPDATE ..."] --> I["INSERT ..."] --> C3["COMMIT<br/>(all or nothing)"]
    end
```

🍃 **MongoDB comparison:** single-document writes in MongoDB are atomic, and multi-document
transactions exist (since 4.0) but need a replica set, a session object, and are used sparingly. In
PostgreSQL, transactions are the normal, cheap, everyday tool: every statement already runs in one,
and grouping statements costs almost nothing.

---

## 9.3 BEGIN, COMMIT, ROLLBACK

🟢 **Essential**

```sql
BEGIN;                                   -- start a transaction (also: START TRANSACTION)
UPDATE accounts SET balance = balance - 100 WHERE id = 1;
UPDATE accounts SET balance = balance + 100 WHERE id = 2;
INSERT INTO transfers (from_account, to_account, amount) VALUES (1, 2, 100);
COMMIT;                                  -- make all changes permanent and visible

SELECT id, owner, balance FROM accounts ORDER BY id;
```

```text
 id | owner | balance
----+-------+---------
  1 | Asha  |  900.00
  2 | Ben   |  600.00
  3 | Chen  |  250.00
(3 rows)
```

`ROLLBACK` discards everything since `BEGIN`:

```sql
BEGIN;
DELETE FROM transfers;
SELECT count(*) FROM transfers;     -- 0 (inside the transaction)
ROLLBACK;
SELECT count(*) FROM transfers;     -- 1 (the delete never happened)
```

```text
┌──────────────────────────────┬─────────────────────────────────────┐
│ Command                      │ Effect                              │
╞══════════════════════════════╪═════════════════════════════════════╡
│ BEGIN / START TRANSACTION    │ Start a transaction block           │
├──────────────────────────────┼─────────────────────────────────────┤
│ BEGIN ISOLATION LEVEL        │ Start with a specific isolation     │
│ REPEATABLE READ              │ level (9.10)                        │
├──────────────────────────────┼─────────────────────────────────────┤
│ COMMIT / END                 │ Make all changes permanent and      │
│                              │ visible to others                   │
├──────────────────────────────┼─────────────────────────────────────┤
│ ROLLBACK / ABORT             │ Undo all changes since BEGIN        │
├──────────────────────────────┼─────────────────────────────────────┤
│ SAVEPOINT name               │ Mark a point you can roll back to   │
│                              │ (9.6)                               │
├──────────────────────────────┼─────────────────────────────────────┤
│ ROLLBACK TO SAVEPOINT name   │ Undo changes since the savepoint    │
│                              │ only                                │
├──────────────────────────────┼─────────────────────────────────────┤
│ RELEASE SAVEPOINT name       │ Forget a savepoint (keeps its       │
│                              │ changes)                            │
└──────────────────────────────┴─────────────────────────────────────┘
```

Until `COMMIT`, **other sessions do not see your changes**. They keep seeing the old values (9.8).

---

## 9.4 ACID in practice

🟢 **Essential**

**ACID** names the four guarantees of a transaction:

```text
┌─────────┬─────────────┬────────────────────┬───────────────────────┐
│ Letter  │ Property    │ Plain English      │ How PostgreSQL        │
│         │             │                    │ provides it           │
╞═════════╪═════════════╪════════════════════╪═══════════════════════╡
│ A       │ Atomicity   │ All or nothing     │ Changes are only      │
│         │             │                    │ visible once the      │
│         │             │                    │ commit record is      │
│         │             │                    │ written; rollback     │
│         │             │                    │ simply discards them  │
├─────────┼─────────────┼────────────────────┼───────────────────────┤
│ C       │ Consistency │ The database moves │ Constraints (NOT      │
│         │             │ from one valid     │ NULL, CHECK, FK,      │
│         │             │ state to another   │ UNIQUE) are checked;  │
│         │             │                    │ a violation aborts    │
│         │             │                    │ the transaction       │
├─────────┼─────────────┼────────────────────┼───────────────────────┤
│ I       │ Isolation   │ Concurrent         │ MVCC snapshots and    │
│         │             │ transactions do    │ locks, controlled by  │
│         │             │ not see each       │ the isolation level   │
│         │             │ other's partial    │ (9.10)                │
│         │             │ work               │                       │
├─────────┼─────────────┼────────────────────┼───────────────────────┤
│ D       │ Durability  │ Once COMMIT        │ The WAL is flushed to │
│         │             │ returns, the data  │ disk before COMMIT    │
│         │             │ survives crashes   │ returns (ch 01.5)     │
└─────────┴─────────────┴────────────────────┴───────────────────────┘
```

### Atomicity and consistency together: a failing transfer

Move 300 from Chen (balance 250) to Ben:

```sql
BEGIN;
UPDATE accounts SET balance = balance + 300 WHERE id = 2;     -- Ben: 600 -> 900 (succeeds)
UPDATE accounts SET balance = balance - 300 WHERE id = 3;     -- Chen: 250 -> -50
```

```text
ERROR:  new row for relation "accounts" violates check constraint "accounts_balance_check"
DETAIL:  Failing row contains (3, Chen, -50.00, 1).
```

```sql
COMMIT;
```

```text
ROLLBACK
```

```sql
SELECT id, owner, balance FROM accounts ORDER BY id;
```

```text
 id | owner | balance
----+-------+---------
  1 | Asha  |  900.00
  2 | Ben   |  600.00
  3 | Chen  |  250.00
(3 rows)
```

The `CHECK` constraint (consistency) rejected the overdraft, and atomicity undid Ben's credit as well.
Nobody gained money that was never paid. Notice that `COMMIT` replied **`ROLLBACK`**: a failed
transaction can only be rolled back (next section).

---

## 9.5 Errors abort the whole transaction

🟢 **Essential** — this behaviour surprises developers coming from other databases.

In PostgreSQL, **any error inside a transaction block puts the transaction into an aborted state**.
Every further statement is refused until you end the transaction:

```sql
BEGIN;
UPDATE accounts SET balance = balance - 300 WHERE id = 3;     -- fails (CHECK)
SELECT 1;
```

```text
ERROR:  current transaction is aborted, commands ignored until end of transaction block
```

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ Situation                   │ Result                               │
╞═════════════════════════════╪══════════════════════════════════════╡
│ An error occurs inside      │ Transaction is aborted; all its      │
│ BEGIN ...                   │ changes will be discarded            │
├─────────────────────────────┼──────────────────────────────────────┤
│ Further statements          │ Rejected with current transaction is │
│                             │ aborted (SQLSTATE 25P02)             │
├─────────────────────────────┼──────────────────────────────────────┤
│ COMMIT on an aborted        │ Performs a ROLLBACK and reports      │
│ transaction                 │ ROLLBACK                             │
├─────────────────────────────┼──────────────────────────────────────┤
│ ROLLBACK                    │ Ends the transaction normally        │
├─────────────────────────────┼──────────────────────────────────────┤
│ Want to continue after an   │ Use a SAVEPOINT (9.6)                │
│ expected error              │                                      │
└─────────────────────────────┴──────────────────────────────────────┘
```

In application code this means:

- **Always `ROLLBACK` in your error handler** before reusing a connection. A pooled connection left in
  an aborted transaction makes the **next** request fail with `25P02`, a confusing bug.
- Checking `COMMIT`'s result is not enough to detect failure in all drivers; rely on the error raised by
  the failing statement (the helper in 9.21 does this).

---

## 9.6 Savepoints

🟡 **Important**

A **savepoint** is a marker inside a transaction. Rolling back to it undoes only the work done after
it, and **clears the aborted state**, so the transaction can continue.

```sql
BEGIN;
INSERT INTO transfers (from_account, to_account, amount) VALUES (1, 3, 50);

SAVEPOINT before_bonus;
INSERT INTO transfers (from_account, to_account, amount) VALUES (1, 3, -5);     -- fails
```

```text
ERROR:  new row for relation "transfers" violates check constraint "transfers_amount_check"
```

```sql
ROLLBACK TO SAVEPOINT before_bonus;       -- undo only the failed insert
INSERT INTO transfers (from_account, to_account, amount) VALUES (1, 3, 5);
COMMIT;

SELECT id, from_account, to_account, amount FROM transfers ORDER BY id;
```

```text
 id | from_account | to_account | amount
----+--------------+------------+--------
  1 |            1 |          2 | 100.00
  2 |            1 |          3 |  50.00
  4 |            1 |          3 |   5.00
(3 rows)
```

The first insert (50) and the last (5) were committed; the failed one was discarded. (id 3 was used by
the failed insert: sequences never go back, section 9.20.)

### Uses

- **"Try this, and if it fails, do something else"** inside a larger transaction: insert, and on a
  unique violation, update instead (although `INSERT ... ON CONFLICT` is usually better, chapter 2.15).
- **Importing many rows** where a few may be invalid, without losing the whole batch.
- **Nested transactions** in ORMs: Prisma, TypeORM and Knex implement "a transaction inside a
  transaction" with savepoints.

### psql's ON_ERROR_ROLLBACK

In psql, `\set ON_ERROR_ROLLBACK on` makes psql create an invisible savepoint before every statement,
so a typo does not abort your whole manual transaction:

```sql
\set ON_ERROR_ROLLBACK on
BEGIN;
INSERT INTO transfers (from_account, to_account, amount) VALUES (1, 2, 10);
INSERT INTO transfers (from_account, to_account, amount) VALUES (1, 2, -10);   -- ERROR (CHECK)
INSERT INTO transfers (from_account, to_account, amount) VALUES (1, 99, 10);   -- ERROR (FK)
INSERT INTO transfers (from_account, to_account, amount) VALUES (2, 1, 20);
COMMIT;                                                                        -- COMMIT
```

The two valid inserts were committed. Use `\set ON_ERROR_ROLLBACK interactive` in your `~/.psqlrc` to
enable it for interactive sessions only. Savepoints have a cost (each is a subtransaction), so do not
use one per row for very large batches.

---

## 9.7 Transactional DDL

🟢 **Essential** — a major PostgreSQL advantage for migrations.

In PostgreSQL, almost all schema changes (`CREATE TABLE`, `ALTER TABLE`, `CREATE INDEX`, `DROP`) are
**transactional**:

```sql
BEGIN;
CREATE TABLE temp_audit (id int);
ALTER TABLE accounts ADD COLUMN nickname text;
ROLLBACK;

SELECT to_regclass('temp_audit') AS table_exists;     -- (null): the table was never created
```

```sql
SELECT column_name FROM information_schema.columns WHERE table_name = 'accounts' ORDER BY ordinal_position;
```

```text
 column_name
-------------
 id
 owner
 balance
 version
(4 rows)
```

A migration that creates two tables and fails on the third leaves **nothing** behind, instead of a
half-migrated schema (as happens in MySQL, where most DDL commits implicitly). Migration tools exploit
this by running each migration in a transaction (chapter 14).

Exceptions that cannot run inside a transaction block: `CREATE INDEX CONCURRENTLY`, `DROP INDEX
CONCURRENTLY`, `REINDEX ... CONCURRENTLY`, `CREATE DATABASE`, `VACUUM`, and adding an enum value is
allowed but the new value cannot be used until the transaction commits (chapter 3.14).

---

## 9.8 MVCC in practice: snapshots and row versions

🟡 **Important**

Chapter 1 introduced **MVCC** (Multi-Version Concurrency Control). Here is what it means in practice.

### Every row version records which transaction created and deleted it

Hidden system columns show this:

```sql
SELECT xmin, xmax, id, owner, balance FROM accounts ORDER BY id;
```

```text
 xmin | xmax | id | owner | balance
------+------+----+-------+---------
  750 |  753 |  1 | Asha  |  900.00
  750 |  751 |  2 | Ben   |  600.00
  742 |  753 |  3 | Chen  |  250.00
(3 rows)
```

- `xmin`: the ID of the transaction that **created** this row version.
- `xmax`: the ID of a transaction that deleted, updated or locked it (0, or the ID of a transaction that
  later rolled back or only locked the row, means the version is still current).

An `UPDATE` creates a **new version** with a new `xmin` and a new physical location (`ctid`):

```sql
BEGIN;
UPDATE accounts SET balance = balance WHERE id = 1;
SELECT xmin, xmax, id, balance FROM accounts WHERE id = 1;
SELECT pg_current_xact_id();
COMMIT;
```

```text
 xmin | xmax | id | balance
------+------+----+---------
  756 |    0 |  1 |  900.00
(1 row)

 pg_current_xact_id
--------------------
                756
(1 row)
```

The old version is still on disk until `VACUUM` removes it (chapter 12). This is why heavily updated
tables need healthy autovacuum, and why even a no-op `UPDATE` has a cost.

### Snapshots

When a statement (or, at higher isolation levels, a transaction) starts, PostgreSQL takes a
**snapshot**: the list of transactions whose changes are visible. A row version is visible if its
creating transaction had committed when the snapshot was taken, and its deleting transaction had not.

```mermaid
sequenceDiagram
    participant A as Session A
    participant DB as accounts (id 1)
    participant B as Session B
    Note over DB: version 1: balance 1000 (committed)
    A->>DB: BEGIN; SELECT balance
    DB-->>A: 1000 (from version 1)
    B->>DB: UPDATE balance = 800 (autocommit)
    Note over DB: version 1: 1000 (dead for new snapshots)<br/>version 2: 800 (committed)
    A->>DB: SELECT balance
    DB-->>A: READ COMMITTED: 800 (new snapshot per statement)<br/>REPEATABLE READ: 1000 (same snapshot)
```

Consequences:

- **Readers never block writers, and writers never block readers.** A long report does not block
  checkout.
- **Writers do block writers** on the same row: the second waits for the first to commit or roll back
  (9.11).
- What a transaction sees depends on **when** its snapshot was taken, which is exactly what isolation
  levels control.

### Time inside a transaction

```sql
BEGIN;
SELECT now() AS tx_start, clock_timestamp() AS wall_clock;
SELECT pg_sleep(1);
SELECT now() AS tx_start, clock_timestamp() AS wall_clock;
COMMIT;
```

```text
           tx_start            |          wall_clock
-------------------------------+-------------------------------
 2026-11-28 15:01:35.376356+00 | 2026-11-28 15:01:35.376505+00
...
 2026-11-28 15:01:35.376356+00 | 2026-11-28 15:01:36.378202+00
```

`now()` is frozen at the start of the transaction, so all rows inserted in one transaction share the
same `created_at` (chapter 3.9).

---

# Part 2 — Concurrency

## 9.9 Concurrency anomalies

🟢 **Essential**

When transactions overlap, several kinds of wrong results are possible. The SQL standard names the
first four; the last two are the ones that actually hurt web applications.

```text
┌──────────────────┬────────────────────────────┬────────────────────┐
│ Anomaly          │ What happens               │ Example            │
╞══════════════════╪════════════════════════════╪════════════════════╡
│ Dirty read       │ A reads B's uncommitted    │ Showing a balance  │
│                  │ change, which B then rolls │ that never existed │
│                  │ back                       │                    │
├──────────────────┼────────────────────────────┼────────────────────┤
│ Non-repeatable   │ A reads a row twice and    │ A report that is   │
│ read             │ gets different values,     │ internally         │
│                  │ because B committed in     │ inconsistent       │
│                  │ between                    │                    │
├──────────────────┼────────────────────────────┼────────────────────┤
│ Phantom read     │ A runs the same query      │ Count of orders    │
│                  │ twice and gets new rows,   │ changes during a   │
│                  │ because B inserted and     │ report             │
│                  │ committed                  │                    │
├──────────────────┼────────────────────────────┼────────────────────┤
│ Serialization    │ The result is not equal to │ Write skew (below) │
│ anomaly          │ any order of running the   │                    │
│                  │ transactions one after     │                    │
│                  │ another                    │                    │
├──────────────────┼────────────────────────────┼────────────────────┤
│ Lost update      │ A and B both read a value, │ Two purchases      │
│                  │ both write a new value     │ decrement stock    │
│                  │ based on it; one write is  │ 100 to 99 instead  │
│                  │ silently lost              │ of 98              │
├──────────────────┼────────────────────────────┼────────────────────┤
│ Write skew       │ A and B read overlapping   │ Two doctors both   │
│                  │ data, each makes a change  │ go off call,       │
│                  │ that is valid alone, but   │ leaving nobody on  │
│                  │ together they break a rule │ call               │
└──────────────────┴────────────────────────────┴────────────────────┘
```

---

## 9.10 Isolation levels in PostgreSQL

🟢 **Essential**

The **isolation level** decides which anomalies a transaction is protected from.

```text
┌──────────────────┬────────────────────────────┬────────────────────┐
│ Level            │ Snapshot taken             │ Errors your code   │
│                  │                            │ must handle        │
╞══════════════════╪════════════════════════════╪════════════════════╡
│ READ UNCOMMITTED │ Behaves exactly as READ    │ -                  │
│                  │ COMMITTED in PostgreSQL    │                    │
├──────────────────┼────────────────────────────┼────────────────────┤
│ READ COMMITTED   │ At the start of each       │ -                  │
│ (default)        │ statement                  │                    │
├──────────────────┼────────────────────────────┼────────────────────┤
│ REPEATABLE READ  │ At the first statement of  │ 40001              │
│                  │ the transaction            │ serialization      │
│                  │                            │ failure (retry)    │
├──────────────────┼────────────────────────────┼────────────────────┤
│ SERIALIZABLE     │ At the first statement,    │ 40001              │
│                  │ plus tracking of           │ serialization      │
│                  │ read/write dependencies    │ failure (retry)    │
└──────────────────┴────────────────────────────┴────────────────────┘
```

Which anomalies each level prevents:

```text
┌─────────────────────┬─────────────┬─────────────────┬──────────────┐
│ Anomaly             │ READ        │ REPEATABLE READ │ SERIALIZABLE │
│                     │ COMMITTED   │                 │              │
╞═════════════════════╪═════════════╪═════════════════╪══════════════╡
│ Dirty read          │ Prevented   │ Prevented       │ Prevented    │
├─────────────────────┼─────────────┼─────────────────┼──────────────┤
│ Non-repeatable read │ Possible    │ Prevented       │ Prevented    │
├─────────────────────┼─────────────┼─────────────────┼──────────────┤
│ Phantom read        │ Possible    │ Prevented (in   │ Prevented    │
│                     │             │ PostgreSQL)     │              │
├─────────────────────┼─────────────┼─────────────────┼──────────────┤
│ Lost update         │ Possible    │ Detected: 40001 │ Detected:    │
│                     │             │                 │ 40001        │
├─────────────────────┼─────────────┼─────────────────┼──────────────┤
│ Write skew          │ Possible    │ Possible        │ Detected:    │
│                     │             │                 │ 40001        │
├─────────────────────┼─────────────┼─────────────────┼──────────────┤
│ Other serialization │ Possible    │ Possible        │ Prevented    │
│ anomalies           │             │                 │              │
└─────────────────────┴─────────────┴─────────────────┴──────────────┘
```

PostgreSQL-specific points:

- **Dirty reads never happen** at any level. `READ UNCOMMITTED` is accepted but behaves as
  `READ COMMITTED`.
- PostgreSQL's `REPEATABLE READ` is **snapshot isolation**: it also prevents phantoms (stricter than
  the SQL standard requires).
- At `REPEATABLE READ` and `SERIALIZABLE`, PostgreSQL does not make transactions wait for a "safe"
  order. It **aborts** one of them with SQLSTATE `40001`, and **your application must retry** it.

Setting the level:

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ;           -- per transaction (most common)
SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;    -- first statement inside BEGIN
SET default_transaction_isolation = 'serializable';   -- per session (or role / database)
```

🍃 MongoDB transactions use **snapshot** read concern, which is comparable to PostgreSQL's
`REPEATABLE READ`; write conflicts abort the transaction with a `TransientTransactionError` that you
retry, the same pattern as `40001` here.

---

## 9.11 READ COMMITTED (the default)

🟢 **Essential**

Each **statement** sees all data committed before **that statement** started.

### Non-repeatable read

```text
┌────┬──────────────────────────┬────────────────────────────────────┐
│ #  │ Session A                │ Session B                          │
╞════╪══════════════════════════╪════════════════════════════════════╡
│ 1  │ BEGIN;                   │                                    │
├────┼──────────────────────────┼────────────────────────────────────┤
│ 2  │ SELECT balance FROM      │                                    │
│    │ accounts WHERE id = 1;   │                                    │
│    │ -> 1000.00               │                                    │
├────┼──────────────────────────┼────────────────────────────────────┤
│ 3  │                          │ UPDATE accounts SET balance = 800  │
│    │                          │ WHERE id = 1;                      │
│    │                          │ -> UPDATE 1 (autocommit)           │
├────┼──────────────────────────┼────────────────────────────────────┤
│ 4  │ SELECT balance FROM      │                                    │
│    │ accounts WHERE id = 1;   │                                    │
│    │ -> 800.00                │                                    │
├────┼──────────────────────────┼────────────────────────────────────┤
│ 5  │ COMMIT;                  │                                    │
└────┴──────────────────────────┴────────────────────────────────────┘
```

Within one transaction, A read two different values. For most web requests this is fine; for a report
that reads the same data several times and must add up, it is not (use REPEATABLE READ).

### Writers wait for writers, then re-check

The concert has **1 ticket** left. Both sessions try to buy it with an **atomic conditional update**:

```text
┌────┬───────────────────────────────┬───────────────────────────────┐
│ #  │ Session A                     │ Session B                     │
╞════╪═══════════════════════════════╪═══════════════════════════════╡
│ 1  │ BEGIN;                        │                               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 2  │ UPDATE products SET stock =   │                               │
│    │ stock - 1 WHERE id = 1 AND    │                               │
│    │ stock > 0 RETURNING stock;    │                               │
│    │ -> stock = 0                  │                               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 3  │                               │ BEGIN;                        │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 4  │                               │ UPDATE products SET stock =   │
│    │                               │ stock - 1 WHERE id = 1 AND    │
│    │                               │ stock > 0 RETURNING stock;    │
│    │                               │ ... waits                     │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 5  │ COMMIT;                       │                               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 6  │                               │                               │
│    │                               │ -> UPDATE 0 (no row returned) │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 7  │                               │ COMMIT;                       │
└────┴───────────────────────────────┴───────────────────────────────┘
```

While B waited, the watcher saw:

```text
{"pid":93,"blocked_by":[92],"wait_event_type":"Lock","state":"active","query":"UPDATE products SET stock = stock - 1 WHERE id = 1 AND stock"}
```

Final stock: **0**, ticket sold exactly once. When A committed, PostgreSQL **re-evaluated B's `WHERE`
against the new version of the row** (`stock > 0` was now false), so B updated nothing, and the
application can answer "sold out". This re-check is what makes the atomic `UPDATE ... WHERE` pattern
safe at READ COMMITTED.

---

## 9.12 REPEATABLE READ

🟡 **Important**

The transaction takes **one snapshot** at its first statement and sees only that, for its whole
duration.

```text
┌────┬────────────────────────────────────┬──────────────────────────┐
│ #  │ Session A (REPEATABLE READ)        │ Session B                │
╞════╪════════════════════════════════════╪══════════════════════════╡
│ 1  │ BEGIN ISOLATION LEVEL REPEATABLE   │                          │
│    │ READ;                              │                          │
├────┼────────────────────────────────────┼──────────────────────────┤
│ 2  │ SELECT balance FROM accounts WHERE │                          │
│    │ id = 1;                            │                          │
│    │ -> 1000.00                         │                          │
├────┼────────────────────────────────────┼──────────────────────────┤
│ 3  │                                    │ UPDATE accounts SET      │
│    │                                    │ balance = 800 WHERE id = │
│    │                                    │ 1;                       │
│    │                                    │ -> UPDATE 1              │
├────┼────────────────────────────────────┼──────────────────────────┤
│ 4  │ SELECT balance FROM accounts WHERE │                          │
│    │ id = 1;                            │                          │
│    │ -> 1000.00                         │                          │
├────┼────────────────────────────────────┼──────────────────────────┤
│ 5  │ SELECT count(*) FROM transfers;    │                          │
│    │ -> 4                               │                          │
├────┼────────────────────────────────────┼──────────────────────────┤
│ 6  │                                    │ INSERT INTO transfers    │
│    │                                    │ ... ;                    │
│    │                                    │ -> INSERT 1              │
├────┼────────────────────────────────────┼──────────────────────────┤
│ 7  │ SELECT count(*) FROM transfers;    │                          │
│    │ -> 4 (no phantom)                  │                          │
├────┼────────────────────────────────────┼──────────────────────────┤
│ 8  │ COMMIT;                            │                          │
├────┼────────────────────────────────────┼──────────────────────────┤
│ 9  │ SELECT balance FROM accounts WHERE │                          │
│    │ id = 1;                            │                          │
│    │ -> 800.00 (new transaction, new    │                          │
│    │ snapshot)                          │                          │
└────┴────────────────────────────────────┴──────────────────────────┘
```

Everything A reads is consistent with one moment in time: ideal for **reports, exports, dashboards and
backups** (`pg_dump` uses this level), and for any read-only work that runs several queries which must
agree.

### Concurrent updates are detected, not silently merged

If two REPEATABLE READ transactions update the **same row**, the second cannot continue, because the
row changed after its snapshot:

```text
┌────┬──────────────────────────────┬────────────────────────────────┐
│ #  │ Session A (REPEATABLE READ)  │ Session B (REPEATABLE READ)    │
╞════╪══════════════════════════════╪════════════════════════════════╡
│ 1  │ BEGIN ISOLATION LEVEL        │ BEGIN ISOLATION LEVEL          │
│    │ REPEATABLE READ;             │ REPEATABLE READ;               │
├────┼──────────────────────────────┼────────────────────────────────┤
│ 2  │ SELECT stock FROM products   │ SELECT stock FROM products     │
│    │ WHERE id = 2;                │ WHERE id = 2;                  │
│    │ -> 100                       │ -> 100                         │
├────┼──────────────────────────────┼────────────────────────────────┤
│ 3  │ UPDATE products SET stock =  │                                │
│    │ stock - 1 WHERE id = 2;      │                                │
│    │ -> UPDATE 1                  │                                │
├────┼──────────────────────────────┼────────────────────────────────┤
│ 4  │                              │ UPDATE products SET stock =    │
│    │                              │ stock - 1 WHERE id = 2;        │
│    │                              │ ... waits                      │
├────┼──────────────────────────────┼────────────────────────────────┤
│ 5  │ COMMIT;                      │                                │
├────┼──────────────────────────────┼────────────────────────────────┤
│ 6  │                              │                                │
│    │                              │ -> ERROR 40001: could not      │
│    │                              │ serialize access due to        │
│    │                              │ concurrent update              │
├────┼──────────────────────────────┼────────────────────────────────┤
│ 7  │                              │ ROLLBACK;                      │
└────┴──────────────────────────────┴────────────────────────────────┘
```

(If A had already committed before B's update, B gets the same error immediately.) The application must
**retry B's whole transaction** from `BEGIN`; on retry it takes a new snapshot, sees 99, and writes 98.

---

## 9.13 SERIALIZABLE

🟡 **Important**

SERIALIZABLE guarantees that the outcome equals **some** one-at-a-time order of the transactions. It is
the only level that prevents **write skew**.

### Write skew under REPEATABLE READ

Rule: **at least one doctor must stay on call.** Each doctor's app checks before going off call:

```text
┌────┬───────────────────────────────┬───────────────────────────────┐
│ #  │ Session A (Alice)             │ Session B (Bob)               │
╞════╪═══════════════════════════════╪═══════════════════════════════╡
│ 1  │ BEGIN ISOLATION LEVEL         │ BEGIN ISOLATION LEVEL         │
│    │ REPEATABLE READ;              │ REPEATABLE READ;              │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 2  │ SELECT count(*) FROM doctors  │ SELECT count(*) FROM doctors  │
│    │ WHERE on_call;                │ WHERE on_call;                │
│    │ -> 2                          │ -> 2                          │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 3  │ UPDATE doctors SET on_call =  │ UPDATE doctors SET on_call =  │
│    │ false WHERE name = 'Alice';   │ false WHERE name = 'Bob';     │
│    │ -> UPDATE 1                   │ -> UPDATE 1                   │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 4  │ COMMIT;                       │ COMMIT;                       │
│    │ -> COMMIT                     │ -> COMMIT                     │
└────┴───────────────────────────────┴───────────────────────────────┘
```

```text
 Alice | on_call = false
 Bob   | on_call = false
```

**Nobody is on call.** Each transaction was valid on its own snapshot ("2 on call, so I can leave"), and
they updated **different rows**, so no row conflict was detected. No constraint can express "at least one
row with on_call = true".

### The same under SERIALIZABLE

```text
┌────┬──────────────────────┬────────────────────────────────────────┐
│ #  │ Session A (Alice)    │ Session B (Bob)                        │
╞════╪══════════════════════╪════════════════════════════════════════╡
│ 1  │ BEGIN ISOLATION      │ BEGIN ISOLATION LEVEL SERIALIZABLE;    │
│    │ LEVEL SERIALIZABLE;  │                                        │
├────┼──────────────────────┼────────────────────────────────────────┤
│ 2  │ SELECT count(*) ...  │ SELECT count(*) ... WHERE on_call;     │
│    │ WHERE on_call;       │ -> 2                                   │
│    │ -> 2                 │                                        │
├────┼──────────────────────┼────────────────────────────────────────┤
│ 3  │ UPDATE ... 'Alice';  │ UPDATE ... 'Bob';                      │
│    │ -> UPDATE 1          │ -> UPDATE 1                            │
├────┼──────────────────────┼────────────────────────────────────────┤
│ 4  │ COMMIT;              │ COMMIT;                                │
│    │ -> COMMIT            │ -> ERROR 40001: could not serialize    │
│    │                      │ access due to read/write dependencies  │
│    │                      │ among transactions                     │
└────┴──────────────────────┴────────────────────────────────────────┘
```

```text
 Alice | on_call = false
 Bob   | on_call = true
```

PostgreSQL's **Serializable Snapshot Isolation (SSI)** tracked that each transaction read data the other
wrote, saw that no serial order could produce this result, and aborted one. When Bob's app **retries**,
its new snapshot sees only 1 doctor on call, and it refuses (verified in 9.21).

### Costs of SERIALIZABLE

- **Retries are mandatory**: every transaction must be retry-safe (9.21).
- **More aborts under contention**, including some "false positives" (SSI is conservative, especially
  when queries scan large ranges without indexes).
- Some memory and CPU overhead for tracking reads.
- All transactions touching the data should use SERIALIZABLE for the guarantee to hold.

### Which level should you use?

```text
┌───────────────────────────────────────────────┬────────────────────┐
│ Use                                           │ Level              │
╞═══════════════════════════════════════════════╪════════════════════╡
│ Ordinary web requests with atomic UPDATEs,    │ READ COMMITTED     │
│ row locks and constraints                     │ (default)          │
├───────────────────────────────────────────────┼────────────────────┤
│ Reports, exports, multi-query reads that must │ REPEATABLE READ    │
│ be consistent                                 │ (read-only)        │
├───────────────────────────────────────────────┼────────────────────┤
│ Business rules spanning several rows that     │ SERIALIZABLE with  │
│ constraints cannot express (write skew risk), │ retries            │
│ where you prefer the database to guarantee    │                    │
│ correctness                                   │                    │
├───────────────────────────────────────────────┼────────────────────┤
│ Read-modify-write of a single row             │ Any level, with    │
│                                               │ one of the 9.14    │
│                                               │ patterns           │
└───────────────────────────────────────────────┴────────────────────┘
```

Many teams stay on READ COMMITTED and solve specific races with atomic updates, `FOR UPDATE` or
constraints. Others run everything at SERIALIZABLE with a generic retry wrapper. Both are valid; mixing
them without thought is not.

---

## 9.14 The lost update problem: five solutions

🟢 **Essential** — the most common concurrency bug in web applications.

### The bug: read in the app, write back

A typical ORM-style "buy one T-shirt" handler reads the stock, subtracts in JavaScript, and writes the
result:

```ts
const product = await db.product.findUnique({ where: { id: 2 } });       // stock: 100
await db.product.update({ where: { id: 2 }, data: { stock: product.stock - 1 } });  // writes 99
```

Two requests at the same time:

```text
┌────┬─────────────────────────────┬─────────────────────────────────┐
│ #  │ Session A                   │ Session B                       │
╞════╪═════════════════════════════╪═════════════════════════════════╡
│ 1  │ BEGIN;                      │ BEGIN;                          │
├────┼─────────────────────────────┼─────────────────────────────────┤
│ 2  │ SELECT stock FROM products  │ SELECT stock FROM products      │
│    │ WHERE id = 2;               │ WHERE id = 2;                   │
│    │ -> 100                      │ -> 100                          │
├────┼─────────────────────────────┼─────────────────────────────────┤
│ 3  │ UPDATE products SET stock = │                                 │
│    │ 99 WHERE id = 2;            │                                 │
├────┼─────────────────────────────┼─────────────────────────────────┤
│ 4  │ COMMIT;                     │                                 │
├────┼─────────────────────────────┼─────────────────────────────────┤
│ 5  │                             │ UPDATE products SET stock = 99  │
│    │                             │ WHERE id = 2;                   │
│    │                             │ -> UPDATE 1                     │
├────┼─────────────────────────────┼─────────────────────────────────┤
│ 6  │                             │ COMMIT;                         │
└────┴─────────────────────────────┴─────────────────────────────────┘
```

Final stock: **99**. Two T-shirts were sold, but stock dropped by one. A **lost update**. Wrapping the
code in a transaction at READ COMMITTED does **not** help: both transactions read 100 before either
wrote.

### Solution 1: atomic update in SQL (preferred)

Let the database do the arithmetic on the **current** value:

```sql
UPDATE products SET stock = stock - 1 WHERE id = 2 AND stock > 0 RETURNING stock;
```

The second session waits for the first and then operates on the new value (9.11): stock ends at 98, and
`stock > 0` prevents overselling. Combined with `CHECK (stock >= 0)`, the database guarantees correctness.
🍃 Equivalent to MongoDB's `$inc` with a filter.

### Solution 2: pessimistic locking with SELECT ... FOR UPDATE

When the new value needs application logic (fraud checks, complex pricing), lock the row while you think:

```text
┌────┬───────────────────────────────┬───────────────────────────────┐
│ #  │ Session A                     │ Session B                     │
╞════╪═══════════════════════════════╪═══════════════════════════════╡
│ 1  │ BEGIN;                        │                               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 2  │ SELECT balance FROM accounts  │                               │
│    │ WHERE id = 1 FOR UPDATE;      │                               │
│    │ -> 1000.00                    │                               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 3  │                               │ BEGIN;                        │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 4  │                               │ SELECT balance FROM accounts  │
│    │                               │ WHERE id = 1 FOR UPDATE;      │
│    │                               │ ... waits                     │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 5  │ UPDATE accounts SET balance = │                               │
│    │ balance - 100 WHERE id = 1;   │                               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 6  │ COMMIT;                       │                               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 7  │                               │                               │
│    │                               │ -> 900.00 (sees A's committed │
│    │                               │ value)                        │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 8  │                               │ UPDATE accounts SET balance = │
│    │                               │ balance - 100 WHERE id = 1;   │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 9  │                               │ COMMIT;  (final balance       │
│    │                               │ 800.00, correct)              │
└────┴───────────────────────────────┴───────────────────────────────┘
```

`FOR UPDATE` locks the selected rows until the transaction ends. Other `FOR UPDATE`, `UPDATE` and
`DELETE` statements on those rows wait; plain `SELECT`s are not blocked. Keep the transaction **short**:
every other buyer waits while it is open.

### Solution 3: optimistic locking with a version column

No lock is held while the user thinks (for example, an edit form open for minutes). Each update checks
that the row has not changed since it was read:

```text
┌────┬───────────────────────────────┬───────────────────────────────┐
│ #  │ Session A                     │ Session B                     │
╞════╪═══════════════════════════════╪═══════════════════════════════╡
│ 1  │ SELECT balance, version FROM  │                               │
│    │ accounts WHERE id = 1;        │                               │
│    │ -> 1000.00, version 1         │                               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 2  │                               │ SELECT balance, version FROM  │
│    │                               │ accounts WHERE id = 1;        │
│    │                               │ -> 1000.00, version 1         │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 3  │ UPDATE accounts SET balance = │                               │
│    │ 900, version = version + 1    │                               │
│    │ WHERE id = 1 AND version = 1; │                               │
│    │ -> UPDATE 1                   │                               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 4  │                               │ UPDATE accounts SET balance = │
│    │                               │ 950, version = version + 1    │
│    │                               │ WHERE id = 1 AND version = 1; │
│    │                               │ -> UPDATE 0                   │
└────┴───────────────────────────────┴───────────────────────────────┘
```

Result: balance 900, version 2. B's `UPDATE 0` tells the application "someone changed this record";
it reloads and retries, or shows "this record was modified by someone else" to the user. 🍃 Mongoose's
`optimisticConcurrency` option and the `__v` field implement the same idea. An `updated_at` timestamp
can serve as the version if it has enough precision.

### Solution 4: REPEATABLE READ or SERIALIZABLE with retries

As shown in 9.12, the second transaction fails with `40001` instead of overwriting; retrying it reads
the new value. Useful when the read-modify-write spans several rows or queries.

### Solution 5: a constraint as the last line of defence

`CHECK (stock >= 0)` and `CHECK (balance >= 0)` do not prevent lost updates on their own, but they
guarantee that no race can ever produce **negative stock or balance**, whatever the application does.

```text
┌───────────────────┬─────────────────┬──────────────┬───────────────┐
│ Solution          │ Best for        │ Holds a lock │ Failure       │
│                   │                 │ while the    │ signal        │
│                   │                 │ app runs?    │               │
╞═══════════════════╪═════════════════╪══════════════╪═══════════════╡
│ Atomic UPDATE ... │ Counters,       │ Only for the │ UPDATE 0 when │
│ SET x = x - 1     │ stock, balances │ statement    │ the condition │
│ WHERE ...         │                 │              │ fails         │
├───────────────────┼─────────────────┼──────────────┼───────────────┤
│ SELECT ... FOR    │ Read, decide in │ Yes, until   │ Waits (or     │
│ UPDATE            │ code, write     │ COMMIT       │ NOWAIT error) │
│                   │ (short)         │              │               │
├───────────────────┼─────────────────┼──────────────┼───────────────┤
│ Optimistic        │ Long user       │ No           │ UPDATE 0 ->   │
│ version column    │ edits, APIs     │              │ conflict,     │
│                   │ with ETags      │              │ reload        │
├───────────────────┼─────────────────┼──────────────┼───────────────┤
│ REPEATABLE READ / │ Multi-row       │ No           │ 40001 ->      │
│ SERIALIZABLE      │ logic, generic  │              │ retry         │
│                   │ safety          │              │               │
├───────────────────┼─────────────────┼──────────────┼───────────────┤
│ CHECK constraints │ Invariants      │ No           │ 23514 ->      │
│                   │ (never          │              │ reject        │
│                   │ negative)       │              │               │
└───────────────────┴─────────────────┴──────────────┴───────────────┘
```

---

# Part 3 — Locking

## 9.15 Row-level locks, NOWAIT and SKIP LOCKED

🟡 **Important**

### Row lock modes

```text
┌──────────┬───────────────────┬───────────────┬─────────────────────┐
│ Lock     │ Taken by          │ Blocks        │ Use                 │
╞══════════╪═══════════════════╪═══════════════╪═════════════════════╡
│ FOR      │ SELECT ... FOR    │ All other row │ You will update or  │
│ UPDATE   │ UPDATE; DELETE;   │ locks and     │ delete the row, or  │
│          │ UPDATE of key     │ writes        │ change its key      │
│          │ columns           │               │                     │
├──────────┼───────────────────┼───────────────┼─────────────────────┤
│ FOR NO   │ UPDATE of non-key │ FOR UPDATE,   │ You will update the │
│ KEY      │ columns           │ FOR NO KEY    │ row, but not its    │
│ UPDATE   │                   │ UPDATE, FOR   │ primary/unique key  │
│          │                   │ SHARE         │                     │
├──────────┼───────────────────┼───────────────┼─────────────────────┤
│ FOR      │ SELECT ... FOR    │ Writes to the │ Nobody may change   │
│ SHARE    │ SHARE             │ row           │ the row while you   │
│          │                   │               │ read it             │
├──────────┼───────────────────┼───────────────┼─────────────────────┤
│ FOR KEY  │ Foreign key       │ Deleting the  │ Child inserts       │
│ SHARE    │ checks            │ row or        │ ensuring the parent │
│          │ (automatic)       │ changing its  │ stays               │
│          │                   │ key           │                     │
└──────────┴───────────────────┴───────────────┴─────────────────────┘
```

You will mostly use `FOR UPDATE`, but the difference with `FOR NO KEY UPDATE` matters with foreign keys.
Inserting a child row takes a `FOR KEY SHARE` lock on the parent, which conflicts with `FOR UPDATE`:

```text
┌────┬────────────────────────┬──────────────────────────────────────┐
│ #  │ Session A              │ Session B                            │
╞════╪════════════════════════╪══════════════════════════════════════╡
│ 1  │ BEGIN; SELECT id FROM  │                                      │
│    │ accounts WHERE id = 1  │                                      │
│    │ FOR UPDATE;            │                                      │
├────┼────────────────────────┼──────────────────────────────────────┤
│ 2  │                        │ BEGIN; INSERT INTO transfers         │
│    │                        │ (from_account, to_account, amount)   │
│    │                        │ VALUES (1, 2, 5);                    │
│    │                        │ ... waits                            │
├────┼────────────────────────┼──────────────────────────────────────┤
│ 3  │ ROLLBACK;              │                                      │
├────┼────────────────────────┼──────────────────────────────────────┤
│ 4  │                        │                                      │
│    │                        │ -> INSERT 1                          │
└────┴────────────────────────┴──────────────────────────────────────┘
```

With `FOR NO KEY UPDATE` in step 1, B's insert proceeds immediately, and A can still update the balance.
Plain `UPDATE` statements that do not change key columns already take the weaker `FOR NO KEY UPDATE`
lock. Use `SELECT ... FOR NO KEY UPDATE` when you lock a parent row only to change its non-key columns,
so that concurrent child inserts are not blocked.

### NOWAIT: fail instead of waiting

```sql
SELECT ... FOR UPDATE NOWAIT;
```

```text
ERROR 55P03: could not obtain lock on row in relation "jobs"
```

Useful when waiting makes no sense: "this record is being edited by someone else".

### SKIP LOCKED: building a job queue

`SKIP LOCKED` ignores rows that another transaction has locked. Several workers can then pull jobs from
the same table **without blocking each other and without taking the same job twice**:

```sql
-- Claim up to 2 jobs (each worker runs this)
UPDATE jobs
SET status = 'running', locked_by = 'worker-A'
WHERE id IN (
    SELECT id FROM jobs
    WHERE status = 'queued'
    ORDER BY created_at
    LIMIT 2
    FOR UPDATE SKIP LOCKED
)
RETURNING id;
```

```text
┌────┬─────────────────┬─────────────────────────────────────────────┐
│ #  │ Worker A        │ Worker B                                    │
╞════╪═════════════════╪═════════════════════════════════════════════╡
│ 1  │ BEGIN; claim 2  │                                             │
│    │ jobs            │                                             │
│    │ -> id 1, 2      │                                             │
├────┼─────────────────┼─────────────────────────────────────────────┤
│ 2  │                 │ BEGIN; claim 2 jobs                         │
│    │                 │ -> id 3, 4 (1 and 2 skipped, no waiting)    │
├────┼─────────────────┼─────────────────────────────────────────────┤
│ 3  │                 │ Without SKIP LOCKED, using NOWAIT instead:  │
│    │                 │ -> ERROR 55P03: could not obtain lock on    │
│    │                 │ row in relation "jobs"                      │
├────┼─────────────────┼─────────────────────────────────────────────┤
│ 4  │ COMMIT;         │ COMMIT;                                     │
└────┴─────────────────┴─────────────────────────────────────────────┘
```

```text
 id | status  | locked_by
----+---------+-----------
  1 | running | worker-A
  2 | running | worker-A
  3 | running | worker-B
  4 | running | worker-B
  5 | queued  |
  6 | queued  |
```

A complete worker loop:

```sql
-- 1. Claim (short transaction, commit immediately so other workers see 'running')
UPDATE jobs SET status = 'running', locked_by = $1
WHERE id IN (SELECT id FROM jobs WHERE status = 'queued' ORDER BY created_at
             LIMIT 10 FOR UPDATE SKIP LOCKED)
RETURNING id, kind, payload;

-- 2. Do the work outside any transaction (send the email, call the API)

-- 3. Mark done (or failed, with a retry count)
UPDATE jobs SET status = 'done', finished_at = now() WHERE id = $2;
```

Add a "stuck job" sweep that requeues jobs `running` for longer than a timeout (the worker crashed).
The partial index `jobs_queued_idx ... WHERE status = 'queued'` (chapter 8.11) keeps the claim query fast
as the table grows. Libraries such as **pg-boss** and **Graphile Worker** implement exactly this pattern
for Node.js; for many applications they remove the need for Redis or a separate queue.

---

## 9.16 Table-level locks and the DDL lock queue

🟡 **Important** — the cause of many "the migration took the site down" incidents.

Every statement takes a **table-level lock** too. Most are weak and compatible with each other:

```text
┌───────────────┬─────────────────────────────────┬──────────────────┐
│ Lock mode     │ Taken by                        │ Conflicts with   │
╞═══════════════╪═════════════════════════════════╪══════════════════╡
│ ACCESS SHARE  │ SELECT                          │ Only ACCESS      │
│               │                                 │ EXCLUSIVE        │
├───────────────┼─────────────────────────────────┼──────────────────┤
│ ROW SHARE     │ SELECT ... FOR UPDATE / FOR     │ EXCLUSIVE,       │
│               │ SHARE                           │ ACCESS EXCLUSIVE │
├───────────────┼─────────────────────────────────┼──────────────────┤
│ ROW EXCLUSIVE │ INSERT, UPDATE, DELETE          │ SHARE and        │
│               │                                 │ stronger         │
├───────────────┼─────────────────────────────────┼──────────────────┤
│ SHARE UPDATE  │ VACUUM, ANALYZE, CREATE INDEX   │ Itself and       │
│ EXCLUSIVE     │ CONCURRENTLY, VALIDATE          │ stronger         │
│               │ CONSTRAINT                      │                  │
├───────────────┼─────────────────────────────────┼──────────────────┤
│ SHARE         │ CREATE INDEX (non-concurrent)   │ Writes (ROW      │
│               │                                 │ EXCLUSIVE) and   │
│               │                                 │ stronger         │
├───────────────┼─────────────────────────────────┼──────────────────┤
│ SHARE ROW     │ ADD FOREIGN KEY, CREATE TRIGGER │ Writes and       │
│ EXCLUSIVE     │                                 │ stronger         │
├───────────────┼─────────────────────────────────┼──────────────────┤
│ ACCESS        │ Most ALTER TABLE, DROP TABLE,   │ Everything,      │
│ EXCLUSIVE     │ TRUNCATE, VACUUM FULL, REINDEX  │ including SELECT │
│               │ (non-concurrent)                │                  │
└───────────────┴─────────────────────────────────┴──────────────────┘
```

### The lock queue trap

An `ALTER TABLE` needs `ACCESS EXCLUSIVE`. Even a trivial, instant one (`ADD COLUMN nickname text`)
must wait for every transaction currently using the table. And while it waits **in the queue, every
new query on the table waits behind it**:

```text
┌────┬─────────────────────┬────────────────────┬────────────────────┐
│ #  │ Session A           │ Session B          │ Session C (a       │
│    │                     │ (migration)        │ normal request)    │
╞════╪═════════════════════╪════════════════════╪════════════════════╡
│ 1  │ BEGIN; SELECT       │                    │                    │
│    │ count(*) FROM       │                    │                    │
│    │ accounts;  (then    │                    │                    │
│    │ idle, transaction   │                    │                    │
│    │ open)               │                    │                    │
├────┼─────────────────────┼────────────────────┼────────────────────┤
│ 2  │                     │ ALTER TABLE        │                    │
│    │                     │ accounts ADD       │                    │
│    │                     │ COLUMN nickname    │                    │
│    │                     │ text;              │                    │
│    │                     │ ... waits for A    │                    │
├────┼─────────────────────┼────────────────────┼────────────────────┤
│ 3  │                     │                    │ SELECT count(*)    │
│    │                     │                    │ FROM accounts;     │
│    │                     │                    │ ... waits for B    │
├────┼─────────────────────┼────────────────────┼────────────────────┤
│ 4  │ COMMIT;             │                    │                    │
├────┼─────────────────────┼────────────────────┼────────────────────┤
│ 5  │                     │                    │                    │
│    │                     │ -> ALTER           │ -> count = 3       │
└────┴─────────────────────┴────────────────────┴────────────────────┘
```

The watcher showed the chain:

```text
{"pid":120,"blocked_by":[119],"wait_event_type":"Lock","state":"active","query":"ALTER TABLE accounts ADD COLUMN nickname text"}
{"pid":122,"blocked_by":[120],"wait_event_type":"Lock","state":"active","query":"SELECT count(*) FROM accounts"}
```

A plain `SELECT` (C) was blocked by the migration (B), which was blocked by an idle transaction (A). In
production, one forgotten open transaction plus one migration means **every request to that table
hangs** until A finishes.

### The fix: lock_timeout

Make DDL give up quickly instead of queueing:

```text
┌────┬───────────────────┬───────────────────────────────────────────┐
│ #  │ Session A         │ Session B (migration)                     │
╞════╪═══════════════════╪═══════════════════════════════════════════╡
│ 1  │ BEGIN; SELECT     │                                           │
│    │ count(*) FROM     │                                           │
│    │ accounts;         │                                           │
├────┼───────────────────┼───────────────────────────────────────────┤
│ 2  │                   │ SET lock_timeout = '1s';                  │
├────┼───────────────────┼───────────────────────────────────────────┤
│ 3  │                   │ ALTER TABLE accounts ADD COLUMN nickname  │
│    │                   │ text;                                     │
│    │                   │ -> after 1 s: ERROR 55P03: canceling      │
│    │                   │ statement due to lock timeout             │
└────┴───────────────────┴───────────────────────────────────────────┘
```

Traffic was blocked for at most one second; the migration can be retried a moment later. **Always set
`lock_timeout` (for example `'2s'` to `'5s'`) in migrations on busy tables**, and retry on failure.

### Finding who blocks whom

```sql
SELECT pid,
       pg_blocking_pids(pid)       AS blocked_by,
       state,
       wait_event_type,
       now() - xact_start          AS transaction_age,
       left(query, 60)             AS query
FROM pg_stat_activity
WHERE datname = current_database() AND (wait_event_type = 'Lock' OR state LIKE 'idle in transaction%')
ORDER BY xact_start;
```

`SELECT pg_cancel_backend(pid);` cancels a session's current query; `pg_terminate_backend(pid)` ends the
session (rolling back its transaction). Chapter 15 covers lock monitoring in production.

---

## 9.17 Deadlocks

🟢 **Essential**

A **deadlock** happens when two transactions each hold a lock the other needs. Neither can continue.

A transfers from account 1 to 2 while B transfers from 2 to 1:

```text
┌────┬───────────────────────────────┬───────────────────────────────┐
│ #  │ Session A (1 -> 2)            │ Session B (2 -> 1)            │
╞════╪═══════════════════════════════╪═══════════════════════════════╡
│ 1  │ BEGIN;                        │ BEGIN;                        │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 2  │ UPDATE accounts SET balance = │                               │
│    │ balance - 10 WHERE id = 1;    │                               │
│    │ (locks row 1)                 │                               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 3  │                               │ UPDATE accounts SET balance = │
│    │                               │ balance - 10 WHERE id = 2;    │
│    │                               │ (locks row 2)                 │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 4  │ UPDATE accounts SET balance = │                               │
│    │ balance + 10 WHERE id = 2;    │                               │
│    │ ... waits for B               │                               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 5  │                               │ UPDATE accounts SET balance = │
│    │                               │ balance + 10 WHERE id = 1;    │
│    │                               │ ... waits for A               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 6  │                               │                               │
│    │ -> ERROR 40P01: deadlock      │ -> UPDATE 1                   │
│    │ detected                      │                               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 7  │ COMMIT;                       │ COMMIT;                       │
│    │ -> ROLLBACK                   │ -> COMMIT                     │
└────┴───────────────────────────────┴───────────────────────────────┘
```

```mermaid
flowchart LR
    A["Session A<br/>holds row 1"] -- "waits for row 2" --> B["Session B<br/>holds row 2"]
    B -- "waits for row 1" --> A
```

PostgreSQL checks for deadlocks after a lock wait exceeds `deadlock_timeout` (default **1 second**),
then **aborts one transaction** (here A) so the other can finish. Data stays consistent (A's whole
transfer was rolled back), but the user gets an error and both requests were stuck for a second.

### How common is it?

With 200 concurrent transfers (100 in each direction between accounts 1 and 2), each locking the
**source** row first and then the **destination**:

```text
failed: 184 [ '40P01 deadlock detected' ]
```

184 of 200 failed. The same 200 transfers locking both rows **in ascending id order**:

```text
failed: 0
```

### Preventing deadlocks

```text
┌────────────────────┬───────────────────────────────────────────────┐
│ Technique          │ How                                           │
╞════════════════════╪═══════════════════════════════════════════════╡
│ Lock rows in a     │ Sort IDs before locking: SELECT ... WHERE id  │
│ consistent order   │ IN ($1, $2) ORDER BY id FOR UPDATE            │
├────────────────────┼───────────────────────────────────────────────┤
│ Lock everything    │ Take all row locks at the start of the        │
│ you need first     │ transaction, then do the work                 │
├────────────────────┼───────────────────────────────────────────────┤
│ Keep transactions  │ Fewer locks held for less time means fewer    │
│ short              │ collisions                                    │
├────────────────────┼───────────────────────────────────────────────┤
│ Update in one      │ UPDATE accounts SET balance = balance + CASE  │
│ statement          │ ... END WHERE id IN (1, 2)                    │
├────────────────────┼───────────────────────────────────────────────┤
│ Retry on 40P01     │ Deadlocks can still happen; a retry usually   │
│                    │ succeeds (9.21)                               │
├────────────────────┼───────────────────────────────────────────────┤
│ Watch the logs     │ log_lock_waits = on logs waits longer than    │
│                    │ deadlock_timeout; deadlocks are always logged │
│                    │ with both queries                             │
└────────────────────┴───────────────────────────────────────────────┘
```

---

## 9.18 Advisory locks

🟡 **Important**

**Advisory locks** are locks on **arbitrary numbers** that your application defines. PostgreSQL attaches
no meaning to them; it only guarantees that two sessions cannot hold the same lock at once. They are a
simple, reliable **distributed mutex** for anything that is not a row.

```text
┌────┬───────────────────────────────┬───────────────────────────────┐
│ #  │ Session A                     │ Session B                     │
╞════╪═══════════════════════════════╪═══════════════════════════════╡
│ 1  │ SELECT                        │                               │
│    │ pg_try_advisory_lock(42);     │                               │
│    │ -> true                       │                               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 2  │                               │ SELECT                        │
│    │                               │ pg_try_advisory_lock(42);     │
│    │                               │ -> false                      │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 3  │ SELECT                        │                               │
│    │ pg_advisory_unlock(42);       │                               │
│    │ -> true                       │                               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 4  │                               │ SELECT                        │
│    │                               │ pg_try_advisory_lock(42);     │
│    │                               │ -> true                       │
└────┴───────────────────────────────┴───────────────────────────────┘
```

Transaction-scoped variants are released automatically at commit or rollback, which is safer (a crashed
process cannot leave the lock behind):

```text
┌────┬───────────────────────────────┬───────────────────────────────┐
│ #  │ Session A                     │ Session B                     │
╞════╪═══════════════════════════════╪═══════════════════════════════╡
│ 1  │ BEGIN; SELECT pg_try_advisory │                               │
│    │ _xact_lock(hashtext('monthly- │                               │
│    │ invoices'));                  │                               │
│    │ -> true                       │                               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 2  │                               │ SELECT pg_try_advisory_xact_l │
│    │                               │ ock(hashtext('monthly-invoice │
│    │                               │ s'));                         │
│    │                               │ -> false                      │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 3  │ COMMIT;  (lock released       │                               │
│    │ automatically)                │                               │
├────┼───────────────────────────────┼───────────────────────────────┤
│ 4  │                               │ SELECT pg_try_advisory_xact_l │
│    │                               │ ock(hashtext('monthly-invoice │
│    │                               │ s'));                         │
│    │                               │ -> true                       │
└────┴───────────────────────────────┴───────────────────────────────┘
```

`hashtext('monthly-invoices')` turns a readable name into the integer key.

```text
┌─────────────────────────────────┬─────────────┬────────────────────┐
│ Function                        │ Scope       │ Behaviour          │
╞═════════════════════════════════╪═════════════╪════════════════════╡
│ pg_advisory_lock(key)           │ Session     │ Waits until        │
│                                 │             │ available          │
├─────────────────────────────────┼─────────────┼────────────────────┤
│ pg_try_advisory_lock(key)       │ Session     │ Returns true/false │
│                                 │             │ immediately        │
├─────────────────────────────────┼─────────────┼────────────────────┤
│ pg_advisory_unlock(key)         │ Session     │ Releases           │
├─────────────────────────────────┼─────────────┼────────────────────┤
│ pg_advisory_xact_lock(key) /    │ Transaction │ Released at        │
│ pg_try_advisory_xact_lock(key)  │             │ COMMIT/ROLLBACK    │
└─────────────────────────────────┴─────────────┴────────────────────┘
```

Uses:

- **Run a cron job only once** when several app instances run the same scheduler.
- **Run migrations from only one instance** at deploy time (Prisma Migrate and many migration tools use
  advisory locks for exactly this).
- **Serialize work per entity** without a row to lock: `pg_advisory_xact_lock(user_id)` before computing
  a user's monthly statement.

⚠️ Session-level advisory locks survive the end of a transaction. With a connection pooler in
**transaction mode** (PgBouncer, chapter 12), the next request may get a different server connection,
so the session lock cannot be released reliably. Prefer the `_xact_` variants with poolers.

---

## 9.19 Timeouts and long-running transactions

🟢 **Essential**

### Why long transactions hurt

An open transaction, even an idle one, causes problems:

```text
┌─────────────────┬──────────────────────────────────────────────────┐
│ Problem         │ Explanation                                      │
╞═════════════════╪══════════════════════════════════════════════════╡
│ Holds locks     │ Row locks block other writers; table locks block │
│                 │ DDL, and the DDL then blocks everyone (9.16)     │
├─────────────────┼──────────────────────────────────────────────────┤
│ Blocks VACUUM   │ Dead row versions that might still be visible to │
│ cleanup         │ its snapshot cannot be removed: tables and       │
│                 │ indexes bloat                                    │
├─────────────────┼──────────────────────────────────────────────────┤
│ Holds a         │ A pooled connection stuck in a transaction is    │
│ connection      │ unavailable to other requests                    │
├─────────────────┼──────────────────────────────────────────────────┤
│ Increases       │ Longer windows mean more serialization failures  │
│ conflicts       │ and deadlocks                                    │
└─────────────────┴──────────────────────────────────────────────────┘
```

The classic cause in Node.js: code that starts a transaction, then **awaits an HTTP call, a file
upload or an email** before committing. The transaction stays open for seconds, or forever if the call
hangs.

### Timeouts that protect you

```sql
SET statement_timeout = '500ms';
SELECT pg_sleep(2);
```

```text
ERROR 57014: canceling statement due to statement timeout
```

An idle transaction is terminated, and the session closed:

```sql
SET idle_in_transaction_session_timeout = '1s';
BEGIN;
SELECT balance FROM accounts WHERE id = 1;    -- then nothing for 1.5 s
SELECT balance FROM accounts WHERE id = 1;
```

```text
error: terminating connection due to idle-in-transaction timeout     (FATAL, SQLSTATE 25P03)
```

This one is **FATAL**: the server closes the connection. In Node.js, the `pg` client emits an `'error'`
event, which **crashes the process if no listener is attached**. Always register `pool.on('error', ...)`
(chapter 13).

```text
┌───────────────────────────┬────────────────────┬───────────────────┐
│ Setting                   │ Stops              │ Typical value for │
│                           │                    │ an app role       │
╞═══════════════════════════╪════════════════════╪═══════════════════╡
│ statement_timeout         │ A single statement │ 5s-30s for web    │
│                           │ running too long   │ traffic (higher   │
│                           │                    │ for a reporting   │
│                           │                    │ role)             │
├───────────────────────────┼────────────────────┼───────────────────┤
│ idle_in_transaction_sessi │ A transaction left │ 10s-60s           │
│ on_timeout                │ open and idle      │                   │
├───────────────────────────┼────────────────────┼───────────────────┤
│ lock_timeout              │ Waiting too long   │ 2s-5s for         │
│                           │ for a lock         │ migrations;       │
│                           │                    │ optional for app  │
│                           │                    │ queries           │
├───────────────────────────┼────────────────────┼───────────────────┤
│ transaction_timeout       │ A whole            │ Optional safety   │
│ (PostgreSQL 17+)          │ transaction        │ net               │
│                           │ lasting too long   │                   │
├───────────────────────────┼────────────────────┼───────────────────┤
│ deadlock_timeout          │ (not a limit) how  │ Default 1s        │
│                           │ long to wait       │                   │
│                           │ before checking    │                   │
│                           │ for deadlocks      │                   │
└───────────────────────────┴────────────────────┴───────────────────┘
```

Set them per role so every connection gets them, without relying on application code:

```sql
ALTER ROLE app_user SET statement_timeout = '15s';
ALTER ROLE app_user SET idle_in_transaction_session_timeout = '30s';
```

Find long or idle transactions with the `pg_stat_activity` query from 9.16 (look at `transaction_age`
and `state = 'idle in transaction'`).

---

# Part 4 — IDs and application code

## 9.20 Sequences and identity columns in depth

🟢 **Essential**

Chapter 3.13 introduced identity columns. Underneath, each one uses a **sequence**: a database object
that hands out increasing numbers, safely under any concurrency.

```sql
SELECT pg_get_serial_sequence('transfers', 'id') AS seq;
```

```text
           seq
-------------------------
 public.transfers_id_seq
(1 row)
```

```sql
\d+ transfers_id_seq
```

```text
                      Sequence "public.transfers_id_seq"
  Type  | Start | Minimum |       Maximum       | Increment | Cycles? | Cache
--------+-------+---------+---------------------+-----------+---------+-------
 bigint |     1 |       1 | 9223372036854775807 |         1 | no      |     1
Sequence for identity column: public.transfers.id
```

### Sequences are not transactional

```sql
BEGIN;
INSERT INTO transfers (from_account, to_account, amount) VALUES (1, 2, 1) RETURNING id;   -- 5
ROLLBACK;
INSERT INTO transfers (from_account, to_account, amount) VALUES (1, 2, 1) RETURNING id;   -- 6
```

The rolled-back insert consumed `5` for good. Sequences deliberately **never roll back**: if they did,
every insert would have to wait for all concurrent inserts to commit before getting a number.
Consequences:

- **Gaps are normal** (rollbacks, failed inserts, crashes, cached values). Never use IDs to count rows or
  assume they are consecutive.
- **IDs do not reflect commit order**: transaction A may get id 10 and commit after B with id 11. Do not
  use "all rows with id > last_seen_id" for change feeds without care; use a timestamp plus overlap, or
  logical replication.
- If you need **gapless numbers** (legal invoice numbers in some countries), use a counter row updated
  with `UPDATE counters SET value = value + 1 ... RETURNING value` **inside** the invoice's transaction.
  It serializes all invoice creation on that row, which is the price of no gaps.

### Sequence functions

```sql
CREATE SEQUENCE invoice_number_seq START 1000 INCREMENT 1;
SELECT nextval('invoice_number_seq'), nextval('invoice_number_seq');    -- 1000, 1001
SELECT setval('invoice_number_seq', 5000);
SELECT nextval('invoice_number_seq');                                  -- 5001
SELECT currval('invoice_number_seq');                                  -- 5001 (last value in this session)
```

```text
┌────────────────────────────────┬───────────────────────────────────┐
│ Function                       │ Returns                           │
╞════════════════════════════════╪═══════════════════════════════════╡
│ nextval('seq')                 │ Advances and returns the next     │
│                                │ value (never rolled back)         │
├────────────────────────────────┼───────────────────────────────────┤
│ currval('seq')                 │ The value most recently returned  │
│                                │ by nextval in this session (error │
│                                │ if none)                          │
├────────────────────────────────┼───────────────────────────────────┤
│ lastval()                      │ The value most recently returned  │
│                                │ by any nextval in this session    │
├────────────────────────────────┼───────────────────────────────────┤
│ setval('seq', n)               │ Sets the current value; the next  │
│                                │ nextval returns n + 1             │
├────────────────────────────────┼───────────────────────────────────┤
│ pg_get_serial_sequence('table' │ Name of the sequence behind a     │
│ , 'column')                    │ serial or identity column         │
└────────────────────────────────┴───────────────────────────────────┘
```

Prefer `INSERT ... RETURNING id` over `currval`/`lastval` in application code: it is explicit and works
for multi-row inserts.

### After importing rows with explicit IDs

A `GENERATED BY DEFAULT` identity (or `serial`) column accepts explicit IDs, but its sequence does not
notice them:

```sql
CREATE TABLE imported (id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, name text);
INSERT INTO imported (id, name) VALUES (1, 'a'), (2, 'b'), (3, 'c');     -- e.g. a data migration
INSERT INTO imported (name) VALUES ('d');
```

```text
ERROR:  duplicate key value violates unique constraint "imported_pkey"
DETAIL:  Key (id)=(1) already exists.
```

Move the sequence past the existing IDs:

```sql
SELECT setval(pg_get_serial_sequence('imported', 'id'), (SELECT max(id) FROM imported));   -- 3
INSERT INTO imported (name) VALUES ('d') RETURNING id;                                     -- 4
```

Or restart the identity at a chosen value:

```sql
ALTER TABLE imported ALTER COLUMN id RESTART WITH 100;
INSERT INTO imported (name) VALUES ('e') RETURNING id;                                     -- 100
```

**Every data import or MongoDB migration that preserves IDs must end with this step**, or the first
normal insert fails.

### Sequence caching

`CREATE SEQUENCE ... CACHE 50` lets each session pre-allocate 50 numbers, reducing contention for very
high insert rates, at the cost of bigger gaps and IDs that are further from insertion order across
sessions. The default (1) is right for almost every application.

---

## 9.21 Transactions in Node.js: a retry-safe helper

🟢 **Essential** (chapter 13 covers the `pg` driver fully)

### The rules

1. **One connection for the whole transaction.** With a pool, `pool.query()` may use a different
   connection for each call, so `BEGIN` and `COMMIT` would run on different connections. Check out a
   client with `pool.connect()` and use it for every statement.
2. **Always `ROLLBACK` on error** and always **release** the client (`finally`).
3. **Retry** on `40001` (serialization failure) and `40P01` (deadlock), re-running the **whole**
   transaction function, with backoff.
4. The function must be **safe to run more than once**: no emails, payments or other side effects inside
   it.

### A helper you can reuse

```ts
import { Pool, PoolClient } from 'pg';

export const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
pool.on('error', (err) => console.error('Unexpected error on idle client', err));   // avoid crashes

const RETRYABLE = new Set(['40001', '40P01']);   // serialization_failure, deadlock_detected

type Isolation = 'READ COMMITTED' | 'REPEATABLE READ' | 'SERIALIZABLE';

export async function withTransaction<T>(
  fn: (tx: PoolClient) => Promise<T>,
  { isolation = 'READ COMMITTED' as Isolation, maxAttempts = 5 } = {},
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const client = await pool.connect();
    try {
      await client.query(`BEGIN ISOLATION LEVEL ${isolation}`);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      if (RETRYABLE.has(err.code) && attempt < maxAttempts) {
        const delay = Math.random() * 20 * 2 ** attempt;   // jittered exponential backoff
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      throw err;
    } finally {
      client.release();
    }
  }
}
```

### Write skew, solved with SERIALIZABLE + retry

```ts
async function goOffCall(name: string) {
  return withTransaction(async (tx) => {
    const { rows } = await tx.query('SELECT count(*)::int AS n FROM doctors WHERE on_call');
    if (rows[0].n < 2) return `${name}: refused, would leave nobody on call`;
    await tx.query('UPDATE doctors SET on_call = false WHERE name = $1', [name]);
    return `${name}: now off call`;
  }, { isolation: 'SERIALIZABLE' });
}

await Promise.all([goOffCall('Alice'), goOffCall('Bob')]);
```

Actual output when both run at the same time:

```text
  attempt 1 failed with 40001, retrying in 16 ms
Alice: now off call
Bob: refused, would leave nobody on call
[ { name: 'Alice', on_call: false }, { name: 'Bob', on_call: true } ]
```

Bob's first attempt was aborted; the retry saw the new state and applied the business rule correctly.

### A deadlock-free transfer

```ts
async function transfer(from: number, to: number, amount: string) {
  return withTransaction(async (tx) => {
    // Lock both rows in a consistent (ascending) order to avoid deadlocks
    await tx.query('SELECT id FROM accounts WHERE id IN ($1, $2) ORDER BY id FOR UPDATE', [from, to]);

    const debit = await tx.query(
      'UPDATE accounts SET balance = balance - $2 WHERE id = $1 AND balance >= $2', [from, amount]);
    if (debit.rowCount === 0) throw new Error('Insufficient funds');

    await tx.query('UPDATE accounts SET balance = balance + $2 WHERE id = $1', [to, amount]);
    await tx.query(
      'INSERT INTO transfers (from_account, to_account, amount) VALUES ($1, $2, $3)', [from, to, amount]);
  });
}
```

200 concurrent transfers (100 each way): **0 failures**, and the total of all balances stayed exactly
1,750.00. (Passing `amount` as a string keeps `numeric` exact; chapter 3.22.)

---

## 9.22 Designing transactions for real applications

🟡 **Important**

### Keep transactions short and local

```mermaid
flowchart LR
    subgraph Bad["Bad: external call inside the transaction"]
        B1["BEGIN"] --> B2["UPDATE order status"] --> B3["await stripe.charge()<br/>(2 s, may hang)"] --> B4["COMMIT"]
    end
    subgraph Good["Good: database work only"]
        G1["await stripe.charge()<br/>(with idempotency key)"] --> G2["BEGIN"] --> G3["UPDATE order + INSERT payment"] --> G4["COMMIT"]
    end
```

Inside a transaction, do **only database work**. Validate input, call external APIs, read files and
render templates **before** `BEGIN` or **after** `COMMIT`.

### The dual-write problem and the outbox pattern

"Save the order **and** publish an `order.created` event" cannot be atomic across PostgreSQL and a message
broker (or an email service): if the publish fails after the commit, or the commit fails after the
publish, the two systems disagree.

The **transactional outbox** solves it: write the event into an `outbox` table **in the same
transaction** as the business change, and let a separate worker (with `FOR UPDATE SKIP LOCKED`, 9.15)
publish and mark outbox rows:

```sql
BEGIN;
INSERT INTO orders (...) VALUES (...) RETURNING id;
INSERT INTO outbox (topic, payload) VALUES ('order.created', '{"order_id": 123}');
COMMIT;
```

Either both rows exist or neither does; the worker retries publishing until it succeeds.

### Idempotency

Retries (yours, the client's, the load balancer's) mean the same request can arrive twice. Make writes
**idempotent**:

- An `idempotency_key` column with a `UNIQUE` constraint, and `INSERT ... ON CONFLICT DO NOTHING
  RETURNING ...`: a repeated request finds the existing row instead of creating a duplicate order.
- State transitions guarded in `WHERE` (`UPDATE ... WHERE id = $1 AND status = 'pending'`, chapter 2.16).

### A decision guide

```text
┌─────────────────────────────────┬──────────────────────────────────┐
│ Situation                       │ Pattern                          │
╞═════════════════════════════════╪══════════════════════════════════╡
│ Increment/decrement a counter,  │ Atomic UPDATE ... SET x = x +/-  │
│ stock or balance                │ n WHERE condition                │
├─────────────────────────────────┼──────────────────────────────────┤
│ Read a row, decide in code,     │ SELECT ... FOR UPDATE in a short │
│ write it (milliseconds)         │ transaction                      │
├─────────────────────────────────┼──────────────────────────────────┤
│ A user edits a record for       │ Optimistic locking (version /    │
│ minutes                         │ updated_at)                      │
├─────────────────────────────────┼──────────────────────────────────┤
│ Several statements that must    │ One transaction (BEGIN ...       │
│ succeed together                │ COMMIT)                          │
├─────────────────────────────────┼──────────────────────────────────┤
│ A rule across several rows (at  │ Constraint / EXCLUDE if          │
│ least one on call, no           │ possible; otherwise SERIALIZABLE │
│ overlapping)                    │ with retries, or lock a parent   │
│                                 │ row                              │
├─────────────────────────────────┼──────────────────────────────────┤
│ Background job processing       │ FOR UPDATE SKIP LOCKED queue     │
├─────────────────────────────────┼──────────────────────────────────┤
│ Only one instance may run a     │ Advisory lock (_xact_ variant)   │
│ task                            │                                  │
├─────────────────────────────────┼──────────────────────────────────┤
│ Consistent multi-query report   │ REPEATABLE READ, read-only       │
├─────────────────────────────────┼──────────────────────────────────┤
│ Database change + message/event │ Transactional outbox             │
├─────────────────────────────────┼──────────────────────────────────┤
│ Client may retry the request    │ Idempotency key with a UNIQUE    │
│                                 │ constraint                       │
└─────────────────────────────────┴──────────────────────────────────┘
```

---

## Common mistakes

```text
┌───────────────────────┬─────────────────┬──────────────────────────┐
│ Mistake               │ Consequence     │ Fix                      │
╞═══════════════════════╪═════════════════╪══════════════════════════╡
│ Read-modify-write in  │ Lost updates    │ Atomic UPDATE, FOR       │
│ JavaScript (stock =   │ under           │ UPDATE, or optimistic    │
│ row.stock - 1)        │ concurrency     │ locking                  │
├───────────────────────┼─────────────────┼──────────────────────────┤
│ Assuming a            │ Still lost at   │ Use one of the 9.14      │
│ transaction alone     │ READ COMMITTED  │ patterns                 │
│ prevents lost updates │                 │                          │
├───────────────────────┼─────────────────┼──────────────────────────┤
│ Using pool.query()    │ Statements run  │ client = await           │
│ for BEGIN / COMMIT    │ on different    │ pool.connect(); use it   │
│                       │ connections     │ throughout               │
├───────────────────────┼─────────────────┼──────────────────────────┤
│ Not rolling back      │ Next request on │ ROLLBACK in catch;       │
│ after an error        │ that connection │ release in finally       │
│                       │ fails with      │                          │
│                       │ 25P02           │                          │
├───────────────────────┼─────────────────┼──────────────────────────┤
│ No retry for 40001 /  │ Random          │ Retry the whole          │
│ 40P01 at REPEATABLE   │ user-facing     │ transaction with backoff │
│ READ or SERIALIZABLE  │ errors under    │                          │
│                       │ load            │                          │
├───────────────────────┼─────────────────┼──────────────────────────┤
│ Side effects (emails, │ Duplicates on   │ Side effects after       │
│ payments) inside a    │ retry           │ COMMIT, or via an outbox │
│ retried transaction   │                 │                          │
├───────────────────────┼─────────────────┼──────────────────────────┤
│ External API calls    │ Locks and       │ Do external work before  │
│ inside a transaction  │ connections     │ BEGIN or after COMMIT    │
│                       │ held for        │                          │
│                       │ seconds         │                          │
├───────────────────────┼─────────────────┼──────────────────────────┤
│ Locking rows in       │ Deadlocks (184  │ Sort IDs; lock in a      │
│ inconsistent order    │ of 200 in the   │ fixed order              │
│                       │ lab)            │                          │
├───────────────────────┼─────────────────┼──────────────────────────┤
│ Migrations without    │ One idle        │ SET lock_timeout; retry  │
│ lock_timeout          │ transaction +   │                          │
│                       │ ALTER TABLE     │                          │
│                       │ blocks all      │                          │
│                       │ queries         │                          │
├───────────────────────┼─────────────────┼──────────────────────────┤
│ Leaving transactions  │ Blocked DDL,    │ idle_in_transaction_sess │
│ idle (psql,           │ bloat,          │ ion_timeout per role     │
│ debugging, bugs)      │ exhausted pool  │                          │
├───────────────────────┼─────────────────┼──────────────────────────┤
│ No pool.on('error')   │ FATAL           │ Always attach error      │
│ listener              │ disconnects     │ listeners                │
│                       │ crash the Node  │                          │
│                       │ process         │                          │
├───────────────────────┼─────────────────┼──────────────────────────┤
│ Expecting gapless or  │ Wrong counts,   │ Treat IDs as identifiers │
│ commit-ordered IDs    │ missed rows in  │ only                     │
│                       │ change feeds    │                          │
├───────────────────────┼─────────────────┼──────────────────────────┤
│ Importing explicit    │ duplicate key   │ setval(pg_get_serial_seq │
│ IDs without setval    │ on the next     │ uence(...), max(id))     │
│                       │ insert          │                          │
├───────────────────────┼─────────────────┼──────────────────────────┤
│ Session advisory      │ Locks never     │ pg_advisory_xact_lock    │
│ locks behind a        │ released or     │                          │
│ transaction-mode      │ released by     │                          │
│ pooler                │ another request │                          │
├───────────────────────┼─────────────────┼──────────────────────────┤
│ SERIALIZABLE on some  │ Guarantees do   │ Use it consistently for  │
│ code paths only       │ not hold        │ the data involved        │
└───────────────────────┴─────────────────┴──────────────────────────┘
```

---

## Best practices

1. **Group related writes in one transaction**; keep it short and database-only.
2. **Prefer atomic SQL** (`SET stock = stock - 1 WHERE stock > 0`) over read-modify-write.
3. **Back invariants with constraints** (`CHECK`, `UNIQUE`, `EXCLUDE`, FKs) as the last line of defence.
4. **Use `FOR UPDATE`** for short read-decide-write flows, **optimistic locking** for long user edits.
5. **Lock rows in a consistent order** to avoid deadlocks.
6. **Use `FOR UPDATE SKIP LOCKED`** for job queues, with a partial index on queued jobs.
7. **Choose the isolation level deliberately**; at REPEATABLE READ / SERIALIZABLE, always retry `40001`.
8. **Write a single `withTransaction` helper** that rolls back, releases, and retries `40001`/`40P01`.
9. **Set timeouts on the application role**: `statement_timeout`, `idle_in_transaction_session_timeout`;
   `lock_timeout` for migrations.
10. **Monitor** `pg_stat_activity` for long and idle-in-transaction sessions; enable `log_lock_waits`.
11. **Use the outbox pattern** for "write + publish", and **idempotency keys** for retried requests.
12. **Fix sequences after imports**, and never treat IDs as counters.

---

## Key takeaways

- A transaction is all-or-nothing; outside `BEGIN`, every statement is its own transaction (autocommit).
- ACID: atomicity (rollback), consistency (constraints), isolation (snapshots and locks), durability (WAL).
- Any error aborts the transaction: further statements fail with `25P02` and `COMMIT` performs a
  rollback. Savepoints let you recover from expected errors.
- DDL is transactional in PostgreSQL, except the `CONCURRENTLY` operations and a few others.
- MVCC keeps row versions (`xmin`/`xmax`); readers and writers do not block each other, writers of the
  same row do.
- READ COMMITTED (default): a new snapshot per statement; a blocked `UPDATE` re-checks its `WHERE` on the
  new row version.
- REPEATABLE READ: one snapshot per transaction, no phantoms; concurrent updates to the same row fail with
  `40001`.
- SERIALIZABLE: also prevents write skew; transactions may fail with `40001` and **must be retried**.
- Lost updates are prevented with atomic updates, `FOR UPDATE`, optimistic versions, higher isolation with
  retries, and backed by constraints.
- `FOR UPDATE SKIP LOCKED` builds safe multi-worker job queues; `NOWAIT` fails instead of waiting.
- `ALTER TABLE` waiting for a lock blocks every query behind it: always use `lock_timeout` in migrations.
- Deadlocks are detected after `deadlock_timeout`; lock rows in a consistent order.
- Advisory locks are application-defined mutexes; prefer the transaction-scoped variants.
- Sequences are not transactional: gaps are normal, and imported IDs require `setval`.
- In Node.js: one client per transaction, rollback and release always, retry `40001`/`40P01`, no side
  effects inside.

---

## Practical exercise

Reload [sql/09-transactions.sql](sql/09-transactions.sql) and open two terminals (A and B).

1. **Safe transfer in one statement.** Write a **single SQL statement** that moves an amount from one
   account to another, records it in `transfers`, and does **nothing at all** if the source has
   insufficient funds. Test it with Chen → Ben for 300 (must do nothing) and 200 (must succeed).
2. **Predict, then check.** In terminal A: `BEGIN; SELECT stock FROM products WHERE id = 1;` In B:
   `UPDATE products SET stock = 5 WHERE id = 1;` Back in A, run the `SELECT` again. What do you see at
   READ COMMITTED? And if A had started with `BEGIN ISOLATION LEVEL REPEATABLE READ`?
3. **Sell the last concert ticket.** Write the purchase statement so that two terminals running it at the
   same time can never sell more than one ticket, and so the application can tell "sold" from "sold out".
4. **Build a job worker.** Write the claim query for one job at a time with `SKIP LOCKED`, the "mark done"
   query, and a query that requeues jobs stuck in `running`. (Hint: you need a `started_at` column.)
5. **Fix a deadlock.** Two endpoints update the same two rows in opposite orders. Show two ways to make
   deadlocks impossible.
6. **Run a monthly job once.** Three app instances run the same cron schedule. Make sure only one of them
   generates invoices, and that the lock cannot be left behind if the process crashes.
7. **Repair an import.** After `INSERT INTO accounts OVERRIDING SYSTEM VALUE VALUES (50, 'Imported', 0, 1);`,
   what happens on later inserts, and how do you fix it?
8. **Diagnose a hung migration.** A deploy's `ALTER TABLE accounts ADD COLUMN ...` has been "running" for
   two minutes and the site is down. What do you run to find the cause, and how do you prevent it next time?

<details>
<summary><strong>Show solutions</strong></summary>

**1.** A data-modifying CTE (chapter 7.5): the debit only happens if funds are sufficient, the credit
only if the debit happened, and the transfer row only if both did. One statement is one transaction.

```sql
WITH debit AS (
    UPDATE accounts SET balance = balance - 300
    WHERE id = 3 AND balance >= 300
    RETURNING id
), credit AS (
    UPDATE accounts SET balance = balance + 300
    WHERE id = 2 AND EXISTS (SELECT 1 FROM debit)
    RETURNING id
)
INSERT INTO transfers (from_account, to_account, amount)
SELECT debit.id, credit.id, 300 FROM debit, credit
RETURNING id, from_account, to_account, amount;
```

```text
 id | from_account | to_account | amount
----+--------------+------------+--------
(0 rows)

INSERT 0 0
```

With 200 instead of 300:

```text
 id  | from_account | to_account | amount
-----+--------------+------------+--------
 226 |            3 |          2 | 200.00
(1 row)

INSERT 0 1
```

Balances afterwards: Chen 50.00, Ben 700.00. Your application checks the returned row count: 0 means
"insufficient funds". (The `CHECK (balance >= 0)` constraint is still the safety net.)

**2.** READ COMMITTED: the second `SELECT` returns **5** (non-repeatable read, 9.11). REPEATABLE READ: it
still returns **1** until A ends its transaction (9.12).

**3.** The atomic conditional update from 9.11:

```sql
UPDATE products SET stock = stock - 1 WHERE id = 1 AND stock > 0 RETURNING stock;
```

The first terminal gets `stock = 0` (sold); the second waits, re-checks `stock > 0` after the first commits,
and gets `UPDATE 0` (sold out). `CHECK (stock >= 0)` guarantees that no other code path can oversell.

**4.**

```sql
ALTER TABLE jobs ADD COLUMN started_at timestamptz;

-- Claim one job
UPDATE jobs
SET status = 'running', locked_by = $1, started_at = now()
WHERE id = (
    SELECT id FROM jobs
    WHERE status = 'queued'
    ORDER BY created_at
    LIMIT 1
    FOR UPDATE SKIP LOCKED
)
RETURNING id, kind, payload;

-- Mark done (only if this worker still owns it)
UPDATE jobs SET status = 'done', finished_at = now()
WHERE id = $2 AND status = 'running' AND locked_by = $1;

-- Requeue jobs whose worker probably crashed
UPDATE jobs SET status = 'queued', locked_by = NULL, started_at = NULL
WHERE status = 'running' AND started_at < now() - interval '10 minutes';
```

The claim runs in its own short transaction (autocommit is enough), the work happens outside any
transaction, and the `locked_by` check prevents a slow worker from overwriting a job that was requeued and
taken by another worker.

**5.** (a) Lock both rows in ascending id order before updating:
`SELECT id FROM accounts WHERE id IN ($1, $2) ORDER BY id FOR UPDATE;` (9.17, 9.21). (b) Update both rows
in **one statement**, so a single statement takes both locks:

```sql
UPDATE accounts
SET balance = balance + CASE id WHEN $1 THEN -$3::numeric ELSE $3::numeric END
WHERE id IN ($1, $2);
```

Keep the retry on `40P01` anyway.

**6.** A transaction-scoped advisory lock: the instance that gets it does the work; the others skip. If
the process dies, its connection closes and the lock disappears with the transaction.

```sql
BEGIN;
SELECT pg_try_advisory_xact_lock(hashtext('monthly-invoices:2026-11')) AS got_lock;
-- if got_lock = false: ROLLBACK and exit
-- ... generate invoices ...
COMMIT;
```

Including the month in the key, and making invoice creation idempotent (`UNIQUE (customer_id, month)`),
also protects against the job running twice across a restart.

**7.** The identity sequence is still at 3, so inserts get ids 4, 5, ... and will eventually collide with
50 (`duplicate key value violates unique constraint "accounts_pkey"`). Fix:

```sql
SELECT setval(pg_get_serial_sequence('accounts', 'id'), (SELECT max(id) FROM accounts));
```

**8.** Find the blocking chain:

```sql
SELECT pid, pg_blocking_pids(pid) AS blocked_by, state, now() - xact_start AS transaction_age,
       left(query, 60) AS query
FROM pg_stat_activity
WHERE datname = current_database()
  AND (wait_event_type = 'Lock' OR state LIKE 'idle in transaction%')
ORDER BY xact_start;
```

You will typically find an `idle in transaction` session at the head of the chain (9.16). Immediate fix:
cancel the migration (`pg_cancel_backend(<migration pid>)`) so traffic flows again, then deal with the idle
session (`pg_terminate_backend(<pid>)` if appropriate). Prevention: `SET lock_timeout = '3s'` at the start of
every migration with automatic retries, and `idle_in_transaction_session_timeout` on application roles.

</details>

---

## Related files

- Previous: [08-Indexes.md](08-Indexes.md)
- Next: [10-JSON-and-JSONB.md](10-JSON-and-JSONB.md)
- MVCC and WAL overview: [01-PostgreSQL-Fundamentals.md § 1.5](01-PostgreSQL-Fundamentals.md#15-postgresql-architecture)
- Constraints as invariants: [05-Constraints-and-Relationships.md](05-Constraints-and-Relationships.md)
- Data-modifying CTEs: [07-CTEs-and-Window-Functions.md § 7.5](07-CTEs-and-Window-Functions.md#75-data-modifying-ctes)
- VACUUM, bloat and long transactions: [12-Query-Optimization.md](12-Query-Optimization.md)
- The `pg` driver, pools and error handling: [13-PostgreSQL-with-Node.js.md](13-PostgreSQL-with-Node.js.md)
- Safe migrations and lock_timeout: [14-ORM-and-Migrations.md](14-ORM-and-Migrations.md)
- Lock monitoring and roles: [15-Production-Database-Engineering.md](15-Production-Database-Engineering.md)

**Sources**

- Transactions tutorial — <https://www.postgresql.org/docs/17/tutorial-transactions.html>
- Transaction isolation — <https://www.postgresql.org/docs/17/transaction-iso.html>
- Explicit locking (table and row lock modes, deadlocks, advisory locks) — <https://www.postgresql.org/docs/17/explicit-locking.html>
- SELECT ... FOR UPDATE / SKIP LOCKED — <https://www.postgresql.org/docs/17/sql-select.html#SQL-FOR-UPDATE-SHARE>
- Serializable Snapshot Isolation (wiki) — <https://wiki.postgresql.org/wiki/SSI>
- Sequence functions — <https://www.postgresql.org/docs/17/functions-sequence.html>
- Advisory lock functions — <https://www.postgresql.org/docs/17/functions-admin.html#FUNCTIONS-ADVISORY-LOCKS>
- Client connection defaults (statement_timeout, lock_timeout, idle_in_transaction_session_timeout, transaction_timeout) — <https://www.postgresql.org/docs/17/runtime-config-client.html>
- System columns (xmin, xmax, ctid) — <https://www.postgresql.org/docs/17/ddl-system-columns.html>
- MongoDB transactions, for comparison — <https://www.mongodb.com/docs/manual/core/transactions/>
- pg-boss — <https://github.com/timgit/pg-boss>; Graphile Worker — <https://worker.graphile.org/>
