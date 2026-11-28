# NGG Simulation Studio

A no-code platform for building, testing, publishing and running AI-powered conversation simulations for workplace learning. The first use case is managerial feedback conversations; the same model covers leadership, customer service, sales, conflict management, interviews and onboarding.

The interface is Hebrew-first with native right-to-left layout, and is ready for further languages.

> **Status (2026-11-28): Phase 11 (pilot readiness audit) complete.** Verified for a limited, supervised pilot, not for enterprise production ([docs/RELEASE_REPORT.md](docs/RELEASE_REPORT.md)). The preview runs on Cloudflare Workers with the shared Supabase project and free-tier AI; a production environment is prepared but not deployed ([docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)). Demo mode works without any account. See [docs/PROGRESS.md](docs/PROGRESS.md).

## Quick start

Requirements: Node.js 22.22 or later (see `.nvmrc`) and npm 10 or later.

```bash
npm ci
npm run dev
```

Open http://localhost:5173 for the creator workspace, http://localhost:5173/p/feedback-missed-deadlines for the participant experience, and http://localhost:5173/design-system for the visual documentation. The API Worker runs on http://127.0.0.1:8787 and the web dev server proxies `/api` to it. No credentials or accounts are needed for demo mode.

Full instructions, including tests and troubleshooting, are in [docs/SETUP.md](docs/SETUP.md).

## Commands

| Command                    | What it does                                                                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`              | Starts the API Worker (`wrangler dev`) and the web app (Vite)                                                                                                                    |
| `npm run preview`          | Starts the API Worker and serves the production web build                                                                                                                        |
| `npm run typecheck`        | Type-checks every workspace                                                                                                                                                      |
| `npm run preview:combined` | Builds the web app and runs it with the API in one local Worker, as deployed (port 8788)                                                                                         |
| `npm run deploy:preview`   | From a computer: runs every check, then deploys the demo preview (`npx wrangler login` first). Normally GitHub Actions deploys it on approved pushes (docs/MANUAL_ACTIONS.md A0) |
| `npm run lint:migrations`  | Static safety check of the Supabase migrations                                                                                                                                   |
| `npm run db:bundle`        | Writes the migrations as one transaction for manual application                                                                                                                  |
| `npm run lint`             | ESLint with zero warnings allowed                                                                                                                                                |
| `npm run format`           | Formats the codebase with Prettier                                                                                                                                               |
| `npm test`                 | Unit and integration tests (Vitest)                                                                                                                                              |
| `npm run build`            | Production web build and a Wrangler dry-run bundle of the Worker                                                                                                                 |
| `npm run check`            | Typecheck, lint, format check, tests and build                                                                                                                                   |
| `npm run test:e2e`         | Browser tests (Playwright) on desktop, tablet and mobile viewports                                                                                                               |

## Repository layout

```
apps/
  api/        Cloudflare Worker (Hono): AI gateway, role-play and evaluation engines, demo routes
  web/        React + Vite + Tailwind SPA: creator workspace, participant workspace, design system
packages/
  shared/     Zod schemas and types shared by web and API
e2e/          Playwright end-to-end tests
docs/         Setup, progress, manual actions and known limitations
```

## Documentation

| Document                                                     | Purpose                                                        |
| ------------------------------------------------------------ | -------------------------------------------------------------- |
| [SPEC.md](SPEC.md)                                           | Product specification and requirements                         |
| [ARCHITECTURE.md](ARCHITECTURE.md)                           | System design, AI gateway, security model and decisions        |
| [ROADMAP.md](ROADMAP.md)                                     | Delivery phases and exit criteria                              |
| [CLAUDE.md](CLAUDE.md)                                       | Working rules for Claude Code in this repository               |
| [docs/SETUP.md](docs/SETUP.md)                               | Local development setup                                        |
| [docs/PROGRESS.md](docs/PROGRESS.md)                         | What is built, verified, mock-only or blocked                  |
| [docs/MANUAL_ACTIONS.md](docs/MANUAL_ACTIONS.md)             | Actions and decisions required from the developer              |
| [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md)       | Free-tier constraints, technical limits and open risks         |
| [docs/RELEASE_REPORT.md](docs/RELEASE_REPORT.md)             | Pilot readiness: what is verified, capacity, open decisions    |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)                     | Production deployment, step by step, with human actions marked |
| [docs/SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md)           | Security findings, fixes and accepted risks                    |
| [docs/CAPACITY_PLANNING.md](docs/CAPACITY_PLANNING.md)       | Workshop capacity estimates and load tests                     |
| [docs/WORKSHOP_RUNBOOK.md](docs/WORKSHOP_RUNBOOK.md)         | Running a workshop                                             |
| [docs/AI_PROVIDERS.md](docs/AI_PROVIDERS.md)                 | AI providers: terms, limits and setup                          |
| [docs/SUPABASE_INTEGRATION.md](docs/SUPABASE_INTEGRATION.md) | The shared Supabase project: design and procedures             |

## Principles

- **Zero additional budget.** Only legitimate free tiers are used, quotas are respected, and paid providers cannot be registered.
- **No single AI provider.** A provider-neutral gateway routes across several free tiers and can fall back between them.
- **Character and evaluator are separate.** The simulated character never sees the rubric; the evaluator never sees the character's hidden instructions.
- **Demo is never mistaken for AI.** Simulated output is labelled in the API response and in the interface.
- **Fictional data during the pilot.** No real employee or client data is sent to any provider.
