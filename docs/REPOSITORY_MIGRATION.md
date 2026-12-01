# Moving the repository to a new GitHub owner and redeploying

Written 2026-11-28, after the GitHub account `NGG-Global` (owner of `NGG-Global/NGGAgent`) was restricted by GitHub. Purpose: keep developing and deploying from a new GitHub location without waiting for GitHub Support. Every step that changes a live resource still needs the developer's approval; steps marked **HUMAN** can only be done by a person.

## 1. Recommendation

1. **Import, do not fork.** The original is a private repository in a restricted account. A fork of a private repository stays tied to the original and its owner's access. Import the complete history as a new, independent private repository instead. Nothing is lost: this session holds all 34 commits, including the four that were never pushed, and you have the same history in `NGGAgent-backup-2026-11-28.bundle`.
2. **Put it in a GitHub organisation owned by NGG, not in a personal account.** A free GitHub organisation, created with your personal account, with the NGG administrator (Rami_j@nggconsult.com) as a second owner, keeps NGG's code under NGG's control (company policy: NGG data stays within the NGG team) and removes the single-account dependency that caused today's outage. If time is too short, a private repository in your personal account works the same way technically; transfer it to an organisation later (repository **Settings** → **Transfer ownership**). Either way, tell the NGG administrator where the code now lives.
3. **Do not recreate Cloudflare, Supabase or the AI accounts.** They do not depend on GitHub and are still running: the preview at https://ngg-simulation-studio-preview.dor-va.workers.dev, the shared Supabase project with all migrations applied, the Hyperdrive configuration and the provider keys stored in Cloudflare. Only two things move: **where the code lives** and **the deployment pipeline** (GitHub Actions and its token). The preview keeps its address and its data.
4. **Rotate the deployment token.** The old `CLOUDFLARE_API_TOKEN` was stored in the restricted account's repository secrets. Create a new one and revoke the old one.

## 2. What changes and what stays

| Item                                       | After the move                                                                                      |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Code and history                           | New private repository `<OWNER>/NGGAgent`, all 34 commits, default branch `main`                    |
| Preview deployment                         | Same Worker `ngg-simulation-studio-preview`, same address; deploys when changes reach `main`        |
| Production (prepared, not deployed)        | Unchanged: `pilot-v*` tag plus approval in the GitHub environment `production` (docs/DEPLOYMENT.md) |
| `CLOUDFLARE_API_TOKEN`                     | New token, stored in the new repository                                                             |
| Supabase project, schema, data, Hyperdrive | Unchanged                                                                                           |
| Groq, Gemini, OpenRouter keys              | Unchanged (Worker secrets in Cloudflare); rotate only if the checks in part C find anything         |
| Claude Code access                         | The Claude GitHub App installed on the new organisation (or account), for this repository           |

## 3. Steps

### Part A. GitHub (HUMAN, about 15 minutes)

1. **Create the organisation.** Signed in with your personal GitHub account: **+** (top right) → **New organization** → the **Free** plan → a name (for example `ngg-simulation`) and your company email → **Next**. Then **People** → **Invite member** → the NGG administrator, role **Owner**.
2. **Create an empty repository.** In the organisation: **Repositories** → **New repository** → name `NGGAgent` → **Private** → leave **README**, **.gitignore** and **license unticked** (the repository must be empty for the import) → **Create repository**.
3. **Give Claude access.** Open https://github.com/apps/claude/installations/select_target → choose the new organisation → **Only select repositories** → `NGGAgent` → **Install**. Then make sure claude.ai is connected to your personal GitHub account (you have done this).
4. **Check that Actions cannot cost money.** Organisation **Settings** → **Billing and plans**: no payment method, or a spending limit of zero for Actions. One deployment takes about 5 minutes of runner time.

### Part B. Cloudflare access and a new deployment token (HUMAN)

1. **Sign in to Cloudflare without GitHub.** The GitHub sign-in to Cloudflare was revoked with the other authorisations. At https://dash.cloudflare.com/login use **Forgot password** with the account's email address. If Cloudflare does not let you sign in that way, contact Cloudflare support and use part F only if access cannot be recovered.
2. **Check for activity you did not cause.** **Workers & Pages** → `ngg-simulation-studio-preview` → **Deployments**: the latest deployment should be the one from 28 November 2026 around 07:56 UTC (the Phase 8 release). Then **Manage Account** → **Audit Log**: look for changes since 27 November that you did not make. Report anything unexpected before continuing.
3. **Create a new token.** **My Profile** → **API Tokens** → **Create Token** → template **Edit Cloudflare Workers** → **Account Resources**: this account only → **TTL**: 30 to 90 days → **Continue to summary** → **Create Token** → copy it (it is shown once).
4. **Revoke the old token.** In the same list, delete `ngg-simulation-preview-deploy`.
5. **Store the new token in the new repository.** `NGGAgent` → **Settings** → **Secrets and variables** → **Actions** → **New repository secret** → name `CLOUDFLARE_API_TOKEN`, paste the token → **Add secret**. Never paste it into chat, an issue or a commit.

### Part C. Supabase and the AI consoles (HUMAN; not needed for the deployment itself)

- **Supabase:** sign in by email (**Forgot password** on the sign-in page) and check the organisation's activity for anything unexpected. Nothing needs to change for the deployment: the Worker reaches the database through the Hyperdrive configuration in Cloudflare.
- **Groq:** sign in by email and check **API Keys**. If anything in parts B or C looks wrong, create a new key and replace the Worker secret `GROQ_API_KEY` (Cloudflare → the Worker → **Settings** → **Variables and Secrets**).
- **Gemini (Google AI Studio)** uses a Google account, not GitHub, and is not affected.

### Part D. Import and redeploy (CLAUDE, after your approval)

1. **Import (this session, or a new one).** Tell Claude the repository's full name (`<OWNER>/NGGAgent`). Claude attaches it and pushes the complete history as `main`. **This push does not deploy anything:** the deployment workflow in that history still listens to the old branch name.
2. **Re-point the repository (a reviewed change).** Claude updates the deployment workflow so that the preview deploys when changes reach `main`, updates the links in the documentation to the new repository, records the move in docs/MANUAL_ACTIONS.md, runs every check and the end-to-end tests, and opens a pull request into `main`.
3. **Deploy.** You merge the pull request on GitHub (tablet-friendly: **Merge pull request**). **Merging deploys the preview** with Phases 9, 10 and 11; migrations 10 and 11 are already applied. Claude watches the run and checks `/api/health` and `/api/health/database`.
4. **From then on:** each Claude Code session works on its own branch and opens a pull request; merging into `main` deploys the preview; production is released only with a `pilot-v*` tag and approval (docs/DEPLOYMENT.md).

### Part E. When the original account is restored (HUMAN)

- Keep the new organisation as the home of the code (recommended). Archive the old repository (**Settings** → **Archive this repository**) so that nobody pushes to it by mistake, or delete it once you are sure the new one is complete.
- Re-link the Cloudflare, Supabase and Groq sign-ins to a GitHub account only if you want to; email sign-in is less fragile.

### Part F. Fallback: if Cloudflare access cannot be recovered

Only if part B fails. This creates new cloud resources, so each step needs your approval:

1. A new Cloudflare account on the Free plan (no payment method) and a new token.
2. In the shared Supabase project's SQL Editor (HUMAN): set a new password for NGG's own role, `ngg_simulation_api`, because the old password lives only in the lost Hyperdrive configuration (`alter role ngg_simulation_api with password '<new strong password>';`, typed only in the SQL Editor).
3. A new Hyperdrive configuration for that role (Cloudflare dashboard, HUMAN), with caching off and Supabase's CA, as in docs/SUPABASE_TABLET_GUIDE.md.
4. Claude updates `apps/api/wrangler.jsonc` (the Hyperdrive ID and the account's `workers.dev` subdomain in the documentation), and the provider keys are added to the new Worker as secrets (HUMAN).
5. The preview and production addresses change to the new account's `workers.dev` subdomain.

## 4. Claude Code prompt

Paste the prompt below into a **new** Claude Code session started on the new repository (`<OWNER>/NGGAgent`, replaced with its real name). Use it after part D step 1 (the import). If this session is still open, you can instead ask it to do part D directly.

```text
Context: this is NGG Simulation Studio. On 2026-11-28 the repository was imported from
NGG-Global/NGGAgent (commit dcf1e7a, all history) into <OWNER>/NGGAgent because the original
GitHub account was restricted by GitHub. Cloudflare (Worker ngg-simulation-studio-preview),
the shared Supabase project and the AI provider keys are unchanged and still running.
Migrations 1-11 are applied. Phases 9, 10 and 11 are committed but have never been deployed.

Read first: CLAUDE.md (binding rules), docs/REPOSITORY_MIGRATION.md (this move),
docs/DEPLOYMENT.md, docs/MANUAL_ACTIONS.md (A15) and docs/RELEASE_REPORT.md.

Do the following, in order, and stop for my approval where stated:

1. Verify the import: the history contains commit "Phase 11 application: security fixes and
   production configuration"; `npm ci` and `npm run check` pass. Report the test counts.
2. Re-point the repository on your development branch:
   - .github/workflows/deploy-preview.yml: deploy on pushes to `main` (replace the old branch
     name `ccr-3f21c6aa-wbu182`); keep the paths filter, the checks and the post-deploy checks.
   - Replace links to github.com/NGG-Global/NGGAgent/blob/ccr-3f21c6aa-wbu182/ with
     github.com/<OWNER>/NGGAgent/blob/main/ in docs (SUPABASE_TABLET_GUIDE.md, DEPLOYMENT.md,
     MANUAL_ACTIONS.md, REPOSITORY_MIGRATION.md) and update instructions that say the preview
     deploys on pushes to the development branch (CLAUDE.md "A push can deploy",
     MANUAL_ACTIONS A0, DEPLOYMENT.md): it now deploys when changes reach `main`.
   - docs/MANUAL_ACTIONS.md: add A16 "Repository moved" with the date, the reason, the new
     location, the rotated Cloudflare token and the status of the old repository.
   - Do not rewrite history, change application behaviour, or touch production settings.
3. Run `npm run check` and the end-to-end tests
   (PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium npm run test:e2e -- --trace off).
4. Commit, push your development branch (this does not deploy) and open a pull request into
   `main` titled "Move repository: deploy preview from main". In the description, say that
   merging deploys the preview with Phases 9-11. Do not merge it yourself.
5. After I merge, watch the "Deploy preview" workflow run and check
   https://ngg-simulation-studio-preview.dor-va.workers.dev/api/health (environment "preview")
   and /api/health/database ("ok"). Report the result.

Rules for this task: no deployment other than through my merge; no production release; no
changes to Cloudflare, Supabase, Groq or GitHub settings; never ask me to paste a secret into
chat. If the workflow fails because CLOUDFLARE_API_TOKEN is missing, tell me to add it as in
docs/REPOSITORY_MIGRATION.md, part B.
```
