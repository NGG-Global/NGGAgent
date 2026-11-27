-- =============================================================================
-- NGG Simulation Studio · migration 6 · no-code builder drafts
--
-- Effect on other applications: none. Creates one table, one trigger function and
-- triggers inside schema ngg_simulation, and grants on that table to ngg_simulation_api.
--
-- What it adds:
--   * ngg_simulation.simulation_drafts: the working copy of a simulation as a versioned
--     builder definition (JSON). Drafts may be incomplete, so the document is validated by
--     the API (shared Zod schema) rather than by column constraints. A revision number
--     increases on every save and lets the API detect concurrent edits.
--   * Audit of simulation creation and status changes (archive, restore), with
--     identifiers and status only, never content.
--
-- Access: drafts contain hidden character and evaluator instructions, so only
-- organisation administrators and creators of the simulation's organisation can read or
-- write them. Viewers and participants have no access. Published versions keep using the
-- separate, immutable tables from migration 2.
--
-- Apply manually after review (docs/SUPABASE_INTEGRATION.md). On a project where
-- migrations 1-5 are applied, run supabase/bundle/upgrade_20261127120000_builder.sql.
-- =============================================================================

do $guard$
begin
  if not exists (select 1 from ngg_simulation.schema_migrations where version = '20261126120400') then
    raise exception 'apply migrations 20261126120000 to 20261126120400 first';
  end if;
  if exists (select 1 from ngg_simulation.schema_migrations where version = '20261127120000') then
    raise exception 'migration 20261127120000 was already applied';
  end if;
  if exists (
    select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'ngg_simulation' and c.relname = 'simulation_drafts'
  ) then
    raise exception 'ngg_simulation.simulation_drafts already exists';
  end if;
end
$guard$;
insert into ngg_simulation.schema_migrations (version, name) values ('20261127120000', 'builder');

create table ngg_simulation.simulation_drafts (
  simulation_id uuid primary key,
  organization_id uuid not null,
  schema_version integer not null check (schema_version between 1 and 1000),
  definition jsonb not null
    check (jsonb_typeof(definition) = 'object' and pg_column_size(definition) <= 393216),
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  foreign key (simulation_id, organization_id)
    references ngg_simulation.simulations (id, organization_id) on delete cascade
);
comment on table ngg_simulation.simulation_drafts is
  'Working copy of a simulation as a builder definition (JSON, validated by the API). Editors only.';
create index simulation_drafts_org_idx on ngg_simulation.simulation_drafts (organization_id);
create index simulation_drafts_updated_by_idx on ngg_simulation.simulation_drafts (updated_by);

-- Every save increases the revision and the timestamp, whatever the request contained.
create function ngg_simulation.bump_draft_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := pg_catalog.now();
  return new;
end
$$;
create trigger simulation_drafts_revision before update on ngg_simulation.simulation_drafts
  for each row execute function ngg_simulation.bump_draft_revision();
create trigger simulation_drafts_stamp before insert or update on ngg_simulation.simulation_drafts
  for each row execute function ngg_simulation.stamp_actor();

-- Creation, archive and restore of simulations are audited (identifiers and status only).
create trigger simulations_audit after insert or update of status on ngg_simulation.simulations
  for each row execute function ngg_simulation.audit_row_change();

-- New objects get no default access for anyone else (as in migration 4).
revoke all on all tables in schema ngg_simulation from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.bump_draft_revision() from public, anon, authenticated, service_role;

grant select on ngg_simulation.simulation_drafts to ngg_simulation_api;
grant insert (simulation_id, organization_id, schema_version, definition)
  on ngg_simulation.simulation_drafts to ngg_simulation_api;
grant update (schema_version, definition) on ngg_simulation.simulation_drafts to ngg_simulation_api;

alter table ngg_simulation.simulation_drafts enable row level security;

create policy simulation_drafts_editors on ngg_simulation.simulation_drafts for all to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])))
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
