-- =============================================================================
-- NGG Simulation Studio · migration 7 · knowledge base management and retrieval
--
-- Effect on other applications: none. Creates three tables, seven functions and their
-- triggers inside schema ngg_simulation, adds columns to NGG's own app_limits and
-- knowledge_bases tables, and adds one unique key to NGG's own knowledge_documents table
-- (no data is changed).
-- Nothing outside schema ngg_simulation is created or altered.
--
-- What it adds:
--   * knowledge_sources: a document in a knowledge base (a file or manually entered
--     text), with soft removal and a retention date before permanent deletion.
--   * knowledge_versions: every version of a document (upload, manual text, correction),
--     with its extraction status, metadata and normalised text. Versions are immutable
--     once processed; corrections create a new version.
--   * knowledge_chunks: searchable passages of the current version, with a full-text
--     search vector built by ngg_simulation.kb_search_vector (Hebrew-aware: niqqud and
--     final letters normalised, common prefixes and plural suffixes added as variants).
--   * search_knowledge(): ranked passages for given knowledge bases, under the caller's
--     row level security. Built-in PostgreSQL full-text search only (no extension).
--   * Quotas in app_limits: text per version and per organisation, versions per
--     document, and the retention period of removed documents.
--
-- Files stay in the private bucket ngg-simulation-knowledge, one object per uploaded file
-- (knowledge_documents, migration 2), so the existing storage policies and storage quotas
-- apply to every version. The accepted file types are unchanged: PDF, Word, text and
-- Markdown.
--
-- Access: documents, versions and passages are private material, readable and writable by
-- organisation administrators and creators only, as knowledge_documents already is.
--
-- Apply manually after review. On a project where migrations 1-6 are applied, run
-- supabase/bundle/upgrade_20261128120000_knowledge.sql.
-- =============================================================================

do $guard$
begin
  if not exists (select 1 from ngg_simulation.schema_migrations where version = '20261127120000') then
    raise exception 'apply migration 20261127120000 (builder) first';
  end if;
  if exists (select 1 from ngg_simulation.schema_migrations where version = '20261128120000') then
    raise exception 'migration 20261128120000 was already applied';
  end if;
  if exists (
    select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'ngg_simulation'
      and c.relname in ('knowledge_sources', 'knowledge_versions', 'knowledge_chunks')
  ) then
    raise exception 'the knowledge tables already exist';
  end if;
end
$guard$;
insert into ngg_simulation.schema_migrations (version, name) values ('20261128120000', 'knowledge');

-- -----------------------------------------------------------------------------
-- Limits (one row, edited by an administrator in the SQL editor)
-- -----------------------------------------------------------------------------
alter table ngg_simulation.app_limits
  add column max_knowledge_chars_per_version integer not null default 150000
    check (max_knowledge_chars_per_version between 1000 and 1000000),
  add column max_knowledge_chars_per_org bigint not null default 3000000
    check (max_knowledge_chars_per_org > 0),
  add column max_knowledge_versions_per_document integer not null default 20
    check (max_knowledge_versions_per_document between 1 and 1000),
  add column knowledge_removal_retention_days integer not null default 30
    check (knowledge_removal_retention_days between 0 and 3650);

-- -----------------------------------------------------------------------------
-- Existing tables: archive knowledge bases; composite key for versions
-- -----------------------------------------------------------------------------
alter table ngg_simulation.knowledge_bases
  add column status text not null default 'active' check (status in ('active', 'archived'));

alter table ngg_simulation.knowledge_documents
  add constraint knowledge_documents_id_org_key unique (id, organization_id);

-- -----------------------------------------------------------------------------
-- Hebrew-aware search text. Immutable, so they can build a stored search vector.
-- -----------------------------------------------------------------------------
-- Lower case; niqqud and cantillation removed; geresh and gershayim inside words removed
-- (מנכ"ל -> מנכל); final letters mapped to their regular forms so suffixes line up.
create function ngg_simulation.kb_normalize(p_text text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select pg_catalog.translate(
    pg_catalog.regexp_replace(
      pg_catalog.regexp_replace(pg_catalog.lower(coalesce(p_text, '')), '[\u0591-\u05C7]', '', 'g'),
      '([\u05D0-\u05EA])["\u05F3\u05F4''\u2019](?=[\u05D0-\u05EA])', '\1', 'g'),
    'ךםןףץ', 'כמנפצ')
$$;

-- Words of two or more letters or digits, without common Hebrew and English stopwords.
create function ngg_simulation.kb_tokens(p_text text)
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$
  select coalesce(pg_catalog.array_agg(t), '{}')
  from pg_catalog.regexp_split_to_table(ngg_simulation.kb_normalize(p_text), '[^a-z0-9\u05D0-\u05EA]+') as t
  where pg_catalog.char_length(t) >= 2
    and t <> all (array['a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'but', 'by', 'can', 'could', 'did', 'do', 'does', 'for', 'from', 'had', 'has', 'have', 'he', 'her', 'his', 'i', 'if', 'in', 'is', 'it', 'its', 'me', 'my', 'no', 'not', 'of', 'on', 'or', 'our', 'she', 'should', 'so', 'than', 'that', 'the', 'their', 'them', 'then', 'these', 'they', 'this', 'those', 'to', 'too', 'us', 'very', 'was', 'we', 'were', 'will', 'with', 'would', 'yes', 'you', 'your', 'אבל', 'או', 'אותה', 'אותו', 'אותמ', 'אז', 'אחד', 'אחרי', 'אחת', 'איכ', 'אינ', 'אל', 'אלה', 'אמ', 'אנחנו', 'אני', 'אצל', 'את', 'אתה', 'אתמ', 'בה', 'בהמ', 'בו', 'בינ', 'בלי', 'גמ', 'האלה', 'הוא', 'הזאת', 'הזה', 'היא', 'היה', 'היו', 'הייתה', 'המ', 'הנ', 'זאת', 'זה', 'זו', 'יותר', 'יש', 'כאנ', 'כבר', 'כדי', 'כי', 'ככ', 'כל', 'כמו', 'כנ', 'לא', 'לה', 'להיות', 'להמ', 'לו', 'לי', 'לכ', 'ללא', 'למה', 'לנו', 'לפני', 'מאוד', 'מה', 'מי', 'מעל', 'עד', 'עוד', 'על', 'עמ', 'פחות', 'רק', 'של', 'שלה', 'שלו', 'שלי', 'שלכ', 'שלנו', 'שמ', 'תחת'])
$$;

-- Variants of a Hebrew word: without one or two leading prefix letters (ו ה ב כ ל מ ש)
-- and without a plural or feminine ending (ים, ות, ה), keeping at least three letters.
-- Variants are indexed with a lower weight than the words themselves.
create function ngg_simulation.kb_variants(p_token text)
returns text[]
language plpgsql
immutable
parallel safe
set search_path = ''
as $$
declare
  bases text[] := array[p_token];
  result text[] := '{}';
  b text;
begin
  if p_token !~ '^[\u05D0-\u05EA]+$' then
    return result;
  end if;
  if p_token ~ '^[והבכלמש][\u05D0-\u05EA]{3,}$' then
    bases := bases || pg_catalog.substr(p_token, 2);
  end if;
  if p_token ~ '^[והבכלמש]{2}[\u05D0-\u05EA]{3,}$' then
    bases := bases || pg_catalog.substr(p_token, 3);
  end if;
  foreach b in array bases loop
    if b <> p_token then
      result := result || b;
    end if;
    if b ~ '^[\u05D0-\u05EA]{3,}(ימ|ות)$' then
      result := result || pg_catalog.substr(b, 1, pg_catalog.char_length(b) - 2);
    elsif b ~ '^[\u05D0-\u05EA]{3,}ה$' then
      result := result || pg_catalog.substr(b, 1, pg_catalog.char_length(b) - 1);
    end if;
  end loop;
  return result;
end
$$;

-- Search vector: words (weight A), Hebrew variants (B), English stems of Latin words (C).
create function ngg_simulation.kb_search_vector(p_text text)
returns tsvector
language sql
immutable
parallel safe
set search_path = ''
as $$
  with t as (select ngg_simulation.kb_tokens(p_text) as tokens)
  select pg_catalog.setweight(pg_catalog.to_tsvector('simple', pg_catalog.array_to_string(t.tokens, ' ')), 'A')
      || pg_catalog.setweight(pg_catalog.to_tsvector('simple', pg_catalog.array_to_string(
           array(select v from pg_catalog.unnest(t.tokens) as w,
                 pg_catalog.unnest(ngg_simulation.kb_variants(w)) as v), ' ')), 'B')
      || pg_catalog.setweight(pg_catalog.to_tsvector('english', pg_catalog.array_to_string(
           array(select w from pg_catalog.unnest(t.tokens) as w where w ~ '^[a-z]'), ' ')), 'C')
  from t
$$;

-- Query: any of the first 40 words, their variants or their English stems (OR), so a
-- question matches passages that share its key terms. NULL when nothing is searchable.
create function ngg_simulation.kb_query(p_text text)
returns tsquery
language sql
immutable
parallel safe
set search_path = ''
as $$
  with w as (
    select tokens[1:40] as tokens from (select ngg_simulation.kb_tokens(pg_catalog.left(p_text, 4000)) as tokens) s
  ), terms as (
    select distinct term from (
      select pg_catalog.unnest(w.tokens) as term from w
      union all
      select pg_catalog.unnest(ngg_simulation.kb_variants(x)) from w, pg_catalog.unnest(w.tokens) as x
      union all
      select pg_catalog.unnest(pg_catalog.tsvector_to_array(pg_catalog.to_tsvector('english',
        pg_catalog.array_to_string(array(select x from pg_catalog.unnest(w.tokens) as x where x ~ '^[a-z]'), ' '))))
      from w
    ) all_terms
    where term ~ '^[a-z0-9\u05D0-\u05EA]+$'
  )
  select case when count(*) = 0 then null
              else pg_catalog.to_tsquery('simple', pg_catalog.string_agg(pg_catalog.quote_literal(term), ' | '))
         end
  from terms
$$;

-- -----------------------------------------------------------------------------
-- Documents, versions and passages
-- -----------------------------------------------------------------------------
create table ngg_simulation.knowledge_sources (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  knowledge_base_id uuid not null,
  title text not null check (char_length(title) between 1 and 200),
  kind text not null check (kind in ('file', 'text')),
  status text not null default 'active' check (status in ('active', 'removed')),
  data_classification text not null default 'fictional'
    check (data_classification in ('fictional', 'internal', 'personal')),
  current_version_id uuid,
  removed_at timestamptz,
  purge_after timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (knowledge_base_id, organization_id)
    references ngg_simulation.knowledge_bases (id, organization_id) on delete cascade,
  unique (id, organization_id),
  unique (id, knowledge_base_id, organization_id),
  check ((status = 'removed') = (removed_at is not null and purge_after is not null))
);
comment on table ngg_simulation.knowledge_sources is
  'A document in a knowledge base (file or manual text). Private material: editors only.';
create index knowledge_sources_org_idx on ngg_simulation.knowledge_sources (organization_id);
create index knowledge_sources_kb_idx on ngg_simulation.knowledge_sources (knowledge_base_id);
create index knowledge_sources_created_by_idx on ngg_simulation.knowledge_sources (created_by);
create index knowledge_sources_purge_idx on ngg_simulation.knowledge_sources (purge_after)
  where status = 'removed';

create table ngg_simulation.knowledge_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  source_id uuid not null,
  version_no integer not null check (version_no between 1 and 1000),
  origin text not null check (origin in ('upload', 'manual', 'correction')),
  file_id uuid,
  based_on_version_id uuid,
  status text not null default 'awaiting_file'
    check (status in ('awaiting_file', 'awaiting_text', 'ready', 'needs_ocr', 'empty', 'failed')),
  extraction_method text check (extraction_method in ('pdf', 'docx', 'text', 'markdown', 'manual')),
  page_count integer check (page_count between 0 and 100000),
  pages_with_text integer check (pages_with_text between 0 and 100000),
  warnings text[] not null default '{}' check (cardinality(warnings) <= 20),
  failure_code text check (failure_code ~ '^[a-z_]{1,40}$'),
  language text check (language in ('he', 'en', 'mixed', 'unknown')),
  char_count integer not null default 0 check (char_count >= 0),
  content text check (content is null or char_length(content) <= 1000000),
  created_at timestamptz not null default now(),
  created_by uuid references ngg_simulation.profiles (user_id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  unique (id, source_id, organization_id),
  unique (source_id, version_no),
  foreign key (source_id, organization_id)
    references ngg_simulation.knowledge_sources (id, organization_id) on delete cascade,
  foreign key (file_id, organization_id)
    references ngg_simulation.knowledge_documents (id, organization_id),
  foreign key (based_on_version_id, source_id, organization_id)
    references ngg_simulation.knowledge_versions (id, source_id, organization_id)
    on delete set null (based_on_version_id),
  check ((origin = 'upload') = (file_id is not null) or origin = 'correction')
);
comment on table ngg_simulation.knowledge_versions is
  'Versions of a knowledge document with extraction status and normalised text. Immutable once processed.';
create index knowledge_versions_org_idx on ngg_simulation.knowledge_versions (organization_id);
create index knowledge_versions_source_idx on ngg_simulation.knowledge_versions (source_id);
create index knowledge_versions_file_idx on ngg_simulation.knowledge_versions (file_id);
create index knowledge_versions_based_on_idx on ngg_simulation.knowledge_versions (based_on_version_id);
create index knowledge_versions_created_by_idx on ngg_simulation.knowledge_versions (created_by);

-- The current version must belong to the same document.
alter table ngg_simulation.knowledge_sources
  add constraint knowledge_sources_current_version_fkey
  foreign key (current_version_id, id, organization_id)
  references ngg_simulation.knowledge_versions (id, source_id, organization_id)
  on delete set null (current_version_id);
create index knowledge_sources_current_version_idx on ngg_simulation.knowledge_sources (current_version_id);

create table ngg_simulation.knowledge_chunks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  knowledge_base_id uuid not null,
  source_id uuid not null,
  version_id uuid not null,
  ordinal integer not null check (ordinal between 0 and 100000),
  heading text check (heading is null or char_length(heading) <= 300),
  content text not null check (char_length(content) between 1 and 4000),
  char_start integer not null check (char_start >= 0),
  char_end integer not null check (char_end > char_start),
  search_vector tsvector generated always as
    (ngg_simulation.kb_search_vector(coalesce(heading, '') || ' ' || content)) stored,
  unique (version_id, ordinal),
  foreign key (version_id, source_id, organization_id)
    references ngg_simulation.knowledge_versions (id, source_id, organization_id) on delete cascade,
  foreign key (source_id, knowledge_base_id, organization_id)
    references ngg_simulation.knowledge_sources (id, knowledge_base_id, organization_id) on delete cascade
);
comment on table ngg_simulation.knowledge_chunks is
  'Searchable passages of knowledge document versions (PostgreSQL full-text search). Editors only.';
create index knowledge_chunks_search_idx on ngg_simulation.knowledge_chunks using gin (search_vector);
create index knowledge_chunks_org_idx on ngg_simulation.knowledge_chunks (organization_id);
create index knowledge_chunks_kb_idx on ngg_simulation.knowledge_chunks (knowledge_base_id);
create index knowledge_chunks_source_idx on ngg_simulation.knowledge_chunks (source_id);

-- -----------------------------------------------------------------------------
-- Rules enforced by the database
-- -----------------------------------------------------------------------------
-- Documents: only in active knowledge bases; removal sets the retention date from
-- app_limits; the current version must be processed and ready.
create function ngg_simulation.knowledge_source_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim ngg_simulation.app_limits := ngg_simulation.limits();
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from ngg_simulation.knowledge_bases kb
                   where kb.id = new.knowledge_base_id and kb.organization_id = new.organization_id
                     and kb.status = 'active') then
      raise exception 'the knowledge base is archived' using errcode = 'NG409';
    end if;
    new.status := 'active';
    new.removed_at := null;
    new.purge_after := null;
    new.current_version_id := null;
    return new;
  end if;

  if new.status = 'removed' and old.status = 'active' then
    new.removed_at := pg_catalog.now();
    new.purge_after := pg_catalog.now() + pg_catalog.make_interval(days => lim.knowledge_removal_retention_days);
  elsif new.status = 'active' and old.status = 'removed' then
    new.removed_at := null;
    new.purge_after := null;
  else
    new.removed_at := old.removed_at;
    new.purge_after := old.purge_after;
  end if;

  if new.current_version_id is distinct from old.current_version_id and new.current_version_id is not null
     and not exists (select 1 from ngg_simulation.knowledge_versions v
                     where v.id = new.current_version_id and v.source_id = new.id and v.status = 'ready') then
    raise exception 'only a ready version can be current' using errcode = 'NG409';
  end if;
  return new;
end
$$;
create trigger knowledge_sources_guard before insert or update on ngg_simulation.knowledge_sources
  for each row execute function ngg_simulation.knowledge_source_guard();

-- Versions: numbered by the database; text measured by the database; quotas for text per
-- version and per organisation and for versions per document; immutable once processed.
create function ngg_simulation.knowledge_version_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim ngg_simulation.app_limits := ngg_simulation.limits();
  org_chars bigint;
  versions integer;
begin
  if tg_op = 'UPDATE' then
    if old.status not in ('awaiting_file', 'awaiting_text', 'failed') then
      raise exception 'a processed version cannot be changed; save a correction as a new version'
        using errcode = 'NG409';
    end if;
    new.version_no := old.version_no;
    new.origin := old.origin;
    new.file_id := old.file_id;
    new.based_on_version_id := old.based_on_version_id;
  end if;

  new.char_count := coalesce(pg_catalog.char_length(new.content), 0);
  if new.char_count > lim.max_knowledge_chars_per_version then
    raise exception 'the text exceeds the limit per version' using errcode = 'NG413';
  end if;

  -- Serialise per organisation so concurrent saves cannot overshoot the quotas.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('ngg_simulation.knowledge:' || new.organization_id::text, 0));

  select coalesce(sum(v.char_count), 0) into org_chars
  from ngg_simulation.knowledge_versions v
  where v.organization_id = new.organization_id and v.id <> new.id;
  if org_chars + new.char_count > lim.max_knowledge_chars_per_org then
    raise exception 'knowledge text quota exceeded' using errcode = 'NG507';
  end if;

  if tg_op = 'INSERT' then
    select count(*), coalesce(max(v.version_no), 0) + 1 into versions, new.version_no
    from ngg_simulation.knowledge_versions v where v.source_id = new.source_id;
    if versions >= lim.max_knowledge_versions_per_document then
      raise exception 'version limit per document reached' using errcode = 'NG507';
    end if;
  end if;
  return new;
end
$$;
create trigger knowledge_versions_guard before insert or update on ngg_simulation.knowledge_versions
  for each row execute function ngg_simulation.knowledge_version_guard();

-- Passages are written only while their version is being processed.
create function ngg_simulation.knowledge_chunk_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from ngg_simulation.knowledge_versions v
                 where v.id = new.version_id and v.status in ('awaiting_text', 'failed')) then
    raise exception 'passages can only be added while a version is processed' using errcode = 'NG409';
  end if;
  return new;
end
$$;
create trigger knowledge_chunks_guard before insert on ngg_simulation.knowledge_chunks
  for each row execute function ngg_simulation.knowledge_chunk_guard();

create trigger knowledge_sources_stamp before insert on ngg_simulation.knowledge_sources
  for each row execute function ngg_simulation.stamp_actor();
create trigger knowledge_versions_stamp before insert on ngg_simulation.knowledge_versions
  for each row execute function ngg_simulation.stamp_actor();
create trigger knowledge_sources_touch before update on ngg_simulation.knowledge_sources
  for each row execute function ngg_simulation.touch_updated_at();
create trigger knowledge_versions_touch before update on ngg_simulation.knowledge_versions
  for each row execute function ngg_simulation.touch_updated_at();

-- Creation, removal, restore, deletion and archiving are audited (identifiers and status only).
create trigger knowledge_sources_audit after insert or update of status or delete on ngg_simulation.knowledge_sources
  for each row execute function ngg_simulation.audit_row_change();
create trigger knowledge_bases_audit after insert or update of status or delete on ngg_simulation.knowledge_bases
  for each row execute function ngg_simulation.audit_row_change();

-- -----------------------------------------------------------------------------
-- Retrieval: ranked passages of the current, ready version of active documents in active
-- knowledge bases, limited to the given data classes. Runs under the caller's row level
-- security, so it only ever sees the caller's organisations.
-- -----------------------------------------------------------------------------
create function ngg_simulation.search_knowledge(
  p_knowledge_base_ids uuid[],
  p_query text,
  p_data_classes text[],
  p_limit integer
)
returns table (
  chunk_id uuid,
  knowledge_base_id uuid,
  knowledge_base_name text,
  source_id uuid,
  source_title text,
  version_id uuid,
  version_no integer,
  ordinal integer,
  heading text,
  content text,
  rank real
)
language sql
stable
set search_path = ''
as $$
  with q as (select ngg_simulation.kb_query(p_query) as tsq)
  select c.id, c.knowledge_base_id, kb.name, s.id, s.title, v.id, v.version_no, c.ordinal, c.heading, c.content,
         pg_catalog.ts_rank_cd(c.search_vector, q.tsq, 1)
  from q
  join ngg_simulation.knowledge_chunks c on c.search_vector @@ q.tsq
  join ngg_simulation.knowledge_sources s
    on s.id = c.source_id and s.organization_id = c.organization_id and s.current_version_id = c.version_id
  join ngg_simulation.knowledge_versions v on v.id = c.version_id and v.organization_id = c.organization_id
  join ngg_simulation.knowledge_bases kb on kb.id = c.knowledge_base_id and kb.organization_id = c.organization_id
  where q.tsq is not null
    and c.knowledge_base_id = any (p_knowledge_base_ids)
    and kb.status = 'active'
    and s.status = 'active'
    and v.status = 'ready'
    and s.data_classification = any (p_data_classes)
  order by 11 desc, c.source_id, c.ordinal
  limit least(greatest(coalesce(p_limit, 10), 1), 50)
$$;
comment on function ngg_simulation.search_knowledge(uuid[], text, text[], integer) is
  'Ranked knowledge passages for the given knowledge bases, under the caller''s row level security.';

-- -----------------------------------------------------------------------------
-- Privileges and row level security
-- -----------------------------------------------------------------------------
revoke all on all tables in schema ngg_simulation from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.kb_normalize(text) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.kb_tokens(text) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.kb_variants(text) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.kb_search_vector(text) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.kb_query(text) from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.knowledge_source_guard() from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.knowledge_version_guard() from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.knowledge_chunk_guard() from public, anon, authenticated, service_role;
revoke all on function ngg_simulation.search_knowledge(uuid[], text, text[], integer) from public, anon, authenticated, service_role;

grant execute on function ngg_simulation.kb_normalize(text) to ngg_simulation_api;
grant execute on function ngg_simulation.kb_tokens(text) to ngg_simulation_api;
grant execute on function ngg_simulation.kb_variants(text) to ngg_simulation_api;
grant execute on function ngg_simulation.kb_search_vector(text) to ngg_simulation_api;
grant execute on function ngg_simulation.kb_query(text) to ngg_simulation_api;
grant execute on function ngg_simulation.search_knowledge(uuid[], text, text[], integer) to ngg_simulation_api;

grant update (status) on ngg_simulation.knowledge_bases to ngg_simulation_api;

grant select, delete on ngg_simulation.knowledge_sources to ngg_simulation_api;
grant insert (organization_id, knowledge_base_id, title, kind, data_classification)
  on ngg_simulation.knowledge_sources to ngg_simulation_api;
grant update (title, status, current_version_id) on ngg_simulation.knowledge_sources to ngg_simulation_api;

grant select, delete on ngg_simulation.knowledge_versions to ngg_simulation_api;
grant insert (organization_id, source_id, origin, file_id, based_on_version_id, status, extraction_method,
              page_count, pages_with_text, warnings, failure_code, language, content)
  on ngg_simulation.knowledge_versions to ngg_simulation_api;
grant update (status, extraction_method, page_count, pages_with_text, warnings, failure_code, language, content)
  on ngg_simulation.knowledge_versions to ngg_simulation_api;

grant select, delete on ngg_simulation.knowledge_chunks to ngg_simulation_api;
grant insert (organization_id, knowledge_base_id, source_id, version_id, ordinal, heading, content, char_start, char_end)
  on ngg_simulation.knowledge_chunks to ngg_simulation_api;

alter table ngg_simulation.knowledge_sources enable row level security;
alter table ngg_simulation.knowledge_versions enable row level security;
alter table ngg_simulation.knowledge_chunks enable row level security;

create policy knowledge_sources_editors on ngg_simulation.knowledge_sources for all to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])))
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy knowledge_versions_editors on ngg_simulation.knowledge_versions for all to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])))
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
create policy knowledge_chunks_editors on ngg_simulation.knowledge_chunks for all to ngg_simulation_api
  using (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])))
  with check (organization_id in (select ngg_simulation.actor_org_ids(array['org_admin', 'creator'])));
