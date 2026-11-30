-- Chapter 16 (Backup, Security and Monitoring): a health check you can run any time.
--   psql -X -d <database> -f sql/16-health-check.sql
-- Run as a superuser or a role with pg_monitor. Read-only: changes nothing.

\echo '== 1. Connections by state (compare the total with max_connections)'
SELECT coalesce(state, '(background)') AS state, count(*) AS sessions,
       current_setting('max_connections')::int AS max_connections
FROM pg_stat_activity
GROUP BY state
ORDER BY sessions DESC;

\echo '== 2. Queries running longer than 30 seconds'
SELECT pid, usename, now() - query_start AS running_for, wait_event_type, wait_event,
       left(query, 60) AS query
FROM pg_stat_activity
WHERE state = 'active' AND now() - query_start > interval '30 seconds' AND pid <> pg_backend_pid()
ORDER BY running_for DESC;

\echo '== 3. Sessions idle in transaction (they hold locks and block VACUUM)'
SELECT pid, usename, now() - xact_start AS transaction_age, now() - state_change AS idle_for,
       left(query, 60) AS last_query
FROM pg_stat_activity
WHERE state LIKE 'idle in transaction%'
ORDER BY transaction_age DESC;

\echo '== 4. Who is blocking whom'
SELECT blocked.pid AS blocked_pid, left(blocked.query, 40) AS blocked_query,
       now() - blocked.query_start AS waiting_for,
       blocker.pid AS blocker_pid, blocker.state AS blocker_state, left(blocker.query, 40) AS blocker_query
FROM pg_stat_activity blocked
JOIN LATERAL unnest(pg_blocking_pids(blocked.pid)) AS b(pid) ON true
JOIN pg_stat_activity blocker ON blocker.pid = b.pid
ORDER BY waiting_for DESC;

\echo '== 5. Databases: size, cache hit ratio, rollbacks, deadlocks, temp files'
SELECT datname, pg_size_pretty(pg_database_size(datname)) AS size,
       round(100.0 * blks_hit / nullif(blks_hit + blks_read, 0), 2) AS cache_hit_pct,
       xact_commit, xact_rollback, deadlocks, temp_files, pg_size_pretty(temp_bytes) AS temp_bytes
FROM pg_stat_database
WHERE datname IS NOT NULL AND datname NOT LIKE 'template%'
ORDER BY pg_database_size(datname) DESC;

\echo '== 6. Transaction ID age (wraparound protection; autovacuum forces at 200 million)'
SELECT datname, age(datfrozenxid) AS xid_age,
       round(100.0 * age(datfrozenxid) / 2000000000, 2) AS pct_of_wraparound
FROM pg_database
ORDER BY xid_age DESC;

\echo '== 7. Largest tables in this database, with dead tuples and last (auto)vacuum'
SELECT relname, pg_size_pretty(pg_total_relation_size(relid)) AS total_size,
       n_live_tup, n_dead_tup,
       round(100.0 * n_dead_tup / nullif(n_live_tup + n_dead_tup, 0), 1) AS dead_pct,
       greatest(last_vacuum, last_autovacuum) AS last_vacuum,
       seq_scan, idx_scan
FROM pg_stat_user_tables
ORDER BY pg_total_relation_size(relid) DESC
LIMIT 10;

\echo '== 8. Unused indexes (no scans since statistics reset; check replicas too before dropping)'
SELECT s.relname AS table_name, s.indexrelname AS index_name,
       pg_size_pretty(pg_relation_size(s.indexrelid)) AS size, s.idx_scan
FROM pg_stat_user_indexes s
JOIN pg_index i ON i.indexrelid = s.indexrelid
WHERE s.idx_scan = 0 AND NOT i.indisunique AND NOT i.indisprimary
ORDER BY pg_relation_size(s.indexrelid) DESC
LIMIT 10;

\echo '== 9. WAL archiving'
SELECT archived_count, failed_count, last_archived_wal, last_archived_time,
       last_failed_wal, last_failed_time
FROM pg_stat_archiver;

\echo '== 10. Replication: replicas and slots'
SELECT application_name, client_addr, state, sync_state,
       pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn)) AS replay_behind, replay_lag
FROM pg_stat_replication;
SELECT slot_name, slot_type, active,
       pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS retained_wal
FROM pg_replication_slots;

\echo '== 11. Checkpoints (requested >> timed means max_wal_size is too small)'
SELECT num_timed, num_requested, write_time, sync_time, buffers_written, stats_reset
FROM pg_stat_checkpointer;

\echo '== 12. Top 5 statements by total time (needs pg_stat_statements)'
SELECT calls, round(total_exec_time::numeric, 1) AS total_ms, round(mean_exec_time::numeric, 2) AS mean_ms,
       rows, left(regexp_replace(query, '\s+', ' ', 'g'), 60) AS query
FROM pg_stat_statements
ORDER BY total_exec_time DESC
LIMIT 5;
