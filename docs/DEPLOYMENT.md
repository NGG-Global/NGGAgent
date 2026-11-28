# Deployment: pilot production

Prepared in Phase 11 (2026-11-28). **Nothing in this document has been carried out.** Every step that changes a live resource needs the developer's approval for that step, and steps marked **HUMAN ACTION** can only be done by a person with access to the account concerned. Steps marked **CLAUDE (after approval)** are done by Claude Code once the developer has approved that specific step.

Scope: a limited pilot with fictional or non-confidential simulation content (decision B3), on free plans only. This is not an enterprise production deployment; see docs/RELEASE_REPORT.md for what has and has not been verified.

## 1. What is deployed

| Part                    | Where                                                                                        | Notes                                                                                                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web app and API         | One Cloudflare Worker, `ngg-simulation-studio` (`env.production` in apps/api/wrangler.jsonc) | Workers Static Assets serves the web app; only `/api/*` runs the Worker's code. One origin is required: the sign-in cookies are `__Host-`, SameSite=Strict and never cross origins |
| AI capacity coordinator | A SQLite-backed Durable Object of the same Worker                                            | Available on Workers Free. Decides every AI call (quotas, queue, idempotency)                                                                                                      |
| Database                | The shared Supabase project, schema `ngg_simulation`, through Hyperdrive                     | The same Hyperdrive configuration as the preview (`4d61557015fd44ef8323491b7b1df14b`): the free plan allows one database for NGG. Organisations keep tenants apart                 |
| AI providers            | Groq (`GROQ_API_KEY` secret) and Workers AI (binding, no key)                                | Gemini and OpenRouter are not used in production: participants' text goes only to providers that neither train on nor review it (ARCHITECTURE.md, ADR-058)                         |
| Daily retention         | Cron Trigger `17 2 * * *` (02:17 UTC) on the production Worker                               | Transcript retention, organisation retention, quotation redaction, waiting-room tickets                                                                                            |
| Deployment              | GitHub Actions, `.github/workflows/deploy-production.yml`                                    | Runs only for a `pilot-v*` tag or a manual run, and waits for approval in the GitHub environment `production`. Ordinary pushes never deploy production                             |

**Why Workers Static Assets and not Cloudflare Pages:** the web app and the API must share one origin for the cookie sign-in, and one Worker serving both is the simplest way to get that on the free plan (Static Assets requests are free and unlimited per Cloudflare's billing page, read 2026-11-28). Pages with a separate API Worker would need cross-origin cookies or Pages Functions, which count toward the same Workers limits.

**One live AI Worker at a time.** Each Worker has its own capacity coordinator. If the preview and production both called the providers with the same keys, two coordinators would each believe they had the whole free quota. Step P6 switches the preview's live AI off before production gets a key.

**Production URL:** `https://ngg-simulation-studio.<account subdomain>.workers.dev`. For the current Cloudflare account the subdomain is `dor-va`, so the address will be **https://ngg-simulation-studio.dor-va.workers.dev**.

## 2. Accounts and permissions

| Who                             | Needs                                                                                                                                                      | Used for                                   |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Developer (approver)            | Approves each push, tag and live action                                                                                                                    | Every step                                 |
| Cloudflare account owner        | Dashboard access to the account on the **Workers Free** plan; the API token `CLOUDFLARE_API_TOKEN` ("Edit Cloudflare Workers" template, this account only) | P2, P7, P8, rollback                       |
| GitHub repository administrator | Settings of `NGG-Global/NGGAgent`: secrets, environments                                                                                                   | P2, P4                                     |
| Supabase project owner (shared) | SQL Editor of the shared project                                                                                                                           | P3, P10 (administrators and organisations) |
| Groq account owner              | The Groq console of the free-plan organisation that owns the key                                                                                           | P2, P8                                     |
| NGG platform administrator      | An NGG profile with `is_platform_admin` (created once, P10)                                                                                                | P9, P10, the AI administration page        |

No one needs the Supabase secret or `service_role` key: the Worker never uses it and refuses it.

## 3. Configuration reference

**Plain variables** (in `env.production.vars`, committed, reviewed like code; no secrets):

| Name                                                                                                                                                                                     | Production value                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `APP_MODE`                                                                                                                                                                               | `live`                                                       |
| `APP_ENV`                                                                                                                                                                                | `production` (demo routes off, secure cookies)               |
| `CORS_ALLOWED_ORIGINS`                                                                                                                                                                   | empty (same origin)                                          |
| `AI_PROVIDER_ORDER`                                                                                                                                                                      | `groq,workers-ai`                                            |
| `AUTH_MODE`                                                                                                                                                                              | `supabase`                                                   |
| `SUPABASE_URL`                                                                                                                                                                           | `https://omexwbyzoguitxbanlln.supabase.co`                   |
| `SUPABASE_PUBLISHABLE_KEY`                                                                                                                                                               | the project's `sb_publishable_…` key (public by design)      |
| `AI_MODELS`, `AI_PROVIDER_LIMITS`, `AI_GLOBAL_CONCURRENCY`, `AI_DAILY_REQUEST_LIMIT`, `AI_STUDIO_DAILY_LIMIT`, `AI_WORKSHOP_DAILY_LIMIT`, `AI_KILL_SWITCH`, `OPENROUTER_DATA_COLLECTION` | NGG's ceilings, below the free limits (docs/AI_PROVIDERS.md) |

**Secrets** (stored only in Cloudflare, encrypted; never in the repository, chat, issues or the web build):

| Name           | Where                                                                  | Required |
| -------------- | ---------------------------------------------------------------------- | -------- |
| `GROQ_API_KEY` | Production Worker → Settings → Variables and Secrets (type **Secret**) | Yes      |

`GEMINI_API_KEY`, `OPENROUTER_API_KEY` and `NGG_DATABASE_URL` are **not** set on production (the database is reached through the Hyperdrive binding, whose credentials live only in the Hyperdrive configuration).

**Bindings** (in wrangler.jsonc): `AI_COORDINATOR` (Durable Object), `HYPERDRIVE`, `AI` (Workers AI), assets directory `apps/web/dist`.

**Web build:** the only build-time variable is `VITE_API_BASE_URL`, which stays empty (same origin). `apps/web/vite.config.ts` refuses to build with any `VITE_` variable that looks like a secret.

## 4. Deployment order

### P1. Decide the pilot scope (HUMAN ACTION)

Agree the pilot size, dates, client organisation and simulations with NGG (docs/RELEASE_REPORT.md, section 8 recommends at most 10-12 participants at once). Confirm the content is fictional or non-confidential.

### P2. Check accounts, billing and the deployment token (HUMAN ACTION)

1. **Cloudflare:** dashboard → **Billing**: the account is on the **Workers Free** plan and has **no payment method**. On Workers Paid, Workers AI calls beyond the free daily allocation would be billed.
2. **Cloudflare observability:** dashboard → **Workers & Pages** → **Observability**. Cloudflare states that from 1 December 2026 Workers Logs move to Cloudflare Observability pricing. Confirm that nothing there can be charged on the Free plan; if unsure, leave Workers Logs off (`wrangler tail` still shows live logs).
3. **Supabase:** the organisation that owns the shared project is on the Free plan with no payment method. (Supabase's pages do not say whether a Free organisation is restricted or billed beyond its quotas; NGG's limits in `ngg_simulation.app_limits` keep its own share small.)
4. **Groq:** console → **Settings** → **Billing**: the organisation is on the free plan; do not upgrade to the Developer tier. Then console → **Settings** → **Limits**: for `openai/gpt-oss-20b` (feedback) the page should show at least 8,000 tokens a minute and 200,000 a day. Production's ceilings for it are 7,000 and 180,000, so that feedback for a six-message conversation fits (at the preview's 5,500 none fits). If the console shows lower figures, tell Claude before P7 so the ceilings are set below them.
5. **GitHub Actions:** organisation billing has no payment method, or an Actions budget that stops at zero (MANUAL_ACTIONS B5).
6. **Deployment token:** the `CLOUDFLARE_API_TOKEN` repository secret was created on 2026-11-26 with a 30-day expiry. If it expires before the deployment, create a new token (Cloudflare → **My Profile** → **API Tokens** → **Create Token** → template **Edit Cloudflare Workers** → this account only), then replace the secret at https://github.com/NGG-Global/NGGAgent/settings/secrets/actions. Never paste the token into chat.

### P3. Database: confirm migrations 1-11 (HUMAN ACTION)

Phase 11 adds **no** migration. In the shared project's SQL Editor run [supabase/checks/verify_applied.sql](../supabase/checks/verify_applied.sql): five rows, all `ok`, the first reading "all eleven migrations recorded". If anything is missing, apply it first with the pre-check and fingerprints (SUPABASE_TABLET_GUIDE.md, Parts 1-10).

Review procedure for any future migration (unchanged): it must pass `npm run lint:migrations` (additive only), is bundled with `npm run db:bundle`, is reviewed, and is applied by a person in one transaction between two catalogue fingerprints. Never `supabase db push` against the shared project.

### P4. Protect the production environment in GitHub (HUMAN ACTION)

Repository **Settings** → **Environments** → **New environment** → name `production` → **Required reviewers**: add the developer (and a second person if possible) → **Save protection rules**. Optionally restrict **Deployment branches and tags** to tags matching `pilot-v*`. With this rule, every production run waits until a reviewer presses **Approve and deploy**.

### P5. Push the Phase 11 commits (CLAUDE, after approval)

The push deploys the **preview** (it changes `apps/`), not production. It brings the participant-text rule, the rehearsal role check and the other Phase 11 fixes to the preview.

### P6. Switch the preview's live AI off (CLAUDE, after approval)

Claude sets `"AI_KILL_SWITCH": "true"` in `env.preview.vars` and pushes (this deploys the preview). The preview then answers rehearsals with "AI paused" and remains available for checking the interface. Optionally the account owner also deletes the preview's provider secrets (preview Worker → Settings → Variables and Secrets) (HUMAN ACTION).

### P7. First production deployment (CLAUDE tags, HUMAN approves the run)

1. Claude creates and pushes the tag `pilot-v1` on the approved commit (after approval).
2. GitHub starts **Deploy production**; it waits for the `production` environment approval. A reviewer opens **Actions** → the run → **Review deployments** → **Approve and deploy** (HUMAN ACTION).
3. The run executes every check, deploys `env.production`, and verifies `/api/health` (environment `production`), `/api/health/database`, the web app, and that demo routes answer 404.

Until P8 the production Worker has no provider key, so live AI answers "temporarily unavailable". This is expected.

From a computer instead of GitHub (alternative): `npx wrangler login`, then in `apps/api`: `npm run build -w @ngg/web` (repository root) and `npx wrangler deploy --env production`.

### P8. Add the Groq key to production (HUMAN ACTION)

Cloudflare dashboard → **Workers & Pages** → `ngg-simulation-studio` → **Settings** → **Variables and Secrets** → **Add** → Type **Secret**, Name `GROQ_API_KEY`, value from the Groq console (**API Keys** → **Create API Key**; a separate key for production is recommended) → **Deploy**. From a computer: in `apps/api`, `npx wrangler secret put GROQ_API_KEY --env production`. Never paste the key into chat, an issue or a commit.

### P9. Verify (HUMAN ACTION, with Claude for V3)

- **V1. Health.** Open https://ngg-simulation-studio.dor-va.workers.dev/api/health: `"status":"ok"`, `"environment":"production"`, `"mode":"live"`, `"demoRoutesEnabled":false`, providers `groq` and `workers-ai` with `"configured":true`. Open `/api/health/database`: `"status":"ok"`.
- **V2. Sign-in and the creator workspace.** Sign in at https://ngg-simulation-studio.dor-va.workers.dev/sign-in as a provisioned creator. The workspace opens; Settings → About shows environment "Production". Open a fictional simulation, rehearse one message, publish, create a link with "concurrent conversations" 1.
- **V3. Controlled live Hebrew check (needs the developer's approval for the run).** With the link from V2 (to a fictional simulation), Claude runs `NGG_LIVE_CHECK_APPROVED=yes NGG_PILOT_LINK=<link> npm run pilot:live-check -w @ngg/api`. It plays three fictional participant messages and requests the feedback: at most about ten provider calls. It reports the provider of every reply (never Gemini), the Hebrew share, possible gendered forms, leaks, and whether every quotation is the participant's own words. Two NGG reviewers read the conversation on the simulation's results page.
- **V4. Participant view on a phone.** Open the link in a private window on a phone: branding, privacy section, conversation, end, feedback.
- **V5. Retention job.** The next day, Cloudflare → the Worker → **Settings** → **Triggers** shows the Cron Trigger; **Observability** or `npx wrangler tail --env production` shows a `retention_completed` event with counts only.

### P10. Administrator setup (HUMAN ACTION in the Supabase SQL Editor)

For each person who needs access (accounts are created in Supabase Dashboard → **Authentication** → **Users** → **Add user**, which changes no project settings):

```sql
begin;
select set_config('ngg_simulation.actor_user_id', '<platform-admin-uuid>', true);
-- A client organisation (once):
select ngg_simulation.admin_create_organization('<slug>', '<display name>', 'client');
-- Each person: an NGG profile, then a role in the organisation (org_admin, creator or viewer).
select ngg_simulation.admin_upsert_profile('<user-uuid>', '<display name>', false);
select ngg_simulation.admin_grant_membership(
  (select id from ngg_simulation.organizations where slug = '<slug>'), '<user-uuid>', 'creator');
commit;
```

The first platform administrator is created once with `select ngg_simulation.bootstrap_platform_admin('<uuid>', '<name>');` (SUPABASE_INTEGRATION.md, step 8; already done if the preview has an administrator). Only platform administrators grant `org_admin`. Every call is written to `ngg_simulation.audit_events`. Removing access: `select ngg_simulation.admin_revoke_membership(<org>, '<user-uuid>');` or `admin_set_profile_status('<user-uuid>', 'suspended')` inside the same `set_config` transaction.

Then, as the organisation administrator in the app: Settings → **Branding and privacy** (display name, logo, colour, messages, retention).

### P11. During the pilot (HUMAN ACTION)

- **Stop all AI at once:** the platform administrator opens **AI providers** → **Pause all AI** (takes effect at once), or Claude sets `AI_KILL_SWITCH` to `"true"` in `env.production.vars` and a new `pilot-v*` tag is deployed (after approval).
- **Watch:** the workshop dashboard (queue, provider health, remaining allowance); `npx wrangler tail --env production` for live logs (event names, IDs and counts only).
- **Before each workshop:** WORKSHOP_RUNBOOK.md.

## 5. Authentication redirect URLs and CORS

- **No Supabase Auth setting changes are needed.** Creators sign in with email and password through the Worker (`/api/auth/sign-in`); there are no OAuth providers, magic links or email confirmations, so no redirect URL is used. Do not change the shared project's Site URL, redirect URLs or providers: they belong to every application in the project. The Email provider must already be enabled (check only).
- **CORS:** `CORS_ALLOWED_ORIGINS` stays empty. The browser only talks to its own origin. Add an exact origin only if the web app is ever served from a different address, together with `connect-src` in `apps/web/public/_headers`.

## 6. Rollback

| Situation                       | Action                                                                                                                                                                                                                                                         | Who                                      |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| A release misbehaves            | Cloudflare → **Workers & Pages** → `ngg-simulation-studio` → **Deployments** → earlier version → **Rollback** (takes effect in seconds). From a computer: `npx wrangler rollback --env production`. Alternatively approve a run of the previous `pilot-v*` tag | HUMAN ACTION                             |
| AI misbehaves or quotas run out | Pause AI (P11). Conversations show a waiting notice; nothing is invented                                                                                                                                                                                       | Platform administrator                   |
| Take the pilot offline          | Cloudflare → the Worker → **Settings** → **Domains & Routes** → disable the `workers.dev` route (the Worker and its data stay)                                                                                                                                 | HUMAN ACTION                             |
| A leaked participant link       | Revoke it in the publishing dialog (or create a new workshop link); conversations in progress continue                                                                                                                                                         | Creator                                  |
| Remove production entirely      | Delete the Worker in its Settings. The database is shared with the preview and stays                                                                                                                                                                           | HUMAN ACTION, after a decision           |
| Database                        | Prefer a reviewed forward fix. `supabase/rollback/ngg_simulation_rollback.sql` removes **all** NGG data and objects from the shared project (SUPABASE_INTEGRATION.md, section 10): only on an explicit decision, never as a routine rollback                   | Supabase project owner, after a decision |

Releases do not change the database (Phase 11 has no migration), so rolling back the Worker never needs a database rollback.

## 7. Do not

- Put any key in `vars`, in a `VITE_` variable, in chat, in an issue or in a commit.
- Use the Supabase secret or `service_role` key, or change the shared project's Auth settings.
- Run `supabase db push`, `db reset` or `migration repair` against the shared project.
- Add Gemini or OpenRouter to the production provider order without a new review of their data terms (participants' text).
- Upgrade any account to a paid plan, add a payment method, or enable paid Workers AI models.
- Let the preview and production both call live AI with the same keys (P6).
