-- =============================================================================
-- NGG Simulation Studio · first administrators and the NGG organisation.
-- Run once in the SQL Editor, after the migrations.
--
-- Before running:
--   1. Each person needs an account in this Supabase project with an email and a
--      password: Authentication > Users > Add user > Create new user (Auto Confirm
--      User on). Passwords are set there or by the person, never in this file.
--   2. Replace the two addresses on the lines marked EDIT. Leave the second one as ''
--      if there is only one administrator.
--
-- Both people become platform administrators and administrators of the NGG
-- organisation. Accounts are only looked up, never changed. Everything runs in one
-- transaction: if any step fails, nothing is applied. Every step is recorded in
-- ngg_simulation.audit_events. Works only while no platform administrator exists.
-- =============================================================================
do $$
declare
  first_email  constant text := '<FIRST-ADMIN-EMAIL>';   -- EDIT
  second_email constant text := '<SECOND-ADMIN-EMAIL>';  -- EDIT, or '' for none
  matches   uuid[];
  first_id  uuid;
  second_id uuid;
  ngg_org   uuid;
begin
  select coalesce(array_agg(u.id), '{}') into matches
  from auth.users u where lower(u.email) = lower(trim(first_email));
  if cardinality(matches) <> 1 then
    raise exception 'first address: % matching accounts (expected 1). Create the account in Authentication > Users, then run this again.',
      cardinality(matches);
  end if;
  first_id := matches[1];

  if trim(second_email) <> '' then
    select coalesce(array_agg(u.id), '{}') into matches
    from auth.users u where lower(u.email) = lower(trim(second_email));
    if cardinality(matches) <> 1 then
      raise exception 'second address: % matching accounts (expected 1). Create the account in Authentication > Users, then run this again.',
        cardinality(matches);
    end if;
    second_id := matches[1];
    if second_id = first_id then
      raise exception 'the two addresses belong to the same account';
    end if;
  end if;

  perform ngg_simulation.bootstrap_platform_admin(first_id, split_part(trim(first_email), '@', 1));
  perform pg_catalog.set_config('ngg_simulation.actor_user_id', first_id::text, true);
  perform ngg_simulation.admin_create_organization('ngg', 'NGG', 'ngg');
  select o.id into ngg_org from ngg_simulation.organizations o where o.slug = 'ngg';
  perform ngg_simulation.admin_grant_membership(ngg_org, first_id, 'org_admin');

  if second_id is not null then
    perform ngg_simulation.admin_upsert_profile(second_id, split_part(trim(second_email), '@', 1), true);
    perform ngg_simulation.admin_grant_membership(ngg_org, second_id, 'org_admin');
  end if;
end
$$;

-- Check: one row per person with access.
select u.email, p.is_platform_admin, o.slug as organisation, m.role
from ngg_simulation.profiles p
join auth.users u on u.id = p.user_id
left join ngg_simulation.organization_memberships m on m.user_id = p.user_id
left join ngg_simulation.organizations o on o.id = m.organization_id
order by u.email;
