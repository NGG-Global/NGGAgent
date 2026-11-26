# Progress

## Phase 2 - Design system and product experience

**Status:** complete · **Date:** 2026-11-26 · **Branch:** `ccr-3f21c6aa-wbu182` (committed locally, not pushed)

The product owner redefined Phase 2 as the design system and product experience; later phases moved down by one (see ROADMAP.md).

### Decisions taken with the product owner

| Question                       | Answer (2026-11-26)                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Who uses the creator workspace | NGG's learning team, building simulations for client organisations                                                  |
| Participant branding           | NGG brand only                                                                                                      |
| Logo                           | Raster logo supplied later the same day and applied (see "Logo applied" below)                                      |
| Visual direction               | "Evidence sheet": an assessment-centre observation form (numbered turns, ruled registers, magenta as a highlighter) |

### Delivered

- **Design tokens** from the supplied colours, with derived steps only where a brand value fails WCAG AA for a job (for example text and filled buttons use #C4006F because #EC008C is 4.25:1 on white). Heebo Variable, self-hosted, SIL OFL 1.1. Themed selection, caret, focus ring, scrollbars and tabular numerals.
- **Component library:** navigation rail and drawer, buttons, icon buttons, fields (text, text area, select, search, character count), switch, checkbox, segmented control, dialog, confirm dialog, side panel, tabs, badges, sample tags with explanations, reference codes, notices, empty, loading (skeleton) and error states, file upload with type/size/count validation, ruled tables, action menu, toasts, avatar; numbered transcript, typing row and composer; meter list, trend line, column chart and summary line, each with a table view.
- **Creator workspace:** overview, my simulations (filters, search, reference codes, row actions), full-screen simulation editor (details, character, scenario, evaluation, knowledge, test console, publish checklist; validation after a field is left; unsaved-changes guard; drafts saved in this browser), knowledge bases, workshops (with the free-tier capacity warning), results and analytics, settings, AI provider management, and the `/design-system` documentation page.
- **Participant workspace:** a separate layout with no creator controls: introduction and character profile, numbered conversation, end confirmation, and a personal feedback report whose criteria cite turn numbers; selecting a citation highlights the turn.
- **API:** evaluations cite utterance numbers (`evidenceRefs`, validated server-side to learner turns only); creator (studio) demo routes; a draft fixture; routing order in `/api/health`; version 0.2.0.
- **Performance:** screens load on demand (React.lazy), so participants do not download the creator workspace.
- **Documentation:** apps/web/DESIGN.md and `.impeccable/design.json` (design system), apps/web/PRODUCT.md, ARCHITECTURE.md section 12 and ADR-012 to ADR-015, SPEC.md sections 11 and 12, updated ROADMAP, MANUAL_ACTIONS and KNOWN_LIMITATIONS.

### Verification results (2026-11-26)

| Check                      | Result                                                                                                                                                                                  |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`        | Pass                                                                                                                                                                                    |
| `npm run lint`             | Pass, 0 warnings                                                                                                                                                                        |
| `npm run format:check`     | Pass                                                                                                                                                                                    |
| `npm test`                 | Pass: 113 tests in 11 files (shared 16, api 68, web 29)                                                                                                                                 |
| `npm run build`            | Pass. Web core chunk 585 kB (183 kB gzip) plus per-screen chunks of 1.5 to 7 kB gzip. Worker 548 KiB (123 KiB gzip)                                                                     |
| `npm run test:e2e`         | Pass: 51 tests (17 scenarios × desktop, tablet, mobile), including axe-core WCAG 2.1 A/AA scans on every screen with zero serious or critical violations, and no horizontal page scroll |
| Playwright screenshots     | Every screen captured at 1440×900, 820×1180 and 390×844 and reviewed                                                                                                                    |
| Independent design review  | Full review returned "fix" with eight findings; all eight and two follow-ups resolved; final disposition "ship"                                                                         |
| Mechanical design detector | No findings                                                                                                                                                                             |

Problems found through screenshots and review, and fixed:

- Reference codes wrapped at the hyphen; registers and charts forced sideways scrolling on phones (grid items without `min-w-0`; table overlays escaping their scroll region); a responsive `hidden` class lost to a component's own display class; the editor back link wrapped.
- The participant's message appeared only after the reply arrived; sending is now optimistic, with the text restored to the composer if sending fails.
- Analytics read as a KPI-card dashboard; it is now one ruled sheet. Trend labels collided with the target label; week axis showed bare numbers instead of dates.
- Citations on phones jumped 1,500 px to the transcript; the cited turn now appears in place below 1024 px.
- Signed values rendered as "9+" in Hebrew text; they are now isolated left to right.
- Demo and sample disclosures were repeated up to three times per page; each page now carries one tag plus the global banner.
- Motion beyond the 150–200 ms contract, a decorative pulse, a blurred header, an eyebrow label above the character name, decorative magenta bullets, and clipped mobile tabs.

### Mock-only and sample functionality

- Character replies and evaluations come from the deterministic mock (unchanged from Phase 1), labelled as simulated.
- Knowledge bases, workshops and analytics show fictional sample data, labelled "נתוני דוגמה"; uploads are validated in the browser and never sent.
- Simulation drafts and team settings are saved in this browser only, labelled in the editor and settings.
- Publishing and duplication are shown but disabled, with the phase that enables them.

### Blockers

None for Phase 2. Open decisions are in [MANUAL_ACTIONS.md](MANUAL_ACTIONS.md): hosting, logo file, provider data-protection review, workshop capacity, CI allowance.

### Logo applied (2026-11-26, after the Phase 2 commit)

- The logo supplied by the product owner is used on the plum rail (40 px) and on a plum tile in the white creator and participant headers (28 px), and as favicon and home-screen icon. The off-brand blue icon and theme colour left from Phase 1 were replaced.
- The source file is stored unchanged; web copies had near-invisible background-removal haze removed and were resized (details in `apps/web/brand/README.md`). The UI copy is 17 kB.
- A "Logo" section on `/design-system` shows both treatments. DESIGN.md's typographic wordmark rule became the Logo Rule.
- Verified with screenshots at 1440, 820 and 390 px (no horizontal scroll) and the full check and E2E suites; results in the commit message.
- Open: vector master, light-background version, brand guideline and the exact magenta (MANUAL_ACTIONS B2).

### Open design options (not blocking)

From the design review: behaviour anchors on each criterion (what 50, 70 and 90 look like); highlighting the quoted span inside a cited turn; observation-form column headings on the report; a printed-sheet header (reference, pseudonym, date, version); completion state per editor tab. Tracked in ROADMAP Phase 7.

---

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
