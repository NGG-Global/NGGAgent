-- =============================================================================
-- NGG Simulation Studio · migration 9 · evidence-based evaluation: reviews and retention
--
-- Effect on other applications: none. Creates one table, five functions and one trigger inside
-- schema ngg_simulation, and adds columns and a unique constraint to NGG's own
-- evaluation_results table. No data is changed. Nothing outside schema ngg_simulation is
-- created or altered.
--
-- What it adds:
--   * evaluation_results.evaluator_version: generated from the stored report, so every result
--     records which evaluator version produced it (reports from before this migration have
--     none and are read as the Phase 7 version).
--   * Human review with audit history. evaluation_reviews is append-only: each review stores
--     the reviewer, a required reason, the list of changes and the full report after the
--     change. evaluation_results keeps the effective report (what participants see) and, from
--     the first review on, the original AI report in original_report. A review must name the
--     revision it was based on; a review based on an older revision is refused (NG409), so two
--     reviewers never overwrite each other silently. Organisation administrators and creators
--     may review; participants never see reviewers or reasons.
--   * store_session_evaluation: creators and administrators can produce the feedback for a
--     finished session the participant never opened, or after a failed attempt. Idempotent:
--     a session has at most one result.
--   * redact_report_evidence: run by the scheduled job after apply_retention. Once a session's
--     transcript is deleted under the retention policy, quotations are removed from its
--     report, original report and review copies as well (scores and explanations are kept).
--
-- Apply manually after review. On a project where migrations 1-8 are applied, run
-- supabase/bundle/upgrade_20261130120000_evaluation.sql.
-- =============================================================================

do $guard$
begin
  if not exists (select 1 from ngg_simulation.schema_migrations where version = '20261129120000') then
    raise exception 'apply migration 20261129120000 (roleplay) first';
  end if;
  if exists (select 1 from ngg_simulation.schema_migrations where version = '20261130120000') then
    raise exception 'migration 20261130120000 was already applied';
  end if;
  if exists (
    select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'ngg_simulation' and c.relname = 'evaluation_reviews'
  ) then
    raise exception 'ngg_simulation.evaluation_reviews already exists';
  end if;
end
$guard$;
insert into ngg_simulation.schema_migrations (version, name) values ('20261130120000', 'evaluation');

-- -----------------------------------------------------------------------------
-- Results: evaluator version, original report, review state, evidence redaction
-- -----------------------------------------------------------------------------
alter table ngg_simulation.evaluation_results
  add column evaluator_version text generated always as (report ->> 'evaluatorVersion') stored,
  add column original_report jsonb
    check (original_report is null or (jsonb_typeof(original_report) = 'object' and pg_column_size(original_report) <= 65536)),
  add column review_revision integer not null default 0 check (review_revision between 0 and 1000),
  add column reviewed_at timestamptz,
  add column report_redacted_at timestamptz,
  add constraint evaluation_results_id_org_key unique (id, organization_id);

-- -----------------------------------------------------------------------------
-- Review history (append-only)
-- -----------------------------------------------------------------------------
create table ngg_simulation.evaluation_reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  evaluation_id uuid not null,
  revision integer not null check (revision between 1 and 1000),
  reviewer_user_id uuid references ngg_simulation.profiles (user_id) on delete set null,
  reason text not null check (char_length(reason) between 3 and 1000),
  changes jsonb not null
    check (jsonb_typeof(changes) = 'array' and jsonb_array_length(changes) between 1 and 60
           and pg_column_size(changes) <= 16384),
  report jsonb not null check (jsonb_typeof(report) = 'object' and pg_column_size(report) <= 65536),
  created_at timestamptz not null default now(),
  foreign key (evaluation_id, organization_id)
    references ngg_simulation.evaluation_results (id, organization_id) on delete cascade,
  unique (evaluation_id, revision),
  unique (id, organization_id)
);
comment on table ngg_simulation.evaluation_reviews is
  'Append-only history of human reviews of an evaluation: reviewer, reason, changes and the resulting report. Written only by review_session_evaluation; read by organisation administrators and creators.';
create index evaluation_reviews_org_idx on ngg_simulation.evaluation_reviews (organization_id);
create index evaluation_reviews_reviewer_idx on ngg_simulation.evaluation_reviews (reviewer_user_id);

create function ngg_simulation.guard_review_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_catalog.current_setting('ngg_simulation.retention', true) is distinct from 'on' then
    raise exception 'evaluation reviews are append-only' using errcode = 'NG409';
  end if;
  return new;
end
$$;
create trigger evaluation_reviews_append_only before update on ngg_simulation.evaluation_reviews
  for each row execute function ngg_simulation.guard_review_append_only();

-- -----------------------------------------------------------------------------
-- Creator-run evaluation of a finished session
-- -----------------------------------------------------------------------------
create function ngg_simulation.store_session_evaluation(
  p_session_id uuid, p_report jsonb, p_overall_score numeric, p_passed boolean, p_criteria jsonb, p_generation jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s ngg_simulation.simulation_sessions;
  new_id uuid;
begin
  select * into s from ngg_simulation.simulation_sessions where id = p_session_id;
  if not found or not ngg_simulation.has_org_role(s.organization_id, array['org_admin', 'creator']) then
    raise exception 'session not found' using errcode = 'NG404';
  end if;
  if s.status = 'active' then
    raise exception 'the conversation is still in progress' using errcode = 'NG409';
  end if;
  if p_report is null or jsonb_typeof(p_report) <> 'object' then
    raise exception 'invalid report' using errcode = 'NG422';
  end if;
  select id into new_id from ngg_simulation.evaluation_results where session_id = s.id;
  if found then
    return new_id;
  end if;
  insert into ngg_simulation.evaluation_results
    (session_id, organization_id, version_id, overall_score, passed, criteria, report, generation)
  values (s.id, s.organization_id, s.version_id, p_overall_score, p_passed, coalesce(p_criteria, '[]'::jsonb),
          p_report, p_generation)
  returning id into new_id;
  insert into ngg_simulation.usage_events (organization_id, session_id, event_type, provider_id, model, simulated)
  values (s.organization_id, s.id, 'evaluation', p_generation ->> 'provider', p_generation ->> 'model',
          coalesce((p_generation ->> 'simulated')::boolean, false));
  perform ngg_simulation.write_audit('evaluation.create', 'evaluation_results', new_id::text, s.organization_id,
    jsonb_build_object('session_id', s.id, 'evaluator_version', p_report ->> 'evaluatorVersion'));
  return new_id;
end
$$;

-- -----------------------------------------------------------------------------
-- Human review: a new revision of the report, with the reason and the changes
-- -----------------------------------------------------------------------------
create function ngg_simulation.review_session_evaluation(
  p_evaluation_id uuid, p_base_revision integer, p_report jsonb, p_overall_score numeric, p_passed boolean,
  p_criteria jsonb, p_changes jsonb, p_reason text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  e ngg_simulation.evaluation_results;
  next_revision integer;
  reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  select * into e from ngg_simulation.evaluation_results where id = p_evaluation_id for update;
  if not found or not ngg_simulation.has_org_role(e.organization_id, array['org_admin', 'creator']) then
    raise exception 'evaluation not found' using errcode = 'NG404';
  end if;
  if e.report is null then
    raise exception 'this result has no report to review' using errcode = 'NG409';
  end if;
  if p_base_revision is distinct from e.review_revision then
    raise exception 'the evaluation was changed by someone else' using errcode = 'NG409';
  end if;
  if pg_catalog.char_length(reason) < 3 or pg_catalog.char_length(reason) > 1000 then
    raise exception 'a reason is required' using errcode = 'NG422';
  end if;
  if p_report is null or jsonb_typeof(p_report) <> 'object'
     or p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) = 0 then
    raise exception 'invalid review' using errcode = 'NG422';
  end if;
  next_revision := e.review_revision + 1;
  update ngg_simulation.evaluation_results
     set original_report = coalesce(original_report, report),
         report = p_report,
         overall_score = p_overall_score,
         passed = p_passed,
         criteria = coalesce(p_criteria, '[]'::jsonb),
         review_revision = next_revision,
         reviewed_at = pg_catalog.now()
   where id = e.id;
  insert into ngg_simulation.evaluation_reviews
    (organization_id, evaluation_id, revision, reviewer_user_id, reason, changes, report)
  values (e.organization_id, e.id, next_revision, ngg_simulation.actor_user_id(), reason, p_changes, p_report);
  perform ngg_simulation.write_audit('evaluation.review', 'evaluation_results', e.id::text, e.organization_id,
    jsonb_build_object('session_id', e.session_id, 'revision', next_revision,
                       'changes', jsonb_array_length(p_changes)));
  return next_revision;
end
$$;

-- -----------------------------------------------------------------------------
-- Retention: quotations leave the report together with the transcript
-- -----------------------------------------------------------------------------
-- A report without its verbatim quotations: excerpts and alternatives are removed (and the
-- Phase 7 format's evidence text and message references); scores and explanations are kept.
create function ngg_simulation.redacted_report(p_report jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when p_report is null or jsonb_typeof(p_report) <> 'object' then p_report
    when p_report ? 'schemaVersion' then
      p_report || jsonb_build_object(
        'criteria', coalesce((select jsonb_agg(c || '{"excerpts": []}'::jsonb)
                              from jsonb_array_elements(p_report -> 'criteria') c), '[]'::jsonb),
        'criticalMistakes', coalesce((select jsonb_agg(m || '{"excerpts": []}'::jsonb)
                                      from jsonb_array_elements(p_report -> 'criticalMistakes') m), '[]'::jsonb),
        'alternatives', '[]'::jsonb,
        'evidenceRemoved', true)
    else
      p_report || jsonb_build_object(
        'criteria', coalesce((select jsonb_agg(c || '{"evidence": "", "evidenceRefs": []}'::jsonb)
                              from jsonb_array_elements(p_report -> 'criteria') c), '[]'::jsonb),
        'criticalMistakes', coalesce((select jsonb_agg(m || '{"evidenceRefs": []}'::jsonb)
                                      from jsonb_array_elements(p_report -> 'criticalMistakes') m), '[]'::jsonb))
  end
$$;

create function ngg_simulation.redact_report_evidence()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim ngg_simulation.app_limits := ngg_simulation.limits();
  redacted_results integer;
  redacted_reviews integer;
begin
  perform pg_catalog.set_config('ngg_simulation.retention', 'on', true);
  with targets as (
    select e.id from ngg_simulation.evaluation_results e
      join ngg_simulation.simulation_sessions s on s.id = e.session_id
     where s.transcript_purged_at is not null and e.report_redacted_at is null
     limit lim.retention_batch_size
  ), reviews as (
    update ngg_simulation.evaluation_reviews r
       set report = ngg_simulation.redacted_report(r.report)
      from targets t where r.evaluation_id = t.id
    returning 1
  ), results as (
    update ngg_simulation.evaluation_results e
       set report = ngg_simulation.redacted_report(e.report),
           original_report = ngg_simulation.redacted_report(e.original_report),
           report_redacted_at = pg_catalog.now()
      from targets t where e.id = t.id
    returning 1
  )
  select (select count(*) from results), (select count(*) from reviews) into redacted_results, redacted_reviews;
  perform pg_catalog.set_config('ngg_simulation.retention', 'off', true);
  return jsonb_build_object('redacted_reports', redacted_results, 'redacted_reviews', redacted_reviews);
end
$$;

-- -----------------------------------------------------------------------------
-- Privileges and row level security
-- -----------------------------------------------------------------------------
revoke all on all tables in schema ngg_simulation from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.guard_review_append_only() from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.store_session_evaluation(uuid, jsonb, numeric, boolean, jsonb, jsonb) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.review_session_evaluation(uuid, integer, jsonb, numeric, boolean, jsonb, jsonb, text) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.redacted_report(jsonb) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.redact_report_evidence() from public, anon, authenticated, service_role;

grant execute on function ngg_simulation.store_session_evaluation(uuid, jsonb, numeric, boolean, jsonb, jsonb) to ngg_simulation_api;
grant execute on function ngg_simulation.review_session_evaluation(uuid, integer, jsonb, numeric, boolean, jsonb, jsonb, text) to ngg_simulation_api;
grant execute on function ngg_simulation.redact_report_evidence() to ngg_simulation_api;

grant select on ngg_simulation.evaluation_reviews to ngg_simulation_api;

alter table ngg_simulation.evaluation_reviews enable row level security;
create policy evaluation_reviews_read on ngg_simulation.evaluation_reviews for select to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
