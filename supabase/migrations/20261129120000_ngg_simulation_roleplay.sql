-- =============================================================================
-- NGG Simulation Studio · migration 8 · role-play engine: published versions and live sessions
--
-- Effect on other applications: none. Creates one table and eleven functions inside schema
-- ngg_simulation, adds columns to NGG's own app_limits, simulation_sessions,
-- conversation_messages and evaluation_results tables, and relaxes NOT NULL on two
-- evaluation_results columns (qualitative reports have no score). No data is changed.
-- Nothing outside schema ngg_simulation is created or altered.
--
-- What it adds:
--   * version_definitions: the audience-separated snapshot of a published version. The
--     character projection (persona, scenario, hidden information, behaviour, dynamics,
--     designer instructions, character knowledge) and the evaluator projection (criteria,
--     anchors, critical mistakes, evaluator instructions and knowledge) are separate columns,
--     read by separate functions, so neither engine can receive the other's content.
--     Immutable once the version is published (the existing guard_version_children trigger).
--   * Session state: the character's validated state, the completion reason and outcome,
--     restarts (with a per-session limit), and an idempotency key per participant message so a
--     retried request after a network interruption never produces a second reply.
--   * Participant functions: link preview with ids, the character and evaluator projections
--     of the session's version, knowledge search scoped to that version's assignments and the
--     requested audience, record_turn, finish_session, restart_session and
--     record_session_report. Participants never read documents, projections or other
--     sessions directly; the API calls these functions with the session's token.
--
-- Apply manually after review. On a project where migrations 1-7 are applied, run
-- supabase/bundle/upgrade_20261129120000_roleplay.sql.
-- =============================================================================

do $guard$
begin
  if not exists (select 1 from ngg_simulation.schema_migrations where version = '20261128120000') then
    raise exception 'apply migration 20261128120000 (knowledge) first';
  end if;
  if exists (select 1 from ngg_simulation.schema_migrations where version = '20261129120000') then
    raise exception 'migration 20261129120000 was already applied';
  end if;
  if exists (
    select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'ngg_simulation' and c.relname = 'version_definitions'
  ) then
    raise exception 'ngg_simulation.version_definitions already exists';
  end if;
end
$guard$;
insert into ngg_simulation.schema_migrations (version, name) values ('20261129120000', 'roleplay');

-- -----------------------------------------------------------------------------
-- Limits
-- -----------------------------------------------------------------------------
alter table ngg_simulation.app_limits
  add column max_restarts_per_session integer not null default 2
    check (max_restarts_per_session between 0 and 10);

-- -----------------------------------------------------------------------------
-- Published version snapshots, separated by audience
-- -----------------------------------------------------------------------------
create table ngg_simulation.version_definitions (
  version_id uuid primary key,
  organization_id uuid not null,
  schema_version integer not null check (schema_version between 1 and 1000),
  character jsonb not null
    check (jsonb_typeof(character) = 'object' and pg_column_size(character) <= 262144),
  evaluator jsonb not null
    check (jsonb_typeof(evaluator) = 'object' and pg_column_size(evaluator) <= 262144),
  created_at timestamptz not null default now(),
  foreign key (version_id, organization_id)
    references ngg_simulation.simulation_versions (id, organization_id) on delete cascade
);
comment on table ngg_simulation.version_definitions is
  'Audience-separated snapshot of a version: character projection and evaluator projection. Editors only; participants reach each projection only through its own function.';
create index version_definitions_org_idx on ngg_simulation.version_definitions (organization_id);
create trigger version_definitions_guard before insert or update or delete on ngg_simulation.version_definitions
  for each row execute function ngg_simulation.guard_version_children();

-- -----------------------------------------------------------------------------
-- Session state, completion, restarts and idempotency
-- -----------------------------------------------------------------------------
alter table ngg_simulation.simulation_sessions
  add column engine_state jsonb not null default '{}'::jsonb
    check (jsonb_typeof(engine_state) = 'object' and pg_column_size(engine_state) <= 32768),
  add column completion_reason text
    check (completion_reason in ('participant', 'turn_limit', 'time_limit', 'character', 'threshold', 'restarted', 'expired')),
  add column outcome text check (outcome in ('agreement', 'no_agreement', 'breakdown')),
  add column restarted_from uuid references ngg_simulation.simulation_sessions (id) on delete set null,
  add column restart_count integer not null default 0 check (restart_count between 0 and 10);
create index simulation_sessions_restarted_from_idx on ngg_simulation.simulation_sessions (restarted_from);

alter table ngg_simulation.conversation_messages
  add column request_key text check (request_key ~ '^[A-Za-z0-9-]{8,64}$');
create unique index conversation_messages_request_key_idx
  on ngg_simulation.conversation_messages (session_id, request_key);

alter table ngg_simulation.evaluation_results
  alter column overall_score drop not null,
  alter column passed drop not null,
  add column report jsonb check (report is null or (jsonb_typeof(report) = 'object' and pg_column_size(report) <= 65536));

-- -----------------------------------------------------------------------------
-- Link preview with ids (anonymous, like preview_link)
-- -----------------------------------------------------------------------------
create function ngg_simulation.link_preview(p_token_hash bytea)
returns table (status text, link_id uuid, version_id uuid, learner_brief jsonb, locale text, title text,
               summary text, estimated_minutes integer, max_turns integer, time_limit_minutes integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l ngg_simulation.participant_links;
  v ngg_simulation.simulation_versions;
  d ngg_simulation.version_definitions;
  st text;
begin
  select * into l from ngg_simulation.participant_links where token_hash = p_token_hash;
  if not found then
    return query select 'not_found'::text, null::uuid, null::uuid, null::jsonb, null::text, null::text,
                        null::text, null::integer, null::integer, null::integer;
    return;
  end if;
  st := ngg_simulation.link_status(l);
  if st <> 'ok' then
    return query select st, l.id, null::uuid, null::jsonb, null::text, null::text,
                        null::text, null::integer, null::integer, null::integer;
    return;
  end if;
  select * into v from ngg_simulation.simulation_versions sv where sv.id = l.version_id;
  select * into d from ngg_simulation.version_definitions vd where vd.version_id = l.version_id;
  return query select 'ok'::text, l.id, v.id, v.learner_brief, v.locale, v.title, v.summary,
                      v.estimated_minutes, v.max_turns,
                      nullif(d.character #>> '{dynamics,completion,timeLimitMinutes}', '')::integer;
end
$$;

-- -----------------------------------------------------------------------------
-- Participant runtime: one projection per audience
-- -----------------------------------------------------------------------------
create function ngg_simulation.participant_character_definition()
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
    'version_id', v.id,
    'link_id', s.link_id,
    'data_classification', v.data_classification,
    'learner_brief', v.learner_brief,
    'character', d.character
  ) into result
  from ngg_simulation.simulation_sessions s
  join ngg_simulation.simulation_versions v on v.id = s.version_id
  join ngg_simulation.version_definitions d on d.version_id = v.id
  where s.id = sid;
  return result;
end
$$;

create function ngg_simulation.participant_evaluator_definition()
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
    'version_id', v.id,
    'data_classification', v.data_classification,
    'evaluator', d.evaluator
  ) into result
  from ngg_simulation.simulation_sessions s
  join ngg_simulation.simulation_versions v on v.id = s.version_id
  join ngg_simulation.version_definitions d on d.version_id = v.id
  where s.id = sid;
  return result;
end
$$;

-- Knowledge for the session's version and one audience only: the character's search never
-- reaches evaluator knowledge bases and vice versa. Returns passages for the prompt; the API
-- never forwards them to the participant.
create function ngg_simulation.participant_search_knowledge(p_audience text, p_query text, p_limit integer)
returns table (
  chunk_id uuid, knowledge_base_id uuid, source_id uuid, source_title text, version_id uuid,
  version_no integer, ordinal integer, heading text, content text, rank real
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  sid uuid := ngg_simulation.current_participant_session();
  s ngg_simulation.simulation_sessions;
  v ngg_simulation.simulation_versions;
  d ngg_simulation.version_definitions;
  ids uuid[];
begin
  if sid is null then
    raise exception 'participant session required' using errcode = 'NG401';
  end if;
  if p_audience not in ('character', 'evaluator') then
    raise exception 'unknown audience' using errcode = 'NG422';
  end if;
  select * into s from ngg_simulation.simulation_sessions ss where ss.id = sid;
  select * into v from ngg_simulation.simulation_versions sv where sv.id = s.version_id;
  select * into d from ngg_simulation.version_definitions vd where vd.version_id = s.version_id;
  select coalesce(array_agg(k.knowledge_base_id), '{}') into ids
  from ngg_simulation.simulation_version_knowledge k
  where k.version_id = s.version_id
    and k.organization_id = s.organization_id
    and k.knowledge_base_id::text in (
      select jsonb_array_elements_text(
        case p_audience
          when 'character' then d.character #> '{knowledge,character}'
          else d.evaluator #> '{knowledge,evaluator}'
        end)
    );
  if pg_catalog.cardinality(ids) = 0 then
    return;
  end if;
  return query
    with q as (select ngg_simulation.kb_query(p_query) as tsq)
    select c.id, c.knowledge_base_id, src.id, src.title, kv.id, kv.version_no, c.ordinal, c.heading, c.content,
           pg_catalog.ts_rank_cd(c.search_vector, q.tsq, 1)
    from q
    join ngg_simulation.knowledge_chunks c on c.search_vector @@ q.tsq
    join ngg_simulation.knowledge_sources src
      on src.id = c.source_id and src.organization_id = c.organization_id and src.current_version_id = c.version_id
    join ngg_simulation.knowledge_versions kv on kv.id = c.version_id and kv.organization_id = c.organization_id
    join ngg_simulation.knowledge_bases kb on kb.id = c.knowledge_base_id and kb.organization_id = c.organization_id
    where q.tsq is not null
      and c.organization_id = s.organization_id
      and c.knowledge_base_id = any (ids)
      and kb.status = 'active'
      and src.status = 'active'
      and kv.status = 'ready'
      and src.data_classification = v.data_classification
    order by 10 desc, c.source_id, c.ordinal
    limit least(greatest(coalesce(p_limit, 10), 1), 20);
end
$$;

-- One participant message and the character's reply, stored together with the validated
-- state. A request key already stored returns the stored exchange (replayed = true), so a
-- retry after a lost response never generates or stores a second reply.
create function ngg_simulation.record_turn(
  p_request_key text, p_learner_text text, p_character_text text, p_generation jsonb,
  p_state jsonb, p_completion_reason text, p_outcome text
)
returns table (learner_turn integer, character_turn integer, learner_turns_used integer,
               learner_turns_allowed integer, replayed boolean, session_status text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim ngg_simulation.app_limits := ngg_simulation.limits();
  s ngg_simulation.simulation_sessions := ngg_simulation.require_participant_session(false);
  existing ngg_simulation.conversation_messages;
  v_max integer;
  last_turn integer;
  learner_count integer;
  new_status text := 'active';
begin
  if p_request_key is null or p_request_key !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'invalid request key' using errcode = 'NG422';
  end if;
  select least(v.max_turns, lim.max_turns_per_session) into v_max
  from ngg_simulation.simulation_versions v where v.id = s.version_id;

  select * into existing from ngg_simulation.conversation_messages m
  where m.session_id = s.id and m.request_key = p_request_key;
  if found then
    return query select existing.turn_number, existing.turn_number + 1, s.turn_count, v_max, true, s.status;
    return;
  end if;
  if s.status <> 'active' then
    raise exception 'session is no longer active' using errcode = 'NG410';
  end if;

  if p_learner_text is null or pg_catalog.char_length(pg_catalog.btrim(p_learner_text)) = 0
     or pg_catalog.char_length(p_learner_text) > lim.max_learner_message_chars then
    raise exception 'learner message length out of range' using errcode = 'NG413';
  end if;
  if p_character_text is null or pg_catalog.char_length(pg_catalog.btrim(p_character_text)) = 0
     or pg_catalog.char_length(p_character_text) > lim.max_character_message_chars then
    raise exception 'character message length out of range' using errcode = 'NG413';
  end if;
  if p_state is null or jsonb_typeof(p_state) <> 'object' or pg_catalog.pg_column_size(p_state) > 32768 then
    raise exception 'invalid state' using errcode = 'NG422';
  end if;
  if p_completion_reason is not null
     and p_completion_reason not in ('turn_limit', 'time_limit', 'character', 'threshold') then
    raise exception 'invalid completion reason' using errcode = 'NG422';
  end if;
  if p_outcome is not null and (p_completion_reason is null or p_outcome not in ('agreement', 'no_agreement', 'breakdown')) then
    raise exception 'invalid outcome' using errcode = 'NG422';
  end if;

  select coalesce(max(m.turn_number), 0), count(*) filter (where m.speaker = 'learner')
    into last_turn, learner_count
  from ngg_simulation.conversation_messages m where m.session_id = s.id;
  if learner_count >= v_max then
    raise exception 'turn limit reached' using errcode = 'NG409';
  end if;

  insert into ngg_simulation.conversation_messages (session_id, organization_id, turn_number, speaker, content, request_key)
  values (s.id, s.organization_id, last_turn + 1, 'learner', p_learner_text, p_request_key);
  insert into ngg_simulation.conversation_messages (session_id, organization_id, turn_number, speaker, content, generation)
  values (s.id, s.organization_id, last_turn + 2, 'character', p_character_text, p_generation);

  if p_completion_reason is not null then
    new_status := 'ended';
  end if;
  update ngg_simulation.simulation_sessions
    set turn_count = learner_count + 1,
        last_activity_at = pg_catalog.now(),
        engine_state = p_state,
        status = new_status,
        ended_at = case when new_status = 'ended' then pg_catalog.now() else ended_at end,
        completion_reason = p_completion_reason,
        outcome = p_outcome
    where id = s.id;
  insert into ngg_simulation.usage_events (organization_id, session_id, event_type, provider_id, model, simulated)
  values (s.organization_id, s.id, 'exchange', p_generation ->> 'provider', p_generation ->> 'model',
          coalesce((p_generation ->> 'simulated')::boolean, false));

  return query select last_turn + 1, last_turn + 2, learner_count + 1, v_max, false, new_status;
end
$$;

-- Ends an active session (the participant's choice, or the time limit checked by the API).
create function ngg_simulation.finish_session(p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  s ngg_simulation.simulation_sessions := ngg_simulation.require_participant_session(false);
begin
  if p_reason not in ('participant', 'time_limit') then
    raise exception 'invalid completion reason' using errcode = 'NG422';
  end if;
  if s.status = 'active' then
    update ngg_simulation.simulation_sessions
      set status = 'ended', ended_at = pg_catalog.now(), completion_reason = p_reason
      where id = s.id;
    return 'ended';
  end if;
  return s.status;
end
$$;

-- Starts the same simulation again from the participant's current session. A restart does not
-- use another of the link's sessions, but it is limited per session chain and is subject to
-- the same capacity limits as a new session.
create function ngg_simulation.restart_session(p_new_token_hash bytea)
returns table (status text, session_id uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim ngg_simulation.app_limits := ngg_simulation.limits();
  s ngg_simulation.simulation_sessions := ngg_simulation.require_participant_session(false);
  l ngg_simulation.participant_links;
  c ngg_simulation.character_configs;
  st text;
  active_total integer;
  active_org integer;
  new_id uuid;
  new_expiry timestamptz;
  idle_cutoff timestamptz := pg_catalog.now() - pg_catalog.make_interval(mins => lim.session_idle_timeout_minutes);
begin
  if p_new_token_hash is null or pg_catalog.octet_length(p_new_token_hash) <> 32 then
    raise exception 'invalid session token' using errcode = 'NG422';
  end if;
  if s.restart_count >= lim.max_restarts_per_session then
    return query select 'restart_limit'::text, null::uuid, null::timestamptz;
    return;
  end if;
  select * into l from ngg_simulation.participant_links where id = s.link_id for update;
  st := ngg_simulation.link_status(l);
  if st not in ('ok', 'exhausted') then
    return query select st, null::uuid, null::timestamptz;
    return;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ngg_simulation.session_capacity', 0));
  select count(*), count(*) filter (where x.organization_id = s.organization_id)
    into active_total, active_org
  from ngg_simulation.simulation_sessions x
  where x.status = 'active' and x.id <> s.id and x.last_activity_at > idle_cutoff and x.expires_at > pg_catalog.now();
  if active_total >= lim.max_concurrent_sessions or active_org >= lim.max_concurrent_sessions_per_org then
    return query select 'capacity'::text, null::uuid, null::timestamptz;
    return;
  end if;

  select * into c from ngg_simulation.character_configs where version_id = s.version_id;
  if not found then
    return query select 'unavailable'::text, null::uuid, null::timestamptz;
    return;
  end if;

  if s.status = 'active' then
    update ngg_simulation.simulation_sessions
      set status = 'ended', ended_at = pg_catalog.now(), completion_reason = 'restarted'
      where id = s.id;
  end if;

  new_expiry := pg_catalog.now() + pg_catalog.make_interval(mins => lim.session_max_duration_minutes);
  insert into ngg_simulation.simulation_sessions
    (organization_id, version_id, link_id, workshop_id, participant_alias, session_token_hash, expires_at,
     restarted_from, restart_count)
  values
    (s.organization_id, s.version_id, s.link_id, s.workshop_id, s.participant_alias, p_new_token_hash, new_expiry,
     s.id, s.restart_count + 1)
  returning id into new_id;
  insert into ngg_simulation.conversation_messages (session_id, organization_id, turn_number, speaker, content)
  values (new_id, s.organization_id, 1, 'character', c.opening_line);
  insert into ngg_simulation.usage_events (organization_id, session_id, event_type)
  values (s.organization_id, new_id, 'session_started');
  perform ngg_simulation.write_audit('session.restart', 'simulation_sessions', new_id::text, s.organization_id,
    jsonb_build_object('restarted_from', s.id, 'version_id', s.version_id));

  return query select 'ok'::text, new_id, new_expiry;
end
$$;

-- The participant's feedback report. Idempotent: a session has at most one report, and a
-- second call returns the existing one's id.
create function ngg_simulation.record_session_report(
  p_report jsonb, p_overall_score numeric, p_passed boolean, p_criteria jsonb, p_generation jsonb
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
  if p_report is null or jsonb_typeof(p_report) <> 'object' then
    raise exception 'invalid report' using errcode = 'NG422';
  end if;
  select id into new_id from ngg_simulation.evaluation_results where session_id = s.id;
  if found then
    return new_id;
  end if;
  if s.status = 'active' then
    update ngg_simulation.simulation_sessions
      set status = 'ended', ended_at = pg_catalog.now(), completion_reason = 'participant'
      where id = s.id;
  end if;
  insert into ngg_simulation.evaluation_results
    (session_id, organization_id, version_id, overall_score, passed, criteria, report, generation)
  values (s.id, s.organization_id, s.version_id, p_overall_score, p_passed, coalesce(p_criteria, '[]'::jsonb),
          p_report, p_generation)
  returning id into new_id;
  insert into ngg_simulation.usage_events (organization_id, session_id, event_type, provider_id, model, simulated)
  values (s.organization_id, s.id, 'evaluation', p_generation ->> 'provider', p_generation ->> 'model',
          coalesce((p_generation ->> 'simulated')::boolean, false));
  return new_id;
end
$$;

-- -----------------------------------------------------------------------------
-- Privileges and row level security
-- -----------------------------------------------------------------------------
revoke all on all tables in schema ngg_simulation from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.link_preview(bytea) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.participant_character_definition() from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.participant_evaluator_definition() from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.participant_search_knowledge(text, text, integer) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.record_turn(text, text, text, jsonb, jsonb, text, text) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.finish_session(text) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.restart_session(bytea) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.record_session_report(jsonb, numeric, boolean, jsonb, jsonb) from public, anon, authenticated, service_role;

grant execute on function ngg_simulation.link_preview(bytea) to ngg_simulation_api;
grant execute on function ngg_simulation.participant_character_definition() to ngg_simulation_api;
grant execute on function ngg_simulation.participant_evaluator_definition() to ngg_simulation_api;
grant execute on function ngg_simulation.participant_search_knowledge(text, text, integer) to ngg_simulation_api;
grant execute on function ngg_simulation.record_turn(text, text, text, jsonb, jsonb, text, text) to ngg_simulation_api;
grant execute on function ngg_simulation.finish_session(text) to ngg_simulation_api;
grant execute on function ngg_simulation.restart_session(bytea) to ngg_simulation_api;
grant execute on function ngg_simulation.record_session_report(jsonb, numeric, boolean, jsonb, jsonb) to ngg_simulation_api;

grant select on ngg_simulation.version_definitions to ngg_simulation_api;
grant insert (version_id, organization_id, schema_version, character, evaluator)
  on ngg_simulation.version_definitions to ngg_simulation_api;
grant select (engine_state, completion_reason, outcome, restarted_from, restart_count)
  on ngg_simulation.simulation_sessions to ngg_simulation_api;

alter table ngg_simulation.version_definitions enable row level security;
create policy version_definitions_editors on ngg_simulation.version_definitions for all to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])))
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
