# Manual actions for the developer

Last updated: 2026-11-28, end of Phase 9.

Rules for every item below:

- **Never paste a secret (API key, password, token) into the Claude Code conversation**, an issue, a pull request, a commit or a screenshot. Secrets go only into git-ignored local files (`apps/api/.dev.vars`, `.env.local`) or the provider's own secret store.
- Do not enable billing or add a payment method on any service for this project.
- Dashboard menu names change over time. Where a navigation path is given, treat the labels as a guide and confirm against the linked official documentation.

## A. Required now

### A0. Demo preview on Cloudflare Workers: deployed 2026-11-26

**Live:** https://ngg-simulation-studio-preview.dor-va.workers.dev (demo mode, fictional content). Deployed by GitHub Actions after all checks; 51 end-to-end tests pass against the live address.

How it was set up (for reference and token renewal):

Decisions (product owner, 2026-11-26): Cloudflare Workers; deployment through GitHub Actions, so everything can be done from a tablet. One Worker serves the web app and the API from one address, in demo mode (fictional content, no Supabase, no AI provider). Address: `https://ngg-simulation-studio-preview.<account subdomain>.workers.dev` (for the current account, `https://ngg-simulation-studio-preview.dor-va.workers.dev`).

Done: Cloudflare account on the Free plan (no payment method); API token `ngg-simulation-preview-deploy` from the "Edit Cloudflare Workers" template, limited to the account, expiring after 30 days.

Steps, all in a browser (done):

1. **Store the token in GitHub.** Open https://github.com/NGG-Global/NGGAgent/settings/secrets/actions (or the repository's **Settings** → **Secrets and variables** → **Actions**), select **New repository secret**, Name `CLOUDFLARE_API_TOKEN`, paste the token as the value, **Add secret**. Never paste it into chat, issues or commits. If the token is no longer at hand, create a new one the same way (My Profile → API Tokens) and delete the old one.
2. **Confirm GitHub Actions cannot cost money (B5).** For a private repository, GitHub includes a monthly amount of Actions usage and, without a payment method, blocks usage once it is used up. Open the organisation's billing page (https://github.com/organizations/NGG-Global/settings/billing, or organisation **Settings** → billing) and check that no payment method is on file, or that the Actions budget is set to stop at zero. One deploy takes roughly 5 minutes of runner time.
3. **Approve the push** of the workflow. The push starts the workflow `.github/workflows/deploy-preview.yml`, which runs every check and then deploys. Claude Code watches the run and reports the address.

How it works afterwards:

- **Each approved push to the development branch that changes application code deploys the preview.** Documentation-only pushes do not. When the work is merged into the default branch, **Actions** → **Deploy preview** → **Run workflow** is also available.
- **Re-deploy without changes:** GitHub → **Actions** → the latest "Deploy preview" run → **Re-run all jobs**.
- **Undo:** Cloudflare dashboard → **Workers & Pages** → `ngg-simulation-studio-preview` → **Deployments** → three-dot menu on an earlier version → **Rollback**. To remove the preview completely, delete the Worker in its **Settings**.
- **Who can open it:** the address is public; share it internally only (fictional demo data). Cloudflare Access can add a login; check its free-plan terms first.
- **Cost:** Workers Free plan; the account has no payment method, so nothing can be charged. Daily allowance: 100,000 API requests, shared by all Workers in the account; web-app files are free and not counted.
- **Token renewal:** the token expires after 30 days. Then create a new one and replace the GitHub secret (step 1).
- **Supabase** is connected later, after A3 and A4 (C2).
- From a computer, `npx wrangler login` and `npm run deploy:preview` remain an alternative.
- Not used: deploying from the Claude Code cloud session itself. Its credential relay replaces every authorisation header sent to Cloudflare, including the temporary pass Cloudflare issues for uploading the web app's files, so that upload is refused. The `api.cloudflare.com` network secret saved on the cloud environment is not needed and can be removed in the environment's settings.

### A1. Push: done

Phases 1 to 3 and the logo were pushed with your approval on 2026-11-26. Each later push still needs your explicit approval.

### A2. Verify on your own machine

```bash
git fetch origin ccr-3f21c6aa-wbu182 && git switch ccr-3f21c6aa-wbu182
nvm use            # or install Node.js 22.22+
npm ci
npm run check      # includes the migration safety check and 95 database tests on PGlite
npx playwright install chromium   # once
npm run test:e2e
```

Optional, with a disposable local PostgreSQL server you control: `NGG_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres npm run test:db:postgres`. Use a throwaway server only: the tests create and drop databases and roles.

**Expected:** no failures (counts in docs/PROGRESS.md).

### A3. Review of the shared-project change by its owner (before anything is applied)

The Supabase project is shared with other applications, so its owner should review the change before anything is applied:

1. Read [docs/SUPABASE_INTEGRATION.md](SUPABASE_INTEGRATION.md), sections 1, 2, 5, 6, 7 and 11. Section 2 lists every point where NGG touches anything outside its own schema.
2. Read the five files in `supabase/migrations/` and the rollback in `supabase/rollback/`.
3. Decide on the default limits in section 6 (NGG's share of the project's 500 MB database, 1 GB storage and 5 GB egress).

**Output needed:** written approval (or changes) from the project owner, naming the project and the date for application.

### A4. Apply to the shared project: done 2026-11-26/27

Applied by the project owner from a tablet: pre-flight all `ok`; pisga's storage policies scoped to its bucket; migrations applied in one transaction; verification all `ok`; catalog fingerprint identical before and after in every category. Database connection through Cloudflare Hyperdrive (`ngg-simulation-db`, verify-full with Supabase's CA, caching disabled); live check `ok`. Remaining: delete the unused Worker secret `NGG_DATABASE_URL` if it was added; create the administrators' accounts and run `supabase/manual/first_admin.sql` with their addresses (tablet guide, step 11).

Original instructions:

**From a tablet:** follow [SUPABASE_TABLET_GUIDE.md](SUPABASE_TABLET_GUIDE.md), which does the same in the browser only (SQL Editor, Storage, Cloudflare dashboard). The table below is the computer version.

Follow [docs/SUPABASE_INTEGRATION.md](SUPABASE_INTEGRATION.md), section 9, steps 1 to 10, in order. Summary:

| Step | Where                                                                 | What                                                                                                      | Verify                                                              |
| ---- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 2    | Supabase Dashboard → project → SQL Editor                             | Run `supabase/checks/preflight.sql` (read-only)                                                           | All blocking rows say `ok`                                          |
| 3    | SQL Editor                                                            | Run `supabase/checks/catalog_fingerprint.sql`, export the result                                          | Result saved                                                        |
| 4    | Dashboard → Storage → New bucket                                      | `ngg-simulation-knowledge` (private, 10 MB, 4 types) and `ngg-simulation-assets` (private, 5 MB, 4 types) | Both listed as private                                              |
| 5    | Your machine: `npm run db:bundle`; then psql or SQL Editor            | Apply `supabase/bundle/ngg_simulation_apply.sql` (one transaction)                                        | No error                                                            |
| 6    | SQL Editor                                                            | Verification queries; fingerprint again                                                                   | 5 migrations; 3 storage policies; **fingerprint identical**         |
| 7    | psql (`\password`, never the SQL Editor)                              | `alter role ngg_simulation_api login;` and set its password; test a login through the pooler              | `select current_user` returns `ngg_simulation_api`                  |
| 8    | Dashboard → Authentication → Users (only to add accounts); SQL Editor | `bootstrap_platform_admin`, first organisation, creator memberships                                       | Rows in `ngg_simulation.audit_events`                               |
| 9    | `apps/api/.dev.vars` (local)                                          | `AUTH_MODE=supabase`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `NGG_DATABASE_URL` (secret)             | `GET /api/health` shows `"auth":"supabase","database":"configured"` |
| 10   | http://localhost:5173                                                 | Sign in as a provisioned creator and as an account without NGG access                                     | Workspace opens; the other account sees "No access"                 |

Never use `supabase db push --remote`, `supabase db reset --remote` (or `--linked`) or `supabase migration repair` on the shared project. Never paste the database password or keys into chat, issues or commits.

**If step 7 fails with error 28P01** (custom role refused by Supabase's shared pooler, which a user report from 31 Oct 2026 describes and Supabase has not answered), stop and report it; the fallbacks need a decision (section 9, step 7).

### A5. Confirm the sign-in method (read-only)

Creators sign in with email and password. In Dashboard → Authentication → Sign In / Providers, check that **Email** is enabled. Do not change it or any other Auth setting: they are shared by every application in the project. If it is disabled, record that for the project owner; this integration needs no other Auth change.

### A6. Phase 4: apply migration 6 to the shared project: done 2026-11-27

Phase 4 stores builder drafts in a new table, `ngg_simulation.simulation_drafts`. Apply it **before** approving a push of Phase 4, because a push deploys the preview and the builder there needs the table. Nothing outside schema `ngg_simulation` changes. From a tablet, follow [SUPABASE_TABLET_GUIDE.md](SUPABASE_TABLET_GUIDE.md), Part 5:

1. Run `supabase/checks/catalog_fingerprint.sql` and keep the result.
2. Run `supabase/bundle/upgrade_20261127120000_builder.sql` (one transaction; refuses to run twice).
3. Run `supabase/checks/verify_applied.sql`: every row `ok` (row 1 now expects six migrations).
4. Run the fingerprint again: every row identical to step 1.

**Then:** approve the push; it deploys the builder to the preview, where signed-in creators save to the database.

### A7. Phase 5: approve the push (it deploys): done 2026-11-27

The push changes `apps/` and `packages/`, so it deploys the preview. The deployment:

- creates the Durable Object class `AiCoordinator` (SQLite storage, available on Workers Free; migration tag `v1-ai-coordinator`) and its binding;
- adds the Workers AI binding `AI` (no key, no cost on Workers Free; unused while the preview is in demo mode);
- keeps `APP_MODE=demo` and `AI_PROVIDER_ORDER=mock`, so **no request reaches an external AI provider**.

No database migration is needed for Phase 5. After deployment, **AI providers** (signed in as a platform administrator) shows the gateway as "Off: mock engine only" with the full model list.

### A8. Provider accounts and keys: done 2026-11-27 (Groq, Gemini, OpenRouter as Worker secrets)

Follow [AI_PROVIDERS.md](AI_PROVIDERS.md), section 7: Groq (Free plan), Google AI Studio (project without billing), OpenRouter (no credits, no Auto Recharge), and a check that Cloudflare stays on Workers Free. Keys go only into the Worker's **Variables and Secrets** as type **Secret**. Never send a key to Claude Code; tell it only which keys are in place.

Also send (not secret): the Gemini rate limits that AI Studio shows for the project, and any Groq limits lower than the published ones. The allowlist ceilings are set from them.

### A9. Switch live AI on (open)

Done on 2026-11-27: the Hebrew benchmark ran with approval (Groq, Gemini, Workers AI; fictional content). Results and the configuration changes they led to: [AI_PROVIDERS.md](AI_PROVIDERS.md), section 6. The product owner chose Groq, Workers AI and Gemini for the first live switch; the configuration is committed.

Still open:

1. **Approve the push of the live configuration:** done 2026-11-28 with the Phase 7 deployment (health reports live mode). It deployed the preview with `APP_MODE=live`: signed-in creators rehearse on real models, connection tests call the providers, and the creator demo banner disappears. The participant workspace stays the labelled scripted demo until Phase 7. Then run **בדיקת חיבור** (Test connection) for Groq, Workers AI and Gemini on **ספקי בינה מלאכותית** (AI providers).
2. **Gemini limits:** done 2026-11-27 (Flash-Lite 15 RPM, 250K TPM, 500 RPD in AI Studio; NGG ceilings set to half). Re-check them in AI Studio after any change to the Google project.
3. **Reviewer scores**: two NGG reviewers score the benchmark reports (table at the end of each report).
4. **Benchmark access, when no longer needed**: delete the Groq and Gemini keys saved for the benchmark in the cloud environment's settings, and remove the two Workers AI rows from the Cloudflare token if it should stay minimal. The deployed Worker needs neither.

### A10. Phase 6: knowledge bases (done 2026-11-28)

The Phase 6 code reads new tables, so the database comes first. Phase 6 is in two commits: the database and documentation commit (does not deploy: it changes nothing under `apps/` or `packages/`) and the application commit (deploys).

1. **Approve the push of the database commit:** done 2026-11-28 (`8ebe61c`, no deployment).
2. **Migration 7:** applied by the project owner on 2026-11-28 (pre-check, fingerprint, upgrade, verification, second fingerprint; SUPABASE_TABLET_GUIDE.md, steps 16-18). The storage bucket needs no change: Phase 6 accepts the types it already allows (PDF, Word, text, Markdown). PowerPoint was left out by the product owner on 2026-11-27.
3. **Then approve the push of the application commit.** It deploys the preview: signed-in creators get the knowledge base pages, uploads to private storage, test search, and retrieval in builder rehearsals.
4. **Content:** upload only fictional or non-confidential documents until NGG's privacy review approves more (decision B3). The upload dialogs require this confirmation.

The Gemini Flash-Lite limits (`ef62894`) were pushed on their own on 2026-11-27; they change only the model ceilings.

### A11. Phase 7: role-play engine, publishing and participant links (done 2026-11-28)

Phase 7 builds on Phase 6 and adds migration 8. Like Phase 6, it is in two commits: database and documentation (does not deploy), then the application (deploys). The order for both phases:

1. **Approve the push of the Phase 6 and Phase 7 database commits:** done 2026-11-28 (`8ebe61c`, `5ed929d`; no deployment).
2. **Apply migration 7, then migration 8:** done by the project owner on 2026-11-28, with the pre-check, both fingerprints and the verification (SUPABASE_TABLET_GUIDE.md, steps 16-21).
3. **Approve the push of the application commits:** done 2026-11-28; the preview was deployed and checked (health live, database ok, participant routes reachable).
4. **First live check.** Publish a fictional simulation, create a link, open it in a private browser window, and run a short conversation. Expect the opening message at once, then streamed replies. Revoke the link afterwards.
5. **Capacity.** Each live turn sends about 4,000-5,000 tokens with the current prompt. At the NGG ceiling for Groq's gpt-oss-120b (5,500 tokens per minute) that is about one turn per minute; Gemini Flash-Lite (125,000 per minute) and Workers AI carry workshop load. Review the provider order before a workshop (AI providers page).
6. **Content:** fictional or non-confidential only (decision B3), for simulations and participant messages alike.

### A12. Phase 8: independent evaluation, results and human review (done 2026-11-28, except steps 6 and 7)

Phase 8 adds migration 9 (`20261130120000_ngg_simulation_evaluation.sql`). Again two commits: database and documentation (does not deploy), then the application (deploys the preview). The order matters: **apply migration 9 before pushing the application**, because the creator results and review pages and the retention job use what it adds. Participant sessions and feedback keep working without it.

1. **Approve the push of the database and documentation commit:** done 2026-11-28 (`062341f`, no deployment).
2. **Apply migration 9:** applied by the project owner on 2026-11-28. As planned: apply migration 9 with the pre-check, both fingerprints and the verification, as before (SUPABASE_TABLET_GUIDE.md, Part 8, steps 22-24). It creates one table (`evaluation_reviews`) and five functions, adds columns and a unique constraint to NGG's own `evaluation_results`, and changes no data and nothing outside schema `ngg_simulation`. The verification query should report "all nine migrations recorded".
3. **Approve the push of the application commit:** done 2026-11-28 (`ddaacf0`); the preview was deployed and checked (health live, database ok, results routes answer).
4. **First check after deployment.** Finish a short fictional conversation through a participant link and open the feedback: expect quotations from the conversation, scores on the rubric's scale, next steps and the disclaimer; with no free capacity the page says the feedback is being prepared. Then open the simulation's results (editor menu, "Participant results"), open the session and try a review with a reason; the participant's report shows "reviewed".
5. **Drafts to complete.** Publishing now requires at least one observable behaviour per criterion, and either all three anchors or none. Existing drafts are upgraded automatically (scores keep their 0-100 scale); a draft that lacks observable behaviours shows what to fill in before it can be published again. Published versions are not affected.
6. **Decision: evaluation capacity (still open; see also A13).** The only approved evaluation model, Groq gpt-oss-20b, has NGG's ceiling of 5,500 tokens a minute, and evaluations may use 80% of it. Short conversations fit; Phase 9's estimator puts a six-message conversation with representative message lengths at about 5,000 tokens with the reply budget, above the 4,400-token share, and such a request is declined, so its participant is told the feedback could not be prepared (AI_PROVIDERS.md, section 5; CAPACITY_PLANNING.md, section 3). Options: (a) check the account's real gpt-oss-20b limit in the Groq console and, if it is Groq's published 8,000 tokens a minute, raise NGG's ceiling to about 7,000 (a one-line change in `apps/api/wrangler.jsonc`, deployed with a push); (b) approve a second evaluation model after an approved benchmark run (step 7). Both stay within the free tiers.
7. **Real-model evaluation (optional, needs approval).** `NGG_BENCHMARK_APPROVED=yes npm run ai:benchmark -w @ngg/api -- evaluation` assesses the five fictional reference conversations with each configured free model (about 10 calls per model, plus at most one retry each) and writes a report for NGG reviewers. It was not run in this phase; it uses free quota and needs the keys and your approval for that run.
8. **Content:** fictional or non-confidential only (decision B3). Scores are for learning and development, not personnel decisions; say so to workshop sponsors.

### A13. Phase 9: Workshop Mode (migration 10 applied 2026-11-28; application push pending)

**Push order now follows A14:** the Phase 9 and Phase 10 database commits are pushed together first (no deployment), then migrations 10 and 11 are applied, then both application commits are pushed together. Steps 4 to 8 below still apply.

Phase 9 adds migration 10 (`20261201120000_ngg_simulation_workshops.sql`). As before, two commits: database and documentation (does not deploy), then the application (deploys the preview). **Apply migration 10 before pushing the application**: the workshop pages, the waiting room and the participant routes for workshop links use what it adds. Links that are not workshop links keep working without it.

1. **Approve the push of the database and documentation commit.** It does not deploy.
2. **Apply migration 10** with the pre-check, both fingerprints and the verification (SUPABASE_TABLET_GUIDE.md, Part 9, steps 25-27). It creates one table (`workshop_admissions`) and ten functions, adds columns to NGG's own `workshops` and `simulation_sessions`, changes no data and nothing outside schema `ngg_simulation`. The verification should report "all ten migrations recorded".
3. **Approve the push of the application commit.** It deploys the preview with Workshop Mode for signed-in creators (configuration, capacity estimate, dashboard and controls), the participant waiting room and feedback timing.
4. **First check after deployment.** Create a workshop for a fictional simulation, read the capacity estimate, create the link, open the workshop and join from a private browser window; with "most participants at once" set to 1, a second private window should show its place in the queue and enter when the first conversation ends.
5. **Decision: evaluation capacity (A12 step 6, now also daily).** With the deployed ceilings, an evaluation of a six-message conversation (about 5,000 tokens with its reply budget) does not fit gpt-oss-20b's per-minute share of 4,400 tokens, and its daily token ceiling (140,000) allows about 28 such evaluations a day. Check the account's real gpt-oss-20b limits in the Groq console and set NGG's ceilings just below them (`apps/api/wrangler.jsonc`, deployed with a push); a second evaluation model needs an approved benchmark run (A12 step 7). Details: CAPACITY_PLANNING.md, section 3.
6. **Decision: database concurrency.** `ngg_simulation.app_limits` allows 8 active conversations for the service and per organisation, so larger workshops run in turns through the waiting room. To allow more, the project owner can run a reviewed update in the shared project, for example `update ngg_simulation.app_limits set max_concurrent_sessions = 30, max_concurrent_sessions_per_org = 30;` (NGG's own table, effective at once, reversible the same way). Check the shared project's capacity with its owner first. No change is made without your decision.
7. **Controlled live pilot (needs approval for the run).** The load tests use simulated providers. A small pilot on the preview (3 facilitators as participants, about 18 conversation requests and 3 evaluations) is the only way to confirm the estimates; procedure in WORKSHOP_RUNBOOK.md, section 6. It was not run in Phase 9.
8. **Content:** fictional or non-confidential only (decision B3).

### A14. Phase 10: publishing, secure participant access and branding (migration 11 applied 2026-11-28; application push pending)

Phase 10 adds migration 11 (`20261202120000_ngg_simulation_access.sql`), which requires migration 10. The local commits are ordered so that both database and documentation commits (Phase 9, then Phase 10) come before both application commits; pushing up to the Phase 10 database commit therefore deploys nothing.

1. **Approve the push of the two database and documentation commits** (Phase 9 and Phase 10): done 2026-11-28 (`016e102`); no deployment ran.
2. **Apply migration 10, then migration 11**: done by the project owner on 2026-11-28. As planned: each with the pre-check, both fingerprints and the verification (SUPABASE_TABLET_GUIDE.md, Part 9 steps 25-27, then Part 10 steps 28-30). Migration 11 adds one table (`organization_branding`) and ten functions, adds columns to NGG's own `participant_links` and `simulation_sessions`, changes no data and nothing outside schema `ngg_simulation`. The final verification should report "all eleven migrations recorded".
3. **Approve the push of the two application commits** (Phase 9 and Phase 10): approved 2026-11-28, but the push was refused because this session's GitHub access was rejected (HTTP 403). It goes out with the Phase 11 push once access is restored (A15, step 1). This deploys the preview. **Both migrations must be applied first:** from Phase 10 every participant link enters through `enter_link`, so without migration 11 no participant could start a conversation.
4. **Decision: enable the daily retention job.** The Cron Trigger in `apps/api/wrangler.jsonc` is still commented out, so nothing is purged on a schedule: neither the platform's 180-day transcript retention nor an organisation's shorter one. The participant introduction now states the retention period, so the job should run before links are shared outside the team. Enabling it is a small configuration change that uses one of the account's five free Cron Triggers, costs nothing and deploys with a push; I have not made it without your approval. After deployment, the trigger should appear in the Cloudflare dashboard (the Worker's settings, under triggers).
5. **First check after deployment** (fictional content only):
   - As an organisation administrator, open Settings, "Branding and privacy": set a display name, a light colour (the page shows the darker shade used for buttons) and a welcome message, upload a small PNG logo, and optionally a shorter retention.
   - Publish a fictional simulation and create a link with an access code and "concurrent conversations" set to 1. Copy the link and the code; neither is shown again.
   - In a private browser window open the link: the organisation's logo, name and welcome message, and the privacy section with the retention period. Entering without the code is refused; with the code the conversation starts.
   - In a second private window, the same link answers that it is full while the first conversation is active.
   - End the first conversation and delete it from the feedback page; the page confirms the deletion.
   - Unpublish the simulation: the link reports that the simulation is not available. Publish again (a new version) and create a new link to continue.
6. **Decision: who may use sign-in links.** A sign-in link accepts any member of the link's organisation, including viewers. Participants sign in on the same page as creators, and their role decides what else they can open. Learner-only accounts would be a new role (Phase 11).
7. **Optional: a challenge against automated abuse.** Links are unguessable, limited per link and session, and access codes lock after 20 failures. A visual challenge such as Cloudflare Turnstile (free) would need a site key and an account setting, and is not added without your approval.
8. **Content and client data.** Fictional or non-confidential simulation content only (decision B3). Organisation names, logos and messages identify NGG's clients; enter them only with the client's agreement.

### A15. Phase 11: pilot readiness and production deployment (open)

Phase 11 audited the implementation, fixed what the audit found, and prepared a production environment that is **not deployed**. There is no database migration. Full instructions: docs/DEPLOYMENT.md; findings: docs/SECURITY_REVIEW.md; what is verified: docs/RELEASE_REPORT.md.

1. **Restore GitHub access (HUMAN ACTION).** Reconnect GitHub at https://claude.ai/customize/connectors?auth_start=github&auth_start_force=1&auth_start_org=c865c67a-8c44-43d0-ba45-f11a441ced7a (approve the NGG-Global organisation if asked), or check that the Claude GitHub App still has access to `NGGAgent`. Until then nothing can be pushed from this session.
2. **Approve the push of the Phase 9, 10 and 11 application commits and the Phase 11 documentation commit.** The push changes `apps/` and **deploys the preview** (not production). It brings the security fixes: live rehearsals require a database-confirmed creator role, and participants' text never reaches Gemini.
3. **Decision: Gemini for participants (recommendation: keep it out).** Gemini's unpaid terms allow Google to use content to improve its products, with human review, and ask that no personal information be sent; only paid services may be offered to users in the EEA, Switzerland or the UK. Phase 11 therefore routes participants' text to Groq and Workers AI only (creators' rehearsals may still use Gemini on the preview). This lowers participant capacity (docs/RELEASE_REPORT.md, section 6). Reversing it would be a reviewed code change and needs NGG's data-protection decision (B3).
4. **Decision: the retention job (A14 step 4, still open).** Production enables the daily Cron Trigger; the preview still has none. Approve enabling it on the preview as well, or accept that preview test data is kept until production's job runs (it covers the shared database).
5. **Decision: go ahead with a production pilot.** If yes, follow docs/DEPLOYMENT.md steps P1 to P11 in order. Human actions: account and billing checks (P2), migrations confirmed (P3), the GitHub environment `production` with required reviewers (P4), approving the run (P7), the Groq key on the production Worker (P8), the checks (P9) and administrator set-up (P10). Claude, after approval of each: pausing the preview's AI (P6), the `pilot-v1` tag (P7), the live Hebrew check (P9, V3).
6. **Controlled live Hebrew check (needs approval for the run).** Prepared and tested in-process, not run: `NGG_LIVE_CHECK_APPROVED=yes NGG_PILOT_LINK=<link to a fictional simulation> npm run pilot:live-check -w @ngg/api`. About ten provider calls. Two NGG reviewers read the result.
7. **Optional hardening (decisions):** a per-client rate limit needs a custom domain with a Cloudflare rate-limiting rule, or the Workers rate-limiting binding once its free-plan terms are verified (SECURITY_REVIEW.md, M1-M3); Cloudflare Turnstile on participant links (A14 step 7).
8. **Deployment token expiry.** `CLOUDFLARE_API_TOKEN` was created on 2026-11-26 with a 30-day expiry; renew it before the pilot (DEPLOYMENT.md, P2 step 6).

## B. Decisions still open

### B1. Frontend hosting: decided

Decided on 2026-11-26: Cloudflare Workers, with the web app served as Workers Static Assets from the same Worker as the API (one origin, which the cookie sign-in requires). Vercel's free Hobby plan is limited to "personal or non-commercial use" (Vercel Terms of Service, section 4), and GitHub Pages serves static files only and publishes sites publicly even from private repositories. Deployment: A0.

### B2. NGG logo (raster received 2026-11-26, now in use)

The logo you sent on 2026-11-26 is in the product: on the plum navigation rail, on a plum tile in the white headers, and as the browser and home-screen icon. It replaced the blue "N" icon left over from Phase 1. The file is kept unchanged in `apps/web/brand/ngg-logo-source.png`; how the web copies were prepared is in `apps/web/brand/README.md`.

Please confirm or provide:

1. **That this is NGG's approved logo and may be stored in this repository.** It was added on the basis that you sent it for this purpose. If it is not cleared for version control, say so and it will be removed from the branch before any push.
2. **A vector master (SVG or PDF).** The supplied file is a 1235×1274 bitmap with traces of automated background removal (a faint haze of near-transparent pixels, which was cleaned in the web copies). A vector keeps edges sharp at every size and on print.
3. **A version for light backgrounds.** The triangle is light grey and the letters mid grey, so the current logo cannot sit directly on white; the product works around this with a plum tile.
4. **The brand guideline** for clear space, minimum size, and whether the triangle may be used without the letters (useful for 16 px icons).
5. **The official magenta.** The swoosh in the file measures about #FC1195, while the colour supplied for the palette is #EC008C. The interface keeps #EC008C; please confirm which is correct.

Note on the supplied primary colour: #EC008C has a contrast ratio of 4.25:1 on white, below the 4.5:1 WCAG AA minimum for normal-size text. It is used for focus rings, highlights and large marks; text and filled buttons use a slightly darker step, #C4006F (5.87:1). If NGG's brand guidelines define an official darker magenta, it can replace #C4006F.

### B3. Data-protection review of AI providers

Until NGG approves otherwise, every external provider is limited in code to **fictional** content. Before live AI is switched on (A9), NGG's privacy or legal owner should review each provider's free-tier data terms (quoted with sources in AI_PROVIDERS.md, section 3) and decide which data classes (`fictional`, `internal`, `personal`) each may receive. Gemini's unpaid-tier terms, for example, allow human review of prompts and use for product improvement, ask users not to submit sensitive or personal information, require users to be 18 or older and exclude users in the EEA, Switzerland and the UK. OpenRouter's free models may run on providers that retain or train on prompts (`OPENROUTER_DATA_COLLECTION` stays `deny` until NGG decides). Learners can type real details into a fictional scenario, which the review should consider.

**Output needed:** a short written decision per provider. It will be applied as a reviewed code change in `apps/api/src/ai/catalog.ts`.

### B4. Workshop capacity expectations

Free-tier limits allow small, staggered pilot groups but not 20-50 simultaneous participants (CAPACITY_PLANNING.md, sections 3 and 5; AI_PROVIDERS.md, section 5). Phase 9 added the waiting room and capacity estimate, so larger groups wait in order rather than fail, but the estimate with today's configuration is 8 at once and about 12-16 complete participations a day. The gateway queues requests and fails closed, so the effect is waiting rather than cost. Please confirm the expected pilot cohort size and concurrency, and whether NGG would consider either option for later phases:

- Self-hosted Ollama on hardware NGG already owns (no new spend, but it needs a machine and an operator).
- A modest paid AI budget once the pilot proves value.

No change is made without your decision. The zero-budget rule stays in force.

### B5. GitHub Actions allowance (needed now for A0; CI in Phase 7)

CI has not been added, to avoid consuming GitHub Actions usage without confirmation. GitHub now expresses the included Actions usage for private repositories as a monetary amount that depends on the plan, and states that without a valid payment method on file, usage is blocked once the included amount is used (source: https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions, checked 2026-11-26).

**Action:** in GitHub, open the `ngg-global` organisation's **Settings**, go to the billing section, and confirm (a) the included Actions usage for the plan and (b) whether a payment method or budget is set that would allow paid overage.

**Output needed:** "CI approved within the free allowance, overage blocked" or "no CI".

### B6. Storage isolation guard (depends on the pre-flight result)

If section 4 of `supabase/checks/preflight.sql` lists any permissive Storage policy that is not limited by bucket, NGG's private files would also fall under it. Options: ask that application's owner to scope the policy to its own bucket (preferred), or apply `supabase/optional/ngg_simulation_storage_isolation_guard.sql` (effects in docs/SUPABASE_INTEGRATION.md, section 5).

**Output needed:** the pre-flight result for section 4 and the chosen option.

### B7. Inactivity pause of the shared project

The Free plan pauses a project after one week of inactivity, which stops every application in it. NGG's pilot use may be irregular. This is a decision for the project owner, not something NGG will work around.

## C. Later (not needed yet)

### C1. Container runtime for a local Supabase stack (optional)

`npx supabase start` runs Supabase locally in containers and needs a Docker-compatible runtime (source: https://supabase.com/docs/guides/local-development/cli/getting-started). It is optional: the database tests run without it.

- **Docker Desktop:** its pricing page (https://www.docker.com/pricing/, checked 2026-11-26) shows a free Personal plan for one user and paid plans for teams, and does not state the conditions for free commercial use. Confirm with NGG's procurement or legal owner before installing it for company work.
- **No-cost alternatives** that Supabase lists as compatible: Podman, Rancher Desktop and colima. Check each tool's licence the same way.

### C2. Connecting the deployed preview to Supabase (after A3 and A4)

After the migrations are applied and verified, and with your approval for each step:

- Optionally a Hyperdrive configuration for the `ngg_simulation_api` connection string (Workers Free plan: 100,000 queries a day), bound as `HYPERDRIVE`.
- The daily retention Cron Trigger in `apps/api/wrangler.jsonc` (one of the account's five on the Free plan).
- The preview Worker (A0) already serves the web app and the API on one origin, as the cookie sign-in requires. For Supabase mode, set `AUTH_MODE`, `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in `env.preview.vars` in `apps/api/wrangler.jsonc`, and the secret with `npx wrangler secret put NGG_DATABASE_URL --env preview` (in `apps/api`).
