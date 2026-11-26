-- A second application sharing the same project. TEST FIXTURE ONLY.
-- Its objects must be byte-for-byte unchanged by the NGG migrations and rollback,
-- its users must keep working, and nothing of NGG's must be reachable from it.

create table public.crm_notes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  body text not null
);
alter table public.crm_notes enable row level security;
create policy crm_notes_owner on public.crm_notes for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
grant select, insert, update, delete on public.crm_notes to authenticated;

create function public.crm_note_count() returns bigint language sql stable as
  'select count(*) from public.crm_notes';

create function public.crm_touch() returns trigger language plpgsql as $$
begin
  new.body := trim(new.body);
  return new;
end
$$;
create trigger crm_notes_touch before insert or update on public.crm_notes
  for each row execute function public.crm_touch();

-- The other application's own backend role.
create role crm_service nologin;
grant usage on schema public to crm_service;
grant select on public.crm_notes to crm_service;

-- Its storage bucket and bucket-scoped policies.
insert into storage.buckets (id, name, public) values ('crm-files', 'crm-files', false);
create policy crm_files_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'crm-files' and owner = auth.uid());
create policy crm_files_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'crm-files' and owner = auth.uid());
