-- =============================================================================
-- NGG Simulation Studio · migration 4 of 5 · privileges and row level security
--
-- Effect on other applications: none. Privileges are granted only to
-- ngg_simulation_api, and every privilege that PUBLIC, anon, authenticated or
-- service_role could hold on objects in schema ngg_simulation is revoked.
--
-- Model (docs/SUPABASE_INTEGRATION.md, "Authorization"):
--   * ngg_simulation_api is the only role with access. It never owns objects, holds
--     no privileges outside this schema, and cannot bypass RLS.
--   * Every table has RLS enabled. Policies apply to ngg_simulation_api and read the
--     request actor recorded by begin_user_request / begin_participant_request.
--   * Organisation roles: org_admin > creator > viewer. Platform administrators manage
--     profiles, organisations and provider metadata.
--   * Hidden configuration (character_configs, behavioral_rules, evaluation_rubrics)
--     is visible to org_admin and creator only. Participants never read it; the
--     runtime functions hand the API exactly what each AI call needs.
--   * Column privileges keep token hashes unreadable and ownership columns fixed.
-- =============================================================================

do $guard$
begin
  if not exists (select 1 from ngg_simulation.schema_migrations where version = '20261126120200') then
    raise exception 'apply 20261126120200_ngg_simulation_runtime first';
  end if;
end
$guard$;
insert into ngg_simulation.schema_migrations (version, name) values ('20261126120300', 'security');

-- -----------------------------------------------------------------------------
-- Helpers used by policies
-- -----------------------------------------------------------------------------
create function ngg_simulation.participant_version_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.version_id from ngg_simulation.simulation_sessions s
  where s.id = ngg_simulation.current_participant_session()
$$;

create function ngg_simulation.co_member_user_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id from ngg_simulation.organization_memberships m
  where m.organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator', 'viewer']))
$$;

-- Ownership columns are stamped from the actor, whatever the request contained.
create function ngg_simulation.stamp_actor()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  actor uuid := ngg_simulation.actor_user_id();
  stamp jsonb := '{}'::jsonb;
  row_data jsonb := pg_catalog.to_jsonb(new);
begin
  if tg_op = 'INSERT' and row_data ? 'created_by' then
    stamp := stamp || jsonb_build_object('created_by', actor);
  end if;
  if row_data ? 'updated_by' then
    stamp := stamp || jsonb_build_object('updated_by', actor);
  end if;
  if stamp <> '{}'::jsonb then
    new := pg_catalog.jsonb_populate_record(new, stamp);
  end if;
  return new;
end
$$;

create trigger simulations_stamp before insert or update on ngg_simulation.simulations
  for each row execute function ngg_simulation.stamp_actor();
create trigger simulation_versions_stamp before insert on ngg_simulation.simulation_versions
  for each row execute function ngg_simulation.stamp_actor();
create trigger knowledge_bases_stamp before insert on ngg_simulation.knowledge_bases
  for each row execute function ngg_simulation.stamp_actor();
create trigger knowledge_documents_stamp before insert on ngg_simulation.knowledge_documents
  for each row execute function ngg_simulation.stamp_actor();
create trigger simulation_assets_stamp before insert on ngg_simulation.simulation_assets
  for each row execute function ngg_simulation.stamp_actor();
create trigger workshops_stamp before insert on ngg_simulation.workshops
  for each row execute function ngg_simulation.stamp_actor();
create trigger participant_links_stamp before insert on ngg_simulation.participant_links
  for each row execute function ngg_simulation.stamp_actor();
create trigger ai_provider_configs_stamp before insert or update on ngg_simulation.ai_provider_configs
  for each row execute function ngg_simulation.stamp_actor();

-- Links can be revoked, never un-revoked; the revoking actor is recorded.
create function ngg_simulation.guard_link_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
    raise exception 'a revoked link cannot be changed' using errcode = 'NG409';
  end if;
  if old.revoked_at is null and new.revoked_at is not null then
    new.revoked_at := pg_catalog.now();
    new.revoked_by := ngg_simulation.actor_user_id();
  end if;
  return new;
end
$$;
create trigger participant_links_guard before update on ngg_simulation.participant_links
  for each row execute function ngg_simulation.guard_link_update();

-- -----------------------------------------------------------------------------
-- Privileges. Start from nothing, then grant exactly what the API needs.
-- -----------------------------------------------------------------------------
revoke all on all tables in schema ngg_simulation from public, anon, authenticated, service_role;
revoke all on all sequences in schema ngg_simulation from public, anon, authenticated, service_role;
revoke all on all functions in schema ngg_simulation from public, anon, authenticated, service_role;
revoke all on schema ngg_simulation from anon, authenticated, service_role;

grant select on ngg_simulation.app_limits to ngg_simulation_api;
grant select on ngg_simulation.profiles to ngg_simulation_api;
grant select on ngg_simulation.organizations to ngg_simulation_api;
grant select on ngg_simulation.organization_memberships to ngg_simulation_api;

grant select, delete on ngg_simulation.simulations to ngg_simulation_api;
grant insert (organization_id, slug, reference, title, category, status) on ngg_simulation.simulations to ngg_simulation_api;
grant update (slug, reference, title, category, status) on ngg_simulation.simulations to ngg_simulation_api;

grant select, delete on ngg_simulation.simulation_versions to ngg_simulation_api;
grant insert (organization_id, simulation_id, version, locale, title, summary, estimated_minutes, max_turns,
              data_classification, learner_brief) on ngg_simulation.simulation_versions to ngg_simulation_api;
grant update (status, locale, title, summary, estimated_minutes, max_turns, data_classification, learner_brief)
  on ngg_simulation.simulation_versions to ngg_simulation_api;

grant select, delete on ngg_simulation.character_configs to ngg_simulation_api;
grant insert (version_id, organization_id, name, role_title, opening_line, hidden_persona, system_prompt)
  on ngg_simulation.character_configs to ngg_simulation_api;
grant update (name, role_title, opening_line, hidden_persona, system_prompt)
  on ngg_simulation.character_configs to ngg_simulation_api;

grant select, delete on ngg_simulation.behavioral_rules to ngg_simulation_api;
grant insert (version_id, organization_id, position, kind, rule_text) on ngg_simulation.behavioral_rules to ngg_simulation_api;
grant update (position, kind, rule_text) on ngg_simulation.behavioral_rules to ngg_simulation_api;

grant select, delete on ngg_simulation.evaluation_rubrics to ngg_simulation_api;
grant insert (version_id, organization_id, criteria, passing_score, evaluator_instructions)
  on ngg_simulation.evaluation_rubrics to ngg_simulation_api;
grant update (criteria, passing_score, evaluator_instructions) on ngg_simulation.evaluation_rubrics to ngg_simulation_api;

grant select, delete on ngg_simulation.knowledge_bases to ngg_simulation_api;
grant insert (organization_id, name, description) on ngg_simulation.knowledge_bases to ngg_simulation_api;
grant update (name, description) on ngg_simulation.knowledge_bases to ngg_simulation_api;

grant select, delete on ngg_simulation.knowledge_documents to ngg_simulation_api;
grant insert (organization_id, knowledge_base_id, display_name, file_name, mime_type, size_bytes, data_classification)
  on ngg_simulation.knowledge_documents to ngg_simulation_api;
grant update (display_name, status, data_classification) on ngg_simulation.knowledge_documents to ngg_simulation_api;

grant select, delete on ngg_simulation.simulation_assets to ngg_simulation_api;
grant insert (organization_id, simulation_id, kind, file_name, mime_type, size_bytes)
  on ngg_simulation.simulation_assets to ngg_simulation_api;
grant update (status) on ngg_simulation.simulation_assets to ngg_simulation_api;

grant select, insert, delete on ngg_simulation.simulation_version_knowledge to ngg_simulation_api;

grant select, delete on ngg_simulation.workshops to ngg_simulation_api;
grant insert (organization_id, name, starts_at, ends_at, capacity, status) on ngg_simulation.workshops to ngg_simulation_api;
grant update (name, starts_at, ends_at, capacity, status) on ngg_simulation.workshops to ngg_simulation_api;

-- token_hash can be written once and is never readable.
grant select (id, organization_id, simulation_id, version_id, workshop_id, label, expires_at, max_sessions,
              sessions_started, revoked_at, revoked_by, created_at, created_by)
  on ngg_simulation.participant_links to ngg_simulation_api;
grant insert (organization_id, simulation_id, version_id, workshop_id, token_hash, label, expires_at, max_sessions)
  on ngg_simulation.participant_links to ngg_simulation_api;
grant update (label, expires_at, max_sessions, revoked_at) on ngg_simulation.participant_links to ngg_simulation_api;
grant delete on ngg_simulation.participant_links to ngg_simulation_api;

-- Sessions, messages and results are written only through the runtime functions.
grant select (id, organization_id, version_id, link_id, workshop_id, participant_alias, status, turn_count,
              started_at, last_activity_at, expires_at, ended_at, transcript_purged_at)
  on ngg_simulation.simulation_sessions to ngg_simulation_api;
grant delete on ngg_simulation.simulation_sessions to ngg_simulation_api;
grant select, delete on ngg_simulation.conversation_messages to ngg_simulation_api;
grant select, delete on ngg_simulation.evaluation_results to ngg_simulation_api;

grant select, delete on ngg_simulation.ai_provider_configs to ngg_simulation_api;
grant insert (organization_id, provider_id, enabled, priority, models, allowed_data_classes, notes)
  on ngg_simulation.ai_provider_configs to ngg_simulation_api;
grant update (enabled, priority, models, allowed_data_classes, notes) on ngg_simulation.ai_provider_configs to ngg_simulation_api;

grant select on ngg_simulation.usage_events to ngg_simulation_api;
grant select on ngg_simulation.audit_events to ngg_simulation_api;
-- quota_counters and schema_migrations: no direct access.

-- Functions: policy helpers, request entry points, runtime and administration.
grant execute on function
  ngg_simulation.actor_user_id(),
  ngg_simulation.actor_session_id(),
  ngg_simulation.actor_session_token_hash(),
  ngg_simulation.is_active_user(),
  ngg_simulation.is_platform_admin(),
  ngg_simulation.actor_org_ids(text[]),
  ngg_simulation.has_org_role(uuid, text[]),
  ngg_simulation.current_participant_session(),
  ngg_simulation.participant_version_id(),
  ngg_simulation.co_member_user_ids(),
  ngg_simulation.begin_user_request(uuid),
  ngg_simulation.begin_participant_request(uuid, bytea),
  ngg_simulation.preview_link(bytea),
  ngg_simulation.start_session(bytea, bytea, text),
  ngg_simulation.participant_roleplay_context(),
  ngg_simulation.participant_evaluation_context(),
  ngg_simulation.record_exchange(text, text, jsonb),
  ngg_simulation.end_session(),
  ngg_simulation.record_evaluation(numeric, boolean, jsonb, jsonb),
  ngg_simulation.record_ai_usage(text, text, integer, integer, boolean),
  ngg_simulation.write_audit(text, text, text, uuid, jsonb),
  ngg_simulation.admin_upsert_profile(uuid, text, boolean),
  ngg_simulation.admin_set_profile_status(uuid, text),
  ngg_simulation.admin_create_organization(text, text, text),
  ngg_simulation.admin_grant_membership(uuid, uuid, text),
  ngg_simulation.admin_revoke_membership(uuid, uuid),
  ngg_simulation.capacity_status(),
  ngg_simulation.apply_retention()
to ngg_simulation_api;

-- -----------------------------------------------------------------------------
-- Row level security on every table
-- -----------------------------------------------------------------------------
alter table ngg_simulation.schema_migrations enable row level security;
alter table ngg_simulation.app_limits enable row level security;
alter table ngg_simulation.profiles enable row level security;
alter table ngg_simulation.organizations enable row level security;
alter table ngg_simulation.organization_memberships enable row level security;
alter table ngg_simulation.simulations enable row level security;
alter table ngg_simulation.simulation_versions enable row level security;
alter table ngg_simulation.character_configs enable row level security;
alter table ngg_simulation.behavioral_rules enable row level security;
alter table ngg_simulation.evaluation_rubrics enable row level security;
alter table ngg_simulation.knowledge_bases enable row level security;
alter table ngg_simulation.knowledge_documents enable row level security;
alter table ngg_simulation.simulation_assets enable row level security;
alter table ngg_simulation.simulation_version_knowledge enable row level security;
alter table ngg_simulation.workshops enable row level security;
alter table ngg_simulation.participant_links enable row level security;
alter table ngg_simulation.simulation_sessions enable row level security;
alter table ngg_simulation.conversation_messages enable row level security;
alter table ngg_simulation.evaluation_results enable row level security;
alter table ngg_simulation.ai_provider_configs enable row level security;
alter table ngg_simulation.quota_counters enable row level security;
alter table ngg_simulation.usage_events enable row level security;
alter table ngg_simulation.audit_events enable row level security;

-- Limits are not sensitive; any request may read them.
create policy app_limits_read on ngg_simulation.app_limits for select to ngg_simulation_api using (true);

create policy profiles_read on ngg_simulation.profiles for select to ngg_simulation_api using (
  user_id = (select ngg_simulation.actor_user_id())
  or (select ngg_simulation.is_platform_admin())
  or user_id in (select ngg_simulation.co_member_user_ids())
);

create policy organizations_read on ngg_simulation.organizations for select to ngg_simulation_api using (
  id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator', 'viewer']))
  or (select ngg_simulation.is_platform_admin())
);

create policy memberships_read on ngg_simulation.organization_memberships for select to ngg_simulation_api using (
  (user_id = (select ngg_simulation.actor_user_id()) and (select ngg_simulation.is_active_user()))
  or organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator', 'viewer']))
  or (select ngg_simulation.is_platform_admin())
);

-- Simulations: members read, creators write, organisation administrators delete.
create policy simulations_read on ngg_simulation.simulations for select to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator', 'viewer'])));
create policy simulations_insert on ngg_simulation.simulations for insert to ngg_simulation_api with check (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy simulations_update on ngg_simulation.simulations for update to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])))
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy simulations_delete on ngg_simulation.simulations for delete to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin'])));

-- Versions: members read; a participant reads only its own session's published version.
create policy versions_read on ngg_simulation.simulation_versions for select to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator', 'viewer']))
  or id = (select ngg_simulation.participant_version_id())
);
create policy versions_insert on ngg_simulation.simulation_versions for insert to ngg_simulation_api with check (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy versions_update on ngg_simulation.simulation_versions for update to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])))
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy versions_delete on ngg_simulation.simulation_versions for delete to ngg_simulation_api using (
  status = 'draft' and organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));

-- Hidden configuration: creators and organisation administrators only.
create policy character_configs_editors on ngg_simulation.character_configs for all to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])))
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy behavioral_rules_editors on ngg_simulation.behavioral_rules for all to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])))
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy evaluation_rubrics_editors on ngg_simulation.evaluation_rubrics for all to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])))
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));

-- Knowledge: base names are visible to members; documents (private material) to editors only.
create policy knowledge_bases_read on ngg_simulation.knowledge_bases for select to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator', 'viewer'])));
create policy knowledge_bases_write on ngg_simulation.knowledge_bases for insert to ngg_simulation_api with check (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy knowledge_bases_update on ngg_simulation.knowledge_bases for update to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])))
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy knowledge_bases_delete on ngg_simulation.knowledge_bases for delete to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));

create policy knowledge_documents_editors on ngg_simulation.knowledge_documents for all to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])))
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));

create policy simulation_assets_read on ngg_simulation.simulation_assets for select to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator', 'viewer'])));
create policy simulation_assets_insert on ngg_simulation.simulation_assets for insert to ngg_simulation_api with check (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy simulation_assets_update on ngg_simulation.simulation_assets for update to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])))
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy simulation_assets_delete on ngg_simulation.simulation_assets for delete to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));

create policy version_knowledge_read on ngg_simulation.simulation_version_knowledge for select to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator', 'viewer'])));
create policy version_knowledge_insert on ngg_simulation.simulation_version_knowledge for insert to ngg_simulation_api with check (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy version_knowledge_delete on ngg_simulation.simulation_version_knowledge for delete to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));

create policy workshops_read on ngg_simulation.workshops for select to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator', 'viewer'])));
create policy workshops_insert on ngg_simulation.workshops for insert to ngg_simulation_api with check (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy workshops_update on ngg_simulation.workshops for update to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])))
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy workshops_delete on ngg_simulation.workshops for delete to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin'])));

create policy links_editors_read on ngg_simulation.participant_links for select to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy links_insert on ngg_simulation.participant_links for insert to ngg_simulation_api with check (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy links_update on ngg_simulation.participant_links for update to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])))
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy links_delete on ngg_simulation.participant_links for delete to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin'])));

-- Sessions, transcripts and results: members of the organisation, or the participant
-- holding that session's token. Deletion (for data requests) by organisation administrators.
create policy sessions_read on ngg_simulation.simulation_sessions for select to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator', 'viewer']))
  or id = (select ngg_simulation.current_participant_session())
);
create policy sessions_delete on ngg_simulation.simulation_sessions for delete to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin'])));

create policy messages_read on ngg_simulation.conversation_messages for select to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator', 'viewer']))
  or session_id = (select ngg_simulation.current_participant_session())
);
create policy messages_delete on ngg_simulation.conversation_messages for delete to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin'])));

create policy evaluations_read on ngg_simulation.evaluation_results for select to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator', 'viewer']))
  or session_id = (select ngg_simulation.current_participant_session())
);
create policy evaluations_delete on ngg_simulation.evaluation_results for delete to ngg_simulation_api using (
  organization_id in (select ngg_simulation.actor_org_ids(array['org_admin'])));

-- Provider metadata: members read global rows and their organisation's rows;
-- platform administrators write.
create policy provider_configs_read on ngg_simulation.ai_provider_configs for select to ngg_simulation_api using (
  (select ngg_simulation.is_platform_admin())
  or (organization_id is null and (select ngg_simulation.is_active_user()))
  or organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator', 'viewer']))
);
create policy provider_configs_insert on ngg_simulation.ai_provider_configs for insert to ngg_simulation_api
  with check ((select ngg_simulation.is_platform_admin()));
create policy provider_configs_update on ngg_simulation.ai_provider_configs for update to ngg_simulation_api
  using ((select ngg_simulation.is_platform_admin())) with check ((select ngg_simulation.is_platform_admin()));
create policy provider_configs_delete on ngg_simulation.ai_provider_configs for delete to ngg_simulation_api
  using ((select ngg_simulation.is_platform_admin()));

create policy usage_read on ngg_simulation.usage_events for select to ngg_simulation_api using (
  (select ngg_simulation.is_platform_admin())
  or organization_id in (select ngg_simulation.actor_org_ids(array['org_admin'])));
create policy audit_read on ngg_simulation.audit_events for select to ngg_simulation_api using (
  (select ngg_simulation.is_platform_admin())
  or organization_id in (select ngg_simulation.actor_org_ids(array['org_admin'])));
-- schema_migrations and quota_counters have RLS enabled and no policies: no API access.
