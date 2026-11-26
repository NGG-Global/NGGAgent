-- =============================================================================
-- NGG Simulation Studio · first administrator, first organisation, first creators.
-- Run once in the SQL Editor after the migrations. Replace the placeholders:
--   <ADMIN-USER-ID>    UUID of the administrator's existing account
--                      (Dashboard > Authentication > Users > the user > User UID)
--   <CREATOR-USER-ID>  UUID of each creator's existing account (repeat the two lines per creator)
-- Accounts are only referenced, never changed. Every step is recorded in
-- ngg_simulation.audit_events. bootstrap_platform_admin works only while no
-- platform administrator exists.
-- =============================================================================
select ngg_simulation.bootstrap_platform_admin('<ADMIN-USER-ID>', 'NGG administrator');

begin;
select set_config('ngg_simulation.actor_user_id', '<ADMIN-USER-ID>', true);
select ngg_simulation.admin_create_organization('ngg', 'NGG', 'ngg');
select ngg_simulation.admin_grant_membership(
  (select id from ngg_simulation.organizations where slug = 'ngg'), '<ADMIN-USER-ID>', 'org_admin');

-- Creators (optional now; repeat for each person):
-- select ngg_simulation.admin_upsert_profile('<CREATOR-USER-ID>', 'Creator name', false);
-- select ngg_simulation.admin_grant_membership(
--   (select id from ngg_simulation.organizations where slug = 'ngg'), '<CREATOR-USER-ID>', 'creator');
commit;

-- Check: one row per person with access.
select p.display_name, p.is_platform_admin, o.slug, m.role
from ngg_simulation.profiles p
left join ngg_simulation.organization_memberships m on m.user_id = p.user_id
left join ngg_simulation.organizations o on o.id = m.organization_id
order by p.display_name;
