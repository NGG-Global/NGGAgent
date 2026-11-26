-- Minimal stand-in for the parts of a Supabase project the NGG migrations touch.
-- TEST FIXTURE ONLY. It reproduces the documented behaviour the migrations rely on:
--   * roles anon, authenticated, service_role (BYPASSRLS);
--   * a non-superuser migration role with CREATEROLE and BYPASSRLS, like Supabase's
--     `postgres` role (here called `migrator`), able to create policies on storage.objects;
--   * auth.users and auth.uid() reading the request.jwt.claims setting;
--   * storage.buckets and storage.objects with RLS enabled and the usual grants.
-- It is not Supabase: final verification on a real project is a manual step.

do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then create role supabase_auth_admin nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_storage_admin') then create role supabase_storage_admin nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'migrator') then create role migrator nologin createrole bypassrls; end if;
end
$roles$;

grant anon, authenticated, service_role to migrator;
grant supabase_storage_admin to migrator;
grant create, usage on schema public to migrator;
do $db$ begin execute format('grant create on database %I to migrator', current_database()); end $db$;

create schema auth authorization supabase_auth_admin;
create table auth.users (
  id uuid primary key,
  email text unique,
  created_at timestamptz not null default now()
);
alter table auth.users owner to supabase_auth_admin;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(coalesce(
    current_setting('request.jwt.claim.sub', true),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  ), '')::uuid
$$;
alter function auth.uid() owner to supabase_auth_admin;
grant usage on schema auth to anon, authenticated, service_role, migrator;
grant references (id) on auth.users to migrator;

create schema storage authorization supabase_storage_admin;
create table storage.buckets (
  id text primary key,
  name text not null unique,
  owner uuid,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text not null,
  owner uuid,
  metadata jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (bucket_id, name)
);
alter table storage.buckets owner to supabase_storage_admin;
alter table storage.objects owner to supabase_storage_admin;
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language plpgsql immutable as $$
declare _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[1:array_length(_parts, 1) - 1];
end
$$;
alter function storage.foldername(text) owner to supabase_storage_admin;
grant usage on schema storage to anon, authenticated, service_role, migrator;
grant all on storage.buckets, storage.objects to anon, authenticated, service_role;
grant select on storage.buckets, storage.objects to migrator;
