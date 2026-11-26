-- =============================================================================
-- NGG Simulation Studio · migration 3 of 5 · runtime, usage, audit and limits
--
-- Effect on other applications: none. Objects are created inside ngg_simulation only.
-- The functions below are the only write path for participant sessions; they enforce
-- the application-level limits in ngg_simulation.app_limits.
--
-- Error codes raised to the API (SQLSTATE class "NG"):
--   NG401 actor missing or invalid      NG403 not allowed
--   NG404 not found                     NG409 conflict / immutable
--   NG410 link or session no longer usable
--   NG413 too large                     NG422 invalid input
--   NG429 rate limited                  NG507 capacity or quota exceeded
-- =============================================================================

do $guard$
begin
  if not exists (select 1 from ngg_simulation.schema_migrations where version = '20261126120100') then
    raise exception 'apply 20261126120100_ngg_simulation_content first';
  end if;
end
$guard$;
insert into ngg_simulation.schema_migrations (version, name) values ('20261126120200', 'runtime');

-- -----------------------------------------------------------------------------
-- Sessions, messages and evaluation results
-- -----------------------------------------------------------------------------
create table ngg_simulation.simulation_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  version_id uuid not null,
  link_id uuid not null,
  workshop_id uuid,
  participant_alias text check (char_length(participant_alias) between 1 and 60),
  session_token_hash bytea not null unique check (octet_length(session_token_hash) = 32),
  status text not null default 'active' check (status in ('active', 'ended', 'expired')),
  turn_count integer not null default 0 check (turn_count >= 0),
  started_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz,
  transcript_purged_at timestamptz,
  -- Sessions are research records: deleting a version or link that has sessions is refused.
  foreign key (version_id, organization_id)
    references ngg_simulation.simulation_versions (id, organization_id) on delete restrict,
  foreign key (link_id, organization_id)
    references ngg_simulation.participant_links (id, organization_id) on delete restrict,
  foreign key (workshop_id, organization_id)
    references ngg_simulation.workshops (id, organization_id) on delete restrict,
  unique (id, organization_id)
);
create index simulation_sessions_org_status_idx on ngg_simulation.simulation_sessions (organization_id, status);
create index simulation_sessions_status_activity_idx on ngg_simulation.simulation_sessions (status, last_activity_at);
create index simulation_sessions_version_idx on ngg_simulation.simulation_sessions (version_id);
create index simulation_sessions_link_idx on ngg_simulation.simulation_sessions (link_id);
create index simulation_sessions_workshop_idx on ngg_simulation.simulation_sessions (workshop_id);
create index simulation_sessions_started_idx on ngg_simulation.simulation_sessions (organization_id, started_at);

create table ngg_simulation.conversation_messages (
  id bigint generated always as identity primary key,
  session_id uuid not null,
  organization_id uuid not null,
  turn_number integer not null check (turn_number >= 1),
  speaker text not null check (speaker in ('learner', 'character')),
  content text not null check (char_length(content) between 1 and 8000),
  generation jsonb check (generation is null or jsonb_typeof(generation) = 'object'),
  created_at timestamptz not null default now(),
  foreign key (session_id, organization_id)
    references ngg_simulation.simulation_sessions (id, organization_id) on delete cascade,
  unique (session_id, turn_number)
);
create index conversation_messages_org_idx on ngg_simulation.conversation_messages (organization_id);

create table ngg_simulation.evaluation_results (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique,
  organization_id uuid not null,
  version_id uuid not null,
  overall_score numeric(5, 2) not null check (overall_score between 0 and 100),
  passed boolean not null,
  criteria jsonb not null check (jsonb_typeof(criteria) = 'array' and pg_column_size(criteria) <= 32768),
  generation jsonb check (generation is null or jsonb_typeof(generation) = 'object'),
  evidence_redacted_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (session_id, organization_id)
    references ngg_simulation.simulation_sessions (id, organization_id) on delete cascade,
  foreign key (version_id, organization_id)
    references ngg_simulation.simulation_versions (id, organization_id) on delete restrict
);
create index evaluation_results_org_idx on ngg_simulation.evaluation_results (organization_id);
create index evaluation_results_version_idx on ngg_simulation.evaluation_results (version_id);

-- -----------------------------------------------------------------------------
-- AI provider configuration metadata. Never credentials: keys stay in Worker secrets.
-- Database rows can only narrow what the code-reviewed catalogue allows.
-- -----------------------------------------------------------------------------
create table ngg_simulation.ai_provider_configs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references ngg_simulation.organizations (id) on delete cascade,
  provider_id text not null check (provider_id in ('mock', 'groq', 'gemini', 'workers-ai', 'openrouter', 'ollama')),
  enabled boolean not null default false,
  priority integer not null default 100 check (priority between 0 and 1000),
  models jsonb not null default '[]'::jsonb check (jsonb_typeof(models) = 'array' and pg_column_size(models) <= 4096),
  allowed_data_classes text[] not null default array['fictional']
    check (allowed_data_classes <@ array['fictional', 'internal', 'personal']),
  notes text not null default '' check (char_length(notes) <= 500),
  updated_at timestamptz not null default now(),
  updated_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  -- A cheap guard against pasting credentials into metadata.
  check (notes !~* '(sk-[a-z0-9]|gsk_|aiza|sb_secret_|bearer )'
         and models::text !~* '(sk-[a-z0-9]|gsk_|aiza|sb_secret_|bearer )'),
  unique nulls not distinct (organization_id, provider_id)
);
create index ai_provider_configs_updated_by_idx on ngg_simulation.ai_provider_configs (updated_by);
create trigger ai_provider_configs_touch before update on ngg_simulation.ai_provider_configs
  for each row execute function ngg_simulation.touch_updated_at();

-- -----------------------------------------------------------------------------
-- Quota counters (fixed windows), usage events and audit events
-- -----------------------------------------------------------------------------
create table ngg_simulation.quota_counters (
  scope text not null check (char_length(scope) between 1 and 120),
  metric text not null check (char_length(metric) between 1 and 60),
  window_start timestamptz not null,
  window_seconds integer not null check (window_seconds between 1 and 2678400),
  count bigint not null default 0 check (count >= 0),
  primary key (scope, metric, window_seconds, window_start)
);
create index quota_counters_window_idx on ngg_simulation.quota_counters (window_start);

-- Usage and audit rows keep raw ids without foreign keys on purpose: they must never
-- block the deletion of a user or organisation (including deletions made by other
-- applications in auth.users), and they hold identifiers and counts only, never content.
create table ngg_simulation.usage_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  organization_id uuid,
  session_id uuid,
  event_type text not null check (event_type in (
    'session_started', 'exchange', 'evaluation', 'ai_call', 'document_registered', 'sign_in')),
  provider_id text,
  model text check (char_length(model) <= 120),
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  simulated boolean not null default false
);
create index usage_events_occurred_idx on ngg_simulation.usage_events (occurred_at);
create index usage_events_org_idx on ngg_simulation.usage_events (organization_id, occurred_at);

create table ngg_simulation.audit_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_kind text not null check (actor_kind in ('user', 'participant', 'system')),
  actor_user_id uuid,
  organization_id uuid,
  action text not null check (char_length(action) between 1 and 80),
  target_type text not null check (char_length(target_type) between 1 and 60),
  target_id text check (char_length(target_id) <= 120),
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 2048)
);
create index audit_events_occurred_idx on ngg_simulation.audit_events (occurred_at);
create index audit_events_org_idx on ngg_simulation.audit_events (organization_id, occurred_at);

create function ngg_simulation.guard_audit_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_catalog.current_setting('ngg_simulation.retention', true) is distinct from 'on' then
    raise exception 'audit events are append-only' using errcode = 'NG409';
  end if;
  return old;
end
$$;
create trigger audit_events_append_only before update or delete on ngg_simulation.audit_events
  for each row execute function ngg_simulation.guard_audit_append_only();

create function ngg_simulation.current_actor_kind()
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when ngg_simulation.actor_user_id() is not null then 'user'
    when ngg_simulation.actor_session_id() is not null then 'participant'
    else 'system'
  end
$$;

create function ngg_simulation.write_audit(
  p_action text, p_target_type text, p_target_id text, p_organization_id uuid, p_metadata jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into ngg_simulation.audit_events (actor_kind, actor_user_id, organization_id, action, target_type, target_id, metadata)
  values (ngg_simulation.current_actor_kind(), ngg_simulation.actor_user_id(), p_organization_id,
          p_action, p_target_type, p_target_id, coalesce(p_metadata, '{}'::jsonb))
$$;

-- Generic audit trigger: identifiers, role and status only, never row content.
create function ngg_simulation.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_data jsonb := case when tg_op = 'DELETE' then pg_catalog.to_jsonb(old) else pg_catalog.to_jsonb(new) end;
  old_data jsonb := case when tg_op = 'UPDATE' then pg_catalog.to_jsonb(old) else null end;
  meta jsonb := '{}'::jsonb;
begin
  if row_data ? 'role' then meta := meta || jsonb_build_object('role', row_data -> 'role'); end if;
  if row_data ? 'status' then meta := meta || jsonb_build_object('status', row_data -> 'status'); end if;
  if old_data is not null and old_data ? 'status' and old_data -> 'status' is distinct from row_data -> 'status' then
    meta := meta || jsonb_build_object('previous_status', old_data -> 'status');
  end if;
  if row_data ? 'user_id' and tg_table_name <> 'profiles' then
    meta := meta || jsonb_build_object('user_id', row_data -> 'user_id');
  end if;
  if row_data ? 'is_platform_admin' then
    meta := meta || jsonb_build_object('is_platform_admin', row_data -> 'is_platform_admin');
  end if;
  if row_data ? 'revoked_at' and row_data ->> 'revoked_at' is not null then
    meta := meta || jsonb_build_object('revoked', true);
  end if;
  perform ngg_simulation.write_audit(
    tg_table_name || '.' || pg_catalog.lower(tg_op),
    tg_table_name,
    coalesce(row_data ->> 'id', row_data ->> 'user_id', row_data ->> 'version_id'),
    case
      when tg_table_name = 'organizations' then (row_data ->> 'id')::uuid
      when row_data ? 'organization_id' then (row_data ->> 'organization_id')::uuid
      else null
    end,
    meta
  );
  return null;
end
$$;

create trigger profiles_audit after insert or update or delete on ngg_simulation.profiles
  for each row execute function ngg_simulation.audit_row_change();
create trigger organizations_audit after insert or update or delete on ngg_simulation.organizations
  for each row execute function ngg_simulation.audit_row_change();
create trigger organization_memberships_audit after insert or update or delete on ngg_simulation.organization_memberships
  for each row execute function ngg_simulation.audit_row_change();
create trigger simulation_versions_audit after update of status on ngg_simulation.simulation_versions
  for each row when (old.status is distinct from new.status)
  execute function ngg_simulation.audit_row_change();
create trigger participant_links_audit after insert or update or delete on ngg_simulation.participant_links
  for each row execute function ngg_simulation.audit_row_change();
create trigger knowledge_documents_audit after insert or update of status or delete on ngg_simulation.knowledge_documents
  for each row execute function ngg_simulation.audit_row_change();
create trigger simulation_assets_audit after insert or update of status or delete on ngg_simulation.simulation_assets
  for each row execute function ngg_simulation.audit_row_change();
create trigger ai_provider_configs_audit after insert or update or delete on ngg_simulation.ai_provider_configs
  for each row execute function ngg_simulation.audit_row_change();
create trigger app_limits_audit after update on ngg_simulation.app_limits
  for each row execute function ngg_simulation.audit_row_change();

-- -----------------------------------------------------------------------------
-- Limits
-- -----------------------------------------------------------------------------
create function ngg_simulation.limits()
returns ngg_simulation.app_limits
language sql
stable
security definer
set search_path = ''
as $$
  select * from ngg_simulation.app_limits where id
$$;

-- Atomically counts one event in a fixed window. Returns false (without counting)
-- once the window's limit is reached.
create function ngg_simulation.consume_quota(
  p_scope text, p_metric text, p_window_seconds integer, p_limit integer, p_amount integer default 1
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window_start timestamptz := pg_catalog.to_timestamp(
    pg_catalog.floor(extract(epoch from pg_catalog.now()) / p_window_seconds) * p_window_seconds);
  new_count bigint;
begin
  if p_window_seconds < 1 or p_limit < 0 or p_amount < 1 then
    raise exception 'invalid quota request' using errcode = 'NG422';
  end if;
  if p_amount > p_limit then
    return false;
  end if;
  insert into ngg_simulation.quota_counters as q (scope, metric, window_start, window_seconds, count)
  values (p_scope, p_metric, v_window_start, p_window_seconds, p_amount)
  on conflict (scope, metric, window_seconds, window_start)
  do update set count = q.count + excluded.count
    where q.count + excluded.count <= p_limit
  returning q.count into new_count;
  return new_count is not null;
end
$$;

create function ngg_simulation.schema_size_bytes()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(pg_catalog.pg_total_relation_size(c.oid)), 0)::bigint
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'ngg_simulation' and c.relkind in ('r', 'm', 'p')
$$;

-- -----------------------------------------------------------------------------
-- Request entry points. The API calls exactly one of these at the start of every
-- database transaction. They record the actor for the policies and apply the
-- per-request rate limit, in a single round trip.
-- -----------------------------------------------------------------------------
create function ngg_simulation.begin_user_request(p_user_id uuid)
returns table (status text, display_name text, is_platform_admin boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  prof ngg_simulation.profiles;
  lim ngg_simulation.app_limits := ngg_simulation.limits();
begin
  perform pg_catalog.set_config('ngg_simulation.actor_session_id', '', true);
  perform pg_catalog.set_config('ngg_simulation.actor_session_token_hash', '', true);
  perform pg_catalog.set_config('ngg_simulation.actor_user_id', coalesce(p_user_id::text, ''), true);

  select * into prof from ngg_simulation.profiles p where p.user_id = p_user_id;
  if not found then
    return query select 'no_access'::text, null::text, false;
    return;
  end if;
  if prof.status <> 'active' then
    return query select 'suspended'::text, null::text, false;
    return;
  end if;
  if not ngg_simulation.consume_quota('user:' || p_user_id::text, 'requests', 60, lim.requests_per_minute_per_user) then
    return query select 'rate_limited'::text, prof.display_name, prof.is_platform_admin;
    return;
  end if;
  return query select 'ok'::text, prof.display_name, prof.is_platform_admin;
end
$$;

-- Marks idle or overdue sessions as expired. Shared by the request path and retention.
create function ngg_simulation.expire_session_if_idle(p_session_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim ngg_simulation.app_limits := ngg_simulation.limits();
  s ngg_simulation.simulation_sessions;
begin
  select * into s from ngg_simulation.simulation_sessions where id = p_session_id for update;
  if not found then
    return null;
  end if;
  if s.status = 'active'
     and (s.expires_at <= pg_catalog.now()
          or s.last_activity_at <= pg_catalog.now() - pg_catalog.make_interval(mins => lim.session_idle_timeout_minutes)) then
    update ngg_simulation.simulation_sessions set status = 'expired', ended_at = pg_catalog.now() where id = s.id;
    return 'expired';
  end if;
  return s.status;
end
$$;

create function ngg_simulation.begin_participant_request(p_session_id uuid, p_token_hash bytea)
returns table (status text, session_status text, organization_id uuid, version_id uuid, turn_count integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  s ngg_simulation.simulation_sessions;
  lim ngg_simulation.app_limits := ngg_simulation.limits();
  current_status text;
begin
  perform pg_catalog.set_config('ngg_simulation.actor_user_id', '', true);
  perform pg_catalog.set_config('ngg_simulation.actor_session_id', '', true);
  perform pg_catalog.set_config('ngg_simulation.actor_session_token_hash', '', true);

  select * into s from ngg_simulation.simulation_sessions ss
  where ss.id = p_session_id and ss.session_token_hash = p_token_hash;
  if not found or p_token_hash is null or pg_catalog.octet_length(p_token_hash) <> 32 then
    return query select 'invalid'::text, null::text, null::uuid, null::uuid, null::integer;
    return;
  end if;

  current_status := ngg_simulation.expire_session_if_idle(s.id);
  perform pg_catalog.set_config('ngg_simulation.actor_session_id', s.id::text, true);
  perform pg_catalog.set_config('ngg_simulation.actor_session_token_hash', pg_catalog.encode(p_token_hash, 'hex'), true);

  if not ngg_simulation.consume_quota('session:' || s.id::text, 'requests', 60, lim.requests_per_minute_per_session) then
    return query select 'rate_limited'::text, current_status, s.organization_id, s.version_id, s.turn_count;
    return;
  end if;
  return query select 'ok'::text, current_status, s.organization_id, s.version_id, s.turn_count;
end
$$;

-- The participant's session, if the actor settings carry a valid token for it.
create function ngg_simulation.current_participant_session()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.id
  from ngg_simulation.simulation_sessions s
  where s.id = ngg_simulation.actor_session_id()
    and s.session_token_hash = ngg_simulation.actor_session_token_hash()
$$;

create function ngg_simulation.require_participant_session(p_require_active boolean)
returns ngg_simulation.simulation_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  s ngg_simulation.simulation_sessions;
begin
  select * into s from ngg_simulation.simulation_sessions ss
  where ss.id = ngg_simulation.current_participant_session()
  for update;
  if not found then
    raise exception 'participant session required' using errcode = 'NG401';
  end if;
  if p_require_active and s.status <> 'active' then
    raise exception 'session is no longer active' using errcode = 'NG410';
  end if;
  return s;
end
$$;

-- -----------------------------------------------------------------------------
-- Participant link redemption (anonymous: no actor is needed or set)
-- -----------------------------------------------------------------------------
create function ngg_simulation.link_status(l ngg_simulation.participant_links)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  w ngg_simulation.workshops;
begin
  if l.revoked_at is not null then return 'revoked'; end if;
  if l.expires_at <= pg_catalog.now() then return 'expired'; end if;
  if l.sessions_started >= l.max_sessions then return 'exhausted'; end if;
  if not exists (select 1 from ngg_simulation.simulation_versions v where v.id = l.version_id and v.status = 'published')
     or not exists (select 1 from ngg_simulation.organizations o where o.id = l.organization_id and o.status = 'active') then
    return 'unavailable';
  end if;
  if l.workshop_id is not null then
    select * into w from ngg_simulation.workshops where id = l.workshop_id;
    if w.status <> 'open' or pg_catalog.now() < w.starts_at or pg_catalog.now() > w.ends_at then
      return 'workshop_closed';
    end if;
  end if;
  return 'ok';
end
$$;

-- Learner-safe preview of a link: status and the published learner brief only.
create function ngg_simulation.preview_link(p_token_hash bytea)
returns table (status text, learner_brief jsonb, locale text, title text, summary text, estimated_minutes integer, max_turns integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l ngg_simulation.participant_links;
  v ngg_simulation.simulation_versions;
  st text;
begin
  select * into l from ngg_simulation.participant_links where token_hash = p_token_hash;
  if not found then
    return query select 'not_found'::text, null::jsonb, null::text, null::text, null::text, null::integer, null::integer;
    return;
  end if;
  st := ngg_simulation.link_status(l);
  if st <> 'ok' then
    return query select st, null::jsonb, null::text, null::text, null::text, null::integer, null::integer;
    return;
  end if;
  select * into v from ngg_simulation.simulation_versions where id = l.version_id;
  return query select 'ok'::text, v.learner_brief, v.locale, v.title, v.summary, v.estimated_minutes, v.max_turns;
end
$$;

create function ngg_simulation.start_session(p_link_token_hash bytea, p_session_token_hash bytea, p_participant_alias text)
returns table (status text, session_id uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim ngg_simulation.app_limits := ngg_simulation.limits();
  l ngg_simulation.participant_links;
  v ngg_simulation.simulation_versions;
  c ngg_simulation.character_configs;
  w ngg_simulation.workshops;
  st text;
  active_total integer;
  active_org integer;
  active_workshop integer;
  new_id uuid;
  new_expiry timestamptz;
  idle_cutoff timestamptz := pg_catalog.now() - pg_catalog.make_interval(mins => lim.session_idle_timeout_minutes);
begin
  if p_session_token_hash is null or pg_catalog.octet_length(p_session_token_hash) <> 32 then
    raise exception 'invalid session token' using errcode = 'NG422';
  end if;

  select * into l from ngg_simulation.participant_links where token_hash = p_link_token_hash for update;
  if not found then
    return query select 'not_found'::text, null::uuid, null::timestamptz;
    return;
  end if;

  if not ngg_simulation.consume_quota('link:' || l.id::text, 'redemptions', 60, lim.link_redemptions_per_minute) then
    return query select 'rate_limited'::text, null::uuid, null::timestamptz;
    return;
  end if;

  st := ngg_simulation.link_status(l);
  if st <> 'ok' then
    return query select st, null::uuid, null::timestamptz;
    return;
  end if;

  if ngg_simulation.schema_size_bytes() >= lim.max_schema_bytes then
    return query select 'capacity'::text, null::uuid, null::timestamptz;
    return;
  end if;

  -- Serialise capacity checks so concurrent starts cannot overshoot the limits.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ngg_simulation.session_capacity', 0));

  select count(*),
         count(*) filter (where s.organization_id = l.organization_id),
         count(*) filter (where l.workshop_id is not null and s.workshop_id = l.workshop_id)
    into active_total, active_org, active_workshop
  from ngg_simulation.simulation_sessions s
  where s.status = 'active' and s.last_activity_at > idle_cutoff and s.expires_at > pg_catalog.now();

  if active_total >= lim.max_concurrent_sessions or active_org >= lim.max_concurrent_sessions_per_org then
    return query select 'capacity'::text, null::uuid, null::timestamptz;
    return;
  end if;
  if l.workshop_id is not null then
    select * into w from ngg_simulation.workshops where id = l.workshop_id;
    if active_workshop >= w.capacity then
      return query select 'capacity'::text, null::uuid, null::timestamptz;
      return;
    end if;
  end if;
  if not ngg_simulation.consume_quota('org:' || l.organization_id::text, 'sessions', 86400, lim.max_sessions_per_org_per_day) then
    return query select 'quota'::text, null::uuid, null::timestamptz;
    return;
  end if;

  select * into v from ngg_simulation.simulation_versions where id = l.version_id;
  select * into c from ngg_simulation.character_configs where version_id = l.version_id;
  if not found then
    return query select 'unavailable'::text, null::uuid, null::timestamptz;
    return;
  end if;

  new_expiry := pg_catalog.now() + pg_catalog.make_interval(mins => lim.session_max_duration_minutes);
  insert into ngg_simulation.simulation_sessions
    (organization_id, version_id, link_id, workshop_id, participant_alias, session_token_hash, expires_at)
  values
    (l.organization_id, l.version_id, l.id, l.workshop_id,
     nullif(pg_catalog.btrim(coalesce(p_participant_alias, '')), ''), p_session_token_hash, new_expiry)
  returning id into new_id;

  -- Utterance 1 is the character's opening line.
  insert into ngg_simulation.conversation_messages (session_id, organization_id, turn_number, speaker, content)
  values (new_id, l.organization_id, 1, 'character', c.opening_line);

  update ngg_simulation.participant_links set sessions_started = sessions_started + 1 where id = l.id;

  insert into ngg_simulation.usage_events (organization_id, session_id, event_type)
  values (l.organization_id, new_id, 'session_started');
  perform ngg_simulation.write_audit('session.start', 'simulation_sessions', new_id::text, l.organization_id,
    jsonb_build_object('link_id', l.id, 'version_id', l.version_id));

  return query select 'ok'::text, new_id, new_expiry;
end
$$;

-- -----------------------------------------------------------------------------
-- Participant runtime. The role-play context contains hidden persona fields and rules
-- but no rubric; the evaluation context contains the rubric but no hidden persona.
-- Both return data to the API only; the API never forwards them to the browser.
-- -----------------------------------------------------------------------------
create function ngg_simulation.participant_roleplay_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  sid uuid := ngg_simulation.current_participant_session();
  result jsonb;
begin
  if sid is null then
    raise exception 'participant session required' using errcode = 'NG401';
  end if;
  select jsonb_build_object(
    'locale', v.locale,
    'max_turns', v.max_turns,
    'data_classification', v.data_classification,
    'learner_brief', v.learner_brief,
    'character', jsonb_build_object(
      'name', c.name, 'role_title', c.role_title, 'opening_line', c.opening_line,
      'hidden_persona', c.hidden_persona, 'system_prompt', c.system_prompt),
    'rules', coalesce((
      select jsonb_agg(jsonb_build_object('kind', r.kind, 'text', r.rule_text) order by r.position)
      from ngg_simulation.behavioral_rules r where r.version_id = v.id), '[]'::jsonb)
  ) into result
  from ngg_simulation.simulation_sessions s
  join ngg_simulation.simulation_versions v on v.id = s.version_id
  join ngg_simulation.character_configs c on c.version_id = v.id
  where s.id = sid;
  return result;
end
$$;

create function ngg_simulation.participant_evaluation_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  sid uuid := ngg_simulation.current_participant_session();
  result jsonb;
begin
  if sid is null then
    raise exception 'participant session required' using errcode = 'NG401';
  end if;
  select jsonb_build_object(
    'locale', v.locale,
    'data_classification', v.data_classification,
    'learner_role', v.learner_brief -> 'learnerRole',
    'objectives', v.learner_brief -> 'objectives',
    'criteria', r.criteria,
    'passing_score', r.passing_score,
    'evaluator_instructions', r.evaluator_instructions
  ) into result
  from ngg_simulation.simulation_sessions s
  join ngg_simulation.simulation_versions v on v.id = s.version_id
  join ngg_simulation.evaluation_rubrics r on r.version_id = v.id
  where s.id = sid;
  return result;
end
$$;

-- Records one learner utterance and the character's reply as consecutive turns.
create function ngg_simulation.record_exchange(p_learner_text text, p_character_text text, p_generation jsonb)
returns table (learner_turn integer, character_turn integer, learner_turns_used integer, learner_turns_allowed integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim ngg_simulation.app_limits := ngg_simulation.limits();
  s ngg_simulation.simulation_sessions := ngg_simulation.require_participant_session(true);
  v_max integer;
  last_turn integer;
  learner_count integer;
begin
  if p_learner_text is null or pg_catalog.char_length(pg_catalog.btrim(p_learner_text)) = 0
     or pg_catalog.char_length(p_learner_text) > lim.max_learner_message_chars then
    raise exception 'learner message length out of range' using errcode = 'NG413';
  end if;
  if p_character_text is null or pg_catalog.char_length(pg_catalog.btrim(p_character_text)) = 0
     or pg_catalog.char_length(p_character_text) > lim.max_character_message_chars then
    raise exception 'character message length out of range' using errcode = 'NG413';
  end if;

  select least(v.max_turns, lim.max_turns_per_session) into v_max
  from ngg_simulation.simulation_versions v where v.id = s.version_id;
  select coalesce(max(m.turn_number), 0), count(*) filter (where m.speaker = 'learner')
    into last_turn, learner_count
  from ngg_simulation.conversation_messages m where m.session_id = s.id;
  if learner_count >= v_max then
    raise exception 'turn limit reached' using errcode = 'NG409';
  end if;

  insert into ngg_simulation.conversation_messages (session_id, organization_id, turn_number, speaker, content)
  values (s.id, s.organization_id, last_turn + 1, 'learner', p_learner_text);
  insert into ngg_simulation.conversation_messages (session_id, organization_id, turn_number, speaker, content, generation)
  values (s.id, s.organization_id, last_turn + 2, 'character', p_character_text, p_generation);
  update ngg_simulation.simulation_sessions
    set turn_count = learner_count + 1, last_activity_at = pg_catalog.now()
    where id = s.id;
  insert into ngg_simulation.usage_events (organization_id, session_id, event_type, provider_id, model, simulated)
  values (s.organization_id, s.id, 'exchange', p_generation ->> 'provider', p_generation ->> 'model',
          coalesce((p_generation ->> 'simulated')::boolean, false));

  return query select last_turn + 1, last_turn + 2, learner_count + 1, v_max;
end
$$;

create function ngg_simulation.end_session()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s ngg_simulation.simulation_sessions := ngg_simulation.require_participant_session(false);
begin
  if s.status = 'active' then
    update ngg_simulation.simulation_sessions set status = 'ended', ended_at = pg_catalog.now() where id = s.id;
  end if;
end
$$;

create function ngg_simulation.record_evaluation(
  p_overall_score numeric, p_passed boolean, p_criteria jsonb, p_generation jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s ngg_simulation.simulation_sessions := ngg_simulation.require_participant_session(false);
  new_id uuid;
begin
  if s.status = 'active' then
    update ngg_simulation.simulation_sessions set status = 'ended', ended_at = pg_catalog.now() where id = s.id;
  end if;
  insert into ngg_simulation.evaluation_results (session_id, organization_id, version_id, overall_score, passed, criteria, generation)
  values (s.id, s.organization_id, s.version_id, p_overall_score, p_passed, p_criteria, p_generation)
  returning id into new_id;
  insert into ngg_simulation.usage_events (organization_id, session_id, event_type, provider_id, model, simulated)
  values (s.organization_id, s.id, 'evaluation', p_generation ->> 'provider', p_generation ->> 'model',
          coalesce((p_generation ->> 'simulated')::boolean, false));
  return new_id;
end
$$;

-- AI call accounting (no content). The organisation is taken from the actor.
create function ngg_simulation.record_ai_usage(
  p_provider_id text, p_model text, p_input_tokens integer, p_output_tokens integer, p_simulated boolean
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into ngg_simulation.usage_events (organization_id, session_id, event_type, provider_id, model, input_tokens, output_tokens, simulated)
  select s.organization_id, s.id, 'ai_call', p_provider_id, p_model, p_input_tokens, p_output_tokens, coalesce(p_simulated, false)
  from (select ngg_simulation.current_participant_session() as sid) a
  left join ngg_simulation.simulation_sessions s on s.id = a.sid
$$;

-- -----------------------------------------------------------------------------
-- Administration through the API: platform administrators, and organisation
-- administrators for creator and viewer memberships in their own organisation.
-- The first platform administrator is created once, in the SQL editor, with
-- bootstrap_platform_admin (not executable by the API role).
-- -----------------------------------------------------------------------------
create function ngg_simulation.require_admin(p_org uuid default null)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if ngg_simulation.is_platform_admin() then
    return;
  end if;
  if p_org is not null and ngg_simulation.has_org_role(p_org, array['org_admin']) then
    return;
  end if;
  raise exception 'administrator role required' using errcode = 'NG403';
end
$$;

-- One-time setup of the first platform administrator. Refuses once one exists.
-- Run by the database owner in the SQL editor; never granted to the API role.
create function ngg_simulation.bootstrap_platform_admin(p_user_id uuid, p_display_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from ngg_simulation.profiles where is_platform_admin) then
    raise exception 'a platform administrator already exists; use admin_upsert_profile through the application'
      using errcode = 'NG409';
  end if;
  insert into ngg_simulation.profiles (user_id, display_name, is_platform_admin)
  values (p_user_id, p_display_name, true)
  on conflict (user_id) do update set display_name = excluded.display_name, is_platform_admin = true, status = 'active';
end
$$;

create function ngg_simulation.admin_upsert_profile(p_user_id uuid, p_display_name text, p_is_platform_admin boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform ngg_simulation.require_admin(null);
  insert into ngg_simulation.profiles (user_id, display_name, is_platform_admin, created_by)
  values (p_user_id, p_display_name, coalesce(p_is_platform_admin, false), ngg_simulation.actor_user_id())
  on conflict (user_id) do update
    set display_name = excluded.display_name, is_platform_admin = excluded.is_platform_admin;
end
$$;

create function ngg_simulation.admin_set_profile_status(p_user_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform ngg_simulation.require_admin(null);
  if p_user_id = ngg_simulation.actor_user_id() then
    raise exception 'administrators cannot change their own status' using errcode = 'NG409';
  end if;
  update ngg_simulation.profiles set status = p_status where user_id = p_user_id;
  if not found then
    raise exception 'profile not found' using errcode = 'NG404';
  end if;
end
$$;

create function ngg_simulation.admin_create_organization(p_slug text, p_name text, p_kind text default 'client')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid;
begin
  perform ngg_simulation.require_admin(null);
  insert into ngg_simulation.organizations (slug, name, kind, created_by)
  values (p_slug, p_name, coalesce(p_kind, 'client'), ngg_simulation.actor_user_id())
  returning id into new_id;
  return new_id;
end
$$;

create function ngg_simulation.admin_grant_membership(p_org uuid, p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform ngg_simulation.require_admin(p_org);
  -- Organisation administrators may grant creator and viewer roles only.
  if not ngg_simulation.is_platform_admin() and p_role = 'org_admin' then
    raise exception 'only platform administrators grant org_admin' using errcode = 'NG403';
  end if;
  if not exists (select 1 from ngg_simulation.profiles where user_id = p_user_id and status = 'active') then
    raise exception 'the user has no active NGG Simulation Studio profile' using errcode = 'NG404';
  end if;
  insert into ngg_simulation.organization_memberships (organization_id, user_id, role, created_by)
  values (p_org, p_user_id, p_role, ngg_simulation.actor_user_id())
  on conflict (organization_id, user_id) do update set role = excluded.role;
end
$$;

create function ngg_simulation.admin_revoke_membership(p_org uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_role text;
begin
  perform ngg_simulation.require_admin(p_org);
  select role into target_role from ngg_simulation.organization_memberships
  where organization_id = p_org and user_id = p_user_id;
  if not found then
    raise exception 'membership not found' using errcode = 'NG404';
  end if;
  if not ngg_simulation.is_platform_admin() and target_role = 'org_admin' then
    raise exception 'only platform administrators revoke org_admin' using errcode = 'NG403';
  end if;
  delete from ngg_simulation.organization_memberships where organization_id = p_org and user_id = p_user_id;
end
$$;

-- Capacity overview for administrators.
create function ngg_simulation.capacity_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  lim ngg_simulation.app_limits := ngg_simulation.limits();
begin
  perform ngg_simulation.require_admin(null);
  return jsonb_build_object(
    'schema_bytes', ngg_simulation.schema_size_bytes(),
    'max_schema_bytes', lim.max_schema_bytes,
    'registered_storage_bytes', (
      select coalesce(sum(size_bytes), 0) from (
        select size_bytes from ngg_simulation.knowledge_documents where status <> 'deleted'
        union all
        select size_bytes from ngg_simulation.simulation_assets where status <> 'deleted') s),
    'max_storage_bytes_total', lim.max_storage_bytes_total,
    'active_sessions', (select count(*) from ngg_simulation.simulation_sessions where status = 'active'),
    'max_concurrent_sessions', lim.max_concurrent_sessions
  );
end
$$;

-- -----------------------------------------------------------------------------
-- Retention. Run by the API's scheduled handler; bounded by retention_batch_size.
-- Removes transcripts and evaluation evidence after the retention period, expires idle
-- sessions, and trims usage, audit and quota rows.
-- -----------------------------------------------------------------------------
create function ngg_simulation.apply_retention()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim ngg_simulation.app_limits := ngg_simulation.limits();
  transcript_cutoff timestamptz := pg_catalog.now() - pg_catalog.make_interval(days => lim.transcript_retention_days);
  idle_cutoff timestamptz := pg_catalog.now() - pg_catalog.make_interval(mins => lim.session_idle_timeout_minutes);
  expired_count integer;
  purged_sessions integer;
  deleted_messages integer;
  deleted_usage integer;
  deleted_audit integer;
  deleted_counters integer;
begin
  with expired as (
    update ngg_simulation.simulation_sessions
       set status = 'expired', ended_at = pg_catalog.now()
     where id in (
       select id from ngg_simulation.simulation_sessions
        where status = 'active' and (last_activity_at <= idle_cutoff or expires_at <= pg_catalog.now())
        limit lim.retention_batch_size)
    returning 1)
  select count(*) into expired_count from expired;

  with targets as (
    select id from ngg_simulation.simulation_sessions
     where status <> 'active' and transcript_purged_at is null
       and coalesce(ended_at, last_activity_at) <= transcript_cutoff
     limit lim.retention_batch_size
  ), removed as (
    delete from ngg_simulation.conversation_messages m using targets t where m.session_id = t.id returning 1
  ), redacted as (
    update ngg_simulation.evaluation_results e
       set criteria = coalesce((select jsonb_agg(c - 'evidence' - 'evidenceRefs') from jsonb_array_elements(e.criteria) c), '[]'::jsonb),
           evidence_redacted_at = pg_catalog.now()
      from targets t where e.session_id = t.id
    returning 1
  ), marked as (
    update ngg_simulation.simulation_sessions s
       set transcript_purged_at = pg_catalog.now(), participant_alias = null
      from targets t where s.id = t.id
    returning 1
  )
  select (select count(*) from marked), (select count(*) from removed) into purged_sessions, deleted_messages;

  delete from ngg_simulation.usage_events
   where id in (select id from ngg_simulation.usage_events
                 where occurred_at <= pg_catalog.now() - pg_catalog.make_interval(days => lim.usage_event_retention_days)
                 limit lim.retention_batch_size);
  get diagnostics deleted_usage = row_count;

  perform pg_catalog.set_config('ngg_simulation.retention', 'on', true);
  delete from ngg_simulation.audit_events
   where id in (select id from ngg_simulation.audit_events
                 where occurred_at <= pg_catalog.now() - pg_catalog.make_interval(days => lim.audit_event_retention_days)
                 limit lim.retention_batch_size);
  get diagnostics deleted_audit = row_count;
  perform pg_catalog.set_config('ngg_simulation.retention', '', true);

  delete from ngg_simulation.quota_counters
   where window_start + pg_catalog.make_interval(secs => window_seconds) < pg_catalog.now() - interval '1 day';
  get diagnostics deleted_counters = row_count;

  return jsonb_build_object(
    'sessions_expired', expired_count,
    'transcripts_purged', purged_sessions,
    'messages_deleted', deleted_messages,
    'usage_events_deleted', deleted_usage,
    'audit_events_deleted', deleted_audit,
    'quota_counters_deleted', deleted_counters
  );
end
$$;
