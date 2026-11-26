# Manual actions for the developer

Last updated: 2026-11-26, end of Phase 2.

Rules for every item below:

- **Never paste a secret (API key, password, token) into the Claude Code conversation**, an issue, a pull request, a commit or a screenshot. Secrets go only into git-ignored local files (`apps/api/.dev.vars`, `.env.local`) or the provider's own secret store.
- Do not enable billing or add a payment method on any service for this project.
- Dashboard menu names change over time. Where a navigation path is given, treat the labels as a guide and confirm against the linked official documentation.

## A. Required now (Phase 2 review)

### A1. Approve or perform the push

The Phase 2 work is committed locally on branch `ccr-3f21c6aa-wbu182` and has **not** been pushed. (Phase 1 was pushed with your approval.)

- To have Claude Code push it: reply with explicit approval to push that branch.
- To push it yourself from a clone that contains the commit: `git push origin ccr-3f21c6aa-wbu182`

**Verify:** on GitHub, open `ngg-global/nggagent`, switch to the branch, and check that the latest commit is "Phase 2: design system, creator workspace and participant experience".

### A2. Verify on your own machine

```bash
git fetch origin ccr-3f21c6aa-wbu182 && git switch ccr-3f21c6aa-wbu182
nvm use            # or install Node.js 22.22+
npm ci
npm run check
npx playwright install chromium   # once
npm run test:e2e
npm run dev
```

**Expected:** `npm run check` and `npm run test:e2e` finish without failures (see docs/PROGRESS.md for the counts). Then open http://localhost:5173.

### A3. Review the design (about 15 minutes)

Please look at these on a desktop and on a phone, and note anything that does not fit NGG. For a phone on the same network, run the API and the web app in two terminals, `npm run dev:api` and `npm run dev -w @ngg/web -- --host`, then open the "Network" address Vite prints (the API stays on your machine; Vite forwards `/api` to it). Browser developer tools in device mode are a quicker alternative.

| Where                                             | What to check                                                                       |
| ------------------------------------------------- | ----------------------------------------------------------------------------------- |
| http://localhost:5173/design-system               | Colours, contrast ratios, type scale and components in one place                    |
| http://localhost:5173/                            | Creator overview: plum navigation, register of simulations, attention column        |
| http://localhost:5173/simulations                 | Filters, search, reference codes, row actions                                       |
| "שיחת משוב: עמידה בלוחות זמנים" → editor          | Tabs, validation after leaving a field, "לא מוצג למשתתפים" marks, publish checklist |
| http://localhost:5173/p/feedback-missed-deadlines | Participant flow: briefing, numbered conversation, end, feedback report             |
| In the report                                     | Select a "תור N" citation: the turn is highlighted in the transcript                |

Hebrew copy was written to be gender-neutral and professional; corrections from a native-speaking reviewer at NGG are welcome.

## B. Decisions still open

### B1. Frontend hosting (ARCHITECTURE.md, ADR-010)

Choose one:

1. **Cloudflare Workers Static Assets** (recommended): one Worker serves the SPA and the API from one origin, static requests are free and do not count toward the daily Workers request limit, and there is no CORS to manage.
2. **Cloudflare Pages** (as in the brief): supported by Cloudflare, but Cloudflare's documentation directs new projects to Workers.

Source: https://developers.cloudflare.com/pages/ (callout "Start new projects with Workers", checked 2026-11-26).

No action in a dashboard is needed yet. Record the decision; it is applied at the first deployment, which will again require your approval.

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

Until NGG approves otherwise, every external provider is limited in code to **fictional** content. Before Phase 4 (live AI), NGG's privacy or legal owner should review each provider's free-tier data terms (summarised with sources in KNOWN_LIMITATIONS.md, section 3) and decide which data classes (`fictional`, `internal`, `personal`) each may receive. Gemini's unpaid-tier terms, for example, allow human review of prompts and ask users not to submit sensitive or personal information.

**Output needed:** a short written decision per provider. It will be applied as a reviewed code change in `apps/api/src/ai/catalog.ts`.

### B4. Workshop capacity expectations

Free-tier limits allow small, staggered pilot groups but not concurrent workshops of meaningful size (estimate in ARCHITECTURE.md, section 3). Please confirm the expected pilot cohort size and concurrency, and whether NGG would consider either option for later phases:

- Self-hosted Ollama on hardware NGG already owns (no new spend, but it needs a machine and an operator).
- A modest paid AI budget once the pilot proves value.

No change is made without your decision. The zero-budget rule stays in force.

### B5. GitHub Actions allowance (for CI in Phase 3)

CI has not been added, to avoid consuming GitHub Actions usage without confirmation. GitHub now expresses the included Actions usage for private repositories as a monetary amount that depends on the plan, and states that without a valid payment method on file, usage is blocked once the included amount is used (source: https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions, checked 2026-11-26).

**Action:** in GitHub, open the `ngg-global` organisation's **Settings**, go to the billing section, and confirm (a) the included Actions usage for the plan and (b) whether a payment method or budget is set that would allow paid overage.

**Output needed:** "CI approved within the free allowance, overage blocked" or "no CI".

## C. Phase 3 preparation (not needed yet; do at Phase 3 start)

### C1. Container runtime for local Supabase

`supabase start` runs the local stack in containers and needs a Docker-compatible runtime (source: https://supabase.com/docs/guides/local-development/cli/getting-started).

- **Docker Desktop:** its pricing page (https://www.docker.com/pricing/, checked 2026-11-26) shows a free Personal plan for one user and paid plans for teams, and does not state the conditions for free commercial use. Confirm with NGG's procurement or legal owner, or with Docker, before installing it for company work.
- **No-cost alternatives** that Supabase lists as compatible: Podman, Rancher Desktop and colima (on macOS also OrbStack, which has its own licence terms). Check each tool's licence the same way.

**Verify:** `docker ps` (or the equivalent for your runtime) runs without error.

### C2. Supabase project (free plan)

Only when Phase 3 starts, and only on the Free plan.

1. Go to https://supabase.com/dashboard and sign in with an NGG account.
2. Create (or select) an organisation on the **Free** plan.
3. **New project** → name `ngg-simulation-studio-dev` → generate a strong database password and store it in NGG's password manager → choose the region NGG prefers for data residency → create.
4. Open **Project Settings → API Keys** and locate the **publishable** key (`sb_publishable_…`) and the **secret** key (`sb_secret_…`). Use these, not the legacy `anon` and `service_role` keys, which Supabase is deprecating in early 2027. Reference: https://supabase.com/docs/guides/api/api-keys
5. Put the values only in local, git-ignored files:

| Variable                        | File                           | Value                    |
| ------------------------------- | ------------------------------ | ------------------------ |
| `VITE_SUPABASE_URL`             | `.env.local` (repository root) | Project URL              |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `.env.local`                   | Publishable key          |
| `SUPABASE_URL`                  | `apps/api/.dev.vars`           | Project URL              |
| `SUPABASE_SECRET_KEY`           | `apps/api/.dev.vars`           | Secret key (server only) |

Free-plan behaviour to expect: up to 2 active projects, and projects pause after 1 week of inactivity (https://supabase.com/pricing).

**Verify:** tell me only that the values are in place. Phase 3 adds a health check that reports whether the database is reachable, without revealing any value.

### C3. Cloudflare account

Not needed until the first deployment. Running `npx wrangler login` or deploying requires your separate approval at that point.
