# Progress

## Phase 1 - Foundation

**Status:** complete · **Date:** 2026-11-26 · **Branch:** `ccr-3f21c6aa-wbu182` (committed locally, not pushed)

### Delivered

- npm workspaces monorepo: `apps/web`, `apps/api`, `packages/shared`, `e2e`.
- Toolchain: TypeScript 6.0.3 (strict), ESLint 10 flat config (zero warnings), Prettier, Vitest 5.1.2, Playwright 1.65.1, Wrangler 4.168.0, Vite 8.4.0, Tailwind CSS 4.3.5, React 19.3.1, React Router 8.5.3, Hono 4.13.22, Zod 4.6.7.
- Shared Zod contracts for simulations, learner-safe views, turns, evaluations, health and errors.
- API Worker: configuration validation, request IDs, security headers, CORS allowlist, body limit, generic error handling, health endpoint, demo routes.
- AI gateway core: zero-cost guard, data-class policy, ordered fallback, cooldowns after quota failures, session affinity, output acceptance check, token ceiling, timeouts. Catalogue of all six providers.
- Deterministic mock provider with scripted role-play and heuristic evaluation.
- Role-play engine (stance tracking, turn limits, context window, guardrails) and independent evaluation engine (strict output validation, server-side weighted scoring).
- Two fictional Hebrew demo simulations: managerial feedback and customer service.
- Web: Hebrew-first RTL shell with English, responsive sidebar and mobile drawer, persistent demo banner, connection status, dashboard with honest module status, simulations list, demo player with evaluation, system status page, placeholders for planned modules, 404 and error pages.
- Documentation: README, SPEC, ARCHITECTURE, ROADMAP, CLAUDE.md, `.env.example`, and these docs.

### Verification results

All results below were produced in the development environment on 2026-11-26.

| Check                             | Result                                                                                                                                   |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`               | Pass (root configs and all three workspaces)                                                                                             |
| `npm run lint`                    | Pass, 0 warnings                                                                                                                         |
| `npm run format:check`            | Pass                                                                                                                                     |
| `npm test`                        | Pass: 94 tests in 10 files (shared 16, api 60, web 18)                                                                                   |
| `npm run build`                   | Pass. Web JS 507 kB (157 kB gzip), CSS 31 kB (7.7 kB gzip). Worker bundle 540 KiB (122 KiB gzip), minified                               |
| `npm run test:e2e`                | Pass: 33 tests (11 scenarios × desktop, tablet, mobile), including axe-core WCAG 2.1 A/AA scans with zero serious or critical violations |
| `wrangler dev` runtime smoke test | Pass: health and a Hebrew demo turn served by `workerd` with the correct CORS header                                                     |
| `npm run dev`                     | Pass: web served in Hebrew RTL; `/api` proxied to the Worker                                                                             |

Issues found and fixed during verification:

- Mock evaluator calibration: a conversation showing each target behaviour once scored below the target. Recalibrated.
- Accessibility: the language button's visible text was not part of its accessible name (WCAG 2.5.3); a phase label on the active navigation item fell below the 4.5:1 contrast ratio; the scrollable transcript and providers table were not keyboard-reachable on mobile. All fixed and covered by the E2E scans.
- Invisible Unicode characters in a guardrail regex were replaced with explicit escapes.
- A duplicated icon in the simulated-evaluation notice, found in visual review, was removed.

### Verified functionality (real, not simulated)

- Navigation shell, routing, deep links, 404 handling, Hebrew/English switching with persisted preference.
- API validation, CORS, security headers, error responses, configuration handling, and demo routes being disabled by default in production.
- AI gateway routing policy: verified with fake providers in unit tests (fallback, cooldown, affinity, data-class refusal, unlisted-provider refusal, timeout, token ceiling, paid-provider rejection).
- Learner-safe projection: hidden persona fields and evaluator instructions never reach the browser.
- Prompt-injection handling in the role-play path: flagged input keeps the character in role and does not move its stance; canary leaks are rejected.

### Mock-only functionality

- All character replies come from fixed scripts selected by heuristic stance. No language model is involved.
- All evaluations come from keyword heuristics. Scores demonstrate the feedback structure only and are not a valid assessment.
- Both demo simulations are fictional fixtures held in code.

### Not implemented (by design, later phases)

Authentication, database and tenancy, real AI provider adapters, shared quota state (Durable Objects), authoring, knowledge base, publishing, workshops, analytics, voice, CI and deployment.

### Blockers

None for Phase 1. Decisions needed before or during Phase 2 are listed in [MANUAL_ACTIONS.md](MANUAL_ACTIONS.md).

### Deviations from the brief

| Brief                         | What was done                                               | Reason                                                                                          |
| ----------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Latest dependency versions    | TypeScript pinned to 6.0.3 rather than 7.x                  | `typescript-eslint` does not support TypeScript 7 yet                                           |
| Cloudflare Pages for frontend | Build kept host-agnostic; Workers Static Assets recommended | Cloudflare's own Pages docs now say to start new projects on Workers (ARCHITECTURE.md, ADR-010) |
| Accessible UI lint rules      | axe-core in E2E instead of `eslint-plugin-jsx-a11y`         | The plugin does not support ESLint 10                                                           |
| NGG branding                  | Provisional neutral design tokens                           | No official brand assets were available; requested in MANUAL_ACTIONS.md                         |
