# Local setup

## Prerequisites

| Tool    | Version                       | Check            |
| ------- | ----------------------------- | ---------------- |
| Node.js | 22.22 or later (see `.nvmrc`) | `node --version` |
| npm     | 10 or later                   | `npm --version`  |
| Git     | any recent version            | `git --version`  |

With nvm: `nvm install && nvm use` in the repository root. The repository sets `engine-strict=true`, so installation stops with a clear error on an older Node.js.

No accounts, API keys or Docker are needed for Phase 1.

## Install and run

```bash
npm ci
npm run dev
```

| URL                              | What                                     |
| -------------------------------- | ---------------------------------------- |
| http://localhost:5173            | Web app (Vite dev server)                |
| http://127.0.0.1:8787/api/health | API Worker health check (`wrangler dev`) |

The web dev server proxies `/api` to the Worker, so the browser only talks to one origin.

**Expected result:** the dashboard opens in Hebrew, right to left. A yellow "מצב הדגמה" (demo mode) banner sits under the header, and the header shows "השרת מחובר" (server connected) on screens wider than a phone.

To serve the production build instead: `npm run preview` (web on http://localhost:4173).

## Optional configuration

Demo mode needs no configuration. For later phases:

- Web variables: copy `.env.example` to `.env.local` in the repository root. Only `VITE_` variables are read, and they are public.
- API secrets: copy `apps/api/.dev.vars.example` to `apps/api/.dev.vars`. This file is git-ignored.

Never put real secrets in `.env.example`, in `wrangler.jsonc`, or in any committed file.

## Supabase mode (creator sign-in)

Demo mode needs no account. Supabase mode connects creator sign-in and the `ngg_simulation` schema of the shared Supabase project, and is enabled only after the migrations have been reviewed and applied by the project owner ([SUPABASE_INTEGRATION.md](SUPABASE_INTEGRATION.md), section 9). Then put these in `apps/api/.dev.vars` (git-ignored; template in `apps/api/.dev.vars.example`):

```bash
AUTH_MODE=supabase
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
NGG_DATABASE_URL=postgresql://ngg_simulation_api.<project-ref>:<password>@<pooler-host>:5432/postgres
```

`npm run dev`, then open http://localhost:5173: you are taken to `/sign-in`. The Worker refuses Supabase secret keys and never needs one.

## Running the app as deployed (one Worker)

`npm run preview:combined` builds the web app and starts one local Worker on http://127.0.0.1:8788 that serves the app and `/api` exactly as the deployed preview does (`env.preview` in `apps/api/wrangler.jsonc`). To run the end-to-end tests against it, or against the deployed preview: `E2E_BASE_URL=http://127.0.0.1:8788 npm run test:e2e`.

Deploying (`npm run deploy:preview`) needs a Cloudflare login and approval; the steps are in [MANUAL_ACTIONS.md](MANUAL_ACTIONS.md), A0.

## Tests and checks

```bash
npm test             # unit and integration tests (shared, api, web)
npm run check        # typecheck + lint + format check + tests + build
```

### Database tests

`npm test` includes the database security tests in `supabase/tests/` on PGlite (in-process PostgreSQL; nothing to install). To run them against a real, disposable PostgreSQL server instead, give a superuser URL: `NGG_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres npm run test:db:postgres`. The tests create and drop databases and the roles `ngg_simulation_api` and `crm_service`, so never point them at a shared server. `npm run lint:migrations` checks the migrations statically.

### End-to-end tests

One-time browser download (free, from Playwright's servers):

```bash
npx playwright install chromium
```

Then:

```bash
npm run test:e2e
```

Playwright starts `wrangler dev` and `vite preview` itself, or reuses them if they are already running. Tests run on desktop, tablet and mobile viewports and include an axe-core accessibility scan.

If a Chromium binary is already installed elsewhere, point Playwright at it instead of downloading:

```bash
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/chrome npm run test:e2e
```

## Ports

Ports 5173 (dev), 4173 (preview) and 8787 (API) are fixed (`strictPort`). If one is taken, the command fails rather than silently moving to another port.

## Troubleshooting

| Symptom                                                          | Cause and fix                                                                                                                |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Red "אין חיבור לשרת" (server unavailable) notice                 | The API Worker is not running. Use `npm run dev` (not `npm run dev:web` on its own).                                         |
| `EBADENGINE` or "Unsupported engine" during install              | Node.js is older than 22.22. Run `nvm use` or install a newer Node.js.                                                       |
| `Port 5173 is already in use`                                    | Another dev server is running. Stop it, or end the process using the port.                                                   |
| Wrangler prints "Proxy environment variables detected"           | Informational only, on networks with an HTTP proxy.                                                                          |
| Vite refuses to start: "these VITE_ variables look like secrets" | A `VITE_` variable name contains SECRET, PRIVATE, SERVICE_ROLE, PASSWORD, TOKEN or API_KEY. Move it to `apps/api/.dev.vars`. |
| Playwright: "Executable doesn't exist"                           | Run `npx playwright install chromium`, or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`.                                         |
| Vite warns that a chunk is larger than 500 kB                    | Known and tracked (docs/KNOWN_LIMITATIONS.md). It does not affect correctness.                                               |
