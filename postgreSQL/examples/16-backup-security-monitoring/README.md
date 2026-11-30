# Chapter 16 lab: backups, PITR, TLS, monitoring

Commands used in [Chapter 16](../../16-Backup-Security-and-Monitoring.md), run with `postgres:17`, `postgres:18`,
`quay.io/prometheuscommunity/postgres-exporter` (0.21.1) on one Docker network. Passwords are throwaway lab values.

```text
tls-node.ts                     node-postgres TLS options against a hostssl-only server
../../sql/16-health-check.sql   monitoring queries (connections, blocking, vacuum, WAL, replication...)
../../sql/16-security-audit.sql security findings (md5, trust lines, SECURITY DEFINER, PUBLIC grants...)
```

## 1. A primary with WAL archiving

```bash
docker network create pgnet
docker run -d --name b16 --network pgnet -v b16-data:/var/lib/postgresql/data -v b16-archive:/archive \
  -e POSTGRES_PASSWORD=pw postgres:17 \
  -c archive_mode=on -c "archive_command=test ! -f /archive/%f && cp %p /archive/%f" \
  -c summarize_wal=on -c shared_preload_libraries=pg_stat_statements
docker exec b16 chown postgres /archive            # otherwise: cp: Permission denied (archiver retries)
docker exec b16 psql -U postgres -c 'CREATE DATABASE bench'
docker exec b16 pgbench -U postgres -i -s 30 bench
docker exec -i b16 psql -U postgres < ../../sql/15-roles.sql
```

## 2. Logical backups

```bash
docker exec b16 sh -c 'mkdir -p /backups && cd /backups &&
  pg_dump -U postgres -d bench -Fc -f bench.dump &&
  pg_dump -U postgres -d bench -Fd -j 4 -f bench.dir &&
  pg_dump -U postgres -d shop -Fc --create -f shop_create.dump'
docker exec b16 pg_dumpall -U postgres --globals-only > globals.sql
```

## 3. Base backup, accident, point-in-time recovery

```bash
docker exec b16 pg_basebackup -U postgres -D /backups/base -X stream -c fast
docker exec b16 pg_verifybackup /backups/base
# ... note the time T, then the accident (DROP TABLE) ...

docker exec b16 tar -C /backups/base -cf - . | docker run --rm -i -v pitr-data:/var/lib/postgresql/data postgres:17 sh -c "
  cd /var/lib/postgresql/data && tar -xf - && touch recovery.signal &&
  echo \"restore_command = 'cp /archive/%f %p'\" >> postgresql.auto.conf &&
  echo \"recovery_target_time = '<T>'\" >> postgresql.auto.conf &&
  echo \"recovery_target_action = 'promote'\" >> postgresql.auto.conf &&
  chown -R postgres:postgres . && chmod 700 ."
docker run -d --name pitr --network pgnet -v pitr-data:/var/lib/postgresql/data -v b16-archive:/archive:ro \
  postgres:17 -c archive_mode=off
```

## 4. Incremental backup (PostgreSQL 17+, needs summarize_wal = on)

```bash
docker exec b16 pg_basebackup -U postgres -D /backups/incr1 --incremental=/backups/base/backup_manifest -X stream -c fast
docker exec b16 pg_combinebackup /backups/base /backups/incr1 -o /backups/full_combined
```

## 5. TLS

```bash
mkdir tls && docker run --rm -v "$PWD/tls:/t" -w /t postgres:17 sh -c '
  openssl req -new -x509 -days 3650 -nodes -subj "/CN=Lab Root CA" -keyout ca.key -out ca.crt &&
  openssl req -new -nodes -subj "/CN=db.internal" -keyout server.key -out server.csr &&
  printf "subjectAltName=DNS:db.internal,DNS:s16\n" > san.ext &&
  openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 825 -extfile san.ext -out server.crt &&
  chmod 600 server.key && chown 999:999 server.key server.crt'
docker run -d --name s16 --network pgnet -e POSTGRES_PASSWORD=pw -v "$PWD/tls:/tls:ro" postgres:17 \
  -c ssl=on -c ssl_cert_file=/tls/server.crt -c ssl_key_file=/tls/server.key -c ssl_min_protocol_version=TLSv1.3
# once it is up: TLS-only rules (reload in the same command; afterwards use docker exec -u postgres)
docker exec -u postgres s16 sh -c 'printf "local all all peer\nhostssl all all 0.0.0.0/0 scram-sha-256\nhostnossl all all 0.0.0.0/0 reject\n" > $PGDATA/pg_hba.conf && psql -c "SELECT pg_reload_conf()"'
```

## 6. Prometheus exporter

```bash
docker exec b16 psql -U postgres -c "CREATE ROLE monitoring LOGIN PASSWORD 'mon-pw' IN ROLE pg_monitor CONNECTION LIMIT 3"
docker run -d --name pgexp --network pgnet \
  -e DATA_SOURCE_URI='b16:5432/postgres?sslmode=disable' -e DATA_SOURCE_USER=monitoring -e DATA_SOURCE_PASS=mon-pw \
  quay.io/prometheuscommunity/postgres-exporter
docker run --rm --network pgnet curlimages/curl -s http://pgexp:9187/metrics | grep ^pg_up
```

## Clean up

```bash
docker rm -f -v b16 r16 pitr s16 pgexp && docker volume rm b16-data b16-archive pitr-data && docker network rm pgnet
```
