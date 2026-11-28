-- =============================================================================
-- NGG Simulation Studio · migration 10 · Workshop Mode: admission control and scheduling
--
-- Effect on other applications: none. Creates one table and ten functions
-- inside schema ngg_simulation, and adds columns to NGG's own workshops and
-- simulation_sessions tables. No data is changed. Nothing outside schema ngg_simulation is
-- created or altered.
--
-- What it adds:
--   * Workshop configuration: the published version, expected participants, expected
--     duration, a turn limit, the admission policy and rate, evaluation timing, a request
--     budget, and the facilitator's switches (admissions paused, evaluations deferred or
--     released). The existing `capacity` column is the maximum of simultaneous participants.
--   * workshop_admissions: the waiting room. A participant who cannot be admitted yet holds a
--     ticket (only its hash is stored) and keeps their place; tickets are admitted in order of
--     arrival among participants who are still present, under a lock on the workshop row, so
--     concurrent requests can never admit more than the free slots.
--   * Sessions snapshot their turn limit at admission (max_turns): lowering a workshop's limit
--     never shortens a conversation in progress. Sessions also record when feedback was
--     requested and whether the facilitator cancelled it; a finished session without a result
--     is a pending evaluation, so pending work is durable without a job table.
--   * participant_evaluation_gate: whether a participant's feedback may be prepared now
--     (immediately, after dialogue demand decreases, or when the facilitator releases it).
--   * workshop_control and cancel_workshop_evaluations: audited facilitator controls.
--   * session_limits: the database limits that capacity planning must respect.
--   * participant_workshop_budget: the request budget of the participant's workshop, so the
--     API can charge every AI request of the workshop against it.
--   * purge_workshop_tickets: waiting-room tickets are deleted seven days after the workshop
--     ends (run by the scheduled retention job).
--
-- Apply manually after review. On a project where migrations 1-9 are applied, run
-- supabase/bundle/upgrade_20261201120000_workshops.sql.
-- =============================================================================

do $guard$
begin
  if not exists (select 1 from ngg_simulation.schema_migrations where version = '20261130120000') then
    raise exception 'apply migration 20261130120000 (evaluation) first';
  end if;
  if exists (select 1 from ngg_simulation.schema_migrations where version = '20261201120000') then
    raise exception 'migration 20261201120000 was already applied';
  end if;
  if exists (
    select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'ngg_simulation' and c.relname = 'workshop_admissions'
  ) then
    raise exception 'ngg_simulation.workshop_admissions already exists';
  end if;
end
$guard$;
insert into ngg_simulation.schema_migrations (version, name) values ('20261201120000', 'workshops');

-- -----------------------------------------------------------------------------
-- Workshop configuration and the facilitator's switches
-- -----------------------------------------------------------------------------
alter table ngg_simulation.workshops
  add column version_id uuid,
  add column expected_participants integer check (expected_participants between 1 and 500),
  add column expected_duration_minutes integer check (expected_duration_minutes between 5 and 240),
  add column max_turns integer check (max_turns between 2 and 60),
  add column admission_policy text not null default 'open'
    check (admission_policy in ('open', 'gradual', 'manual')),
  add column admission_rate_per_minute integer not null default 5
    check (admission_rate_per_minute between 1 and 60),
  add column admission_paused boolean not null default false,
  add column admit_quota integer not null default 0 check (admit_quota between 0 and 500),
  add column evaluation_timing text not null default 'immediate'
    check (evaluation_timing in ('immediate', 'after_dialogue', 'manual')),
  add column evaluations_paused boolean not null default false,
  add column evaluations_released_at timestamptz,
  add column request_budget integer check (request_budget between 10 and 100000),
  add column opened_at timestamptz,
  add column closed_at timestamptz,
  add constraint workshops_version_fkey foreign key (version_id, organization_id)
    references ngg_simulation.simulation_versions (id, organization_id) on delete restrict;
create index workshops_version_idx on ngg_simulation.workshops (version_id);

alter table ngg_simulation.simulation_sessions
  add column max_turns integer check (max_turns between 1 and 200),
  add column evaluation_requested_at timestamptz,
  add column evaluation_cancelled_at timestamptz;
create index simulation_sessions_workshop_status_idx
  on ngg_simulation.simulation_sessions (workshop_id, status);

-- -----------------------------------------------------------------------------
-- Waiting room
-- -----------------------------------------------------------------------------
create table ngg_simulation.workshop_admissions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  workshop_id uuid not null,
  link_id uuid not null,
  ticket_hash bytea not null unique check (octet_length(ticket_hash) = 32),
  participant_alias text check (char_length(participant_alias) between 1 and 60),
  status text not null default 'waiting' check (status in ('waiting', 'admitted', 'left', 'cancelled')),
  session_id uuid,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  admitted_at timestamptz,
  foreign key (workshop_id, organization_id)
    references ngg_simulation.workshops (id, organization_id) on delete cascade,
  foreign key (link_id, organization_id)
    references ngg_simulation.participant_links (id, organization_id) on delete cascade,
  foreign key (session_id, organization_id)
    references ngg_simulation.simulation_sessions (id, organization_id) on delete set null (session_id),
  unique (id, organization_id)
);
comment on table ngg_simulation.workshop_admissions is
  'Waiting-room tickets of workshop participants (hash only). Written only by workshop_admission and workshop_control; read by organisation members.';
create index workshop_admissions_queue_idx
  on ngg_simulation.workshop_admissions (workshop_id, status, created_at, id);
create index workshop_admissions_org_idx on ngg_simulation.workshop_admissions (organization_id);
create index workshop_admissions_link_idx on ngg_simulation.workshop_admissions (link_id);
create index workshop_admissions_session_idx on ngg_simulation.workshop_admissions (session_id);

-- The admission state of a workshop, as participants and facilitators see it.
create function ngg_simulation.workshop_state(w ngg_simulation.workshops)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when w.status = 'cancelled' then 'cancelled'
    when w.status = 'closed' then 'closed'
    when pg_catalog.now() > w.ends_at then 'expired'
    when w.status = 'planned' or pg_catalog.now() < w.starts_at then 'not_started'
    when w.admission_paused then 'paused'
    else 'open'
  end
$$;

-- Admission to a workshop through its link (anonymous, like start_session). Returns 'admitted'
-- with the new session, or the waiting state with the participant's place in the queue.
create function ngg_simulation.workshop_admission(
  p_link_token_hash bytea, p_ticket_hash bytea, p_session_token_hash bytea, p_participant_alias text
)
returns table (status text, queue_position integer, session_id uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim ngg_simulation.app_limits := ngg_simulation.limits();
  l ngg_simulation.participant_links;
  w ngg_simulation.workshops;
  t ngg_simulation.workshop_admissions;
  st text;
  state text;
  ahead integer;
  active integer;
  active_total integer;
  active_org integer;
  redeemed integer;
  allowance integer;
  admitted_recently integer;
  version_turns integer;
  started record;
  idle_cutoff timestamptz := pg_catalog.now() - pg_catalog.make_interval(mins => lim.session_idle_timeout_minutes);
  present_cutoff timestamptz := pg_catalog.now() - pg_catalog.make_interval(secs => 90);
begin
  if p_ticket_hash is null or pg_catalog.octet_length(p_ticket_hash) <> 32
     or p_session_token_hash is null or pg_catalog.octet_length(p_session_token_hash) <> 32 then
    raise exception 'invalid token' using errcode = 'NG422';
  end if;
  select * into l from ngg_simulation.participant_links pl where pl.token_hash = p_link_token_hash;
  if not found then
    return query select 'not_found'::text, null::integer, null::uuid, null::timestamptz;
    return;
  end if;
  if l.workshop_id is null then
    return query select 'not_workshop'::text, null::integer, null::uuid, null::timestamptz;
    return;
  end if;
  st := ngg_simulation.link_status(l);
  if st in ('revoked', 'expired', 'exhausted', 'unavailable') then
    return query select st, null::integer, null::uuid, null::timestamptz;
    return;
  end if;

  -- One admission decision at a time per workshop: concurrent requests queue here.
  select * into w from ngg_simulation.workshops ws where ws.id = l.workshop_id for update;
  state := ngg_simulation.workshop_state(w);

  select * into t from ngg_simulation.workshop_admissions a where a.ticket_hash = p_ticket_hash;
  if found and t.workshop_id <> w.id then
    raise exception 'ticket belongs to another workshop' using errcode = 'NG409';
  end if;
  if found and t.status = 'admitted' and t.session_id is not null then
    -- The admitted participant asks again (for example the answer was lost): the session's
    -- credential moves to this request, which holds the same ticket.
    update ngg_simulation.simulation_sessions s set session_token_hash = p_session_token_hash
     where s.id = t.session_id;
    return query select 'admitted'::text, null::integer, t.session_id,
      (select s.expires_at from ngg_simulation.simulation_sessions s where s.id = t.session_id);
    return;
  end if;
  if found and t.status = 'cancelled' then
    -- Turned away by the facilitator (cancel_waiting) or by closing the workshop.
    return query select (case when state in ('closed', 'expired', 'cancelled') then 'closed' else 'full' end)::text,
      null::integer, null::uuid, null::timestamptz;
    return;
  end if;

  if not found then
    if state in ('closed', 'expired', 'cancelled') then
      return query select 'closed'::text, null::integer, null::uuid, null::timestamptz;
      return;
    end if;
    if not ngg_simulation.consume_quota('link:' || l.id::text, 'tickets', 60, lim.link_redemptions_per_minute * 3) then
      return query select 'rate_limited'::text, null::integer, null::uuid, null::timestamptz;
      return;
    end if;
    if (select count(*) from ngg_simulation.workshop_admissions a
         where a.workshop_id = w.id and a.status = 'waiting') >= 1000 then
      return query select 'full'::text, null::integer, null::uuid, null::timestamptz;
      return;
    end if;
    insert into ngg_simulation.workshop_admissions
      (organization_id, workshop_id, link_id, ticket_hash, participant_alias)
    values (w.organization_id, w.id, l.id, p_ticket_hash,
            nullif(pg_catalog.btrim(coalesce(p_participant_alias, '')), ''))
    returning * into t;
  elsif t.status = 'left' then
    -- A participant who left and returns joins the end of the queue.
    update ngg_simulation.workshop_admissions a
       set status = 'waiting', created_at = pg_catalog.now(), last_seen_at = pg_catalog.now()
     where a.id = t.id returning * into t;
  else
    -- Each ticket may ask at most as often as a session may make requests: a page that asks
    -- too often is told to slow down and keeps its place.
    if not ngg_simulation.consume_quota('ticket:' || t.id::text, 'polls', 60, lim.requests_per_minute_per_session) then
      return query select 'rate_limited'::text, null::integer, null::uuid, null::timestamptz;
      return;
    end if;
    update ngg_simulation.workshop_admissions a set last_seen_at = pg_catalog.now()
     where a.id = t.id returning * into t;
  end if;

  -- Participants ahead in the queue who are still present (seen in the last 90 seconds).
  select count(*) into ahead
    from ngg_simulation.workshop_admissions a
   where a.workshop_id = w.id and a.status = 'waiting' and a.last_seen_at > present_cutoff
     and (a.created_at, a.id) < (t.created_at, t.id);

  if state in ('closed', 'expired', 'cancelled') then
    return query select 'closed'::text, null::integer, null::uuid, null::timestamptz;
    return;
  end if;
  if state = 'not_started' then
    return query select 'not_started'::text, ahead + 1, null::uuid, null::timestamptz;
    return;
  end if;
  if state = 'paused' then
    return query select 'paused'::text, ahead + 1, null::uuid, null::timestamptz;
    return;
  end if;

  select count(*) filter (where s.workshop_id = w.id),
         count(*),
         count(*) filter (where s.organization_id = w.organization_id)
    into active, active_total, active_org
    from ngg_simulation.simulation_sessions s
   where s.status = 'active'
     and s.last_activity_at > idle_cutoff and s.expires_at > pg_catalog.now();
  -- Places are given in queue order only while start_session can succeed: the database's own
  -- concurrent-session limits and the link's admissions per minute bound the allowance too, so a
  -- place is never taken by whoever happens to ask first.
  select coalesce(sum(q.count), 0)::integer into redeemed
    from ngg_simulation.quota_counters q
   where q.scope = 'link:' || l.id::text and q.metric = 'redemptions' and q.window_seconds = 60
     and q.window_start = pg_catalog.to_timestamp(
           pg_catalog.floor(extract(epoch from pg_catalog.now()) / 60) * 60);
  allowance := greatest(least(w.capacity - active,
                              lim.max_concurrent_sessions - active_total,
                              lim.max_concurrent_sessions_per_org - active_org,
                              lim.link_redemptions_per_minute - redeemed), 0);
  if w.admission_policy = 'gradual' then
    select count(*) into admitted_recently from ngg_simulation.workshop_admissions a
     where a.workshop_id = w.id and a.status = 'admitted'
       and a.admitted_at > pg_catalog.now() - pg_catalog.make_interval(secs => 60);
    allowance := least(allowance, greatest(w.admission_rate_per_minute - admitted_recently, 0));
  elsif w.admission_policy = 'manual' then
    allowance := least(allowance, w.admit_quota);
  end if;
  if ahead >= allowance then
    return query select 'waiting'::text, ahead + 1, null::uuid, null::timestamptz;
    return;
  end if;

  select * into started from ngg_simulation.start_session(p_link_token_hash, p_session_token_hash, t.participant_alias);
  if started.status <> 'ok' then
    return query select (case when started.status in ('capacity', 'rate_limited') then 'waiting'
                              when started.status = 'workshop_closed' then 'closed'
                              else 'full' end)::text,
                        ahead + 1, null::uuid, null::timestamptz;
    return;
  end if;

  select v.max_turns into version_turns from ngg_simulation.simulation_versions v where v.id = l.version_id;
  update ngg_simulation.simulation_sessions s
     set max_turns = least(coalesce(w.max_turns, version_turns), version_turns, lim.max_turns_per_session)
   where s.id = started.session_id;
  update ngg_simulation.workshop_admissions a
     set status = 'admitted', session_id = started.session_id, admitted_at = pg_catalog.now()
   where a.id = t.id;
  if w.admission_policy = 'manual' then
    update ngg_simulation.workshops ws set admit_quota = greatest(ws.admit_quota - 1, 0) where ws.id = w.id;
  end if;
  return query select 'admitted'::text, null::integer, started.session_id, started.expires_at;
end
$$;

-- A waiting participant leaves the queue (anonymous; the ticket is the credential).
create function ngg_simulation.workshop_ticket_leave(p_ticket_hash bytea)
returns void
language sql
security definer
set search_path = ''
as $$
  update ngg_simulation.workshop_admissions set status = 'left'
   where ticket_hash = p_ticket_hash and status = 'waiting'
$$;

-- The workshop state behind a link, for the participant's first page (anonymous).
create function ngg_simulation.workshop_link_state(p_link_token_hash bytea)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select ngg_simulation.workshop_state(w)
    from ngg_simulation.participant_links l
    join ngg_simulation.workshops w on w.id = l.workshop_id
   where l.token_hash = p_link_token_hash
$$;

-- -----------------------------------------------------------------------------
-- Evaluation scheduling
-- -----------------------------------------------------------------------------
-- Whether the current participant's feedback may be prepared now. Records the first request.
create function ngg_simulation.participant_evaluation_gate()
returns table (allowed boolean, reason text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim ngg_simulation.app_limits := ngg_simulation.limits();
  s ngg_simulation.simulation_sessions := ngg_simulation.require_participant_session(false);
  w ngg_simulation.workshops;
  active integer;
begin
  if s.evaluation_requested_at is null then
    update ngg_simulation.simulation_sessions ss set evaluation_requested_at = pg_catalog.now()
     where ss.id = s.id;
  end if;
  if s.evaluation_cancelled_at is not null then
    return query select false, 'cancelled'::text;
    return;
  end if;
  if s.workshop_id is null then
    return query select true, 'immediate'::text;
    return;
  end if;
  select * into w from ngg_simulation.workshops ws where ws.id = s.workshop_id;
  if w.evaluations_paused then
    return query select false, 'paused'::text;
    return;
  end if;
  if w.evaluation_timing = 'immediate' or w.evaluations_released_at is not null then
    return query select true, 'immediate'::text;
    return;
  end if;
  if w.evaluation_timing = 'manual' then
    return query select false, 'facilitator'::text;
    return;
  end if;
  -- after_dialogue: once active conversations drop to a quarter of the simultaneous limit,
  -- or the workshop no longer admits anyone.
  select count(*) into active from ngg_simulation.simulation_sessions ss
   where ss.workshop_id = w.id and ss.status = 'active'
     and ss.last_activity_at > pg_catalog.now() - pg_catalog.make_interval(mins => lim.session_idle_timeout_minutes)
     and ss.expires_at > pg_catalog.now();
  if active <= w.capacity / 4 or ngg_simulation.workshop_state(w) in ('closed', 'expired', 'cancelled') then
    return query select true, 'immediate'::text;
    return;
  end if;
  return query select false, 'after_dialogue'::text;
end
$$;

-- The request budget and turn limit of the current participant's workshop (no row outside a
-- workshop). The turn limit applies to sessions without a snapshot (a restarted session).
create function ngg_simulation.participant_workshop_budget()
returns table (workshop_id uuid, request_budget integer, max_turns integer)
language sql
stable
security definer
set search_path = ''
as $$
  select w.id, w.request_budget, w.max_turns
    from ngg_simulation.simulation_sessions s
    join ngg_simulation.workshops w on w.id = s.workshop_id
   where s.id = ngg_simulation.current_participant_session()
$$;

-- -----------------------------------------------------------------------------
-- Facilitator controls (audited). None of them shortens a conversation in progress.
-- -----------------------------------------------------------------------------
create function ngg_simulation.workshop_control(p_workshop_id uuid, p_action text, p_value integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  w ngg_simulation.workshops;
begin
  select * into w from ngg_simulation.workshops ws where ws.id = p_workshop_id for update;
  if not found or not ngg_simulation.has_org_role(w.organization_id, array['org_admin', 'creator']) then
    raise exception 'workshop not found' using errcode = 'NG404';
  end if;
  if w.status = 'cancelled' or (w.status = 'closed' and p_action not in
       ('defer_evaluations', 'resume_evaluations', 'release_evaluations', 'cancel_waiting', 'set_budget')) then
    raise exception 'the workshop is closed' using errcode = 'NG409';
  end if;
  if p_action in ('admit', 'set_simultaneous', 'set_rate', 'set_budget')
     and (p_value is null or p_value < 1) then
    raise exception 'a positive value is required' using errcode = 'NG422';
  end if;

  if p_action = 'open' then
    if w.version_id is null or w.request_budget is null or w.expected_participants is null then
      raise exception 'the workshop is not configured' using errcode = 'NG409';
    end if;
    update ngg_simulation.workshops set status = 'open', opened_at = coalesce(opened_at, pg_catalog.now())
     where id = w.id;
  elsif p_action = 'pause_admissions' then
    update ngg_simulation.workshops set admission_paused = true where id = w.id;
  elsif p_action = 'resume_admissions' then
    update ngg_simulation.workshops set admission_paused = false where id = w.id;
  elsif p_action = 'close' then
    update ngg_simulation.workshops set status = 'closed', closed_at = pg_catalog.now() where id = w.id;
    update ngg_simulation.workshop_admissions set status = 'cancelled'
     where workshop_id = w.id and status = 'waiting';
  elsif p_action = 'admit' then
    update ngg_simulation.workshops set admit_quota = least(admit_quota + p_value, 500) where id = w.id;
  elsif p_action = 'set_simultaneous' then
    if p_value > 500 then raise exception 'too many' using errcode = 'NG422'; end if;
    update ngg_simulation.workshops set capacity = p_value where id = w.id;
  elsif p_action = 'set_rate' then
    if p_value > 60 then raise exception 'too many' using errcode = 'NG422'; end if;
    update ngg_simulation.workshops set admission_rate_per_minute = p_value where id = w.id;
  elsif p_action = 'set_budget' then
    if p_value < 10 or p_value > 100000 then raise exception 'out of range' using errcode = 'NG422'; end if;
    update ngg_simulation.workshops set request_budget = p_value where id = w.id;
  elsif p_action = 'defer_evaluations' then
    update ngg_simulation.workshops set evaluations_paused = true where id = w.id;
  elsif p_action = 'resume_evaluations' then
    update ngg_simulation.workshops set evaluations_paused = false where id = w.id;
  elsif p_action = 'release_evaluations' then
    update ngg_simulation.workshops
       set evaluations_released_at = pg_catalog.now(), evaluations_paused = false
     where id = w.id;
  elsif p_action = 'cancel_waiting' then
    update ngg_simulation.workshop_admissions set status = 'cancelled'
     where workshop_id = w.id and status = 'waiting';
  else
    raise exception 'unknown action' using errcode = 'NG422';
  end if;
  perform ngg_simulation.write_audit('workshop.' || p_action, 'workshops', w.id::text, w.organization_id,
    jsonb_build_object('value', p_value));
end
$$;

-- Feedback not yet prepared for the workshop's finished sessions is not prepared (all of them,
-- or the listed ones). Conversations in progress are not affected. Returns the number of
-- sessions affected.
create function ngg_simulation.cancel_workshop_evaluations(p_workshop_id uuid, p_session_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  w ngg_simulation.workshops;
  affected integer;
begin
  select * into w from ngg_simulation.workshops ws where ws.id = p_workshop_id;
  if not found or not ngg_simulation.has_org_role(w.organization_id, array['org_admin', 'creator']) then
    raise exception 'workshop not found' using errcode = 'NG404';
  end if;
  update ngg_simulation.simulation_sessions s
     set evaluation_cancelled_at = pg_catalog.now()
   where s.workshop_id = w.id
     and s.status <> 'active'
     and s.evaluation_cancelled_at is null
     and (p_session_ids is null or s.id = any (p_session_ids))
     and not exists (select 1 from ngg_simulation.evaluation_results e where e.session_id = s.id);
  get diagnostics affected = row_count;
  perform ngg_simulation.write_audit('workshop.cancel_evaluations', 'workshops', w.id::text, w.organization_id,
    jsonb_build_object('sessions', affected));
  return affected;
end
$$;

-- The database limits that bound a workshop (for capacity planning; no sensitive values).
create function ngg_simulation.session_limits()
returns table (max_concurrent_sessions integer, max_concurrent_sessions_per_org integer,
               max_sessions_per_org_per_day integer, max_turns_per_session integer,
               requests_per_minute_per_session integer, session_idle_timeout_minutes integer,
               link_redemptions_per_minute integer)
language sql
stable
security definer
set search_path = ''
as $$
  select l.max_concurrent_sessions, l.max_concurrent_sessions_per_org, l.max_sessions_per_org_per_day,
         l.max_turns_per_session, l.requests_per_minute_per_session, l.session_idle_timeout_minutes,
         l.link_redemptions_per_minute
    from ngg_simulation.app_limits l
$$;

-- Waiting-room tickets are deleted seven days after their workshop ends.
create function ngg_simulation.purge_workshop_tickets()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from ngg_simulation.workshop_admissions a
   using ngg_simulation.workshops w
   where w.id = a.workshop_id and w.ends_at < pg_catalog.now() - pg_catalog.make_interval(days => 7);
  get diagnostics removed = row_count;
  return removed;
end
$$;

-- -----------------------------------------------------------------------------
-- Privileges and row level security
-- -----------------------------------------------------------------------------
revoke all on all tables in schema ngg_simulation from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.workshop_state(ngg_simulation.workshops) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.workshop_admission(bytea, bytea, bytea, text) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.workshop_ticket_leave(bytea) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.workshop_link_state(bytea) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.participant_evaluation_gate() from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.participant_workshop_budget() from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.workshop_control(uuid, text, integer) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.cancel_workshop_evaluations(uuid, uuid[]) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.session_limits() from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.purge_workshop_tickets() from public, anon, authenticated, service_role;

grant execute on function ngg_simulation.workshop_state(ngg_simulation.workshops) to ngg_simulation_api;
grant execute on function ngg_simulation.workshop_admission(bytea, bytea, bytea, text) to ngg_simulation_api;
grant execute on function ngg_simulation.workshop_ticket_leave(bytea) to ngg_simulation_api;
grant execute on function ngg_simulation.workshop_link_state(bytea) to ngg_simulation_api;
grant execute on function ngg_simulation.participant_evaluation_gate() to ngg_simulation_api;
grant execute on function ngg_simulation.participant_workshop_budget() to ngg_simulation_api;
grant execute on function ngg_simulation.workshop_control(uuid, text, integer) to ngg_simulation_api;
grant execute on function ngg_simulation.cancel_workshop_evaluations(uuid, uuid[]) to ngg_simulation_api;
grant execute on function ngg_simulation.session_limits() to ngg_simulation_api;
grant execute on function ngg_simulation.purge_workshop_tickets() to ngg_simulation_api;

grant insert (version_id, expected_participants, expected_duration_minutes, max_turns, admission_policy,
              admission_rate_per_minute, evaluation_timing, request_budget)
  on ngg_simulation.workshops to ngg_simulation_api;
grant update (version_id, expected_participants, expected_duration_minutes, max_turns, admission_policy,
              admission_rate_per_minute, evaluation_timing, request_budget)
  on ngg_simulation.workshops to ngg_simulation_api;
grant select (max_turns, evaluation_requested_at, evaluation_cancelled_at)
  on ngg_simulation.simulation_sessions to ngg_simulation_api;
grant select (id, organization_id, workshop_id, link_id, participant_alias, status, session_id, created_at,
              last_seen_at, admitted_at)
  on ngg_simulation.workshop_admissions to ngg_simulation_api;

alter table ngg_simulation.workshop_admissions enable row level security;
create policy workshop_admissions_read on ngg_simulation.workshop_admissions for select to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator', 'viewer'])));
