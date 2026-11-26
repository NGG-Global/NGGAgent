-- =============================================================================
-- NGG Simulation Studio · PRE-FLIGHT CHECK. Read-only: run in the SQL editor before
-- applying anything and keep the output with the change record.
-- Every row in section 1 must say 'ok'. Sections 2-4 are for human review.
-- =============================================================================

-- 1. Blocking checks
select 'postgres version >= 15' as check, case when current_setting('server_version_num')::int >= 150000 then 'ok' else 'STOP' end as result
union all
select 'auth.users exists', case when to_regclass('auth.users') is not null then 'ok' else 'STOP' end
union all
select 'storage.objects exists', case when to_regclass('storage.objects') is not null then 'ok' else 'STOP' end
union all
select 'schema ngg_simulation is free', case when not exists (select 1 from pg_namespace where nspname = 'ngg_simulation') then 'ok' else 'STOP: already exists' end
union all
select 'role ngg_simulation_api is free', case when not exists (select 1 from pg_roles where rolname = 'ngg_simulation_api') then 'ok' else 'STOP: already exists' end
union all
select 'no ngg_simulation_* storage policies yet', case when not exists (
  select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'ngg\_simulation\_%') then 'ok' else 'STOP' end
union all
select 'current role can create roles', case when (select rolcreaterole from pg_roles where rolname = current_user) then 'ok' else 'STOP: run as postgres' end
union all
select 'roles anon, authenticated, service_role exist', case when (select count(*) from pg_roles where rolname in ('anon', 'authenticated', 'service_role')) = 3 then 'ok' else 'STOP' end;

-- 2. Context for the reviewer
select current_user as running_as, current_setting('server_version') as postgres_version,
       (select count(*) from pg_namespace where nspname not like 'pg\_%' and nspname <> 'information_schema') as schemas,
       pg_size_pretty(pg_database_size(current_database())) as database_size;

-- Buckets that already exist (the NGG buckets are created in the Dashboard in step 3).
select id, public, file_size_limit, allowed_mime_types from storage.buckets order by id;

-- 3. Existing policies on storage.objects, for review
select policyname, permissive, cmd, roles, qual, with_check
from pg_policies where schemaname = 'storage' and tablename = 'objects'
order by policyname;

-- 4. Permissive policies on storage.objects that do not mention bucket_id. Any row here
--    would also apply to the NGG buckets. If a row appears, review it with its owner and
--    consider supabase/optional/ngg_simulation_storage_isolation_guard.sql.
select policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'storage' and tablename = 'objects' and permissive = 'PERMISSIVE'
  and coalesce(qual, '') not like '%bucket_id%' and coalesce(with_check, '') not like '%bucket_id%'
order by policyname;
