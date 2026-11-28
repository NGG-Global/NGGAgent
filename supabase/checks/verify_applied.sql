-- =============================================================================
-- NGG Simulation Studio · VERIFY after applying the migrations. Read-only, one result table.
-- Every row must say ok. Then run catalog_fingerprint.sql and compare with the earlier result.
-- =============================================================================
select item, result, detail
from (
  select 1 as ord, 'all eleven migrations recorded' as item,
         case when (select count(*) from ngg_simulation.schema_migrations
                    where version in ('20261126120000', '20261126120100', '20261126120200',
                                      '20261126120300', '20261126120400', '20261127120000',
                                      '20261128120000', '20261129120000', '20261130120000',
                                      '20261201120000', '20261202120000')) = 11 then 'ok' else 'CHECK' end as result,
         (select string_agg(version, ', ' order by version) from ngg_simulation.schema_migrations) as detail
  union all
  select 2, 'row level security on every NGG table',
         case when not exists (select 1 from pg_tables where schemaname = 'ngg_simulation' and not rowsecurity)
              then 'ok' else 'CHECK' end,
         (select count(*)::text || ' tables' from pg_tables where schemaname = 'ngg_simulation')
  union all
  select 3, 'three NGG storage policies',
         case when (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
                    and policyname like 'ngg\_simulation\_%') = 3 then 'ok' else 'CHECK' end, null
  union all
  select 4, 'nothing in the schema granted to anon or service_role',
         case when not exists (
           select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'ngg_simulation'
             and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('service_role', c.oid, 'select'))
         ) then 'ok' else 'CHECK' end, null
  union all
  select 5, 'API role cannot bypass RLS and is not a superuser',
         case when (select not rolbypassrls and not rolsuper from pg_roles where rolname = 'ngg_simulation_api')
              then 'ok' else 'CHECK' end,
         (select case when rolcanlogin then 'login enabled' else 'login not yet enabled' end
          from pg_roles where rolname = 'ngg_simulation_api')
) checks
order by ord;
