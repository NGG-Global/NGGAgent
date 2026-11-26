-- =============================================================================
-- Catalog fingerprint of everything that is NOT NGG Simulation Studio. Read-only.
--
-- Run it in the SQL editor immediately before applying the migrations, save the
-- result, run it again afterwards (and after any rollback) and compare: every row
-- must be identical. A difference means another application's objects, privileges,
-- policies, triggers, roles or buckets changed and must be investigated.
--
-- Excluded on purpose: objects in schema ngg_simulation, roles named ngg_simulation_*,
-- policies named ngg_simulation_*, the two NGG buckets, statistics that change on their own
-- (row counts, sizes, timestamps), and temporary schemas and objects (pg_temp_*,
-- pg_toast_temp_*), which any connection of any application can create at any time.
-- =============================================================================
with items as (
  -- Schemas and their privileges
  select 'schema' as category, n.nspname as item, coalesce(n.nspacl::text, '') || ' owner=' || pg_catalog.pg_get_userbyid(n.nspowner) as definition
  from pg_catalog.pg_namespace n
  where n.nspname <> 'ngg_simulation'
    and n.nspname not like 'pg\_temp\_%' and n.nspname not like 'pg\_toast\_temp\_%'

  union all
  -- Tables, views, sequences: ownership, privileges and RLS flags
  select 'relation', n.nspname || '.' || c.relname,
         c.relkind::text || ' owner=' || pg_catalog.pg_get_userbyid(c.relowner)
         || ' rls=' || c.relrowsecurity || ' force=' || c.relforcerowsecurity
         || ' acl=' || coalesce(c.relacl::text, '')
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname <> 'ngg_simulation' and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
    and n.nspname not in ('pg_toast') and n.nspname not like 'pg_temp%'

  union all
  -- Column definitions and column privileges
  select 'column', n.nspname || '.' || c.relname || '.' || a.attname,
         pg_catalog.format_type(a.atttypid, a.atttypmod) || ' notnull=' || a.attnotnull
         || ' acl=' || coalesce(a.attacl::text, '')
  from pg_catalog.pg_attribute a
  join pg_catalog.pg_class c on c.oid = a.attrelid
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname not in ('ngg_simulation', 'pg_catalog', 'information_schema', 'pg_toast')
    and n.nspname not like 'pg_temp%'
    and c.relkind in ('r', 'p', 'v', 'm', 'f') and a.attnum > 0 and not a.attisdropped

  union all
  -- Row level security policies (other than the NGG storage policies)
  select 'policy', p.schemaname || '.' || p.tablename || '.' || p.policyname,
         p.permissive || ' ' || p.cmd || ' roles=' || p.roles::text
         || ' using=' || coalesce(p.qual, '') || ' check=' || coalesce(p.with_check, '')
  from pg_catalog.pg_policies p
  where p.schemaname <> 'ngg_simulation' and p.policyname not like 'ngg\_simulation\_%'
    and p.schemaname not like 'pg\_temp%'

  union all
  -- Triggers on tables outside the NGG schema
  select 'trigger', n.nspname || '.' || c.relname || '.' || t.tgname, pg_catalog.pg_get_triggerdef(t.oid)
  from pg_catalog.pg_trigger t
  join pg_catalog.pg_class c on c.oid = t.tgrelid
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where not t.tgisinternal and n.nspname <> 'ngg_simulation' and n.nspname not like 'pg\_temp%'

  union all
  -- Functions outside the NGG schema: signature, security, settings, privileges, body hash
  select 'function', n.nspname || '.' || p.proname || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')',
         'definer=' || p.prosecdef || ' config=' || coalesce(p.proconfig::text, '')
         || ' acl=' || coalesce(p.proacl::text, '') || ' owner=' || pg_catalog.pg_get_userbyid(p.proowner)
         || ' body=' || pg_catalog.md5(coalesce(p.prosrc, ''))
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname not in ('ngg_simulation', 'pg_catalog', 'information_schema')
    and n.nspname not like 'pg\_temp%'

  union all
  -- Roles other than NGG roles
  select 'role', r.rolname,
         'super=' || r.rolsuper || ' inherit=' || r.rolinherit || ' createrole=' || r.rolcreaterole
         || ' createdb=' || r.rolcreatedb || ' login=' || r.rolcanlogin || ' bypassrls=' || r.rolbypassrls
         || ' connlimit=' || r.rolconnlimit
  from pg_catalog.pg_roles r
  where r.rolname not like 'ngg\_simulation\_%'

  union all
  -- Role memberships that do not involve NGG roles
  select 'membership', pg_catalog.pg_get_userbyid(m.roleid) || ' -> ' || pg_catalog.pg_get_userbyid(m.member),
         'admin=' || m.admin_option
  from pg_catalog.pg_auth_members m
  where pg_catalog.pg_get_userbyid(m.roleid) not like 'ngg\_simulation\_%'
    and pg_catalog.pg_get_userbyid(m.member) not like 'ngg\_simulation\_%'

  union all
  -- Per-role and per-database settings other than NGG roles
  select 'setting', coalesce(pg_catalog.pg_get_userbyid(s.setrole), '*') || '@' || s.setdatabase::text,
         s.setconfig::text
  from pg_catalog.pg_db_role_setting s
  where s.setrole = 0 or pg_catalog.pg_get_userbyid(s.setrole) not like 'ngg\_simulation\_%'

  union all
  -- Default privileges
  select 'default_acl', pg_catalog.pg_get_userbyid(d.defaclrole) || ' ' || coalesce(n.nspname, '*') || ' ' || d.defaclobjtype::text,
         d.defaclacl::text
  from pg_catalog.pg_default_acl d
  left join pg_catalog.pg_namespace n on n.oid = d.defaclnamespace
  where coalesce(n.nspname, '') <> 'ngg_simulation'

  union all
  select 'extension', e.extname, e.extversion from pg_catalog.pg_extension e

  union all
  select 'event_trigger', t.evtname, t.evtevent || ' ' || t.evtenabled::text || ' ' || t.evtfoid::regproc::text
  from pg_catalog.pg_event_trigger t
)
select category, count(*) as items, pg_catalog.md5(string_agg(item || '=' || definition, E'\n' order by item)) as fingerprint
from items
group by category
union all
-- Buckets other than the NGG buckets (settings only)
select 'bucket', count(*),
       pg_catalog.md5(coalesce(string_agg(b.id || ' public=' || b.public || ' limit=' || coalesce(b.file_size_limit::text, '')
                      || ' types=' || coalesce(b.allowed_mime_types::text, ''), E'\n' order by b.id), ''))
from storage.buckets b
where b.id not in ('ngg-simulation-knowledge', 'ngg-simulation-assets')
order by category;
