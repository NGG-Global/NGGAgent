# Supabase integration (shared project)

Status (2026-11-28): **all eleven migrations are applied to the shared Supabase project** (1-5 on 2026-11-26/27, 6 on 2026-11-27, 7 to 11 on 2026-11-28), each manually, after review, between two catalogue fingerprints. Any further migration follows the same reviewed procedure (section 9); nothing here is ever applied automatically.

NGG Simulation Studio uses an existing Supabase project that already serves other applications. The integration is built so that those applications are unaffected: everything NGG owns lives in its own schema, roles, buckets and named policies; authentication settings are not changed; and no project-wide privileged key is used.

Facts about Supabase and Cloudflare in this document were checked against their official documentation on 2026-11-26 (section 14). Product behaviour changes; re-check the items marked "verify" before applying.

---

## 1. Decisions in brief

| Decision                   | Choice                                                                                                                                                                                | Why                                                                                                                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where NGG data lives       | Schema `ngg_simulation`, all tables, functions, triggers and policies inside it                                                                                                       | Isolation from other applications' `public` schema and migrations                                                                                                                                  |
| How the backend reaches it | Over PostgreSQL as the dedicated role `ngg_simulation_api`, through Cloudflare Hyperdrive to Supabase's session pooler, verifying Supabase's CA (verify-full), query caching disabled | Backend-only access is sufficient, so the schema is **not** exposed through the Data API and no global API setting changes                                                                         |
| Privileged keys            | The Supabase secret key / `service_role` is **never** used. The Worker refuses a secret key in `SUPABASE_PUBLISHABLE_KEY`                                                             | Supabase states the secret key "bypasses every Row Level Security policy" for the whole project; it cannot be scoped. `ngg_simulation_api` has privileges in one schema only and cannot bypass RLS |
| Authentication             | Supabase Auth of the shared project (email and password), called by the Worker with the publishable key                                                                               | Reuses `auth.users`; no provider, redirect URL or global setting changes                                                                                                                           |
| Application access         | Separate: an NGG profile plus organisation memberships, created only by administrators                                                                                                | An existing Supabase user of another application gets **no** access automatically. There is no trigger on `auth.users`                                                                             |
| Browser session            | Tokens in `HttpOnly`, `Secure`, `SameSite=Strict` cookies set by the Worker; the browser never talks to Supabase                                                                      | Tokens are not readable by page scripts; keeps CLAUDE.md's "web talks only to `/api`"                                                                                                              |
| Token verification         | Asymmetric signing keys: verified locally with the project's JWKS. Legacy shared-secret (HS256) projects: validated by Supabase Auth (`GET /auth/v1/user`)                            | The legacy JWT secret could forge tokens for every application in the project, so it is never requested                                                                                            |
| Participants               | Anonymous; a link token and then a session token, stored only as SHA-256 hashes; all participant writes through database functions                                                    | Participants never get Supabase accounts or creator access                                                                                                                                         |
| Storage                    | Two private buckets, `ngg-simulation-knowledge` and `ngg-simulation-assets`, created in the Dashboard; three bucket-scoped policies on `storage.objects`                              | Supabase recommends treating the storage schema as read-only; policies are the documented way to control access                                                                                    |
| Migrations                 | Five additive files, applied manually in **one transaction** after review; own ledger table `ngg_simulation.schema_migrations`                                                        | Supabase CLI `db push` refuses (or would need history "repair") when the remote history contains other applications' migrations                                                                    |

---

## 2. What the migrations create, and every point of contact with other applications

Files in `supabase/migrations/` (apply in this order, or use the bundle in section 9):

| File                                           | Creates                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20261126120000_ngg_simulation_foundation.sql` | Schema `ngg_simulation`; role `ngg_simulation_api` (NOLOGIN, connection limit 10, statement timeout 8 s, idle-in-transaction timeout 15 s, lock timeout 3 s, empty search_path); ledger; limits; profiles, organisations, memberships; authorization helpers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `20261126120100_ngg_simulation_content.sql`    | Simulations and immutable published versions, character configurations, behavioural rules, evaluation rubrics, knowledge bases and documents, simulation assets, workshops, participant links; storage quota trigger                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `20261126120200_ngg_simulation_runtime.sql`    | Sessions, conversation messages, evaluation results, AI provider configuration metadata, quota counters, usage events, append-only audit events; request entry points, participant runtime, administration and retention functions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `20261126120300_ngg_simulation_security.sql`   | Revokes everything from `PUBLIC`, `anon`, `authenticated`, `service_role`; column-level grants to `ngg_simulation_api`; RLS enabled on all 23 tables of migrations 1-5; policies                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `20261126120400_ngg_simulation_storage.sql`    | Checks the two buckets exist (private, size and type limits); `storage_object_access` function; three policies on `storage.objects`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `20261127120000_ngg_simulation_builder.sql`    | Phase 4: `simulation_drafts` (the builder's working copy as a JSON document, editors only, revision increased by a trigger); audit of simulation creation, archive and restore. Applied on its own with `supabase/bundle/upgrade_20261127120000_builder.sql` where migrations 1-5 already exist                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `20261128120000_ngg_simulation_knowledge.sql`  | Phase 6: knowledge sources, immutable versions and searchable passages, Hebrew-aware full-text search under row level security, quotas and retention. Upgrade file `upgrade_20261128120000_knowledge.sql`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `20261129120000_ngg_simulation_roleplay.sql`   | Phase 7: `version_definitions` (character and evaluator projections of a published version, editors only, immutable); session state, completion and restart columns; idempotency keys on messages; reports without a score; participant functions (`link_preview`, one projection function per audience, `participant_search_knowledge`, `record_turn`, `finish_session`, `restart_session`, `record_session_report`). Upgrade file `upgrade_20261129120000_roleplay.sql`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `20261130120000_ngg_simulation_evaluation.sql` | Phase 8: `evaluation_reviews` (append-only history of human reviews: reviewer, required reason, changes, the report after the change; organisation administrators and creators only); on `evaluation_results` the evaluator version (generated from the report), the original AI report, the review revision and the redaction time, and a unique `(id, organization_id)` key; functions `store_session_evaluation` (creator-run evaluation of a finished session, one result per session), `review_session_evaluation` (new revision, stale reviews refused), `redact_report_evidence` and `redacted_report` (quotations removed with the transcript), `guard_review_append_only` (trigger). Upgrade file `upgrade_20261130120000_evaluation.sql`                                                                                                                                                                                                                                                                                                                                                          |
| `20261201120000_ngg_simulation_workshops.sql`  | Phase 9: `workshop_admissions` (the waiting room: ticket hash only, position by arrival, organisation members may read it, column grants exclude the hash); workshop configuration columns on NGG's `workshops` (published version, expected participants, duration, turn limit, admission policy and rate, admission and feedback switches, request budget, opened and closed times) and on `simulation_sessions` (turn-limit snapshot, feedback requested and cancelled times); functions `workshop_state`, `workshop_admission` (fair admission under a row lock, within the workshop's and the database's limits; new tickets and polls rate-limited), `workshop_ticket_leave`, `workshop_link_state`, `participant_evaluation_gate`, `participant_workshop_budget`, `workshop_control` and `cancel_workshop_evaluations` (audited facilitator controls), `session_limits`, `purge_workshop_tickets` (seven days after the workshop ends, run by the retention job). Upgrade file `upgrade_20261201120000_workshops.sql`                                                                                |
| `20261202120000_ngg_simulation_access.sql`     | Phase 10: `organization_branding` (display name, primary colour, welcome and completion messages, a logo of at most 200 KB as `bytea`, an optional shorter transcript retention; members read, organisation administrators write); link options on NGG's `participant_links` (access-code hash and salt, never granted for reading by hash, sign-in required, conversations in progress, restart allowance) and columns on `simulation_sessions` (signed-in participant, deletion by the participant); functions `enter_link` (the single participant entry point: code with lockout, sign-in and membership, link concurrency, then a session or the workshop's waiting room), `link_access`, `link_branding`, `link_logo`, `participant_branding`, `participant_logo` (what a public client may know), `restart_link_session`, `unpublish_simulation` (retires published versions, audited), `participant_delete_session` and `apply_organization_retention` (shorter retention per organisation; clears session notes wherever the transcript is gone). Upgrade file `upgrade_20261202120000_access.sql` |

Everything outside schema `ngg_simulation` that the migrations touch:

| Object                    | What happens                                                                                                                                                                            | Effect on other applications                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Role `ngg_simulation_api` | Created (roles are cluster-wide). The migration stops if the name exists                                                                                                                | None                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `auth.users`              | Read-only foreign key from `ngg_simulation.profiles.user_id`, `ON DELETE CASCADE`                                                                                                       | When any application deletes a user, PostgreSQL also deletes that user's NGG profile and memberships (an indexed lookup). Nothing NGG owns can block the deletion: audit and usage rows have no foreign keys, by design. **Tested**                                                                                                                                                                                                      |
| `storage.objects`         | Three new PERMISSIVE policies `ngg_simulation_objects_select/insert/delete`, role `authenticated`, each limited by `bucket_id in ('ngg-simulation-knowledge', 'ngg-simulation-assets')` | Cannot grant access to any other bucket (permissive policies only add access, and only to NGG rows). Existing policies are not modified. **Tested**                                                                                                                                                                                                                                                                                      |
| `authenticated` role      | `USAGE` on schema `ngg_simulation` and `EXECUTE` on `ngg_simulation.storage_object_access(text, text, text)`                                                                            | Required because PostgreSQL checks `EXECUTE` on functions named in a policy for **every** query the policy applies to, even when the bucket condition is false (verified on PostgreSQL 16 and in PostgreSQL's executor source). Without the grant, every signed-in Storage request in the project would fail. The function returns only the caller's own access decision, and the schema is not exposed through the Data API. **Tested** |
| PostgREST schema cache    | Supabase reloads it after DDL, as it does for any migration                                                                                                                             | A routine reload                                                                                                                                                                                                                                                                                                                                                                                                                         |

Not touched: other schemas, tables, functions, triggers, buckets, policies, users, Auth providers, Site URL, redirect URLs, sign-up setting, Data API exposed schemas, extensions, database settings, global default privileges.

A catalog fingerprint (`supabase/checks/catalog_fingerprint.sql`) covers all non-NGG schemas, relations, columns, policies, triggers, functions, roles, memberships, settings, default privileges, extensions, event triggers and buckets. The test suite proves it is identical before and after applying the migrations and after rollback; the same query is part of the manual procedure.

---

## 3. Authorization model

**Authentication** (Supabase Auth) answers who the person is. **Application access** (schema `ngg_simulation`) answers whether they may use NGG Simulation Studio and in which organisations. A Supabase user without an active NGG profile is refused with `no_app_access` and the Supabase session that sign-in opened is ended again.

**Roles**

| Role                   | Where         | Can                                                                                                                                                                                                                                                                     |
| ---------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform administrator | `profiles`    | Provision profiles, create organisations, grant any membership, manage AI provider metadata, read usage and audit events, see capacity status                                                                                                                           |
| `org_admin`            | membership    | Everything a creator can, plus delete simulations, workshops, links, sessions and transcripts (data requests); grant or revoke `creator` and `viewer` in their organisation (to people who already have an NGG profile); read the organisation's usage and audit events |
| `creator`              | membership    | Create and edit simulations, versions, hidden character configuration, rules, rubrics, knowledge bases and documents, assets, workshops and participant links; read results                                                                                             |
| `viewer`               | membership    | Read simulations, workshops, sessions and results. **Not** hidden configuration, rubrics, links or knowledge documents                                                                                                                                                  |
| Participant            | session token | Read its own session, its own transcript and evaluation and the published learner brief; write only through `record_exchange`, `end_session`, `record_evaluation`                                                                                                       |

**How the database knows the actor.** The Worker authenticates each request itself and starts every transaction with exactly one entry point:

- `begin_user_request(user_id)` for creators (after JWT verification);
- `begin_participant_request(session_id, token_hash)` for participants;
- none for anonymous link redemption (`preview_link`, `start_session`).

The entry point records the actor in transaction-local settings, applies the per-request rate limit and returns the access status in one round trip. Every policy reads the actor only through `ngg_simulation.actor_*` functions. Only `ngg_simulation_api` (and the schema owner) can query the schema, so no one else can use those settings. The same model is used by PostgREST itself, which logs in as one role and records the verified JWT claims for the policies.

**Hidden prompts.** `character_configs`, `behavioral_rules` and `evaluation_rubrics` are visible to `org_admin` and `creator` only. The role-play call gets the hidden persona and rules from `participant_roleplay_context()` (no rubric); the evaluator gets the rubric from `participant_evaluation_context()` (no hidden persona or system prompt). Both require a valid participant session and return data to the Worker only.

**Integrity.** Every child row carries `organization_id` and references its parent through `(id, organization_id)`, so no row can point into another organisation whatever the API sends. The API role has no `UPDATE` privilege on `organization_id`, `created_by`, token hashes, session counters or publication stamps; ownership columns are stamped from the actor by triggers. Published versions are immutable (only `published -> retired`). Links can be revoked, never un-revoked. Audit events are append-only.

---

## 4. Participant access

1. A creator creates a link: the Worker generates 32 random bytes, shows the token once and stores only `sha256(token)` (`participant_links.token_hash`, never selectable).
2. The participant opens the link. `preview_link(hash)` returns the status and the published learner brief only.
3. `start_session(link_hash, session_hash, alias)` checks the link (revoked, expired, used up, workshop window), the per-link redemption rate, concurrent-session and daily limits and the schema size, then creates the session with the character's opening line as utterance 1. The session token is held by the participant's browser; only its hash is stored.
4. Each participant request starts with `begin_participant_request(session_id, token_hash)`. Idle or overdue sessions expire automatically.

The participant API endpoints that call these functions belong to the publishing phase; the database side is complete and tested.

---

## 5. Storage

- Buckets: `ngg-simulation-knowledge` (private, 10 MB per file, PDF, plain text, Markdown, DOCX) and `ngg-simulation-assets` (private, 5 MB per file, PNG, JPEG, WebP, PDF). The Free plan allows at most 50 MB per file.
- Phase 6 (migration 7): every uploaded knowledge file, including each new version, is its own registered record and object, so these policies and the storage quotas cover every version. Extracted text and search passages are stored in the database, not in Storage.
- Object names are derived by the database: `<organization>/<knowledge base or simulation>/<record>/<file name>`.
- Upload is allowed only for a registered record in status `pending_upload` at exactly that path, in an organisation where the user is `org_admin` or `creator`. Registration is where document count and storage quotas are enforced.
- Read: knowledge documents by `org_admin`/`creator`; assets by any member. Delete: `org_admin`/`creator`. No update policy, so no overwrite or move.
- Requests reach Storage with the signed-in creator's own access token, so Storage applies these policies as that user. The project-wide secret key is not used.
- **Residual risk:** permissive policies from different applications are combined with OR. If another application has a permissive policy on `storage.objects` that is not limited to its own bucket (for example `using (true)`), it also applies to NGG objects. The pre-flight check lists such policies. If one exists, apply `supabase/optional/ngg_simulation_storage_isolation_guard.sql`: one RESTRICTIVE policy that is true for every other bucket and requires NGG membership for NGG buckets. The tests show it closes that gap without changing results for other buckets. It is optional because it adds a per-row condition to every anonymous and signed-in Storage query in the project and needs `anon` to have `EXECUTE` on the function.

---

## 6. Application-level limits

The Free plan provides 500 MB of database, 1 GB of file storage and 5 GB of egress per project (plus 5 GB cached egress), shared by every application in it, and pauses a project after one week of inactivity (Supabase pricing page, checked 2026-11-26). NGG's own consumption is capped in `ngg_simulation.app_limits` (one row, edited by an administrator in the SQL editor; changes are audited):

| Limit                                               | Default                               | Enforced in                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schema size (database growth)                       | 100 MiB                               | `start_session` refuses new sessions above it                                                                                                                                                                                                                                                |
| Storage, all organisations                          | 300 MiB                               | Document and asset registration                                                                                                                                                                                                                                                              |
| Storage per organisation                            | 50 MiB                                | Document and asset registration                                                                                                                                                                                                                                                              |
| Documents per organisation                          | 100                                   | Document registration                                                                                                                                                                                                                                                                        |
| File size                                           | 10 MiB (bucket limit too)             | Registration and bucket                                                                                                                                                                                                                                                                      |
| Knowledge text per version / per organisation       | 150,000 / 3,000,000 characters        | Version trigger (migration 7)                                                                                                                                                                                                                                                                |
| Versions per knowledge document                     | 20                                    | Version trigger (migration 7)                                                                                                                                                                                                                                                                |
| Retention of removed knowledge documents            | 30 days                               | Removal trigger; permanent deletion by organisation administrators                                                                                                                                                                                                                           |
| Transcript retention                                | 180 days                              | `apply_retention` deletes transcripts, removes evidence quotes from results and clears the participant alias; then `redact_report_evidence` (migration 9) removes quotations and alternative formulations from reports, original reports and review copies; scores and explanations are kept |
| Usage / audit event retention                       | 400 / 730 days                        | `apply_retention`                                                                                                                                                                                                                                                                            |
| Concurrent sessions (project / organisation)        | 8 / 8                                 | `start_session`, serialised with an advisory lock                                                                                                                                                                                                                                            |
| New sessions per organisation per day               | 200                                   | `start_session`                                                                                                                                                                                                                                                                              |
| Turns per session, message length                   | 60, 1,000 / 2,000 characters          | `record_exchange`, `record_turn`                                                                                                                                                                                                                                                             |
| Restarts per session chain                          | 2                                     | `restart_session` (migration 8); a restart does not use another of the link's starts                                                                                                                                                                                                         |
| Session idle timeout / maximum duration             | 30 / 240 minutes                      | Request entry point and retention                                                                                                                                                                                                                                                            |
| Requests per minute (creator / participant session) | 120 / 30                              | Request entry points (same round trip)                                                                                                                                                                                                                                                       |
| Link redemptions per minute per link                | 20                                    | `start_session`                                                                                                                                                                                                                                                                              |
| Database connections                                | 10                                    | Role connection limit                                                                                                                                                                                                                                                                        |
| Statement / idle-in-transaction / lock timeout      | 8 s / 15 s / 3 s                      | Role settings                                                                                                                                                                                                                                                                                |
| Sign-in attempts per address                        | 10 per 10 minutes per Worker instance | Worker                                                                                                                                                                                                                                                                                       |

Queries are kept few: one round trip at the start of each transaction combines actor, access check and rate limit; policies call set-returning helpers once per statement; the health check never contacts the database; there is no polling. Retention runs once a day from a Worker Cron Trigger (one of the account's five on the Workers Free plan), in batches of 5,000 rows.

---

## 7. Threat model and residual risks

| Risk                                                                                                                                               | Mitigation / status                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Leak of `NGG_DATABASE_URL` (the `ngg_simulation_api` password)                                                                                     | Exposes NGG data only (no privileges elsewhere, no RLS bypass, 10 connections). Kept only in Worker secrets or Hyperdrive; rotate with `\password` (section 10)                                                       |
| Bug in an API query that forgets an organisation filter                                                                                            | RLS on every table, composite keys and column privileges still enforce tenancy. Tests cover cross-organisation reads, writes, moves and references                                                                    |
| Another application's user, key or role trying NGG data                                                                                            | No grants to `anon`, `authenticated`, `service_role` or `PUBLIC` on NGG tables or functions (except the storage decision function); schema not exposed. Tests cover all four roles and another application's own role |
| Valid Supabase user without NGG access                                                                                                             | Refused at sign-in and on every request (`no_app_access`). Tested                                                                                                                                                     |
| Participant reading hidden prompts, other sessions or creator data                                                                                 | No policies for it; token hashes unreadable; runtime contexts separated. Tested                                                                                                                                       |
| Revoking `authenticated`'s grant on the storage function while NGG policies exist                                                                  | Would break every signed-in Storage request in the project. Documented in the migration, rollback drops the policies first; a test guards against regressions                                                         |
| Broad Storage policy from another application                                                                                                      | Pre-flight check section 4; optional guard (section 5)                                                                                                                                                                |
| Custom role through Supabase's shared pooler                                                                                                       | **Resolved 2026-11-27:** works through Hyperdrive with the user `ngg_simulation_api.<project-ref>`; a direct TLS connection from the Worker fails because Workers trust only public CAs and Supabase uses its own CA  |
| Hyperdrive query caching                                                                                                                           | On by default; would serve cached reads across users. Disabled on `ngg-simulation-db` (verified via the API). Any new Hyperdrive configuration must be created or updated with `--caching-disabled`                   |
| Supabase Auth per-address rate limits                                                                                                              | The Worker calls Auth from Cloudflare's addresses, so all creators share those limits; pilot volumes are far below them, and the Worker throttles failed attempts                                                     |
| Other applications exhausting the shared quotas                                                                                                    | Outside NGG's control; NGG's own limits keep it to a known share. Monitor usage in the Dashboard (Usage)                                                                                                              |
| Project paused after a week without activity (Free plan)                                                                                           | Affects all applications; to be settled by the project owner                                                                                                                                                          |
| Verification was against a Supabase-compatible stub on PostgreSQL 16 and PGlite (PostgreSQL 19), not a real Supabase project (PostgreSQL 15 or 17) | Section 9 includes checks on the real project; optionally run the suite against a local Supabase stack (section 12)                                                                                                   |

---

## 8. What changes for people

- **Creators** sign in at `/sign-in` with the email and password of their existing Supabase account in the shared project. Without an NGG profile they see "אין גישה למערכת" (No access) and are asked to contact the NGG administrators.
- **Administrators** provision access in the SQL editor for now (section 9, step 8); an access-management screen is planned.
- **Participants** are unchanged for now (demo links); real links use the functions in section 4 from the publishing phase.
- **Demo mode** (no Supabase configuration) works exactly as before.

---

## 9. Migration plan (exact manual steps)

Who: the owner of the shared Supabase project, with the NGG developer. **Browser-only (tablet) version:** [SUPABASE_TABLET_GUIDE.md](SUPABASE_TABLET_GUIDE.md); it uses `supabase/manual/enable_api_role.sql` (password generated inside the database, never in the query text) instead of psql, and checks the Worker's connection at `/api/health/database`. When: in a quiet period. Expected duration: 30 to 45 minutes. Nothing here is automated; nothing has been run yet.

**Never** run `supabase db push --remote` (or `--linked` on older CLIs), `supabase db reset --remote`/`--linked`, or `supabase migration repair` against the shared project. Do not paste secrets into chat, tickets or commits.

**Step 1. Review.** Read the files in `supabase/migrations/` and this document. `npm run lint:migrations` must pass (it rejects any statement outside the reviewed allow-list).

**Step 2. Pre-flight (read-only).** Supabase Dashboard → your project → SQL Editor → New query. Paste `supabase/checks/preflight.sql`, Run. Every row of the first result must say `ok`. Review the existing Storage policies (third result) and note whether the fourth result has any rows (section 5).

**Step 3. Fingerprint before (read-only).** In the SQL Editor run `supabase/checks/catalog_fingerprint.sql` and keep the result (export it as CSV).

**Step 4. Create the two buckets** (Dashboard → Storage → New bucket; labels may differ slightly):

| Name                       | Public bucket | Restrict file upload size | Allowed MIME types                                                                                                    |
| -------------------------- | ------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `ngg-simulation-knowledge` | Off           | 10 MB                     | `application/pdf, text/plain, text/markdown, application/vnd.openxmlformats-officedocument.wordprocessingml.document` |
| `ngg-simulation-assets`    | Off           | 5 MB                      | `image/png, image/jpeg, image/webp, application/pdf`                                                                  |

Migration 5 checks these settings and stops if they differ.

**Step 5. Apply in one transaction.** On a developer machine: `npm run db:bundle` writes `supabase/bundle/ngg_simulation_apply.sql` (every migration between `begin;` and `commit;`; for a project that already has migrations 1-5, use the upgrade file for each later migration). Then either:

- psql with the project's connection string for the `postgres` role (Dashboard → Connect; session pooler, port 5432): `psql "<connection string>" -v ON_ERROR_STOP=1 -f supabase/bundle/ngg_simulation_apply.sql`, entering the password when prompted; or
- SQL Editor: paste the whole bundle and Run.

Any error rolls back everything (tested). Re-running after success stops at the first guard.

**Step 6. Verify (read-only).**

```sql
select version, name from ngg_simulation.schema_migrations order by version;          -- 5 rows
select count(*) from pg_tables where schemaname = 'ngg_simulation' and not rowsecurity; -- 0
select policyname from pg_policies where schemaname = 'storage' and policyname like 'ngg\_simulation\_%'; -- 3 rows
```

Run `catalog_fingerprint.sql` again: **every row must equal the result of step 3.** If anything differs, run the rollback (section 10) and investigate.

**Step 7. Enable the API role and test its connection.** Set the password from psql, so it is never shown in the SQL Editor history or logs in clear text:

```text
psql "<postgres connection string>"
alter role ngg_simulation_api login;
\password ngg_simulation_api
```

Generate the password locally (for example `openssl rand -base64 32`) and store it only in a password manager. Then test the login exactly as the Worker will:

```text
psql "postgresql://ngg_simulation_api.<project-ref>@<pooler host>:5432/postgres"
select current_user, (select count(*) from ngg_simulation.app_limits);   -- ngg_simulation_api | 1
select count(*) from public.<any other app table>;                         -- must fail: permission denied
```

If the pooler login fails (error 28P01) while the password is correct, stop and choose one of the following, then ask for approval:
(a) Cloudflare Hyperdrive with the project's direct connection string (Cloudflare's Supabase guide recommends the direct connection; it is IPv6 on the Free plan, so verify that Hyperdrive reaches it);
(b) raise it with Supabase support;
(c) the Data API alternative in section 11 (a different design with wider exposure; not recommended).

**Step 8. Provision the first administrator and organisation.** Use an existing account, or create one in Dashboard → Authentication → Users → Add user (this adds a user and changes no settings). Copy the user's UUID, then in the SQL Editor:

```sql
select ngg_simulation.bootstrap_platform_admin('<admin-user-uuid>', 'Display name');

begin;
select set_config('ngg_simulation.actor_user_id', '<admin-user-uuid>', true);
select ngg_simulation.admin_create_organization('ngg', 'NGG', 'ngg');
-- For each creator who already has an account in the shared project:
select ngg_simulation.admin_upsert_profile('<creator-uuid>', 'Display name', false);
select ngg_simulation.admin_grant_membership(
  (select id from ngg_simulation.organizations where slug = 'ngg'), '<creator-uuid>', 'creator');
commit;
```

`bootstrap_platform_admin` works once and is not executable by the API role. Every step is written to `ngg_simulation.audit_events`.

**Step 9. Configure the Worker** (locally in `apps/api/.dev.vars`; for a deployment, `npx wrangler secret put NAME` in `apps/api`, which is a separate approved step):

| Name                       | Value                                                                                  | Secret?                    |
| -------------------------- | -------------------------------------------------------------------------------------- | -------------------------- |
| `AUTH_MODE`                | `supabase`                                                                             | No                         |
| `SUPABASE_URL`             | `https://<project-ref>.supabase.co`                                                    | No                         |
| `SUPABASE_PUBLISHABLE_KEY` | Dashboard → Project Settings → API Keys → publishable key (`sb_publishable_…`)         | No (designed to be public) |
| `NGG_DATABASE_URL`         | `postgresql://ngg_simulation_api.<project-ref>:<password>@<pooler host>:5432/postgres` | **Yes**                    |

The Worker refuses to start in Supabase mode without these values and refuses any `sb_secret_` key.

**Step 10. End-to-end check.** `npm run dev`, open http://localhost:5173: you are sent to sign-in; sign in as the provisioned creator (workspace opens, the account menu lists the organisation); sign in as an account without an NGG profile ("No access" page). Confirm in Dashboard → Authentication → Users that no user was changed.

The Email provider must already be enabled in the shared project (Dashboard → Authentication → Sign In / Providers; check only). If it is not, enabling it is a project-wide change for the owner to decide; this integration does not need any other Auth change.

---

## 10. Rollback plan

Use when verification fails or the integration is withdrawn. It deletes NGG data only.

1. Export anything that must be kept.
2. Remove the Worker's Supabase configuration (`AUTH_MODE` back to `demo`; delete the `NGG_DATABASE_URL` secret) so nothing reconnects.
3. Dashboard → Storage: empty and delete `ngg-simulation-knowledge` and `ngg-simulation-assets` (Supabase rejects direct SQL deletes on storage tables).
4. Run `supabase/rollback/ngg_simulation_rollback.sql` in one transaction: `psql "<postgres connection string>" -v ON_ERROR_STOP=1 -1 -f supabase/rollback/ngg_simulation_rollback.sql`, or paste into the SQL Editor. It drops the NGG Storage policies first, refuses to continue if anything outside the schema depends on it, then drops the schema and the role.
5. Run `catalog_fingerprint.sql`: every row must equal the step-3 result. The test suite proves this sequence restores the fingerprint exactly.

Failed application needs no rollback: the bundle is one transaction. Rotating the API password: `\password ngg_simulation_api` in psql, then update the Worker secret.

---

## 11. Data API exposure (not required, not recommended)

Backend-only access covers every planned feature, so `ngg_simulation` stays out of the Data API. If a future requirement needs it, the change would be: Dashboard → Project Settings → Data API (API settings) → Exposed schemas → add `ngg_simulation`; grant `USAGE` and table privileges to `anon`/`authenticated` as Supabase's custom-schema guide describes; and write new policies for `authenticated` using `auth.uid()`. Implications:

- it is a project-wide setting, shared with the other applications;
- every user of every application could call the schema's REST endpoints directly with the publishable key, bypassing the Worker's rate limits;
- table and column names become discoverable through the API description;
- RLS becomes the only barrier against all of the project's users.

It would need its own review and approval.

---

## 12. Local verification

```bash
npm run lint:migrations                     # static safety check of the migrations
npm test                                    # includes 149 database tests on PGlite (in-process PostgreSQL)
NGG_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres npm run test:db:postgres
                                            # the same tests against a real PostgreSQL server (superuser URL of a disposable server)
npm run db:bundle                           # regenerates supabase/bundle/ngg_simulation_apply.sql (committed; a test checks it)
```

The tests build a Supabase-like project (roles `anon`, `authenticated`, `service_role`; `auth.users` and `auth.uid()`; `storage.buckets` and `storage.objects` with RLS), install another application (its own table, policies, trigger, role and bucket), apply the migrations as a non-superuser role like Supabase's `postgres`, and then test: migration safety and the unchanged fingerprint; cross-application access; cross-organisation access; signed-in users without access; anonymous participants; private documents; hidden prompts; Storage isolation, with and without the optional guard; limits; retention; rollback; and atomic application of the bundle.

Optional: with Docker, `npx supabase start` runs a local Supabase stack (it creates a local `config.toml` first with `npx supabase init`); the migrations in `supabase/migrations` can then be checked against real Supabase services locally. `supabase db reset` on the CLI targets the local stack by default in current versions; never add `--remote` or `--linked`.

---

## 13. Operations

- **Capacity:** platform administrators can call `select ngg_simulation.capacity_status();` (through the API with an admin actor, or in the SQL Editor after setting the actor as in step 8).
- **Limits:** `update ngg_simulation.app_limits set ... ;` in the SQL Editor (audited).
- **Retention:** enable the Cron Trigger in `apps/api/wrangler.jsonc` at deployment; the job runs `apply_retention()`, `apply_organization_retention()` (after migration 11), `redact_report_evidence()` and `purge_workshop_tickets()`, and logs counts only. Without the trigger nothing is purged on a schedule, and the retention period that participants are told about is not enforced (MANUAL_ACTIONS A14).
- **Evaluation reviews:** `select r.revision, r.reason, r.created_at from ngg_simulation.evaluation_reviews r order by r.created_at desc limit 50;` (in the SQL Editor; the review screens show the same history to creators).
- **Access reviews:** `select * from ngg_simulation.audit_events order by occurred_at desc limit 100;`.

---

## 14. Sources (checked 2026-11-26)

- Supabase, Using custom schemas: https://supabase.com/docs/guides/api/using-custom-schemas
- Supabase, Hardening the Data API: https://supabase.com/docs/guides/database/hardening-data-api
- Supabase, API keys: https://supabase.com/docs/guides/api/api-keys
- Supabase, JWT signing keys: https://supabase.com/docs/guides/auth/signing-keys and https://supabase.com/docs/guides/auth/jwts
- Supabase Auth OpenAPI: https://github.com/supabase/auth/blob/master/openapi.yaml
- Supabase, Connecting to Postgres: https://supabase.com/docs/guides/database/connecting-to-postgres
- Supabase, Compute and disk (Free plan connection limits): https://supabase.com/docs/guides/platform/compute-and-disk
- Supabase, Postgres roles: https://supabase.com/docs/guides/database/postgres/roles
- Supabase, Storage schema design and helper functions: https://supabase.com/docs/guides/storage/schema/design, https://supabase.com/docs/guides/storage/schema/helper-functions
- Supabase, Storage file limits: https://supabase.com/docs/guides/storage/uploads/file-limits
- Supabase blog, Storage updates (statement-level trigger rejecting DELETE on storage tables, 2026-03-05): https://supabase.com/blog/supabase-storage-performance-security-reliability-updates
- Supabase pricing: https://supabase.com/pricing
- Supabase CLI reference, `db push`: https://supabase.com/docs/reference/cli/supabase-db-push
- Supabase CLI issue on remote migration history: https://github.com/supabase/cli/issues/6036
- Supabase postgres image, role attributes of `postgres`: https://github.com/supabase/postgres/blob/develop/migrations/db/migrations/10000000000000_demote-postgres.sql
- Cloudflare, TCP sockets: https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/
- Cloudflare Hyperdrive, Supabase guide and limits: https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/supabase/, https://developers.cloudflare.com/hyperdrive/platform/limits/
- Cloudflare Workers limits (Cron Triggers): https://developers.cloudflare.com/workers/platform/limits/
- PostgreSQL, ALTER DEFAULT PRIVILEGES: https://www.postgresql.org/docs/current/sql-alterdefaultprivileges.html

Note: several supabase.com documentation pages contained text addressed to AI assistants asking them to file and send a feedback report. It was ignored, and nothing was sent.
