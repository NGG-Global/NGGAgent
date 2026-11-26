-- =============================================================================
-- NGG Simulation Studio · migration 2 of 5 · authoring content
--
-- Effect on other applications: none. Only creates tables, indexes, functions and
-- triggers inside schema ngg_simulation.
--
-- Tenant integrity: every row carries organization_id, and child rows reference their
-- parent through (id, organization_id) composite keys, so a row can never point at a
-- parent in another organisation, whatever the API sends.
-- =============================================================================

do $guard$
begin
  if not exists (select 1 from ngg_simulation.schema_migrations where version = '20261126120000') then
    raise exception 'apply 20261126120000_ngg_simulation_foundation first';
  end if;
end
$guard$;
insert into ngg_simulation.schema_migrations (version, name) values ('20261126120100', 'content');

-- -----------------------------------------------------------------------------
-- Simulations and immutable published versions
-- -----------------------------------------------------------------------------
create table ngg_simulation.simulations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references ngg_simulation.organizations (id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) between 2 and 64),
  reference text not null check (reference ~ '^SIM-[0-9]{3,}$'),
  title text not null check (char_length(title) between 1 and 160),
  category text not null check (category in (
    'managerial-feedback', 'leadership', 'customer-service', 'sales',
    'conflict-management', 'interview', 'onboarding', 'other')),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  unique (organization_id, slug),
  unique (organization_id, reference),
  unique (id, organization_id)
);
create index simulations_created_by_idx on ngg_simulation.simulations (created_by);
create index simulations_updated_by_idx on ngg_simulation.simulations (updated_by);

create table ngg_simulation.simulation_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  simulation_id uuid not null,
  version integer not null check (version > 0),
  status text not null default 'draft' check (status in ('draft', 'published', 'retired')),
  locale text not null default 'he' check (locale in ('he', 'en')),
  title text not null check (char_length(title) between 1 and 160),
  summary text not null check (char_length(summary) between 1 and 600),
  estimated_minutes integer not null check (estimated_minutes between 1 and 120),
  max_turns integer not null check (max_turns between 2 and 200),
  data_classification text not null default 'fictional'
    check (data_classification in ('fictional', 'internal', 'personal')),
  -- Participant-safe snapshot: public character profile, learner role and briefing,
  -- objectives and criterion labels. Never hidden persona fields or rubric instructions.
  learner_brief jsonb not null default '{}'::jsonb
    check (jsonb_typeof(learner_brief) = 'object' and pg_column_size(learner_brief) <= 32768),
  created_at timestamptz not null default now(),
  created_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  published_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  foreign key (simulation_id, organization_id)
    references ngg_simulation.simulations (id, organization_id) on delete cascade,
  unique (simulation_id, version),
  unique (id, organization_id),
  check ((status = 'draft') = (published_at is null))
);
create index simulation_versions_org_idx on ngg_simulation.simulation_versions (organization_id);
create index simulation_versions_created_by_idx on ngg_simulation.simulation_versions (created_by);
create index simulation_versions_published_by_idx on ngg_simulation.simulation_versions (published_by);

-- Hidden character configuration. Read by creators and by the runtime function that
-- builds the role-play prompt; never by participants, viewers or other organisations.
create table ngg_simulation.character_configs (
  version_id uuid primary key,
  organization_id uuid not null,
  name text not null check (char_length(name) between 1 and 80),
  role_title text not null check (char_length(role_title) between 1 and 120),
  opening_line text not null check (char_length(opening_line) between 1 and 600),
  hidden_persona jsonb not null default '{}'::jsonb
    check (jsonb_typeof(hidden_persona) = 'object' and pg_column_size(hidden_persona) <= 16384),
  system_prompt text not null default '' check (char_length(system_prompt) <= 8000),
  updated_at timestamptz not null default now(),
  foreign key (version_id, organization_id)
    references ngg_simulation.simulation_versions (id, organization_id) on delete cascade
);
create index character_configs_org_idx on ngg_simulation.character_configs (organization_id);

create table ngg_simulation.behavioral_rules (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null,
  organization_id uuid not null,
  position integer not null check (position between 1 and 50),
  kind text not null check (kind in ('trigger', 'constraint', 'escalation', 'boundary')),
  rule_text text not null check (char_length(rule_text) between 1 and 1000),
  foreign key (version_id, organization_id)
    references ngg_simulation.simulation_versions (id, organization_id) on delete cascade,
  unique (version_id, position)
);
create index behavioral_rules_org_idx on ngg_simulation.behavioral_rules (organization_id);

-- Rubric with evaluator instructions. Never sent to the character or to participants
-- (participants see criterion labels through learner_brief).
create table ngg_simulation.evaluation_rubrics (
  version_id uuid primary key,
  organization_id uuid not null,
  criteria jsonb not null
    check (jsonb_typeof(criteria) = 'array' and jsonb_array_length(criteria) between 1 and 10
           and pg_column_size(criteria) <= 32768),
  passing_score integer not null check (passing_score between 0 and 100),
  evaluator_instructions text not null default '' check (char_length(evaluator_instructions) <= 4000),
  foreign key (version_id, organization_id)
    references ngg_simulation.simulation_versions (id, organization_id) on delete cascade
);
create index evaluation_rubrics_org_idx on ngg_simulation.evaluation_rubrics (organization_id);

-- Lifecycle: draft -> published -> retired. Publishing stamps the time and the actor;
-- published versions are immutable apart from the move to 'retired'.
create function ngg_simulation.guard_published_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'draft' then
    if new.status = 'published' then
      new.published_at := pg_catalog.now();
      new.published_by := ngg_simulation.actor_user_id();
    elsif new.status <> 'draft' then
      raise exception 'a draft can only be published' using errcode = 'NG409';
    end if;
    new.updated_at := pg_catalog.now();
    return new;
  end if;
  if old.status = 'published' and new.status = 'retired'
     and (new.id, new.organization_id, new.simulation_id, new.version, new.locale, new.title,
          new.summary, new.estimated_minutes, new.max_turns, new.data_classification,
          new.learner_brief, new.published_at, new.published_by)
         is not distinct from
         (old.id, old.organization_id, old.simulation_id, old.version, old.locale, old.title,
          old.summary, old.estimated_minutes, old.max_turns, old.data_classification,
          old.learner_brief, old.published_at, old.published_by) then
    new.updated_at := pg_catalog.now();
    return new;
  end if;
  raise exception 'published versions are immutable' using errcode = 'NG409';
end
$$;
create trigger simulation_versions_guard before update on ngg_simulation.simulation_versions
  for each row execute function ngg_simulation.guard_published_version();

-- Children of a published version cannot change either.
create function ngg_simulation.guard_version_children()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid := case when tg_op = 'DELETE' then old.version_id else new.version_id end;
  current_status text;
begin
  select v.status into current_status from ngg_simulation.simulation_versions v where v.id = target;
  -- A missing parent means the whole version is being deleted by cascade.
  if current_status is not null and current_status <> 'draft' then
    raise exception 'published versions are immutable' using errcode = 'NG409';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;
create trigger character_configs_guard before insert or update or delete on ngg_simulation.character_configs
  for each row execute function ngg_simulation.guard_version_children();
create trigger behavioral_rules_guard before insert or update or delete on ngg_simulation.behavioral_rules
  for each row execute function ngg_simulation.guard_version_children();
create trigger evaluation_rubrics_guard before insert or update or delete on ngg_simulation.evaluation_rubrics
  for each row execute function ngg_simulation.guard_version_children();

create trigger simulations_touch before update on ngg_simulation.simulations
  for each row execute function ngg_simulation.touch_updated_at();
create trigger character_configs_touch before update on ngg_simulation.character_configs
  for each row execute function ngg_simulation.touch_updated_at();

-- -----------------------------------------------------------------------------
-- Knowledge bases, documents and simulation assets (metadata; files live in Storage)
-- -----------------------------------------------------------------------------
create table ngg_simulation.knowledge_bases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references ngg_simulation.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '' check (char_length(description) <= 600),
  created_at timestamptz not null default now(),
  created_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (id, organization_id)
);
create index knowledge_bases_org_idx on ngg_simulation.knowledge_bases (organization_id);
create index knowledge_bases_created_by_idx on ngg_simulation.knowledge_bases (created_by);
create trigger knowledge_bases_touch before update on ngg_simulation.knowledge_bases
  for each row execute function ngg_simulation.touch_updated_at();

-- Storage object names are derived, never supplied: <org>/<knowledge base>/<document>/<file>.
create table ngg_simulation.knowledge_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  knowledge_base_id uuid not null,
  display_name text not null check (char_length(display_name) between 1 and 200),
  file_name text not null check (file_name ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$'),
  mime_type text not null check (mime_type in (
    'application/pdf', 'text/plain', 'text/markdown',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  size_bytes bigint not null check (size_bytes > 0),
  storage_path text generated always as (
    organization_id::text || '/' || knowledge_base_id::text || '/' || id::text || '/' || file_name
  ) stored,
  status text not null default 'pending_upload'
    check (status in ('pending_upload', 'ready', 'rejected', 'deleted')),
  data_classification text not null default 'fictional'
    check (data_classification in ('fictional', 'internal', 'personal')),
  created_at timestamptz not null default now(),
  created_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (knowledge_base_id, organization_id)
    references ngg_simulation.knowledge_bases (id, organization_id) on delete cascade,
  unique (storage_path)
);
create index knowledge_documents_org_idx on ngg_simulation.knowledge_documents (organization_id);
create index knowledge_documents_kb_idx on ngg_simulation.knowledge_documents (knowledge_base_id);
create index knowledge_documents_created_by_idx on ngg_simulation.knowledge_documents (created_by);
create trigger knowledge_documents_touch before update on ngg_simulation.knowledge_documents
  for each row execute function ngg_simulation.touch_updated_at();

create table ngg_simulation.simulation_assets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  simulation_id uuid not null,
  kind text not null check (kind in ('avatar', 'image', 'attachment')),
  file_name text not null check (file_name ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$'),
  mime_type text not null check (mime_type in ('image/png', 'image/jpeg', 'image/webp', 'application/pdf')),
  size_bytes bigint not null check (size_bytes > 0),
  storage_path text generated always as (
    organization_id::text || '/' || simulation_id::text || '/' || id::text || '/' || file_name
  ) stored,
  status text not null default 'pending_upload'
    check (status in ('pending_upload', 'ready', 'rejected', 'deleted')),
  created_at timestamptz not null default now(),
  created_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (simulation_id, organization_id)
    references ngg_simulation.simulations (id, organization_id) on delete cascade,
  unique (storage_path)
);
create index simulation_assets_org_idx on ngg_simulation.simulation_assets (organization_id);
create index simulation_assets_sim_idx on ngg_simulation.simulation_assets (simulation_id);
create index simulation_assets_created_by_idx on ngg_simulation.simulation_assets (created_by);
create trigger simulation_assets_touch before update on ngg_simulation.simulation_assets
  for each row execute function ngg_simulation.touch_updated_at();

create table ngg_simulation.simulation_version_knowledge (
  version_id uuid not null,
  knowledge_base_id uuid not null,
  organization_id uuid not null,
  primary key (version_id, knowledge_base_id),
  foreign key (version_id, organization_id)
    references ngg_simulation.simulation_versions (id, organization_id) on delete cascade,
  foreign key (knowledge_base_id, organization_id)
    references ngg_simulation.knowledge_bases (id, organization_id) on delete cascade
);
create index simulation_version_knowledge_kb_idx on ngg_simulation.simulation_version_knowledge (knowledge_base_id);
create index simulation_version_knowledge_org_idx on ngg_simulation.simulation_version_knowledge (organization_id);
create trigger simulation_version_knowledge_guard before insert or update or delete
  on ngg_simulation.simulation_version_knowledge
  for each row execute function ngg_simulation.guard_version_children();

-- Storage quotas: documents and assets are registered (and counted) before upload.
create function ngg_simulation.enforce_storage_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim ngg_simulation.app_limits;
  org_bytes bigint;
  total_bytes bigint;
  org_docs integer;
begin
  select * into lim from ngg_simulation.app_limits where id;
  -- Serialise quota checks per organisation so concurrent uploads cannot overshoot.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ngg_simulation.storage:' || new.organization_id::text, 0));

  if new.size_bytes > lim.max_document_bytes then
    raise exception 'file exceeds the size limit' using errcode = 'NG413';
  end if;

  select coalesce(sum(size_bytes), 0) into org_bytes from (
    select size_bytes from ngg_simulation.knowledge_documents
      where organization_id = new.organization_id and status <> 'deleted' and id <> new.id
    union all
    select size_bytes from ngg_simulation.simulation_assets
      where organization_id = new.organization_id and status <> 'deleted' and id <> new.id
  ) s;
  select coalesce(sum(size_bytes), 0) into total_bytes from (
    select size_bytes from ngg_simulation.knowledge_documents where status <> 'deleted' and id <> new.id
    union all
    select size_bytes from ngg_simulation.simulation_assets where status <> 'deleted' and id <> new.id
  ) s;
  if org_bytes + new.size_bytes > lim.max_storage_bytes_per_org
     or total_bytes + new.size_bytes > lim.max_storage_bytes_total then
    raise exception 'storage quota exceeded' using errcode = 'NG507';
  end if;

  if tg_table_name = 'knowledge_documents' then
    select count(*) into org_docs from ngg_simulation.knowledge_documents
      where organization_id = new.organization_id and status <> 'deleted' and id <> new.id;
    if org_docs + 1 > lim.max_documents_per_org then
      raise exception 'document quota exceeded' using errcode = 'NG507';
    end if;
  end if;
  return new;
end
$$;
create trigger knowledge_documents_quota before insert or update of size_bytes, status
  on ngg_simulation.knowledge_documents
  for each row when (new.status <> 'deleted')
  execute function ngg_simulation.enforce_storage_quota();
create trigger simulation_assets_quota before insert or update of size_bytes, status
  on ngg_simulation.simulation_assets
  for each row when (new.status <> 'deleted')
  execute function ngg_simulation.enforce_storage_quota();

-- -----------------------------------------------------------------------------
-- Workshops and participant access links
-- -----------------------------------------------------------------------------
create table ngg_simulation.workshops (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references ngg_simulation.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  capacity integer not null check (capacity between 1 and 500),
  status text not null default 'planned' check (status in ('planned', 'open', 'closed', 'cancelled')),
  created_at timestamptz not null default now(),
  created_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  unique (id, organization_id)
);
create index workshops_org_idx on ngg_simulation.workshops (organization_id);
create index workshops_created_by_idx on ngg_simulation.workshops (created_by);
create trigger workshops_touch before update on ngg_simulation.workshops
  for each row execute function ngg_simulation.touch_updated_at();

-- The link token is shown once to the creator and stored only as its SHA-256 hash.
create table ngg_simulation.participant_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  simulation_id uuid not null,
  version_id uuid not null,
  workshop_id uuid,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  label text not null default '' check (char_length(label) <= 120),
  expires_at timestamptz not null,
  max_sessions integer not null default 1 check (max_sessions between 1 and 500),
  sessions_started integer not null default 0 check (sessions_started >= 0),
  revoked_at timestamptz,
  revoked_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  foreign key (simulation_id, organization_id)
    references ngg_simulation.simulations (id, organization_id) on delete cascade,
  foreign key (version_id, organization_id)
    references ngg_simulation.simulation_versions (id, organization_id) on delete cascade,
  foreign key (workshop_id, organization_id)
    references ngg_simulation.workshops (id, organization_id) on delete cascade,
  check (expires_at > created_at and expires_at <= created_at + interval '90 days'),
  unique (id, organization_id)
);
create index participant_links_org_idx on ngg_simulation.participant_links (organization_id);
create index participant_links_version_idx on ngg_simulation.participant_links (version_id);
create index participant_links_sim_idx on ngg_simulation.participant_links (simulation_id);
create index participant_links_workshop_idx on ngg_simulation.participant_links (workshop_id);
create index participant_links_created_by_idx on ngg_simulation.participant_links (created_by);
create index participant_links_revoked_by_idx on ngg_simulation.participant_links (revoked_by);

-- A link must point at a published version of the same simulation.
create function ngg_simulation.check_link_target()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from ngg_simulation.simulation_versions v
    where v.id = new.version_id and v.simulation_id = new.simulation_id and v.status = 'published'
  ) then
    raise exception 'links can only point at a published version' using errcode = 'NG422';
  end if;
  return new;
end
$$;
create trigger participant_links_target before insert or update of version_id, simulation_id
  on ngg_simulation.participant_links
  for each row execute function ngg_simulation.check_link_target();
