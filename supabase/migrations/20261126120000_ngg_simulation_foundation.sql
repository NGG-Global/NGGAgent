-- =============================================================================
-- NGG Simulation Studio · migration 1 of 5 · foundation
--
-- Target: an EXISTING Supabase project shared with other applications.
-- Effect on other applications: none. This file only creates objects whose names
-- start with `ngg_simulation`; it reads nothing outside that namespace except the
-- primary key of auth.users (a foreign key from ngg_simulation.profiles).
--
-- Review notes for this file:
--   * Creates schema ngg_simulation and two roles: ngg_simulation_api (NOLOGIN until an
--     administrator sets a password) and nothing else. Role names are cluster-wide, so the
--     migration stops if one already exists instead of adopting it.
--   * No grants to PUBLIC, anon, authenticated or service_role are made here.
--   * No triggers, policies or settings are added to auth.*, storage.* or public.*.
--
-- Apply manually after review (see docs/SUPABASE_INTEGRATION.md). Do not run with
-- `supabase db push` against the shared project.
-- =============================================================================

-- Refuse to run twice or on top of an unexpected object of the same name.
do $guard$
begin
  if exists (select 1 from pg_catalog.pg_namespace where nspname = 'ngg_simulation') then
    raise exception 'ngg_simulation schema already exists; migration 20261126120000 was already applied or the name is taken';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'ngg_simulation_api') then
    raise exception 'role ngg_simulation_api already exists; refusing to adopt an existing role';
  end if;
  if not exists (
    select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'auth' and c.relname = 'users'
  ) then
    raise exception 'auth.users not found: this migration expects a Supabase project';
  end if;
end
$guard$;

create schema ngg_simulation;
comment on schema ngg_simulation is
  'NGG Simulation Studio. Backend-only: not exposed through the Data API. Owned by the migration role; accessed by ngg_simulation_api.';

-- Nothing in this schema is reachable by default.
revoke all on schema ngg_simulation from public;

-- -----------------------------------------------------------------------------
-- Backend role. Created without LOGIN; an administrator enables it with a password
-- that never enters version control (docs/SUPABASE_INTEGRATION.md, step 5).
-- The limits below apply to this role only and protect the shared database.
-- -----------------------------------------------------------------------------
create role ngg_simulation_api nologin noinherit nocreatedb nocreaterole noreplication;
alter role ngg_simulation_api connection limit 10;
alter role ngg_simulation_api set statement_timeout = '8s';
alter role ngg_simulation_api set idle_in_transaction_session_timeout = '15s';
alter role ngg_simulation_api set lock_timeout = '3s';
alter role ngg_simulation_api set search_path = '';
comment on role ngg_simulation_api is
  'NGG Simulation Studio API Worker. Privileges only inside schema ngg_simulation.';

grant usage on schema ngg_simulation to ngg_simulation_api;

-- -----------------------------------------------------------------------------
-- Migration ledger, independent of any other application's migration history.
-- -----------------------------------------------------------------------------
create table ngg_simulation.schema_migrations (
  version text primary key,
  name text not null,
  applied_at timestamptz not null default now(),
  applied_by text not null default session_user
);
insert into ngg_simulation.schema_migrations (version, name)
values ('20261126120000', 'foundation');

-- -----------------------------------------------------------------------------
-- Application-level limits. One row, edited by an administrator in the SQL editor.
-- Defaults are deliberately small because the project's free-tier quotas are shared.
-- -----------------------------------------------------------------------------
create table ngg_simulation.app_limits (
  id boolean primary key default true check (id),
  max_schema_bytes bigint not null default 104857600 check (max_schema_bytes > 0),              -- 100 MiB
  max_storage_bytes_total bigint not null default 314572800 check (max_storage_bytes_total > 0), -- 300 MiB
  max_storage_bytes_per_org bigint not null default 52428800 check (max_storage_bytes_per_org > 0), -- 50 MiB
  max_documents_per_org integer not null default 100 check (max_documents_per_org > 0),
  max_document_bytes bigint not null default 10485760 check (max_document_bytes > 0),           -- 10 MiB
  transcript_retention_days integer not null default 180 check (transcript_retention_days between 1 and 3650),
  usage_event_retention_days integer not null default 400 check (usage_event_retention_days between 1 and 3650),
  audit_event_retention_days integer not null default 730 check (audit_event_retention_days between 30 and 3650),
  max_concurrent_sessions integer not null default 8 check (max_concurrent_sessions > 0),
  max_concurrent_sessions_per_org integer not null default 8 check (max_concurrent_sessions_per_org > 0),
  max_sessions_per_org_per_day integer not null default 200 check (max_sessions_per_org_per_day > 0),
  max_turns_per_session integer not null default 60 check (max_turns_per_session between 2 and 200),
  max_learner_message_chars integer not null default 1000 check (max_learner_message_chars between 1 and 8000),
  max_character_message_chars integer not null default 2000 check (max_character_message_chars between 1 and 8000),
  session_idle_timeout_minutes integer not null default 30 check (session_idle_timeout_minutes between 5 and 1440),
  session_max_duration_minutes integer not null default 240 check (session_max_duration_minutes between 10 and 1440),
  requests_per_minute_per_user integer not null default 120 check (requests_per_minute_per_user > 0),
  requests_per_minute_per_session integer not null default 30 check (requests_per_minute_per_session > 0),
  link_redemptions_per_minute integer not null default 20 check (link_redemptions_per_minute > 0),
  retention_batch_size integer not null default 5000 check (retention_batch_size between 100 and 50000),
  updated_at timestamptz not null default now()
);
insert into ngg_simulation.app_limits default values;
comment on table ngg_simulation.app_limits is
  'Application-level limits that keep NGG Simulation Studio within its share of the free-tier project.';

-- -----------------------------------------------------------------------------
-- Request actor. The API Worker authenticates every request itself (Supabase JWT for
-- creators, a hashed session token for participants) and then records the actor in
-- transaction-local settings. Policies read the actor only through these functions.
-- Only roles with privileges in this schema can query it, so the settings cannot be
-- used by anyone else; see the threat model in docs/SUPABASE_INTEGRATION.md.
-- -----------------------------------------------------------------------------
create function ngg_simulation.actor_user_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select nullif(pg_catalog.current_setting('ngg_simulation.actor_user_id', true), '')::uuid
$$;

create function ngg_simulation.actor_session_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select nullif(pg_catalog.current_setting('ngg_simulation.actor_session_id', true), '')::uuid
$$;

create function ngg_simulation.actor_session_token_hash()
returns bytea
language sql
stable
set search_path = ''
as $$
  select pg_catalog.decode(
    nullif(pg_catalog.current_setting('ngg_simulation.actor_session_token_hash', true), ''),
    'hex'
  )
$$;

-- -----------------------------------------------------------------------------
-- Application profiles. Authentication (auth.users) and application access are separate:
-- an existing Supabase user has NO access until an administrator creates a profile here.
-- There is deliberately no trigger on auth.users.
-- -----------------------------------------------------------------------------
create table ngg_simulation.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 120),
  status text not null default 'active' check (status in ('active', 'suspended')),
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now()
);
comment on table ngg_simulation.profiles is
  'Access to NGG Simulation Studio. Created only by administrators; deleting the auth user deletes the profile.';

create table ngg_simulation.organizations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$'),
  name text not null check (char_length(name) between 1 and 160),
  kind text not null default 'client' check (kind in ('ngg', 'client')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  created_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  updated_at timestamptz not null default now()
);
create index organizations_created_by_idx on ngg_simulation.organizations (created_by);

create table ngg_simulation.organization_memberships (
  organization_id uuid not null references ngg_simulation.organizations (id) on delete cascade,
  user_id uuid not null references ngg_simulation.profiles (user_id) on delete cascade,
  role text not null check (role in ('org_admin', 'creator', 'viewer')),
  created_at timestamptz not null default now(),
  created_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  primary key (organization_id, user_id)
);
create index organization_memberships_user_idx on ngg_simulation.organization_memberships (user_id);
create index organization_memberships_created_by_idx on ngg_simulation.organization_memberships (created_by);

alter table ngg_simulation.profiles
  add constraint profiles_created_by_fkey
  foreign key (created_by) references ngg_simulation.profiles (user_id) on delete set null;
create index profiles_created_by_idx on ngg_simulation.profiles (created_by);

-- -----------------------------------------------------------------------------
-- Authorization helpers. SECURITY DEFINER so policies can consult memberships without
-- recursive RLS; each one is static SQL with an empty search_path.
-- -----------------------------------------------------------------------------
create function ngg_simulation.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from ngg_simulation.profiles p
    where p.user_id = ngg_simulation.actor_user_id() and p.status = 'active'
  )
$$;

create function ngg_simulation.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from ngg_simulation.profiles p
    where p.user_id = ngg_simulation.actor_user_id()
      and p.status = 'active'
      and p.is_platform_admin
  )
$$;

-- Organisations in which the current user holds one of the given roles.
create function ngg_simulation.actor_org_ids(roles text[])
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.organization_id
  from ngg_simulation.organization_memberships m
  join ngg_simulation.profiles p on p.user_id = m.user_id
  join ngg_simulation.organizations o on o.id = m.organization_id
  where m.user_id = ngg_simulation.actor_user_id()
    and p.status = 'active'
    and o.status = 'active'
    and m.role = any (roles)
$$;

create function ngg_simulation.has_org_role(org uuid, roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select org in (select ngg_simulation.actor_org_ids(roles))
$$;

-- -----------------------------------------------------------------------------
-- Shared trigger: keep updated_at current.
-- -----------------------------------------------------------------------------
create function ngg_simulation.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end
$$;

create trigger profiles_touch before update on ngg_simulation.profiles
  for each row execute function ngg_simulation.touch_updated_at();
create trigger organizations_touch before update on ngg_simulation.organizations
  for each row execute function ngg_simulation.touch_updated_at();
create trigger app_limits_touch before update on ngg_simulation.app_limits
  for each row execute function ngg_simulation.touch_updated_at();
