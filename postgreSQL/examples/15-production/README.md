# Chapter 15 lab: roles, PgBouncer, replication, failover

Files used by [Chapter 15](../../15-Production-Database-Engineering.md). Every command below was run with
`postgres:17`, `postgres:18` and `edoburu/pgbouncer` (PgBouncer 1.26.1) on one Docker network.
Passwords are throwaway lab values.

```text
pgbouncer/pgbouncer.ini         transaction pooling, pool of 10, prepared statement support
pgbouncer/userlist.txt.example  auth file format (copy to userlist.txt)
rls-pool.ts                     tenant setting leaking through a pool; the transaction-scoped fix
read-replica.ts                 stale reads from a replica; read-your-writes with WAL positions
copy-sequences.sql              setval() statements for a logical-replication cutover
../../sql/15-roles.sql          roles, privileges, default privileges, row-level security
```

## 1. Primary and roles

```bash
docker network create pgnet
docker run -d --name pgp --network pgnet -e POSTGRES_PASSWORD=pw postgres:17
docker exec -i pgp psql -U postgres < ../../sql/15-roles.sql
```

## 2. PgBouncer

```bash
cp pgbouncer/userlist.txt.example pgbouncer/userlist.txt
docker run -d --name pgb --network pgnet -v "$PWD/pgbouncer:/etc/pgbouncer:ro" \
  --entrypoint pgbouncer edoburu/pgbouncer /etc/pgbouncer/pgbouncer.ini
docker exec pgp psql -U postgres -c 'CREATE DATABASE bench'
docker exec pgp pgbench -U postgres -i -s 10 bench
docker exec pgp sh -c 'PGPASSWORD=pw pgbench -h pgb -p 6432 -U postgres -S -c 200 -j 4 -T 10 bench'
```

## 3. Streaming replica

```bash
docker exec pgp psql -U postgres -c "CREATE ROLE replicator WITH REPLICATION LOGIN PASSWORD 'repl-pw'" \
  -c "SELECT pg_create_physical_replication_slot('replica1')"
docker exec pgp sh -c "echo 'host replication replicator samenet scram-sha-256' >> /var/lib/postgresql/data/pg_hba.conf"
docker exec pgp psql -U postgres -c 'SELECT pg_reload_conf()'

docker run --rm --network pgnet -v pgr-data:/var/lib/postgresql/data -e PGPASSWORD=repl-pw postgres:17 sh -c \
  'pg_basebackup -h pgp -U replicator -D /var/lib/postgresql/data -R -X stream -S replica1 &&
   chown -R postgres:postgres /var/lib/postgresql/data && chmod 700 /var/lib/postgresql/data'
docker run -d --name pgr --network pgnet -v pgr-data:/var/lib/postgresql/data postgres:17
```

## 4. Failover

```bash
docker stop pgp
docker exec pgr psql -U postgres -c 'SELECT pg_promote()'
```

## 5. Logical replication to PostgreSQL 18

```bash
docker exec pgr psql -U postgres -c "ALTER SYSTEM SET wal_level = logical" && docker restart pgr
docker run -d --name n18 --network pgnet -e POSTGRES_PASSWORD=pw postgres:18
docker exec n18 psql -U postgres -c 'CREATE DATABASE shop'
docker exec pgr pg_dump -U postgres -d shop --schema-only --no-owner --no-privileges | docker exec -i n18 psql -U postgres -d shop
docker exec pgr psql -U postgres -d shop -c "CREATE PUBLICATION shop_upgrade FOR TABLES IN SCHEMA app"
docker exec n18 psql -U postgres -d shop -c "CREATE SUBSCRIPTION shop_upgrade CONNECTION 'host=pgr dbname=shop user=postgres password=pw' PUBLICATION shop_upgrade"
```

## Node.js scripts

Run with the chapter 13 project's dependencies (`pg`, `tsx`), from a machine that can reach the containers:

```bash
DATABASE_URL=postgresql://api_user:api-pw@<pgp-ip>:5432/shop npx tsx rls-pool.ts
PRIMARY_URL=postgresql://postgres:pw@<primary-ip>:5432/shop REPLICA_URL=postgresql://postgres:pw@<replica-ip>:5432/shop npx tsx read-replica.ts
```

## Clean up

```bash
docker rm -f pgp pgr pgb n18 && docker volume rm pgr-data && docker network rm pgnet
```
