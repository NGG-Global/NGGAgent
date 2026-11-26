-- =============================================================================
-- NGG Simulation Studio · ROLLBACK. Removes everything the migrations created and
-- nothing else. DESTRUCTIVE for NGG data only: all NGG Simulation Studio rows are
-- deleted. Other applications' objects are not touched.
--
-- Order matters (docs/SUPABASE_INTEGRATION.md, "Rollback plan"):
--   1. Export anything NGG needs to keep.
--   2. Empty and delete the two NGG buckets in the Dashboard (Storage). Supabase rejects
--      direct DELETE on storage tables, so this script does not delete objects or buckets.
--   3. Run this script in one transaction (psql -v ON_ERROR_STOP=1 -1 -f ...).
--   4. Run supabase/checks/catalog_fingerprint.sql and compare with the saved result.
--
-- The NGG storage policies are dropped FIRST: they reference a function in the schema,
-- and while they exist the `authenticated` role must keep its grants on that function,
-- or other applications' signed-in Storage requests would fail.
-- =============================================================================

-- Optional isolation guard (supabase/optional), if it was applied.
drop policy if exists ngg_simulation_objects_isolation on storage.objects;
drop policy if exists ngg_simulation_objects_select on storage.objects;
drop policy if exists ngg_simulation_objects_insert on storage.objects;
drop policy if exists ngg_simulation_objects_delete on storage.objects;

do $guard$
declare
  outside text;
begin
  -- Refuse to continue if anything outside the schema still depends on it.
  select string_agg(distinct pg_catalog.pg_describe_object(d.classid, d.objid, d.objsubid), ', ')
    into outside
  from pg_catalog.pg_depend d
  where d.deptype = 'n'
    and (
      (d.refclassid = 'pg_catalog.pg_proc'::regclass
        and d.refobjid in (select p.oid from pg_catalog.pg_proc p
                           join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                           where n.nspname = 'ngg_simulation'))
      or (d.refclassid = 'pg_catalog.pg_class'::regclass
        and d.refobjid in (select c.oid from pg_catalog.pg_class c
                           join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                           where n.nspname = 'ngg_simulation'))
    )
    and not (
      (d.classid = 'pg_catalog.pg_proc'::regclass and d.objid in (
        select p.oid from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'ngg_simulation'))
      or (d.classid = 'pg_catalog.pg_class'::regclass and d.objid in (
        select c.oid from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'ngg_simulation'))
      or (d.classid = 'pg_catalog.pg_policy'::regclass and d.objid in (
        select pol.oid from pg_catalog.pg_policy pol join pg_catalog.pg_class c on c.oid = pol.polrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname = 'ngg_simulation'))
      or (d.classid = 'pg_catalog.pg_trigger'::regclass and d.objid in (
        select t.oid from pg_catalog.pg_trigger t join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname = 'ngg_simulation'))
      or (d.classid = 'pg_catalog.pg_constraint'::regclass and d.objid in (
        select con.oid from pg_catalog.pg_constraint con join pg_catalog.pg_namespace n on n.oid = con.connamespace
        where n.nspname = 'ngg_simulation'))
      or (d.classid = 'pg_catalog.pg_type'::regclass and d.objid in (
        select t.oid from pg_catalog.pg_type t join pg_catalog.pg_namespace n on n.oid = t.typnamespace
        where n.nspname = 'ngg_simulation'))
      or (d.classid = 'pg_catalog.pg_attrdef'::regclass and d.objid in (
        select ad.oid from pg_catalog.pg_attrdef ad join pg_catalog.pg_class c on c.oid = ad.adrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname = 'ngg_simulation'))
      or (d.classid = 'pg_catalog.pg_rewrite'::regclass and d.objid in (
        select r.oid from pg_catalog.pg_rewrite r join pg_catalog.pg_class c on c.oid = r.ev_class
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname = 'ngg_simulation'))
    );
  if outside is not null then
    raise exception 'objects outside ngg_simulation depend on it: %', outside;
  end if;
end
$guard$;

revoke all on schema ngg_simulation from authenticated, anon;

-- Removes every NGG table, function, trigger, policy and the foreign key from
-- ngg_simulation.profiles to auth.users. auth.users itself is not modified.
drop schema ngg_simulation cascade;

drop role ngg_simulation_api;
