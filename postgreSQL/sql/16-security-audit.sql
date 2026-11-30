-- Chapter 16 (Backup, Security and Monitoring): a quick security audit. Read-only.
--   psql -X -d <database> -f sql/16-security-audit.sql
-- Run as a superuser (pg_authid and pg_hba_file_rules are restricted). Run it in each application database.

SELECT 'superuser or bypassrls login' AS finding, rolname AS object FROM pg_roles
 WHERE rolcanlogin AND (rolsuper OR rolbypassrls)
UNION ALL
SELECT 'md5 password', rolname FROM pg_authid WHERE rolpassword LIKE 'md5%'
UNION ALL
SELECT 'login without password', rolname FROM pg_authid WHERE rolcanlogin AND rolpassword IS NULL
UNION ALL
SELECT 'pg_hba: ' || auth_method || ' for ' || coalesce(address, type), 'line ' || line_number
  FROM pg_hba_file_rules WHERE auth_method IN ('trust', 'password', 'md5')
UNION ALL
SELECT 'SECURITY DEFINER without search_path', p.oid::regprocedure::text
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog', 'information_schema')
   AND NOT coalesce(p.proconfig::text LIKE '%search_path%', false)
UNION ALL
SELECT 'table privilege granted to PUBLIC', table_schema || '.' || table_name || ' (' || privilege_type || ')'
  FROM information_schema.role_table_grants
 WHERE grantee = 'PUBLIC' AND table_schema NOT IN ('pg_catalog', 'information_schema')
UNION ALL
SELECT 'setting: ' || name || ' = ' || setting, 'postgresql.conf'
  FROM pg_settings
 WHERE (name = 'ssl' AND setting = 'off')
    OR (name = 'password_encryption' AND setting <> 'scram-sha-256')
    OR (name = 'log_parameter_max_length' AND setting <> '0')
    OR (name = 'listen_addresses' AND setting = '*')
ORDER BY 1, 2;
