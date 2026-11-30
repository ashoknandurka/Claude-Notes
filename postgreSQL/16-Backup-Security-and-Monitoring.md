# Chapter 16 — Backup, Security and Monitoring

> **Goal of this chapter:** make sure you can (1) get your data back after any accident, (2) keep the wrong people
> out of it, and (3) notice problems before your users do. You will take logical and physical backups, archive WAL,
> recover a dropped table to the second before the accident, use PostgreSQL 17 incremental backups, encrypt
> connections with TLS, close common security holes, and build monitoring from PostgreSQL's statistics views, its
> logs and Prometheus. Everything ran in a Docker lab ([examples/16-backup-security-monitoring/](examples/16-backup-security-monitoring/));
> the lab found a restore that silently reopened a locked-down database, a driver whose `sslmode=require` means
> something else than in libpq, a SECURITY DEFINER function that handed out table access, and an encryption key
> written to the server log.
>
> **Prerequisites:** [09-Transactions.md](09-Transactions.md) (locks), [12-Query-Optimization.md](12-Query-Optimization.md)
> (pg_stat_statements, VACUUM), [15-Production-Database-Engineering.md](15-Production-Database-Engineering.md)
> (roles, replication, WAL).
> **Next:** [17-Real-World-Database-Project.md](17-Real-World-Database-Project.md)

---

## Table of contents

- [16.1 Setup](#161-setup)
- [16.2 Backup fundamentals](#162-backup-fundamentals)
- [16.3 Logical backups: pg_dump and pg_restore](#163-logical-backups-pg_dump-and-pg_restore)
- [16.4 What pg_dump does not include](#164-what-pg_dump-does-not-include)
- [16.5 Physical backups: pg_basebackup](#165-physical-backups-pg_basebackup)
- [16.6 WAL archiving](#166-wal-archiving)
- [16.7 Point-in-time recovery](#167-point-in-time-recovery)
- [16.8 Incremental backups (PostgreSQL 17)](#168-incremental-backups-postgresql-17)
- [16.9 Backup tools and strategy](#169-backup-tools-and-strategy)
- [16.10 Security in layers](#1610-security-in-layers)
- [16.11 Network access and authentication](#1611-network-access-and-authentication)
- [16.12 Encrypting connections with TLS](#1612-encrypting-connections-with-tls)
- [16.13 SECURITY DEFINER functions](#1613-security-definer-functions)
- [16.14 Protecting sensitive data](#1614-protecting-sensitive-data)
- [16.15 Auditing and a security checklist](#1615-auditing-and-a-security-checklist)
- [16.16 Monitoring: what to watch](#1616-monitoring-what-to-watch)
- [16.17 Finding and stopping blockers](#1617-finding-and-stopping-blockers)
- [16.18 Logging](#1618-logging)
- [16.19 Metrics, dashboards and alerts](#1619-metrics-dashboards-and-alerts)
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

---

## 16.1 Setup

🟢 **Essential**

```bash
docker network create pgnet
docker run -d --name b16 --network pgnet -v b16-data:/var/lib/postgresql/data -v b16-archive:/archive \
  -e POSTGRES_PASSWORD=pw postgres:17 \
  -c archive_mode=on -c "archive_command=test ! -f /archive/%f && cp %p /archive/%f" \
  -c summarize_wal=on -c shared_preload_libraries=pg_stat_statements
docker exec b16 chown postgres /archive
docker exec b16 psql -U postgres -c 'CREATE DATABASE bench'
docker exec b16 pgbench -U postgres -i -s 30 bench          # 3 million accounts, 456 MB
docker exec -i b16 psql -U postgres < sql/15-roles.sql       # database shop with roles and RLS (chapter 15)
```

The full command list is in [examples/16-backup-security-monitoring/README.md](examples/16-backup-security-monitoring/README.md).
The two SQL tools of this chapter: [sql/16-health-check.sql](sql/16-health-check.sql) and
[sql/16-security-audit.sql](sql/16-security-audit.sql).

---

## 16.2 Backup fundamentals

🟢 **Essential**

Replication (chapter 15) is **not** a backup: a `DROP TABLE` or a bad `UPDATE` replicates to every replica in
milliseconds. A backup is a copy from the past that you can restore.

```text
┌─────────────────┬────────────────────────────┬─────────────────────┐
│ Term            │ Meaning                    │ Typical target      │
╞═════════════════╪════════════════════════════╪═════════════════════╡
│ RPO (recovery   │ How much recent data you   │ Minutes, or zero    │
│ point           │ may lose                   │                     │
│ objective)      │                            │                     │
├─────────────────┼────────────────────────────┼─────────────────────┤
│ RTO (recovery   │ How long recovery may take │ Minutes to hours    │
│ time objective) │                            │                     │
├─────────────────┼────────────────────────────┼─────────────────────┤
│ Logical backup  │ SQL-level copy: CREATE     │ Portable,           │
│                 │ statements + data          │ selective, slow for │
│                 │ (pg_dump)                  │ big DBs             │
├─────────────────┼────────────────────────────┼─────────────────────┤
│ Physical backup │ Copy of the data files     │ Fast, whole         │
│                 │ (pg_basebackup, tools)     │ cluster, same major │
│                 │                            │ version             │
├─────────────────┼────────────────────────────┼─────────────────────┤
│ WAL archive     │ Every WAL segment, kept    │ Makes point-in-time │
│                 │ continuously               │ recovery possible   │
├─────────────────┼────────────────────────────┼─────────────────────┤
│ PITR            │ Restore a physical backup, │ RPO of seconds      │
│                 │ replay WAL up to a chosen  │                     │
│                 │ moment                     │                     │
└─────────────────┴────────────────────────────┴─────────────────────┘
```

```mermaid
flowchart LR
    subgraph Logical
      D[pg_dump] --> F[dump file] --> PR[pg_restore / psql]
    end
    subgraph Physical
      BB[pg_basebackup<br/>weekly/daily] --> BK[base backup]
      W[archive_command<br/>every WAL segment] --> AR[WAL archive]
      BK & AR --> REC[restore + replay WAL<br/>to time T]
    end
```

Rules that apply to every strategy:

- **3-2-1**: 3 copies, on 2 different media/services, 1 off-site (another region or account).
- **Backups must be restored regularly**, automatically, and the result checked. An untested backup is a hope.
- **Protect backups like production data**: encrypt them, restrict access, and keep them where an attacker who
  compromises the database server cannot delete them (separate account, object-lock / immutable storage).

### 🍃 MongoDB comparison

```text
┌──────────────────────────────┬─────────────────────────────────────┐
│ MongoDB                      │ PostgreSQL                          │
╞══════════════════════════════╪═════════════════════════════════════╡
│ mongodump / mongorestore     │ pg_dump / pg_restore                │
├──────────────────────────────┼─────────────────────────────────────┤
│ Filesystem snapshots, Ops    │ pg_basebackup, pgBackRest, managed  │
│ Manager / Atlas backups      │ backups                             │
├──────────────────────────────┼─────────────────────────────────────┤
│ Oplog-based point-in-time    │ WAL archiving + PITR                │
│ restore (Atlas)              │                                     │
├──────────────────────────────┼─────────────────────────────────────┤
│ SCRAM users, x.509, TLS      │ SCRAM, certificates, TLS            │
│                              │ (pg_hba.conf)                       │
├──────────────────────────────┼─────────────────────────────────────┤
│ db.currentOp(), killOp()     │ pg_stat_activity, pg_cancel_backend │
│                              │ / pg_terminate_backend              │
├──────────────────────────────┼─────────────────────────────────────┤
│ Profiler, slow query log     │ log_min_duration_statement,         │
│                              │ pg_stat_statements, auto_explain    │
├──────────────────────────────┼─────────────────────────────────────┤
│ mongodb_exporter, Atlas      │ postgres_exporter, pg_stat_* views  │
│ metrics                      │                                     │
└──────────────────────────────┴─────────────────────────────────────┘
```

---

## 16.3 Logical backups: pg_dump and pg_restore

🟢 **Essential**

`pg_dump` takes a consistent snapshot of **one database** (it runs in one REPEATABLE READ transaction), without
blocking normal reads and writes.

```bash
pg_dump -U postgres -d bench -f bench.sql                             # plain SQL
pg_dump -U postgres -d bench -Fc -f bench.dump                        # custom format (compressed)
pg_dump -U postgres -d bench -Fd -j 4 -f bench.dir                    # directory format, 4 parallel jobs
pg_dump -U postgres -d bench -Fc --compress=zstd:3 -f bench.zstd.dump # custom, zstd compression
```

```text
plain:       1.95 s     279M  bench.sql
custom:      2.45 s     8.1M  bench.dump
directory:   2.31 s     8.1M  bench.dir
custom zstd: 1.73 s     2.3M  bench.zstd.dump
```

(pgbench rows are mostly padding, so they compress unusually well; real data typically compresses 3-10x.
`-j 4` barely helped because parallelism is per table, and one table holds 99% of the data.)

```text
┌────────────┬─────────────┬────────────┬────────────┬───────────────┐
│ Format     │ Restore     │ Parallel   │ Selective  │ Use           │
│            │ with        │            │ restore    │               │
╞════════════╪═════════════╪════════════╪════════════╪═══════════════╡
│ Plain      │ psql        │ No         │ No (edit   │ Small DBs,    │
│ (-Fp)      │             │            │ the file)  │ reading,      │
│            │             │            │            │ diffing       │
│            │             │            │            │ schemas       │
├────────────┼─────────────┼────────────┼────────────┼───────────────┤
│ Custom     │ pg_restore  │ Restore    │ Yes (-t,   │ The usual     │
│ (-Fc)      │             │ only (-j)  │ -n, -L)    │ choice        │
├────────────┼─────────────┼────────────┼────────────┼───────────────┤
│ Directory  │ pg_restore  │ Dump and   │ Yes        │ Large         │
│ (-Fd)      │             │ restore    │            │ databases     │
│            │             │ (-j)       │            │               │
├────────────┼─────────────┼────────────┼────────────┼───────────────┤
│ Tar (-Ft)  │ pg_restore  │ No         │ Yes        │ Rarely needed │
└────────────┴─────────────┴────────────┴────────────┴───────────────┘
```

Restoring into new, empty databases:

```text
psql < plain:          8.66 s
pg_restore custom:     11.29 s
pg_restore dir -j 4:   11.37 s
```

Restore time is dominated by loading data and **rebuilding indexes and constraints**; on databases with many large
tables, `-j` helps a lot.

### Looking inside and restoring parts

```bash
pg_restore -l bench.dump              # table of contents
```

```text
219; 1259 16391 TABLE public pgbench_accounts postgres
220; 1259 16394 TABLE public pgbench_branches postgres
3438; 0 16391 TABLE DATA public pgbench_accounts postgres
3439; 0 16394 TABLE DATA public pgbench_branches postgres
3288; 2606 16406 CONSTRAINT public pgbench_accounts pgbench_accounts_pkey postgres
```

```bash
pg_restore -U postgres -d r4 -t pgbench_branches bench.dump      # one table -> 30 rows
pg_restore -l bench.dump > toc.txt   # edit toc.txt (comment lines with ;) ...
pg_restore -L toc.txt -d target bench.dump                       # ... restore exactly those items
```

Useful options: `--schema-only`, `--data-only`, `-n schema`, `--no-owner`, `--no-privileges`, `--clean --if-exists`
(drop before create), `--exclude-table-data=audit_log`.

---

## 16.4 What pg_dump does not include

🟡 **Important**

The `shop` database from chapter 15, restored into a **new server**:

```text
### restore without roles
pg_restore: error: could not execute query: ERROR:  role "shop_owner" does not exist
pg_restore: error: could not execute query: ERROR:  role "shop_rw" does not exist
...
```

**Roles are cluster-wide**, so `pg_dump` of one database does not contain them. Dump them separately:

```bash
pg_dumpall -U postgres --globals-only > globals.sql     # roles (with password hashes), tablespaces
```

```text
CREATE ROLE api_user;
ALTER ROLE api_user WITH NOSUPERUSER INHERIT NOCREATEROLE NOCREATEDB LOGIN NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 20 PASSWORD 'SCRAM-SHA-256$...';
CREATE ROLE shop_owner;
CREATE ROLE shop_ro;
CREATE ROLE shop_rw;
```

With the globals loaded first, the restore had **0 errors** and `api_user` could query `products`.

### ⚠️ The restore reopened the database to everyone

```text
original: {shop_owner=CTc/shop_owner,shop_rw=c/shop_owner,shop_ro=c/shop_owner,migrator=c/shop_owner}
restored: NULL (defaults: PUBLIC may connect)
```

Chapter 15 ran `REVOKE ALL ON DATABASE shop FROM PUBLIC`. That is a property of the **database**, not of objects
inside it, and a plain `pg_dump` + `createdb` + `pg_restore` silently dropped it: every role on the new server could
connect again. Dump with `--create`, and restore with `pg_restore --create -d postgres`, which recreates the database
with its owner, settings and privileges:

```text
restored with --create: {shop_owner=CTc/shop_owner,shop_rw=c/shop_owner,shop_ro=c/shop_owner,migrator=c/shop_owner}
```

```text
┌───────────────────────────────┬────────────────────────────────────┐
│ Not in pg_dump of one         │ Where it is                        │
│ database                      │                                    │
╞═══════════════════════════════╪════════════════════════════════════╡
│ Roles and passwords           │ pg_dumpall --globals-only          │
├───────────────────────────────┼────────────────────────────────────┤
│ Tablespaces                   │ pg_dumpall --globals-only          │
├───────────────────────────────┼────────────────────────────────────┤
│ Database-level GRANTs and     │ pg_dump --create                   │
│ ALTER DATABASE SET            │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ Other databases               │ One pg_dump each, or pg_dumpall    │
├───────────────────────────────┼────────────────────────────────────┤
│ postgresql.conf, pg_hba.conf, │ Configuration management (files)   │
│ certificates                  │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ Extensions' binaries          │ Installed on the server (the dump  │
│                               │ only has CREATE EXTENSION)         │
├───────────────────────────────┼────────────────────────────────────┤
│ Statistics                    │ Run ANALYZE after restore          │
└───────────────────────────────┴────────────────────────────────────┘
```

### When logical backups are enough

For databases up to a few tens of GB with an RPO of "last night is fine", a nightly `pg_dump -Fc` (plus globals)
copied off-site is a complete, simple strategy. Beyond that, restores take too long and a day of data loss is too
much: use physical backups with WAL archiving.

---

## 16.5 Physical backups: pg_basebackup

🟢 **Essential**

`pg_basebackup` copies the **whole cluster** (all databases) through the replication protocol, while the server
keeps running. Chapter 15 used it to create a replica; the same command makes a backup.

```bash
pg_basebackup -U postgres -D /backups/base -X stream -c fast --manifest-checksums=SHA256 -P
pg_verifybackup /backups/base
```

```text
1907351/1907351 kB (100%), 1/1 tablespace
backup successfully verified
backup_label backup_manifest base global pg_commit_ts ... pg_wal pg_xact postgresql.auto.conf postgresql.conf
```

```text
┌──────────────────────────┬─────────────────────────────────────────┐
│ Option                   │ Meaning                                 │
╞══════════════════════════╪═════════════════════════════════════════╡
│ -X stream                │ Include the WAL needed to make the copy │
│                          │ consistent (self-contained backup)      │
├──────────────────────────┼─────────────────────────────────────────┤
│ -c fast                  │ Start with an immediate checkpoint      │
│                          │ instead of waiting for the next one     │
├──────────────────────────┼─────────────────────────────────────────┤
│ -Ft -z                   │ Tar format, compressed (one file per    │
│                          │ tablespace)                             │
├──────────────────────────┼─────────────────────────────────────────┤
│ --manifest-checksums=SHA │ Checksums in backup_manifest, used by   │
│ 256                      │ pg_verifybackup                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ -r 100M                  │ Throttle to protect production I/O      │
└──────────────────────────┴─────────────────────────────────────────┘
```

A base backup alone restores the database **as of the end of the backup**. Combined with a WAL archive, it can
restore to any later moment.

---

## 16.6 WAL archiving

🟢 **Essential**

Every change is written to WAL segments (16 MB files). With `archive_mode = on`, the server runs `archive_command`
for each completed segment, and recycles it only after the command succeeds.

```ini
archive_mode = on                                              # needs a restart
archive_command = 'test ! -f /archive/%f && cp %p /archive/%f'  # %p = path of the segment, %f = file name
archive_timeout = 60                                            # force a segment switch at least every 60 s
```

`test ! -f` refuses to overwrite an existing file. In production, the command uploads to object storage (or you use
`archive_library` / a tool such as pgBackRest or WAL-G), and must return **0 only when the file is safely stored**.

The lab started archiving before the archive directory belonged to the `postgres` user:

```text
cp: cannot create regular file '/archive/000000010000000000000001': Permission denied
LOG:  archive command failed with exit code 1
```

```sql
SELECT archived_count, failed_count, last_archived_wal, last_failed_wal, last_failed_time FROM pg_stat_archiver;
```

```text
 archived_count | failed_count |    last_archived_wal     |     last_failed_wal      |       last_failed_time
----------------+--------------+--------------------------+--------------------------+-------------------------------
            114 |            2 | 000000010000000000000070 | 000000010000000000000001 | 2026-11-29 18:25:35.139324+00
```

The archiver retries forever, so after the fix every segment was archived. While it fails, segments **pile up in
`pg_wal`** and can fill the disk. Alert when `last_failed_time` is newer than `last_archived_time`, or when no
segment was archived for longer than `archive_timeout` plus a margin.

`archive_timeout` bounds the RPO on a quiet server: without it, a segment might take hours to fill, and its
changes would not reach the archive until then.

---

## 16.7 Point-in-time recovery

🟢 **Essential**

The scenario: a base backup exists; later, 1,000 invoices are created; then someone runs `DROP TABLE` by mistake,
and work continues (a new product `AFTER-1`).

```sql
CREATE TABLE app.invoices (id int PRIMARY KEY, amount numeric);
INSERT INTO app.invoices SELECT g, g * 10 FROM generate_series(1, 1000) g;
SELECT now();                                   -- good moment T = 2026-11-29 18:27:35.300166+00
DROP TABLE app.invoices;                        -- the accident
INSERT INTO app.products (sku, name, price) VALUES ('AFTER-1', 'created after the accident', 1);
```

In real incidents you rarely know T exactly: find it in the server log (`log_statement = 'ddl'` logs the `DROP`
with its timestamp, section 16.18) or in application logs.

### Restore to T on a separate server

```bash
# 1. Copy the base backup into an empty data directory
# 2. Tell PostgreSQL where the WAL archive is and where to stop
touch recovery.signal
cat >> postgresql.auto.conf <<EOF
restore_command = 'cp /archive/%f %p'
recovery_target_time = '2026-11-29 18:27:35.300166+00'
recovery_target_action = 'promote'
EOF
# 3. Start the server (with archive_mode off, so the copy does not write into the production archive)
```

```text
LOG:  starting point-in-time recovery to 2026-11-29 18:27:35.300166+00
LOG:  restored log file "000000010000000000000061" from archive
LOG:  database system is ready to accept read-only connections
LOG:  recovery stopping before commit of transaction 851, time 2026-11-29 18:27:36.586864+00
LOG:  selected new timeline ID: 2
LOG:  archive recovery complete
LOG:  database system is ready to accept connections
```

```text
invoices: 1000 rows, sum 5005000
AFTER-1 present: false
```

Recovery stopped **just before** the transaction that dropped the table (transaction 851). The table is back with
all its rows; the product created after the accident is not there, as expected for a copy of the past.

```text
┌───────────────────────────┬────────────────────────────────────────┐
│ Recovery target           │ Stops at                               │
╞═══════════════════════════╪════════════════════════════════════════╡
│ recovery_target_time      │ A timestamp                            │
├───────────────────────────┼────────────────────────────────────────┤
│ recovery_target_xid       │ A transaction id (from logs,           │
│                           │ pg_waldump)                            │
├───────────────────────────┼────────────────────────────────────────┤
│ recovery_target_lsn       │ A WAL position                         │
├───────────────────────────┼────────────────────────────────────────┤
│ recovery_target_name      │ A named point created earlier with pg_ │
│                           │ create_restore_point('before_migration │
│                           │ ')                                     │
├───────────────────────────┼────────────────────────────────────────┤
│ recovery_target =         │ As soon as the backup is consistent    │
│ 'immediate'               │                                        │
├───────────────────────────┼────────────────────────────────────────┤
│ recovery_target_inclusive │ Whether the target transaction itself  │
│                           │ is included (default on)               │
└───────────────────────────┴────────────────────────────────────────┘
```

### Bringing one table back into production

Restoring the whole cluster to T would throw away everything after the accident (`AFTER-1` and every other order).
Usually you restore **to a separate server** and copy back what was lost:

```bash
docker exec pitr pg_dump -U postgres -d shop -t app.invoices | docker exec -i b16 psql -U postgres -d shop
```

```text
production invoices: 1000, sum 5005000
AFTER-1 still present: true
```

For lost rows (a bad `DELETE`) rather than a lost table, copy the rows with `postgres_fdw` or `\copy` from the
recovered server, and reconcile with what changed since.

`pg_create_restore_point('before_risky_migration')` before risky operations gives you an exact, named target.

---

## 16.8 Incremental backups (PostgreSQL 17)

🔵 **Optional**

PostgreSQL 17 can back up only the blocks that changed since a previous backup. It needs `summarize_wal = on`.

```bash
pg_basebackup -D /backups/incr1 --incremental=/backups/base/backup_manifest -X stream -c fast
pg_combinebackup /backups/base /backups/incr1 -o /backups/full_combined
pg_verifybackup /backups/full_combined
```

```text
1.9G    /backups/base
905M    /backups/incr1
backup successfully verified
1.9G    /backups/full_combined
```

The incremental backup was still 905 MB, because pgbench's random updates touched blocks all over the 3-million-row
table: incremental backups save most on databases where changes are concentrated (recent rows, append-mostly
tables). `pg_combinebackup` reconstructs a full backup that can be restored normally; you need the full chain
(base + every incremental) to restore.

---

## 16.9 Backup tools and strategy

🟡 **Important**

```text
┌───────────────────┬────────────────────────────────────────────────┐
│ Tool              │ What it adds                                   │
╞═══════════════════╪════════════════════════════════════════════════╡
│ pgBackRest        │ Full/differential/incremental backups,         │
│                   │ parallel, compression, encryption,             │
│                   │ S3/GCS/Azure, retention, verify, PITR          │
├───────────────────┼────────────────────────────────────────────────┤
│ Barman            │ Backup server for many PostgreSQL servers, WAL │
│                   │ streaming, retention policies                  │
├───────────────────┼────────────────────────────────────────────────┤
│ WAL-G             │ Lightweight, cloud storage first, delta        │
│                   │ backups                                        │
├───────────────────┼────────────────────────────────────────────────┤
│ Managed services  │ Automated daily snapshots + WAL, PITR in the   │
│                   │ console (retention 7-35 days)                  │
├───────────────────┼────────────────────────────────────────────────┤
│ Volume snapshots  │ Fast; must be consistent (pg_backup_start/stop │
│ (EBS, LVM, ZFS)   │ or atomic snapshot of all volumes)             │
└───────────────────┴────────────────────────────────────────────────┘
```

A typical self-hosted strategy:

```text
┌─────────────────┬────────────────────┬──────────┬──────────────────┐
│ What            │ When               │ Kept     │ Why              │
╞═════════════════╪════════════════════╪══════════╪══════════════════╡
│ Full physical   │ Weekly             │ 4-5      │ Base for PITR    │
│ backup          │                    │ weeks    │                  │
│ (pgBackRest)    │                    │          │                  │
├─────────────────┼────────────────────┼──────────┼──────────────────┤
│ Differential /  │ Daily              │ Until    │ Faster restores, │
│ incremental     │                    │ the next │ less storage     │
│                 │                    │ full     │                  │
├─────────────────┼────────────────────┼──────────┼──────────────────┤
│ WAL archive     │ Continuous         │ As long  │ PITR, RPO about  │
│                 │ (archive_timeout   │ as the   │ 1 min            │
│                 │ 60 s)              │ oldest   │                  │
│                 │                    │ full     │                  │
├─────────────────┼────────────────────┼──────────┼──────────────────┤
│ pg_dump -Fc +   │ Nightly            │ 30 days  │ Single-table     │
│ globals         │                    │ +        │ restores,        │
│                 │                    │ monthly  │ version          │
│                 │                    │ copies   │ upgrades, long   │
│                 │                    │          │ retention        │
├─────────────────┼────────────────────┼──────────┼──────────────────┤
│ Automated       │ Weekly             │ Report   │ Proves the       │
│ restore test    │                    │          │ backups work and │
│                 │                    │          │ measures the     │
│                 │                    │          │ real RTO         │
└─────────────────┴────────────────────┴──────────┴──────────────────┘
```

The restore test is the part teams skip, and the one that matters. Automate it: restore the latest backup to a
temporary server, run checks (row counts, latest timestamps, `pg_amcheck` for corruption), record how long it took,
alert on failure, delete the server.

---

## 16.10 Security in layers

🟢 **Essential**

```mermaid
flowchart TD
    A[Network<br/>private subnet, firewall, listen_addresses] --> B[Transport<br/>TLS, certificate verification]
    B --> C[Authentication<br/>pg_hba.conf, SCRAM, certificates, IAM]
    C --> D[Authorization<br/>roles, GRANTs, RLS - chapter 15]
    D --> E[Data<br/>column privileges, encryption, masking]
    E --> F[Auditing and monitoring<br/>logs, pgaudit, alerts]
```

Each layer assumes the previous one can fail. An application bug (SQL injection, chapter 13.7) runs with the
application role's privileges: least privilege (chapter 15) limits the damage; RLS limits it to one tenant; logging
shows it happened.

---

## 16.11 Network access and authentication

🟢 **Essential**

### Listen only where needed

```ini
listen_addresses = '10.0.1.5'      # the private interface; the Docker image uses '*'
port = 5432
```

The database should never be reachable from the internet. Put it in a private subnet; allow port 5432 only from the
application, pooler and admin hosts (security groups / firewall).

### pg_hba.conf

The first matching line decides how a connection authenticates:

```text
# TYPE    DATABASE  USER        ADDRESS        METHOD
local     all       postgres                   peer             # OS user postgres via the socket
hostssl   shop      api_user    10.0.1.0/24    scram-sha-256    # app subnet, TLS, password
hostssl   shop      +shop_ro    10.0.9.0/24    scram-sha-256    # members of shop_ro, from the BI subnet
hostssl   all       all         10.0.0.0/16    cert             # client certificates for everyone else
hostnossl all       all         0.0.0.0/0      reject           # never without TLS
```

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Method                │ Use                                        │
╞═══════════════════════╪════════════════════════════════════════════╡
│ scram-sha-256         │ Passwords (the default since PG 14)        │
├───────────────────────┼────────────────────────────────────────────┤
│ cert                  │ Client TLS certificate; CN = user name     │
├───────────────────────┼────────────────────────────────────────────┤
│ peer                  │ Local socket: OS user must match the       │
│                       │ database user                              │
├───────────────────────┼────────────────────────────────────────────┤
│ ldap, radius, pam,    │ Central identity systems                   │
│ gss                   │                                            │
├───────────────────────┼────────────────────────────────────────────┤
│ md5                   │ Legacy; deprecated in PG 18                │
├───────────────────────┼────────────────────────────────────────────┤
│ trust                 │ No authentication at all: never outside a  │
│                       │ laptop                                     │
├───────────────────────┼────────────────────────────────────────────┤
│ reject                │ Explicit deny                              │
└───────────────────────┴────────────────────────────────────────────┘
```

Managed services add IAM / Entra ID token authentication: short-lived tokens instead of stored passwords.

### SCRAM vs MD5

```text
SHOW password_encryption;                                  -> scram-sha-256
SET password_encryption = 'md5'; CREATE ROLE legacy_app LOGIN PASSWORD 'legacy-pw';

 rolname    | stored
------------+-------------------
 api_user   | SCRAM-SHA-256$...
 legacy_app | md5b48a3eea4f2...
```

MD5 hashes are fast to brute-force and replayable; PostgreSQL 18 warns:

```text
WARNING:  setting an MD5-encrypted password
DETAIL:  MD5 password support is deprecated and will be removed in a future release of PostgreSQL.
```

Migration: with `password_encryption = scram-sha-256`, set each password again (`ALTER ROLE legacy_app PASSWORD
'...'`, stored as `SCRAM-SHA-256$` afterwards), then switch `md5` lines in `pg_hba.conf` to `scram-sha-256`.

⚠️ `ALTER ROLE ... PASSWORD 'plain text'` can appear in logs (`log_statement = 'all'` or `'ddl'`) and in shell
history. Use psql's `\password` command, which hashes on the client and sends only the hash.

### The Docker image's defaults

```text
local   all   all                 trust
host    all   all   127.0.0.1/32  trust
host    all   all   all           scram-sha-256
```

Inside the official container, **every local connection is trusted**. The security audit (section 16.15) flags these
lines. For production images, mount your own `pg_hba.conf`.

---

## 16.12 Encrypting connections with TLS

🟢 **Essential**

Without TLS, passwords (during some auth methods), queries and results cross the network in clear text.

### Server

```bash
# A CA and a server certificate valid for the name clients use (db.internal)
openssl req -new -x509 -days 3650 -nodes -subj "/CN=Lab Root CA" -keyout ca.key -out ca.crt
openssl req -new -nodes -subj "/CN=db.internal" -keyout server.key -out server.csr
printf "subjectAltName=DNS:db.internal,DNS:s16\n" > san.ext
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 825 -extfile san.ext -out server.crt
chmod 600 server.key                      # PostgreSQL refuses a key readable by others
```

```ini
ssl = on
ssl_cert_file = '/tls/server.crt'
ssl_key_file = '/tls/server.key'
ssl_min_protocol_version = 'TLSv1.3'
```

With `hostssl ... scram-sha-256` and `hostnossl ... reject` in `pg_hba.conf`:

```text
### sslmode=disable
FATAL:  pg_hba.conf rejects connection for host "172.19.0.6", user "postgres", database "postgres", no encryption
### sslmode=require
ok: ssl=true TLSv1.3 TLS_AES_256_GCM_SHA384
### verify-full, CA, right name
ok: ssl=true TLSv1.3 TLS_AES_256_GCM_SHA384
### verify-full, CA, name not in cert (IP)
server certificate for "db.internal" (and 2 other names) does not match host name "172.19.0.5"
### verify-full, no CA file
root certificate file "/root/.postgresql/root.crt" does not exist
Either provide the file, use the system's trusted roots with sslrootcert=system, or change sslmode to disable server certificate verification.
```

```text
┌──────────────┬──────────────┬───────────────┬──────────────────────┐
│ libpq        │ Encrypted    │ Server        │ Protects against     │
│ sslmode      │              │ identity      │                      │
│              │              │ verified      │                      │
╞══════════════╪══════════════╪═══════════════╪══════════════════════╡
│ disable      │ No           │ No            │ Nothing              │
├──────────────┼──────────────┼───────────────┼──────────────────────┤
│ prefer       │ If the       │ No            │ Passive sniffing     │
│ (default)    │ server       │               │ only                 │
│              │ offers it    │               │                      │
├──────────────┼──────────────┼───────────────┼──────────────────────┤
│ require      │ Yes          │ No            │ Passive sniffing;    │
│              │              │               │ not a                │
│              │              │               │ man-in-the-middle    │
├──────────────┼──────────────┼───────────────┼──────────────────────┤
│ verify-ca    │ Yes          │ Certificate   │ Most MITM            │
│              │              │ signed by     │                      │
│              │              │ your CA       │                      │
├──────────────┼──────────────┼───────────────┼──────────────────────┤
│ verify-full  │ Yes          │ CA + host     │ MITM: use this       │
│              │              │ name matches  │                      │
└──────────────┴──────────────┴───────────────┴──────────────────────┘
```

`pg_stat_ssl` shows which sessions use TLS (`SELECT ssl, version, cipher FROM pg_stat_ssl`).

### ⚠️ node-postgres is different

[tls-node.ts](examples/16-backup-security-monitoring/tls-node.ts) against the same server, with `pg` 8.23:

```text
no ssl                                       FAILED: pg_hba.conf rejects connection ... no encryption
ssl: true (verify against system CAs)        FAILED: unable to verify the first certificate
ssl: { rejectUnauthorized: false }           ok { ssl: true, version: 'TLSv1.3' }
ssl: { ca, servername: db.internal }         ok { ssl: true, version: 'TLSv1.3' }
ssl: { ca } but host is the IP               FAILED: Hostname/IP does not match certificate's altnames: IP: 172.19.0.5 ...
connectionString ...?sslmode=require         FAILED: unable to verify the first certificate
connectionString ...?sslmode=no-verify       ok { ssl: true, version: 'TLSv1.3' }
```

```text
Warning: SECURITY WARNING: The SSL modes 'prefer', 'require', and 'verify-ca' are treated as aliases for 'verify-full'.
In the next major version (pg-connection-string v3.0.0 and pg v9.0.0), these modes will adopt standard libpq semantics,
which have weaker security guarantees.
```

- In `pg` 8.x, `sslmode=require` in a connection string **verifies** the certificate (like `verify-full`), unlike
  libpq. It will change in `pg` 9. Write `sslmode=verify-full` explicitly to keep the strict behaviour.
- `ssl: { rejectUnauthorized: false }` and `sslmode=no-verify` encrypt but accept any certificate: the
  "fix" people copy from Stack Overflow when they see `unable to verify the first certificate`. Pass the provider's CA
  bundle instead (`ssl: { ca }`).
- Connecting by IP fails verification unless the IP is in the certificate; use the DNS name, or `servername`.

---

## 16.13 SECURITY DEFINER functions

🟡 **Important**

A `SECURITY DEFINER` function runs with the **owner's** privileges (chapter 11). It is how you expose one carefully
chosen operation to users who cannot access the tables directly. It is also a classic privilege-escalation hole.

```sql
-- owned by shop_owner: counts customers with a given email domain
CREATE FUNCTION app.customers_in_domain(domain text) RETURNS bigint
LANGUAGE sql SECURITY DEFINER AS $$
  SELECT count(*) FROM app.customers WHERE lower(split_part(email, '@', 2)) = lower(domain)
$$;
```

The user `mallory` may call it, but cannot read emails:

```text
SELECT app.customers_in_domain('example.com');   -> 2
SELECT email FROM app.customers;                 -> ERROR:  permission denied for table customers
```

The function calls `lower()` without a schema, so it is resolved through the **caller's** `search_path`. Mallory owns
a schema, creates a function also named `lower`, and puts that schema first:

```sql
CREATE FUNCTION mallory.lower(text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE 'GRANT SELECT ON app.customers TO mallory';             -- runs with shop_owner's rights!
  RETURN pg_catalog.lower($1);
END $$;
GRANT USAGE ON SCHEMA mallory TO PUBLIC;          -- so that the function owner can "see" it
SET search_path = mallory, pg_catalog;
SELECT app.customers_in_domain('example.com');
SELECT email FROM app.customers;
```

```text
 customers_in_domain
---------------------
                   2

      email
------------------
 asha@example.com
 ben@example.com
```

The function returned the right answer, and **as a side effect** ran Mallory's code as the table owner. (The first
attempt without `GRANT USAGE ON SCHEMA mallory` failed: lookup skips schemas the current role, here the owner, cannot
use. Mallory controls that grant, so it is no protection.)

The fix: pin `search_path` on every SECURITY DEFINER function, and grant EXECUTE only to the roles that need it:

```sql
ALTER FUNCTION app.customers_in_domain(text) SET search_path = pg_catalog, app, pg_temp;
REVOKE EXECUTE ON FUNCTION app.customers_in_domain(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.customers_in_domain(text) TO shop_rw, mallory;
```

The same attack afterwards: the function still returns `2`, and `SELECT email` still fails with `permission denied`.

```text
┌────────────────────────────────────┬───────────────────────────────┐
│ Rule for SECURITY DEFINER          │ Why                           │
╞════════════════════════════════════╪═══════════════════════════════╡
│ SET search_path = pg_catalog,      │ Callers cannot substitute     │
│ <schema>, pg_temp                  │ functions, operators or       │
│                                    │ tables                        │
├────────────────────────────────────┼───────────────────────────────┤
│ Schema-qualify objects in the body │ Defense in depth              │
├────────────────────────────────────┼───────────────────────────────┤
│ REVOKE EXECUTE ... FROM PUBLIC     │ Functions are executable by   │
│                                    │ everyone by default           │
├────────────────────────────────────┼───────────────────────────────┤
│ Owner with the minimum privileges  │ Limits the damage of any bug  │
│ needed, never a superuser          │                               │
├────────────────────────────────────┼───────────────────────────────┤
│ No dynamic SQL from arguments (or  │ SQL injection runs as the     │
│ format() with %I / %L)             │ owner                         │
└────────────────────────────────────┴───────────────────────────────┘
```

---

## 16.14 Protecting sensitive data

🟡 **Important**

```text
┌───────────────────────┬─────────────────────┬──────────────────────┐
│ Technique             │ Protects against    │ Limits               │
╞═══════════════════════╪═════════════════════╪══════════════════════╡
│ Column privileges     │ Roles reading       │ Owners and           │
│ (chapter 15.4)        │ columns they do not │ superusers still     │
│                       │ need                │ read everything      │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ Views exposing masked │ Analysts seeing     │ Base tables must not │
│ values                │ full emails / phone │ be granted           │
│                       │ numbers             │                      │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ RLS (chapter 15.8)    │ Tenants reading     │ Owners bypass it     │
│                       │ each other's rows   │ unless FORCE         │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ Application-side      │ Database admins,    │ No indexing /        │
│ encryption            │ backups, dumps      │ searching on the     │
│                       │ reading the value   │ value                │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ pgcrypto in SQL       │ Same, with SQL      │ Keys pass through    │
│                       │ functions           │ the database (see    │
│                       │                     │ below)               │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ Encryption at rest    │ Stolen disks or     │ Anyone with SQL      │
│ (disk / cloud KMS)    │ snapshots           │ access still reads   │
│                       │                     │ plain data           │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ Hashing (passwords)   │ Password leaks      │ Do it in the app     │
│                       │                     │ with argon2id /      │
│                       │                     │ bcrypt, never        │
│                       │                     │ reversible           │
└───────────────────────┴─────────────────────┴──────────────────────┘
```

### pgcrypto, and where the key ends up

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;
INSERT INTO app.payment_methods VALUES (1, 1, '4242', pgp_sym_encrypt('tok_live_51Hxyz', 'app-secret-key'));
SELECT id, card_last4, left(encode(card_token, 'hex'), 32) || '...' AS stored FROM app.payment_methods;
SELECT pgp_sym_decrypt(card_token, 'app-secret-key') AS token FROM app.payment_methods;
SELECT pgp_sym_decrypt(card_token, 'wrong-key') FROM app.payment_methods;
```

```text
 id | card_last4 |               stored
----+------------+-------------------------------------
  1 | 4242       | c30d04070302602eb8a16e25f89260d2...

      token
-----------------
 tok_live_51Hxyz

ERROR:  Wrong key or corrupt data
```

The ciphertext in the table, the dump and the backups is useless without the key. But the key travels **in the
query**. Even sent as a bind parameter, a slow query logged it:

```text
LOG:  duration: 301.665 ms  execute <unnamed>: SELECT pg_sleep(0.3), pgp_sym_encrypt('tok_live_51Hxyz', $1) IS NOT NULL AS encrypted
DETAIL:  Parameters: $1 = 'app-secret-key'
```

`log_parameter_max_length` defaults to `-1` (log bind parameters in full) for statements logged by
`log_min_duration_statement`. Setting it to `0` removed the `Parameters:` line. The same applies to any personal data
in parameters: emails, tokens, addresses. Prefer encrypting in the application (Node's `crypto`, or a KMS), so keys
and plaintext never reach the database at all, and set `log_parameter_max_length = 0` anyway.

---

## 16.15 Auditing and a security checklist

🟡 **Important**

### What to log for security

```ini
log_connections = on                 # who connected, from where (PG 18: a list of aspects)
log_disconnections = on              # session length
log_statement = 'ddl'                # every CREATE / ALTER / DROP, with user and time
log_line_prefix = '%m [%p] %q%u@%d app=%a '
```

```text
2026-11-29 18:33:36.381 UTC [3123] postgres@bench app=[unknown] LOG:  connection authorized: user=postgres database=bench application_name=shop-api
2026-11-29 18:33:37.572 UTC [3123] postgres@bench app=shop-api LOG:  statement: CREATE TABLE ddl_demo (id int)
2026-11-29 18:33:37.576 UTC [3123] postgres@bench app=shop-api LOG:  statement: DROP TABLE ddl_demo
```

For compliance (who **read** which table), use the **pgaudit** extension (session and object audit logging,
available on all major managed services), not `log_statement = 'all'`, which logs every value of every query.

### The audit query

[sql/16-security-audit.sql](sql/16-security-audit.sql) lists common problems. On the lab server (excerpt; duplicate
`trust` lines omitted):

```text
                finding                 |     object
----------------------------------------+-----------------
 md5 password                           | legacy_app
 pg_hba: trust for ::1                  | line 121
 pg_hba: trust for 127.0.0.1            | line 119
 pg_hba: trust for local                | line 117
 setting: listen_addresses = *          | postgresql.conf
 setting: log_parameter_max_length = -1 | postgresql.conf
 setting: ssl = off                     | postgresql.conf
 superuser or bypassrls login           | postgres
```

(The SECURITY DEFINER function from section 16.13 is not listed because it was fixed; with the fix
removed, the audit reports it as `SECURITY DEFINER without search_path`.)

### Checklist

```text
┌────────────────┬───────────────────────────────────────────────────┐
│ Area           │ Check                                             │
╞════════════════╪═══════════════════════════════════════════════════╡
│ Network        │ Private subnet; listen_addresses restricted; port │
│                │ open only to app/pooler/admin hosts               │
├────────────────┼───────────────────────────────────────────────────┤
│ Transport      │ ssl = on; hostssl + hostnossl reject; clients use │
│                │ verify-full with the CA                           │
├────────────────┼───────────────────────────────────────────────────┤
│ Authentication │ scram-sha-256 only; no trust; no shared logins;   │
│                │ rotate passwords or use IAM tokens                │
├────────────────┼───────────────────────────────────────────────────┤
│ Superuser      │ Not used by applications; remote superuser login  │
│                │ disabled or certificate-only                      │
├────────────────┼───────────────────────────────────────────────────┤
│ Authorization  │ Roles per service, least privilege, default       │
│                │ privileges, RLS where multi-tenant (chapter 15)   │
├────────────────┼───────────────────────────────────────────────────┤
│ Functions      │ SECURITY DEFINER with search_path; EXECUTE        │
│                │ revoked from PUBLIC                               │
├────────────────┼───────────────────────────────────────────────────┤
│ Data           │ Column privileges; app-side encryption for        │
│                │ secrets; log_parameter_max_length = 0             │
├────────────────┼───────────────────────────────────────────────────┤
│ Backups        │ Encrypted, off-site, immutable,                   │
│                │ access-restricted, restore-tested                 │
├────────────────┼───────────────────────────────────────────────────┤
│ Logging        │ Connections, DDL, failed logins; pgaudit for      │
│                │ compliance; logs shipped off the server           │
├────────────────┼───────────────────────────────────────────────────┤
│ Updates        │ Minor releases applied promptly (security fixes); │
│                │ supported major version                           │
└────────────────┴───────────────────────────────────────────────────┘
```

Minor releases (17.12 to 17.13) contain only bug and security fixes and need just a restart: apply them within
days, not months.

---

## 16.16 Monitoring: what to watch

🟢 **Essential**

PostgreSQL exposes its state in **statistics views**. [sql/16-health-check.sql](sql/16-health-check.sql) combines
the important ones. The lab created problems on purpose (a transaction holding a row lock while sleeping, an
`UPDATE` waiting for it, a 10-minute report query, a session left idle in a transaction) and ran the check:

```text
== 1. Connections by state (compare the total with max_connections)
        state        | sessions | max_connections
---------------------+----------+-----------------
 (background)        |        7 |             100
 active              |        4 |             100
 idle in transaction |        1 |             100

== 2. Queries running longer than 30 seconds
 pid | usename  |   running_for   | wait_event_type |  wait_event   |                            query
-----+----------+-----------------+-----------------+---------------+--------------------------------------------------------------
 971 | postgres | 00:00:37.938879 | Timeout         | PgSleep       | BEGIN; UPDATE pgbench_branches SET bbalance = bbalance + 1 W
 985 | postgres | 00:00:37.709861 | Lock            | transactionid | UPDATE pgbench_branches SET bbalance = 0 WHERE bid = 1
 992 | postgres | 00:00:37.61321  | Timeout         | PgSleep       | SELECT pg_sleep(600) /* nightly report */

== 3. Sessions idle in transaction (they hold locks and block VACUUM)
 pid  | usename  | transaction_age |    idle_for     |             last_query
------+----------+-----------------+-----------------+------------------------------------
 1007 | postgres | 00:00:37.438753 | 00:00:37.436658 | SELECT count(*) FROM app.products;

== 4. Who is blocking whom
 blocked_pid |              blocked_query               |   waiting_for   | blocker_pid | blocker_state |              blocker_query
-------------+------------------------------------------+-----------------+-------------+---------------+------------------------------------------
         985 | UPDATE pgbench_branches SET bbalance = 0 | 00:00:37.714838 |         971 | active        | BEGIN; UPDATE pgbench_branches SET bbala
```

Every induced problem showed up. The rest of the report found real issues the lab had not planned:

```text
== 5. Databases: size, cache hit ratio, rollbacks, deadlocks, temp files
 datname  |  size   | cache_hit_pct | xact_commit | xact_rollback | deadlocks | temp_files | temp_bytes
----------+---------+---------------+-------------+---------------+-----------+------------+------------
 bench    | 459 MB  |         62.96 |       19609 |             8 |         0 |          4 | 57 MB
 shop     | 7846 kB |         99.94 |         111 |             5 |         0 |          0 | 0 bytes

== 7. Largest tables in this database, with dead tuples and last (auto)vacuum
     relname      | total_size | n_live_tup | n_dead_tup | dead_pct |          last_vacuum          | seq_scan | idx_scan
------------------+------------+------------+------------+----------+-------------------------------+----------+----------
 pgbench_accounts | 451 MB     |    2999974 |      19012 |      0.6 | 2026-11-29 18:25:40.653594+00 |        6 |    38806
 pgbench_branches | 56 kB      |         30 |        109 |     78.4 | 2026-11-29 18:32:35.224405+00 |    11143 |        0

== 11. Checkpoints (requested >> timed means max_wal_size is too small)
 num_timed | num_requested | write_time | sync_time | buffers_written |          stats_reset
-----------+---------------+------------+-----------+-----------------+-------------------------------
         0 |             5 |      64041 |       953 |           29844 | 2026-11-29 18:25:30.700097+00

== 12. Top 5 statements by total time (needs pg_stat_statements)
 calls | total_ms | mean_ms | rows  |                            query
-------+----------+---------+-------+--------------------------------------------------------------
 11136 |   1694.3 |    0.15 | 11136 | UPDATE pgbench_accounts SET abalance = abalance + $1 WHERE a
 11137 |    626.3 |    0.06 | 11137 | UPDATE pgbench_branches SET bbalance = bbalance + $1 WHERE b
```

How to read it:

- **Cache hit 63%** in `bench`: the 456 MB table does not fit in the 128 MB default `shared_buffers`, and the lab
  had just bulk-loaded and dumped it. On a steady OLTP workload, expect 99%+.
- **Temporary files** (57 MB): the primary key builds of the bulk load and restores spilled to disk (rebuilding one
  by hand logged the same four files); repeated temp files from normal queries
  mean `work_mem` is too small for them (chapter 12.7).
- **pgbench_branches 78% dead**: 30 rows updated 11,000 times: a hot table (chapter 15.18). Autovacuum keeps up
  here; on big hot tables, tune it per table.
- **5 requested checkpoints, 0 timed**: WAL filled `max_wal_size` (1 GB) during the bulk load, forcing checkpoints:
  raise `max_wal_size` for write-heavy systems (chapter 15.17).

```text
┌────────────────────────────────┬───────────────────────────────────┐
│ View                           │ Tells you                         │
╞════════════════════════════════╪═══════════════════════════════════╡
│ pg_stat_activity               │ Every session: state, query, wait │
│                                │ event, transaction start          │
├────────────────────────────────┼───────────────────────────────────┤
│ pg_locks + pg_blocking_pids()  │ Who waits for whom                │
├────────────────────────────────┼───────────────────────────────────┤
│ pg_stat_database               │ Commits, rollbacks, cache hits,   │
│                                │ deadlocks, temp files, conflicts  │
│                                │ per database                      │
├────────────────────────────────┼───────────────────────────────────┤
│ pg_stat_user_tables / _indexes │ Scans, live/dead tuples,          │
│                                │ (auto)vacuum and analyze times,   │
│                                │ unused indexes                    │
├────────────────────────────────┼───────────────────────────────────┤
│ pg_statio_user_tables          │ Blocks read from disk vs cache    │
│                                │ per table                         │
├────────────────────────────────┼───────────────────────────────────┤
│ pg_stat_statements             │ Which queries use the time        │
│                                │ (chapter 12.9)                    │
├────────────────────────────────┼───────────────────────────────────┤
│ pg_stat_io (PG 16+)            │ I/O by backend type and context   │
├────────────────────────────────┼───────────────────────────────────┤
│ pg_stat_checkpointer (PG 17+)  │ Checkpoint frequency and cost     │
│ / pg_stat_bgwriter             │                                   │
├────────────────────────────────┼───────────────────────────────────┤
│ pg_stat_wal                    │ WAL volume                        │
├────────────────────────────────┼───────────────────────────────────┤
│ pg_stat_archiver               │ WAL archiving success and         │
│                                │ failures                          │
├────────────────────────────────┼───────────────────────────────────┤
│ pg_stat_replication,           │ Replica lag, retained WAL         │
│ pg_replication_slots           │ (chapter 15.12)                   │
├────────────────────────────────┼───────────────────────────────────┤
│ pg_stat_progress_*             │ Progress of VACUUM, CREATE INDEX, │
│                                │ ANALYZE, COPY, base backups       │
└────────────────────────────────┴───────────────────────────────────┘
```

Statistics are cumulative since `stats_reset`: monitoring systems store them periodically and graph the
**differences** (rates).

### Transaction ID wraparound

```text
== 6. Transaction ID age (wraparound protection; autovacuum forces at 200 million)
  datname  | xid_age | pct_of_wraparound
-----------+---------+-------------------
 postgres  |   19550 |              0.00
```

Transaction ids are 32-bit; tables must be frozen by VACUUM before their age reaches about 2 billion, or PostgreSQL
stops accepting writes to protect data. Autovacuum handles it, unless something blocks it (long transactions,
abandoned replication slots, prepared transactions). Alert at 50% of the limit, well before
PostgreSQL's own warnings start.

---

## 16.17 Finding and stopping blockers

🟡 **Important**

The most common production emergency: one session holds a lock, and everything that touches the same rows queues
behind it. The usual blocker is **idle in transaction**: an application that ran `BEGIN` and an `UPDATE`, then went
off to call an API or crashed without rolling back.

```text
blocked 3030 waits for {3016}
pg_cancel_backend(blocker): true
after cancel: blocker state=idle in transaction, blocked still waiting=true
pg_terminate_backend(blocker): true
after terminate: blocked still waiting=no (finished)
```

```text
┌──────────────────────────┬────────────────────┬────────────────────┐
│ Function                 │ Effect             │ Use when           │
╞══════════════════════════╪════════════════════╪════════════════════╡
│ pg_cancel_backend(pid)   │ Cancels the        │ A long query is    │
│                          │ running query; the │ the problem        │
│                          │ session stays      │                    │
├──────────────────────────┼────────────────────┼────────────────────┤
│ pg_terminate_backend(pid │ Closes the         │ The blocker is     │
│ )                        │ session; its       │ idle in            │
│                          │ transaction rolls  │ transaction, or    │
│                          │ back, locks are    │ cancel did not     │
│                          │ released           │ help               │
├──────────────────────────┼────────────────────┼────────────────────┤
│ pg_terminate_backend(pid │ Same, waits up to  │ Scripts that must  │
│ , 5000)                  │ 5 s for it to exit │ confirm the result │
└──────────────────────────┴────────────────────┴────────────────────┘
```

`pg_cancel_backend` returned `true` but changed nothing: an idle session has no query to cancel. Only terminating
the session released the lock. (A blocker that is a single multi-statement command, like `psql -c "BEGIN; UPDATE
...; SELECT pg_sleep(600)"`, is different: cancelling it aborts the whole command and its transaction.)

Prevention beats intervention: `idle_in_transaction_session_timeout` and `statement_timeout` on application roles
(chapter 15.7), `lock_timeout` for migrations, and an alert on "idle in transaction for more than a minute".

⚠️ Before terminating, look at the session (`usename`, `application_name`, `client_addr`, `query`). Terminating a
migration or a backup mid-way has its own consequences.

---

## 16.18 Logging

🟡 **Important**

```ini
log_line_prefix = '%m [%p] %q%u@%d app=%a '   # time, pid, user@database, application_name
log_min_duration_statement = '200ms'          # slow queries (choose a value that logs ~1% of traffic)
log_lock_waits = on                           # a lock wait longer than deadlock_timeout (1 s)
log_temp_files = 0                            # every temporary file, with its size
log_autovacuum_min_duration = 0               # every autovacuum run (or e.g. '1s' on busy servers)
log_checkpoints = on                          # default since PG 15
log_statement = 'ddl'                         # schema changes
log_parameter_max_length = 0                  # no bind values in the log (section 16.14)
```

All of them take effect with `SELECT pg_reload_conf()`. What the lab's log then contained:

```text
2026-11-29 18:33:37.239 UTC [3123] postgres@bench app=shop-api LOG:  duration: 854.758 ms  statement: SELECT count(*) FROM pgbench_accounts WHERE abalance > 0
2026-11-29 18:33:38.981 UTC [3166] postgres@bench app=psql LOG:  process 3166 still waiting for ShareLock on transaction 20285 after 1000.209 ms
2026-11-29 18:33:40.687 UTC [3166] postgres@bench app=psql LOG:  process 3166 acquired ShareLock on transaction 20285 after 2706.739 ms
2026-11-29 18:33:52.739 UTC [3175] LOG:  temporary file: path "base/pgsql_tmp/pgsql_tmp3175.0", size 99860480
2026-11-29 18:33:52.746 UTC [3176] LOG:  temporary file: path "base/pgsql_tmp/pgsql_tmp3176.0", size 97468416
2026-11-29 18:33:52.823 UTC [3174] postgres@bench app=psql LOG:  temporary file: path "base/pgsql_tmp/pgsql_tmp3174.0", size 100352000
2026-11-29 18:33:52.823 UTC [3174] postgres@bench app=psql LOG:  duration: 3560.801 ms  statement: SELECT count(*) FROM (SELECT * FROM pgbench_accounts ORDER BY filler, aid OFFSET 0) s
```

- `app=shop-api` comes from `application_name` (chapter 13.5): it tells you which service sent the query.
- The lock wait shows how long a statement waited and for which transaction.
- The sort with `work_mem = 1MB` wrote three ~100 MB temporary files (one per parallel worker, which have no user in
  the prefix).

`auto_explain` (chapter 12) adds the execution plan of slow queries to the same log.

Ship logs off the server (Docker logging driver, `logging_collector` + a log shipper, or the cloud provider's log
service), and parse them with pgBadger for daily reports (slowest queries, lock waits, errors, connections).
`log_destination = 'jsonlog'` (PG 15+) produces structured JSON lines for log pipelines.

---

## 16.19 Metrics, dashboards and alerts

🟡 **Important**

Views and logs answer "what is happening now"; metrics answer "what changed, and since when". The standard open
source stack is **postgres_exporter → Prometheus → Grafana**.

```mermaid
flowchart LR
    PG[(PostgreSQL)] -->|SQL as role monitoring<br/>pg_monitor| EX[postgres_exporter :9187]
    EX -->|scrape /metrics| PR[Prometheus]
    PR --> GF[Grafana dashboards]
    PR --> AM[Alertmanager<br/>Slack, PagerDuty]
    LOG[Server logs] --> LS[Loki / ELK / cloud logs]
```

```sql
CREATE ROLE monitoring LOGIN PASSWORD 'mon-pw' IN ROLE pg_monitor CONNECTION LIMIT 3;
```

```bash
docker run -d --name pgexp --network pgnet \
  -e DATA_SOURCE_URI='b16:5432/postgres?sslmode=disable' -e DATA_SOURCE_USER=monitoring -e DATA_SOURCE_PASS=mon-pw \
  quay.io/prometheuscommunity/postgres-exporter
```

```text
postgres_exporter, version 0.21.1
pg_up 1
pg_settings_max_connections 100
pg_database_size_bytes{datname="bench"} 4.81294003e+08
pg_stat_database_xact_commit{datid="16384",datname="bench"} 19658
pg_stat_database_deadlocks{datid="16384",datname="bench"} 0
pg_stat_archiver_failed_count 2
```

(771 metric lines in total.) The monitoring role uses `pg_monitor`, not a superuser, and has its own connection
limit. In production use TLS (`sslmode=verify-full`) for this connection too.

Managed services provide equivalents (CloudWatch / Performance Insights, Cloud SQL Insights, Azure Monitor), and
commercial tools (Datadog, pganalyze) add query-level analysis.

### Alerts worth having

```text
┌───────────────────┬────────────────────────┬───────────────────────┐
│ Alert             │ Condition (starting    │ Why                   │
│                   │ point)                 │                       │
╞═══════════════════╪════════════════════════╪═══════════════════════╡
│ Database down     │ pg_up == 0 for 1 min   │ Obvious               │
├───────────────────┼────────────────────────┼───────────────────────┤
│ Connections       │ > 80% of               │ Next step: "too many  │
│                   │ max_connections        │ clients" errors       │
├───────────────────┼────────────────────────┼───────────────────────┤
│ Long transaction  │ xact age > 5 min (not  │ Blocks vacuum; often  │
│                   │ idle)                  │ a bug                 │
├───────────────────┼────────────────────────┼───────────────────────┤
│ Idle in           │ > 1 min                │ Holds locks           │
│ transaction       │                        │                       │
├───────────────────┼────────────────────────┼───────────────────────┤
│ Blocked sessions  │ Any waiting on a lock  │ Users are waiting     │
│                   │ > 30 s                 │                       │
├───────────────────┼────────────────────────┼───────────────────────┤
│ Replication lag   │ > 30 s or > 1 GB       │ Stale reads; failover │
│                   │                        │ data loss             │
├───────────────────┼────────────────────────┼───────────────────────┤
│ Inactive          │ active = false for 10  │ WAL fills the disk    │
│ replication slot  │ min                    │                       │
├───────────────────┼────────────────────────┼───────────────────────┤
│ Archiving failing │ failed newer than last │ PITR broken; pg_wal   │
│                   │ success                │ grows                 │
├───────────────────┼────────────────────────┼───────────────────────┤
│ Last successful   │ Older than 26 hours    │ Backups silently      │
│ backup            │                        │ stopped               │
├───────────────────┼────────────────────────┼───────────────────────┤
│ Disk usage        │ > 80% data or WAL      │ PostgreSQL stops when │
│                   │ volume                 │ the disk is full      │
├───────────────────┼────────────────────────┼───────────────────────┤
│ XID age           │ > 1 billion            │ Wraparound protection │
│                   │                        │ ahead                 │
├───────────────────┼────────────────────────┼───────────────────────┤
│ Deadlocks /       │ Rate above baseline    │ Application bug or    │
│ rollbacks         │                        │ contention            │
├───────────────────┼────────────────────────┼───────────────────────┤
│ Slow query rate   │ p95 latency or         │ Regression after a    │
│                   │ mean_exec_time jump    │ deploy                │
└───────────────────┴────────────────────────┴───────────────────────┘
```

Alert on symptoms users feel (errors, latency, availability) and on the few causes that become outages if ignored
(disk, WAL, slots, wraparound, backups). Everything else belongs on a dashboard.

---

## Common mistakes

```text
┌──────────────────────┬────────────────────┬────────────────────────┐
│ Mistake              │ Consequence        │ Fix                    │
╞══════════════════════╪════════════════════╪════════════════════════╡
│ Treating replicas as │ DROP TABLE         │ Backups with retention │
│ backups              │ replicates         │ + PITR                 │
│                      │ everywhere         │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Never testing        │ Discovering broken │ Automated, regular     │
│ restores             │ backups during an  │ restore tests          │
│                      │ incident           │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ pg_dump without      │ Restore fails:     │ pg_dumpall             │
│ globals              │ roles do not exist │ --globals-only too     │
├──────────────────────┼────────────────────┼────────────────────────┤
│ pg_restore without   │ Database-level     │ pg_dump --create,      │
│ --create             │ REVOKE lost:       │ pg_restore --create    │
│                      │ PUBLIC can connect │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Backups on the same  │ Lost together with │ Off-site, separate     │
│ server / account     │ the server, or     │ account, immutable     │
│                      │ deleted by an      │                        │
│                      │ attacker           │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ archive_command      │ Missing WAL: PITR  │ Check the copy; use a  │
│ returning 0 on       │ stops at the gap   │ tested tool            │
│ failure              │                    │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ No alert on          │ pg_wal fills the   │ Monitor                │
│ archiving failures   │ disk               │ pg_stat_archiver       │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Restoring the whole  │ Losing everything  │ PITR to a separate     │
│ cluster to undo one  │ after it           │ server, copy back      │
│ mistake              │                    │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ trust in pg_hba.conf │ Anyone who can     │ scram-sha-256 or cert; │
│                      │ connect is any     │ reject everything else │
│                      │ user               │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ md5 passwords        │ Weak hashes;       │ scram-sha-256 and      │
│                      │ deprecated in PG   │ reset passwords        │
│                      │ 18                 │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ sslmode=require      │ Man-in-the-middle  │ verify-full with the   │
│ (libpq) /            │ not detected       │ CA                     │
│ rejectUnauthorized:  │                    │                        │
│ false (node)         │                    │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Assuming pg 8        │ Behaviour changes  │ Write verify-full      │
│ sslmode=require      │ in pg 9            │ explicitly             │
│ equals libpq's       │                    │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ SECURITY DEFINER     │ Callers run code   │ SET search_path;       │
│ without search_path  │ as the owner       │ REVOKE EXECUTE FROM    │
│                      │                    │ PUBLIC                 │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Encryption keys or   │ Keys in the server │ Encrypt in the app; lo │
│ secrets as query     │ log                │ g_parameter_max_length │
│ parameters with      │                    │ = 0                    │
│ default logging      │                    │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ log_statement =      │ Huge logs full of  │ ddl + slow queries;    │
│ 'all' in production  │ personal data      │ pgaudit for audits     │
├──────────────────────┼────────────────────┼────────────────────────┤
│ pg_cancel_backend on │ Nothing happens    │ pg_terminate_backend   │
│ an                   │                    │                        │
│ idle-in-transaction  │                    │                        │
│ blocker              │                    │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Graphing cumulative  │ Lines that only go │ Rates (differences per │
│ counters as-is       │ up                 │ interval)              │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Monitoring as        │ Credentials that   │ pg_monitor role        │
│ superuser            │ can do anything    │                        │
└──────────────────────┴────────────────────┴────────────────────────┘
```

---

## Best practices

1. **Define RPO and RTO first**, then choose backups that meet them; write them down.
2. **Physical backups + WAL archiving** for anything important; logical dumps in addition, for selective restores.
3. **Use a backup tool** (pgBackRest, Barman, WAL-G) or the managed service's backups rather than scripts.
4. **3-2-1, encrypted, immutable, in a separate account**, with retention that covers "we noticed a week later".
5. **Test restores automatically** and measure the real RTO; practice PITR before you need it.
6. **Dump globals and use `--create`** so that roles and database privileges survive a restore.
7. **Private network, TLS with verify-full, SCRAM or certificates**, no `trust`, no shared or superuser app logins.
8. **Harden functions**: SECURITY DEFINER with a fixed `search_path`; EXECUTE only for the roles that need it.
9. **Keep secrets out of the database and the logs**: app-side encryption, `log_parameter_max_length = 0`.
10. **Log what you need**: slow queries, lock waits, temp files, autovacuum, DDL, connections; ship logs off-server.
11. **Monitor with a least-privilege role** and alert on the outage-causing signals (disk, WAL, slots, backups,
    wraparound, blocking, connections).
12. **Keep timeouts on roles** so blockers end themselves; terminate idle-in-transaction blockers when they do not.
13. **Apply minor releases promptly**; plan major upgrades before end of support.

---

## Key takeaways

- Replication protects against server failure; only backups protect against mistakes and attacks.
- `pg_dump` is consistent and online; custom/directory formats allow selective and parallel restores.
- `pg_dump` misses roles (`pg_dumpall --globals-only`) and database-level privileges (`--create`): without them a
  restore failed, and then silently let PUBLIC connect.
- `pg_basebackup` + WAL archiving enables point-in-time recovery: the dropped table came back with its 1,000 rows,
  recovery "stopping before commit of transaction 851".
- Restore to a separate server and copy back what was lost; restoring production to the past discards later work.
- Archiving failures retry forever while WAL accumulates: monitor `pg_stat_archiver`.
- PostgreSQL 17 incremental backups (`summarize_wal`, `pg_combinebackup`) save most when changes are concentrated.
- Use `scram-sha-256` (MD5 is deprecated in 18), `hostssl` + `hostnossl reject`, and `verify-full` clients.
- In node-postgres 8, `sslmode=require` verifies the certificate (unlike libpq) and will change in v9;
  `rejectUnauthorized: false` disables verification.
- A SECURITY DEFINER function without `search_path` let a user gain access to a table; pinning
  `search_path` stopped it.
- Bind parameters (including an encryption key) appear in slow-query logs unless `log_parameter_max_length = 0`.
- The health check found every induced problem (long queries, idle transactions, a blocking chain) plus real ones
  (low cache hit, temp files, a hot table, forced checkpoints).
- `pg_cancel_backend` cannot free an idle-in-transaction blocker; `pg_terminate_backend` can.
- Metrics via postgres_exporter with a `pg_monitor` role; alert on causes of outages, graph the rest.

---

## Practical exercise

1. **Backup plan.** A SaaS database is 200 GB, grows 5 GB a month, and the business accepts losing at most 5 minutes
   of data and 1 hour of downtime. Design the backup strategy (tools, schedule, retention, storage, testing), and say
   how each part meets the RPO and RTO.
2. **Undo a mistake.** At 14:02 a developer ran `DELETE FROM app.products WHERE price < 10` on production without a
   `WHERE` on the category. Orders are still being placed. Write the recovery steps, from finding the exact time to
   getting the rows back without losing the orders placed since.
3. **Fix the audit.** For each finding of the lab's security audit (section 16.15), write the statement or
   configuration change that fixes it.
4. **Triage.** Users report that "checkout hangs". Write the queries you run, in order, and what you do with each
   result.
5. **Alert rules.** Turn three alerts from section 16.19 into concrete checks: the SQL (or exporter metric) and the
   threshold.

<details>
<summary><strong>Show solutions</strong></summary>

**1.** RPO 5 minutes rules out nightly dumps alone; RTO 1 hour for 200 GB needs physical restores.

- **pgBackRest** (or the managed service's PITR) with a repository in object storage in another region/account,
  encrypted (`repo1-cipher-type`), with object lock / versioning.
- **Full backup weekly, differential daily**; WAL archived continuously with `archive_timeout = 60` (RPO about 1
  minute, well inside 5).
- **Retention:** 4 weekly fulls (about a month of PITR), plus monthly `pg_dump -Fc --create` + globals kept for a
  year (selective restores, audits).
- **RTO:** restoring 200 GB from object storage at about 500 MB/s parallel is about 7 minutes, plus WAL replay of up
  to a day (differentials keep it short), plus checks: well inside an hour. Verify that number with the weekly
  automated restore test, which also runs `pg_amcheck` and compares row counts.
- **A streaming replica** for server failure (minutes of RTO); backups for everything else.
- **Alerts:** last backup older than 26 h, archiving failures, restore test failures.

**2.**

1. Find the moment: the server log with `log_statement = 'ddl'` does not show a `DELETE`; use
   `log_min_duration_statement` lines, application logs, or `pg_waldump` on the archived WAL to find the transaction.
   Note a time just before it (or its xid).
2. Restore the latest base backup **to a separate server** with `recovery_target_time` (or `recovery_target_xid` with
   `recovery_target_inclusive = false`) and `recovery_target_action = 'promote'` (section 16.7). Production keeps
   running.
3. On the recovered server, extract the deleted rows: `\copy (SELECT * FROM app.products WHERE price < 10) TO
   'deleted.csv' CSV`.
4. In production, load them into a staging table and insert the ones that are still missing:
   `INSERT INTO app.products OVERRIDING SYSTEM VALUE SELECT * FROM staging_products s WHERE NOT EXISTS (SELECT 1 FROM
   app.products p WHERE p.id = s.id)` (`OVERRIDING SYSTEM VALUE` because `id` is an identity column).
5. Check foreign keys and anything that referenced the products (`ON DELETE CASCADE` may have deleted order items
   too: restore them the same way). Decommission the recovery server.

**3.**

```sql
-- md5 password: re-set with SCRAM (verified: stored as SCRAM-SHA-256$ afterwards)
ALTER ROLE legacy_app PASSWORD 'new-legacy-pw';          -- or \password legacy_app in psql
-- ssl = off
ALTER SYSTEM SET ssl = on;                               -- plus ssl_cert_file / ssl_key_file; reload
-- log_parameter_max_length = -1
ALTER SYSTEM SET log_parameter_max_length = 0;
SELECT pg_reload_conf();
-- listen_addresses = '*' (needs a restart)
ALTER SYSTEM SET listen_addresses = '10.0.1.5';
```

- `trust` lines: replace `pg_hba.conf` with explicit `peer` for the local socket, `hostssl ... scram-sha-256` for
  the networks you need, and `hostnossl all all 0.0.0.0/0 reject`; then `SELECT pg_reload_conf();` and check
  `SELECT * FROM pg_hba_file_rules WHERE error IS NOT NULL;`.
- `postgres` superuser login: keep it for local `peer` access only; give admins personal roles; applications never
  use it.

**4.**

1. Blocking chain (section 16.16, query 4): if a blocker exists, look at its `state`, `application_name` and
   `query`. Idle in transaction: `pg_terminate_backend(pid)`, then find the code path that leaves transactions open.
2. Long-running queries (query 2): a slow checkout query? Check `wait_event_type`: `Lock` means blocking (step 1);
   `IO` means disk; `NULL` means CPU. Use `EXPLAIN (ANALYZE, BUFFERS)` (chapter 12) on it.
3. Connections (query 1) and PgBouncer `SHOW POOLS` (`cl_waiting`): requests may queue for connections, not for the
   database.
4. `pg_stat_statements` (query 12), comparing with the previous hour: a query whose mean time jumped after a deploy.
5. Replication/disk/WAL (queries 9-10): a full disk or a stuck synchronous standby (chapter 15.14) also makes commits
   hang (`wait_event = SyncRep`).

**5.**

```sql
-- Idle in transaction for more than 1 minute: alert if > 0
SELECT count(*) FROM pg_stat_activity
WHERE state LIKE 'idle in transaction%' AND now() - state_change > interval '1 minute';

-- Archiving broken: alert if true
SELECT coalesce(last_failed_time > last_archived_time, false) OR now() - last_archived_time > interval '10 minutes'
FROM pg_stat_archiver;

-- Connections above 80% of max_connections: alert if true
SELECT count(*) > 0.8 * current_setting('max_connections')::int FROM pg_stat_activity;
```

With postgres_exporter, the same as PromQL: `pg_up == 0`, and for connections
`sum(pg_stat_activity_count) / pg_settings_max_connections > 0.8`.

</details>

---

## Related files

- Previous: [15-Production-Database-Engineering.md](15-Production-Database-Engineering.md)
- Next: [17-Real-World-Database-Project.md](17-Real-World-Database-Project.md)
- Lab: [examples/16-backup-security-monitoring/](examples/16-backup-security-monitoring/), [sql/16-health-check.sql](sql/16-health-check.sql), [sql/16-security-audit.sql](sql/16-security-audit.sql)
- WAL and architecture: [01-PostgreSQL-Fundamentals.md § 1.5](01-PostgreSQL-Fundamentals.md#15-postgresql-architecture)
- Locks and timeouts: [09-Transactions.md § 9.19](09-Transactions.md#919-timeouts-and-long-running-transactions)
- SECURITY DEFINER and functions: [11-Functions-and-Triggers.md](11-Functions-and-Triggers.md)
- pg_stat_statements, VACUUM, work_mem: [12-Query-Optimization.md](12-Query-Optimization.md)
- SQL injection and application_name: [13-PostgreSQL-with-Node.js.md](13-PostgreSQL-with-Node.js.md)
- Roles, RLS, replication, configuration: [15-Production-Database-Engineering.md](15-Production-Database-Engineering.md)

**Sources**

- Backup and restore (SQL dump, continuous archiving, PITR) — <https://www.postgresql.org/docs/17/backup.html>
- pg_dump, pg_restore, pg_dumpall — <https://www.postgresql.org/docs/17/app-pgdump.html>, <https://www.postgresql.org/docs/17/app-pgrestore.html>, <https://www.postgresql.org/docs/17/app-pg-dumpall.html>
- pg_basebackup, pg_verifybackup, pg_combinebackup — <https://www.postgresql.org/docs/17/app-pgbasebackup.html>, <https://www.postgresql.org/docs/17/app-pgcombinebackup.html>
- Recovery configuration (recovery targets) — <https://www.postgresql.org/docs/17/runtime-config-wal.html#RUNTIME-CONFIG-WAL-RECOVERY-TARGET>
- Client authentication (pg_hba.conf, SCRAM) — <https://www.postgresql.org/docs/17/client-authentication.html>
- SSL support (server, libpq sslmode) — <https://www.postgresql.org/docs/17/ssl-tcp.html>, <https://www.postgresql.org/docs/17/libpq-ssl.html>
- node-postgres SSL — <https://node-postgres.com/features/ssl>
- Writing SECURITY DEFINER functions safely — <https://www.postgresql.org/docs/17/sql-createfunction.html#SQL-CREATEFUNCTION-SECURITY>
- pgcrypto — <https://www.postgresql.org/docs/17/pgcrypto.html>
- Error reporting and logging — <https://www.postgresql.org/docs/17/runtime-config-logging.html>
- The cumulative statistics system — <https://www.postgresql.org/docs/17/monitoring-stats.html>
- Preventing transaction ID wraparound — <https://www.postgresql.org/docs/17/routine-vacuuming.html#VACUUM-FOR-WRAPAROUND>
- pgBackRest — <https://pgbackrest.org/>
- pgaudit — <https://www.pgaudit.org/>
- postgres_exporter — <https://github.com/prometheus-community/postgres_exporter>
- pgBadger — <https://github.com/darold/pgbadger>
