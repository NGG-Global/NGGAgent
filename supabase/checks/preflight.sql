-- =============================================================================
-- NGG Simulation Studio · PRE-FLIGHT CHECK. Read-only, one result table, so it works in the
-- Supabase SQL Editor (which shows the last result only). Run it before applying anything.
--   kind = 'blocking'  every row must say ok
--   kind = 'context'   for the record
--   kind = 'policy'    existing policies on storage.objects, for review; flag = 'REVIEW' means
--                      the policy is permissive and does not mention bucket_id, so it would also
--                      apply to the NGG buckets (docs/SUPABASE_INTEGRATION.md, section 5)
-- =============================================================================
select kind, item, result, detail
from (
  select 1 as ord, 'blocking' as kind, 'postgres version >= 15' as item,
         case when current_setting('server_version_num')::int >= 150000 then 'ok' else 'STOP' end as result,
         current_setting('server_version') as detail
  union all
  select 2, 'blocking', 'auth.users exists',
         case when to_regclass('auth.users') is not null then 'ok' else 'STOP' end, null
  union all
  select 3, 'blocking', 'storage.objects exists',
         case when to_regclass('storage.objects') is not null then 'ok' else 'STOP' end, null
  union all
  select 4, 'blocking', 'schema ngg_simulation is free',
         case when not exists (select 1 from pg_namespace where nspname = 'ngg_simulation') then 'ok' else 'STOP: already exists' end, null
  union all
  select 5, 'blocking', 'role ngg_simulation_api is free',
         case when not exists (select 1 from pg_roles where rolname = 'ngg_simulation_api') then 'ok' else 'STOP: already exists' end, null
  union all
  select 6, 'blocking', 'no ngg_simulation_* storage policies yet',
         case when not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
                               and policyname like 'ngg\_simulation\_%') then 'ok' else 'STOP' end, null
  union all
  select 7, 'blocking', 'current role can create roles',
         case when (select rolcreaterole from pg_roles where rolname = current_user) then 'ok' else 'STOP: run as postgres' end,
         current_user::text
  union all
  select 8, 'blocking', 'roles anon, authenticated, service_role exist',
         case when (select count(*) from pg_roles where rolname in ('anon', 'authenticated', 'service_role')) = 3 then 'ok' else 'STOP' end, null
  union all
  select 10, 'context', 'database size', pg_size_pretty(pg_database_size(current_database())), null
  union all
  select 11, 'context', 'non-system schemas',
         (select count(*)::text from pg_namespace where nspname not like 'pg\_%' and nspname <> 'information_schema'), null
  union all
  select 12, 'context', 'existing buckets',
         (select count(*)::text from storage.buckets),
         (select string_agg(id || case when public then ' (public)' else '' end, ', ' order by id) from storage.buckets)
  union all
  select 20, 'policy', p.policyname,
         case when p.permissive = 'PERMISSIVE'
                   and coalesce(p.qual, '') not like '%bucket_id%'
                   and coalesce(p.with_check, '') not like '%bucket_id%'
              then 'REVIEW' else 'scoped' end,
         p.cmd || ' to ' || p.roles::text || ' using ' || coalesce(p.qual, '-') || ' check ' || coalesce(p.with_check, '-')
  from pg_policies p
  where p.schemaname = 'storage' and p.tablename = 'objects'
) checks
order by ord, item;
