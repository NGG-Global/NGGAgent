-- =============================================================================
-- NGG Simulation Studio · enable the API role (run once, after the migrations).
--
-- Lets ngg_simulation_api log in with a NEW random password generated inside the
-- database, and shows that password once, as the result of this query.
--   * The password never appears in the query text, so it is not kept in the SQL Editor's
--     query history; the ALTER ROLE runs inside a temporary function, so statement logging
--     records only this text.
--   * Copy the result straight into the Worker secret (docs/SUPABASE_TABLET_GUIDE.md, step 7)
--     and nowhere else. Do not paste it into chat, issues or documents.
--   * Running it again replaces the password (use this to rotate it), so the Worker secret
--     must then be updated too.
-- Touches only the role ngg_simulation_api.
-- =============================================================================
create function pg_temp.ngg_simulation_enable_api_role()
returns text
language plpgsql
as $$
declare
  -- Two version-4 UUIDs: 244 random bits from the server's strong random source.
  new_password text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'ngg_simulation_api') then
    raise exception 'role ngg_simulation_api not found: apply the migrations first';
  end if;
  execute format('alter role ngg_simulation_api with login password %L', new_password);
  return new_password;
end
$$;

select pg_temp.ngg_simulation_enable_api_role() as ngg_simulation_api_password;
