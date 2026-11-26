-- =============================================================================
-- NGG Simulation Studio · migration 5 of 5 · private storage buckets and policies
--
-- Effect on other applications — READ BEFORE APPLYING:
--   * Writes nothing to the storage schema's tables. The two private buckets are created
--     beforehand in the Dashboard (docs/SUPABASE_INTEGRATION.md, step 3), as Supabase
--     recommends treating the storage schema as read-only; this file checks that they
--     exist with the expected settings and stops otherwise.
--   * Adds three PERMISSIVE policies named ngg_simulation_* to storage.objects, the table
--     shared by every bucket in the project. Each policy applies to the `authenticated`
--     role and is limited to the two NGG buckets by `bucket_id in (...)`, so it cannot
--     grant access to any other bucket. Existing policies are not modified.
--   * PostgreSQL checks EXECUTE permission on every function named in a policy for every
--     query the policy applies to, even when the bucket condition is false. The policies
--     call ngg_simulation.storage_object_access, so `authenticated` is granted USAGE on
--     the schema and EXECUTE on that one function in this same transaction. Never revoke
--     these grants while the policies exist: other applications' signed-in Storage
--     requests would fail. The rollback script drops the policies first.
--   * The function returns a boolean for the caller's own access only; it is not
--     reachable through the Data API because the schema is not exposed.
--
-- Object names are fixed by the database (knowledge_documents.storage_path and
-- simulation_assets.storage_path): <organization>/<parent>/<record>/<file>.
-- Uploads are accepted only for a registered record in status 'pending_upload', which
-- is how the per-organisation and project-wide storage quotas are enforced.
-- Overwrites and moves are not allowed (no UPDATE policy).
-- =============================================================================

do $guard$
begin
  if not exists (select 1 from ngg_simulation.schema_migrations where version = '20261126120300') then
    raise exception 'apply 20261126120300_ngg_simulation_security first';
  end if;
  -- Buckets must exist (created in the Dashboard), be private and carry the limits below.
  if (select count(*) from storage.buckets b
      where (b.id = 'ngg-simulation-knowledge' and b.public = false
             and b.file_size_limit between 1 and 10485760
             and b.allowed_mime_types @> array['application/pdf', 'text/plain', 'text/markdown',
                   'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
             and b.allowed_mime_types <@ array['application/pdf', 'text/plain', 'text/markdown',
                   'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
         or (b.id = 'ngg-simulation-assets' and b.public = false
             and b.file_size_limit between 1 and 5242880
             and b.allowed_mime_types @> array['image/png', 'image/jpeg', 'image/webp', 'application/pdf']
             and b.allowed_mime_types <@ array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])) <> 2 then
    raise exception 'create the private buckets ngg-simulation-knowledge and ngg-simulation-assets with the documented size and type limits first';
  end if;
  if exists (select 1 from storage.objects where bucket_id in ('ngg-simulation-knowledge', 'ngg-simulation-assets')) then
    raise exception 'the NGG buckets must be empty before their policies are created';
  end if;
  if exists (select 1 from pg_catalog.pg_policies
             where schemaname = 'storage' and tablename = 'objects' and policyname like 'ngg\_simulation\_%') then
    raise exception 'storage.objects already has ngg_simulation_* policies';
  end if;
end
$guard$;
insert into ngg_simulation.schema_migrations (version, name) values ('20261126120400', 'storage');

-- Access decision for one object, for the signed-in Supabase user making the request.
--   knowledge: read/insert/delete by org_admin and creator (private documents);
--   assets:    read by any member, insert/delete by org_admin and creator.
-- Inserts additionally require a registered record awaiting upload at exactly that path.
create function ngg_simulation.storage_object_access(p_bucket text, p_name text, p_operation text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  parts text[] := pg_catalog.string_to_array(p_name, '/');
  org uuid;
  member_role text;
  uuid_pattern constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if uid is null or p_bucket is null or p_name is null
     or pg_catalog.array_length(parts, 1) <> 4
     or parts[1] !~ uuid_pattern or parts[2] !~ uuid_pattern or parts[3] !~ uuid_pattern then
    return false;
  end if;
  org := parts[1]::uuid;

  select m.role into member_role
  from ngg_simulation.organization_memberships m
  join ngg_simulation.profiles p on p.user_id = m.user_id and p.status = 'active'
  join ngg_simulation.organizations o on o.id = m.organization_id and o.status = 'active'
  where m.user_id = uid and m.organization_id = org;
  if member_role is null then
    return false;
  end if;

  if p_bucket = 'ngg-simulation-knowledge' then
    if member_role not in ('org_admin', 'creator') then
      return false;
    end if;
    if p_operation = 'insert' then
      return exists (select 1 from ngg_simulation.knowledge_documents d
                     where d.storage_path = p_name and d.organization_id = org and d.status = 'pending_upload');
    end if;
    return p_operation in ('read', 'delete');
  end if;

  if p_bucket = 'ngg-simulation-assets' then
    if p_operation = 'read' then
      return true;
    end if;
    if member_role not in ('org_admin', 'creator') then
      return false;
    end if;
    if p_operation = 'insert' then
      return exists (select 1 from ngg_simulation.simulation_assets a
                     where a.storage_path = p_name and a.organization_id = org and a.status = 'pending_upload');
    end if;
    return p_operation = 'delete';
  end if;

  return false;
end
$$;

revoke all on function ngg_simulation.storage_object_access(text, text, text) from public, anon, service_role;
grant usage on schema ngg_simulation to authenticated;
grant execute on function ngg_simulation.storage_object_access(text, text, text) to authenticated;

create policy ngg_simulation_objects_select on storage.objects
  for select to authenticated
  using (
    bucket_id in ('ngg-simulation-knowledge', 'ngg-simulation-assets')
    and ngg_simulation.storage_object_access(bucket_id, name, 'read')
  );

create policy ngg_simulation_objects_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('ngg-simulation-knowledge', 'ngg-simulation-assets')
    and ngg_simulation.storage_object_access(bucket_id, name, 'insert')
  );

create policy ngg_simulation_objects_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('ngg-simulation-knowledge', 'ngg-simulation-assets')
    and ngg_simulation.storage_object_access(bucket_id, name, 'delete')
  );
