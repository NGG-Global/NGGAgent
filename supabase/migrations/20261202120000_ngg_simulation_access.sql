-- =============================================================================
-- NGG Simulation Studio · migration 11 · Publishing, secure participant access and branding
--
-- Effect on other applications: none. Creates one table and ten functions inside schema
-- ngg_simulation, and adds columns to NGG's own participant_links and simulation_sessions
-- tables. No data is changed. Nothing outside schema ngg_simulation is created or altered.
--
-- What it adds:
--   * Link options: an optional access code (only a salted hash is stored; failed attempts
--     lock the code for 15 minutes after 20 failures), sign-in required (the participant must
--     be a member of the link's organisation), a limit on conversations in progress through
--     the link, and a restart allowance per link.
--   * enter_link: the one entry point for participants. It checks the code, the sign-in and
--     the link's concurrency under the same advisory lock as start_session, then starts a
--     session ('started') or, for a workshop link, admits through the workshop's waiting room
--     ('admitted', 'waiting', ...).
--   * restart_link_session: a restart within the link's allowance; it keeps the signed-in
--     participant on the new session.
--   * organization_branding: display name, primary colour, welcome and completion messages,
--     a small logo (PNG, JPEG or WebP, at most 200 KB, stored in the table so anonymous
--     participants can see it without storage access) and an organisation's own, shorter
--     transcript retention. Organisation administrators edit it; members read it.
--   * link_access, link_branding, link_logo, participant_branding, participant_logo: what a
--     public client may know about a link (no configuration, no internal identifiers).
--   * unpublish_simulation: retires every published version of a simulation; links stop
--     admitting new participants; sessions already started keep their version.
--   * participant_delete_session: a participant deletes their own conversation, feedback,
--     nickname and session notes.
--   * apply_organization_retention: shorter retention per organisation, run by the job; it
--     also clears session notes of every session whose transcript has been removed.
--
-- Apply manually after review. On a project where migrations 1-10 are applied, run
-- supabase/bundle/upgrade_20261202120000_access.sql.
-- =============================================================================

do $guard$
begin
  if not exists (select 1 from ngg_simulation.schema_migrations where version = '20261201120000') then
    raise exception 'apply migration 20261201120000 (workshops) first';
  end if;
  if exists (select 1 from ngg_simulation.schema_migrations where version = '20261202120000') then
    raise exception 'migration 20261202120000 was already applied';
  end if;
  if exists (
    select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'ngg_simulation' and c.relname = 'organization_branding'
  ) then
    raise exception 'ngg_simulation.organization_branding already exists';
  end if;
end
$guard$;
insert into ngg_simulation.schema_migrations (version, name) values ('20261202120000', 'access');

-- -----------------------------------------------------------------------------
-- Link options and session columns
-- -----------------------------------------------------------------------------
alter table ngg_simulation.participant_links
  add column access_code_hash bytea check (access_code_hash is null or octet_length(access_code_hash) = 32),
  add column access_code_salt bytea check (access_code_salt is null or octet_length(access_code_salt) = 16),
  add column require_sign_in boolean not null default false,
  add column max_concurrent integer check (max_concurrent between 1 and 500),
  add column max_restarts integer check (max_restarts between 0 and 10),
  add constraint participant_links_access_code_pair
    check ((access_code_hash is null) = (access_code_salt is null));

alter table ngg_simulation.simulation_sessions
  add column participant_user_id uuid references ngg_simulation.profiles (user_id) on delete set null,
  add column deleted_by_participant_at timestamptz;
create index simulation_sessions_participant_user_idx
  on ngg_simulation.simulation_sessions (participant_user_id);
create index simulation_sessions_link_status_idx
  on ngg_simulation.simulation_sessions (link_id, status);

-- -----------------------------------------------------------------------------
-- Organisation branding and retention
-- -----------------------------------------------------------------------------
create table ngg_simulation.organization_branding (
  organization_id uuid primary key references ngg_simulation.organizations (id) on delete cascade,
  display_name text check (char_length(display_name) between 1 and 80),
  primary_color text check (primary_color ~ '^#[0-9a-f]{6}$'),
  welcome_message text check (char_length(welcome_message) between 1 and 600),
  completion_message text check (char_length(completion_message) between 1 and 600),
  logo bytea check (logo is null or octet_length(logo) between 1 and 204800),
  logo_mime text check (logo_mime in ('image/png', 'image/jpeg', 'image/webp')),
  logo_updated_at timestamptz,
  transcript_retention_days integer check (transcript_retention_days between 7 and 3650),
  updated_at timestamptz not null default now(),
  updated_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  check ((logo is null) = (logo_mime is null))
);
comment on table ngg_simulation.organization_branding is
  'Participant-facing identity of an organisation (NGG is the default) and its own shorter transcript retention. Organisation administrators write it; members read it; public clients see it only through link_branding and link_logo.';
create index organization_branding_updated_by_idx on ngg_simulation.organization_branding (updated_by);
create trigger organization_branding_touch before update on ngg_simulation.organization_branding
  for each row execute function ngg_simulation.touch_updated_at();

-- -----------------------------------------------------------------------------
-- What a public client may know about a link
-- -----------------------------------------------------------------------------

-- Whether the link needs a code or a sign-in, and the salt to hash a code with.
create function ngg_simulation.link_access(p_link_token_hash bytea)
returns table (status text, requires_code boolean, code_salt bytea, require_sign_in boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select ngg_simulation.link_status(l), l.access_code_hash is not null, l.access_code_salt, l.require_sign_in
    from ngg_simulation.participant_links l
   where l.token_hash = p_link_token_hash
$$;

-- The organisation's participant-facing identity and the effective transcript retention.
create function ngg_simulation.link_branding(p_link_token_hash bytea)
returns table (display_name text, primary_color text, welcome_message text, completion_message text,
               has_logo boolean, logo_updated_at timestamptz, retention_days integer)
language sql
stable
security definer
set search_path = ''
as $$
  select b.display_name, b.primary_color, b.welcome_message, b.completion_message,
         b.logo is not null, b.logo_updated_at,
         least(coalesce(b.transcript_retention_days, lim.transcript_retention_days), lim.transcript_retention_days)
    from ngg_simulation.participant_links l
    cross join ngg_simulation.limits() lim
    left join ngg_simulation.organization_branding b on b.organization_id = l.organization_id
   where l.token_hash = p_link_token_hash and l.revoked_at is null
$$;

create function ngg_simulation.link_logo(p_link_token_hash bytea)
returns table (logo bytea, logo_mime text)
language sql
stable
security definer
set search_path = ''
as $$
  select b.logo, b.logo_mime
    from ngg_simulation.participant_links l
    join ngg_simulation.organization_branding b on b.organization_id = l.organization_id
   where l.token_hash = p_link_token_hash and l.revoked_at is null and b.logo is not null
$$;

-- The logo for the current participant session's organisation.
create function ngg_simulation.participant_logo()
returns table (logo bytea, logo_mime text)
language sql
stable
security definer
set search_path = ''
as $$
  select b.logo, b.logo_mime
    from ngg_simulation.simulation_sessions s
    join ngg_simulation.organization_branding b on b.organization_id = s.organization_id
   where s.id = ngg_simulation.current_participant_session() and b.logo is not null
$$;

-- The same identity for the current participant session (the completion message).
create function ngg_simulation.participant_branding()
returns table (display_name text, primary_color text, welcome_message text, completion_message text,
               has_logo boolean, logo_updated_at timestamptz, retention_days integer,
               max_restarts integer, restarts_left integer, removed boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select b.display_name, b.primary_color, b.welcome_message, b.completion_message,
         b.logo is not null, b.logo_updated_at,
         least(coalesce(b.transcript_retention_days, lim.transcript_retention_days), lim.transcript_retention_days),
         coalesce(l.max_restarts, lim.max_restarts_per_session),
         greatest(coalesce(l.max_restarts, lim.max_restarts_per_session) - s.restart_count, 0),
         s.deleted_by_participant_at is not null
    from ngg_simulation.simulation_sessions s
    cross join ngg_simulation.limits() lim
    left join ngg_simulation.participant_links l on l.id = s.link_id
    left join ngg_simulation.organization_branding b on b.organization_id = s.organization_id
   where s.id = ngg_simulation.current_participant_session()
$$;

-- -----------------------------------------------------------------------------
-- Entering through a link
-- -----------------------------------------------------------------------------
create function ngg_simulation.enter_link(
  p_link_token_hash bytea, p_ticket_hash bytea, p_session_token_hash bytea, p_participant_alias text,
  p_code_hash bytea, p_user_id uuid
)
returns table (status text, queue_position integer, session_id uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim ngg_simulation.app_limits := ngg_simulation.limits();
  l ngg_simulation.participant_links;
  failures integer;
  active_link integer;
  started record;
  idle_cutoff timestamptz := pg_catalog.now() - pg_catalog.make_interval(mins => lim.session_idle_timeout_minutes);
begin
  select * into l from ngg_simulation.participant_links pl where pl.token_hash = p_link_token_hash;
  if not found then
    return query select 'not_found'::text, null::integer, null::uuid, null::timestamptz;
    return;
  end if;

  -- Access code: the token is unguessable; the code is a second secret shared separately.
  if l.access_code_hash is not null then
    select coalesce(sum(q.count), 0)::integer into failures
      from ngg_simulation.quota_counters q
     where q.scope = 'link:' || l.id::text and q.metric = 'code_failures' and q.window_seconds = 900
       and q.window_start = pg_catalog.to_timestamp(
             pg_catalog.floor(extract(epoch from pg_catalog.now()) / 900) * 900);
    if failures >= 20 then
      return query select 'code_locked'::text, null::integer, null::uuid, null::timestamptz;
      return;
    end if;
    if p_code_hash is null then
      return query select 'code_required'::text, null::integer, null::uuid, null::timestamptz;
      return;
    end if;
    if p_code_hash is distinct from l.access_code_hash then
      perform ngg_simulation.consume_quota('link:' || l.id::text, 'code_failures', 900, 1000000);
      return query select 'code_invalid'::text, null::integer, null::uuid, null::timestamptz;
      return;
    end if;
  end if;

  -- Sign-in: the API passes the verified user; membership in the link's organisation is required.
  if l.require_sign_in then
    if p_user_id is null then
      return query select 'sign_in_required'::text, null::integer, null::uuid, null::timestamptz;
      return;
    end if;
    if not exists (
      select 1 from ngg_simulation.organization_memberships m
        join ngg_simulation.profiles p on p.user_id = m.user_id
       where m.organization_id = l.organization_id and m.user_id = p_user_id and p.status = 'active'
    ) then
      return query select 'not_member'::text, null::integer, null::uuid, null::timestamptz;
      return;
    end if;
  end if;

  if l.workshop_id is not null then
    -- A workshop link admits through the waiting room (migration 10).
    select * into started from ngg_simulation.workshop_admission(
      p_link_token_hash, p_ticket_hash, p_session_token_hash, p_participant_alias);
    if started.status = 'admitted' and p_user_id is not null and l.require_sign_in then
      update ngg_simulation.simulation_sessions s set participant_user_id = p_user_id
       where s.id = started.session_id and s.participant_user_id is null;
    end if;
    return query select started.status::text, started.queue_position::integer, started.session_id::uuid,
                        started.expires_at::timestamptz;
    return;
  end if;

  -- The link's own limit on conversations in progress, under start_session's lock (re-entrant
  -- within this transaction), so concurrent starts cannot overshoot it.
  if l.max_concurrent is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ngg_simulation.session_capacity', 0));
    select count(*) into active_link
      from ngg_simulation.simulation_sessions s
     where s.link_id = l.id and s.status = 'active'
       and s.last_activity_at > idle_cutoff and s.expires_at > pg_catalog.now();
    if active_link >= l.max_concurrent then
      return query select 'link_full'::text, null::integer, null::uuid, null::timestamptz;
      return;
    end if;
  end if;

  select * into started from ngg_simulation.start_session(p_link_token_hash, p_session_token_hash, p_participant_alias);
  if started.status = 'ok' then
    if l.require_sign_in then
      update ngg_simulation.simulation_sessions s set participant_user_id = p_user_id where s.id = started.session_id;
    end if;
    return query select 'started'::text, null::integer, started.session_id::uuid, started.expires_at::timestamptz;
    return;
  end if;
  return query select started.status::text, null::integer, null::uuid, null::timestamptz;
end
$$;

-- A restart within the link's allowance (the link's own, or the application's default).
create function ngg_simulation.restart_link_session(p_new_token_hash bytea)
returns table (status text, session_id uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim ngg_simulation.app_limits := ngg_simulation.limits();
  s ngg_simulation.simulation_sessions := ngg_simulation.require_participant_session(false);
  l ngg_simulation.participant_links;
  started record;
begin
  select * into l from ngg_simulation.participant_links pl where pl.id = s.link_id;
  if s.deleted_by_participant_at is not null then
    return query select 'removed'::text, null::uuid, null::timestamptz;
    return;
  end if;
  if s.restart_count >= coalesce(l.max_restarts, lim.max_restarts_per_session) then
    return query select 'restart_limit'::text, null::uuid, null::timestamptz;
    return;
  end if;
  select * into started from ngg_simulation.restart_session(p_new_token_hash);
  if started.status = 'ok' and s.participant_user_id is not null then
    update ngg_simulation.simulation_sessions x set participant_user_id = s.participant_user_id
     where x.id = started.session_id;
  end if;
  return query select started.status::text, started.session_id::uuid, started.expires_at::timestamptz;
end
$$;

-- -----------------------------------------------------------------------------
-- Unpublishing and deletion
-- -----------------------------------------------------------------------------

-- Retires every published version: links stop admitting new participants; sessions already
-- started keep their version and may finish. Publishing again creates a new version.
create function ngg_simulation.unpublish_simulation(p_simulation_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  sim ngg_simulation.simulations;
  retired integer;
begin
  select * into sim from ngg_simulation.simulations x where x.id = p_simulation_id for update;
  if not found or not ngg_simulation.has_org_role(sim.organization_id, array['org_admin', 'creator']) then
    raise exception 'simulation not found' using errcode = 'NG404';
  end if;
  update ngg_simulation.simulation_versions v set status = 'retired'
   where v.simulation_id = sim.id and v.status = 'published';
  get diagnostics retired = row_count;
  if retired = 0 then
    raise exception 'the simulation is not published' using errcode = 'NG409';
  end if;
  update ngg_simulation.simulations x set status = 'draft' where x.id = sim.id and x.status = 'published';
  perform ngg_simulation.write_audit('simulation.unpublish', 'simulations', sim.id::text, sim.organization_id,
    jsonb_build_object('versions', retired));
  return retired;
end
$$;

-- The participant deletes their own conversation and feedback. The session row stays without
-- content (counts and quotas are kept); the participant's link cannot restore it.
create function ngg_simulation.participant_delete_session()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s ngg_simulation.simulation_sessions := ngg_simulation.require_participant_session(false);
begin
  delete from ngg_simulation.conversation_messages m where m.session_id = s.id;
  delete from ngg_simulation.evaluation_results e where e.session_id = s.id;
  update ngg_simulation.simulation_sessions x
     set status = case when x.status = 'active' then 'ended' else x.status end,
         ended_at = coalesce(x.ended_at, pg_catalog.now()),
         completion_reason = coalesce(x.completion_reason, 'participant'),
         participant_alias = null,
         -- The character's state and the model's session notes paraphrase the conversation.
         engine_state = '{}'::jsonb,
         transcript_purged_at = pg_catalog.now(),
         deleted_by_participant_at = pg_catalog.now()
   where x.id = s.id;
  perform ngg_simulation.write_audit('session.participant_delete', 'simulation_sessions', s.id::text,
    s.organization_id, '{}'::jsonb);
end
$$;

-- An organisation's own, shorter transcript retention (the platform's applies otherwise).
create function ngg_simulation.apply_organization_retention()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim ngg_simulation.app_limits := ngg_simulation.limits();
  purged_sessions integer;
  deleted_messages integer;
  cleared_notes integer;
begin
  with targets as (
    select s.id from ngg_simulation.simulation_sessions s
      join ngg_simulation.organization_branding b on b.organization_id = s.organization_id
     where b.transcript_retention_days is not null
       and b.transcript_retention_days < lim.transcript_retention_days
       and s.status <> 'active' and s.transcript_purged_at is null
       and coalesce(s.ended_at, s.last_activity_at)
           <= pg_catalog.now() - pg_catalog.make_interval(days => b.transcript_retention_days)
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
       set transcript_purged_at = pg_catalog.now(), participant_alias = null,
           engine_state = '{}'::jsonb
      from targets t where s.id = t.id
    returning 1
  )
  select (select count(*) from marked), (select count(*) from removed) into purged_sessions, deleted_messages;

  -- The character's state and the model's session notes paraphrase the conversation, so they
  -- go wherever the transcript has gone, including transcripts removed by apply_retention().
  with stale as (
    select s.id from ngg_simulation.simulation_sessions s
     where s.transcript_purged_at is not null and s.engine_state <> '{}'::jsonb
     limit lim.retention_batch_size
  )
  update ngg_simulation.simulation_sessions s
     set engine_state = '{}'::jsonb
    from stale t where s.id = t.id;
  get diagnostics cleared_notes = row_count;

  return jsonb_build_object('organization_sessions_purged', purged_sessions,
                            'organization_messages_deleted', deleted_messages,
                            'session_notes_cleared', cleared_notes);
end
$$;

-- -----------------------------------------------------------------------------
-- Privileges and row level security
-- -----------------------------------------------------------------------------
revoke all on all tables in schema ngg_simulation from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.link_access(bytea) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.link_branding(bytea) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.link_logo(bytea) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.participant_branding() from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.participant_logo() from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.enter_link(bytea, bytea, bytea, text, bytea, uuid) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.restart_link_session(bytea) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.unpublish_simulation(uuid) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.participant_delete_session() from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.apply_organization_retention() from public, anon, authenticated, service_role;

grant execute on function ngg_simulation.link_access(bytea) to ngg_simulation_api;
grant execute on function ngg_simulation.link_branding(bytea) to ngg_simulation_api;
grant execute on function ngg_simulation.link_logo(bytea) to ngg_simulation_api;
grant execute on function ngg_simulation.participant_branding() to ngg_simulation_api;
grant execute on function ngg_simulation.participant_logo() to ngg_simulation_api;
grant execute on function ngg_simulation.enter_link(bytea, bytea, bytea, text, bytea, uuid) to ngg_simulation_api;
grant execute on function ngg_simulation.restart_link_session(bytea) to ngg_simulation_api;
grant execute on function ngg_simulation.unpublish_simulation(uuid) to ngg_simulation_api;
grant execute on function ngg_simulation.participant_delete_session() to ngg_simulation_api;
grant execute on function ngg_simulation.apply_organization_retention() to ngg_simulation_api;

-- Link options are written when a link is created. The code hash is never readable; the salt
-- alone reveals nothing and tells the studio that a link has a code.
grant insert (access_code_hash, access_code_salt, require_sign_in, max_concurrent, max_restarts)
  on ngg_simulation.participant_links to ngg_simulation_api;
grant select (access_code_salt, require_sign_in, max_concurrent, max_restarts)
  on ngg_simulation.participant_links to ngg_simulation_api;
grant select (participant_user_id, deleted_by_participant_at)
  on ngg_simulation.simulation_sessions to ngg_simulation_api;

grant select, delete on ngg_simulation.organization_branding to ngg_simulation_api;
grant insert (organization_id, display_name, primary_color, welcome_message, completion_message, logo,
              logo_mime, logo_updated_at, transcript_retention_days, updated_by)
  on ngg_simulation.organization_branding to ngg_simulation_api;
grant update (display_name, primary_color, welcome_message, completion_message, logo, logo_mime,
              logo_updated_at, transcript_retention_days, updated_by)
  on ngg_simulation.organization_branding to ngg_simulation_api;

alter table ngg_simulation.organization_branding enable row level security;
create policy organization_branding_read on ngg_simulation.organization_branding for select to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator', 'viewer'])));
create policy organization_branding_insert on ngg_simulation.organization_branding for insert to ngg_simulation_api
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin'])));
create policy organization_branding_update on ngg_simulation.organization_branding for update to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin'])))
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin'])));
create policy organization_branding_delete on ngg_simulation.organization_branding for delete to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin'])));
