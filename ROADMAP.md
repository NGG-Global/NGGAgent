# NGG Simulation Studio - Roadmap

Each phase ends with tests, lint, typecheck and build passing, updated docs/PROGRESS.md and docs/MANUAL_ACTIONS.md, and a commit. Work stops at the end of each phase for review. Nothing is pushed, deployed or created in external services without the developer's approval.

The product owner redefined Phase 2 on 2026-11-26 as the design system and product experience, and Phase 3 as the integration with an existing shared Supabase project. The phases that followed moved down accordingly. Phase numbers shown in the application's copy follow this table.

| Phase | Name                                                    | Status                                               |
| ----- | ------------------------------------------------------- | ---------------------------------------------------- |
| 1     | Foundation                                              | **Complete**                                         |
| 2     | Design system and product experience                    | **Complete**                                         |
| 3     | Shared Supabase integration                             | **Complete** (not yet applied to the shared project) |
| 4     | Live AI gateway                                         | Next                                                 |
| 5     | Server-side authoring, publishing and participant links | Planned                                              |
| 6     | Knowledge base                                          | Planned                                              |
| 7     | Authoring depth: templates, versions, review            | Planned                                              |
| 8     | Workshop orchestration                                  | Planned                                              |
| 9     | Learning analytics and usage management                 | Planned                                              |
| 10    | Voice interaction (optional)                            | Planned                                              |

## Phase 1 - Foundation (complete)

Monorepo and toolchain; shared contracts; API Worker with security middleware; AI gateway core (policy, fallback, affinity, cooldowns) with a deterministic mock provider; role-play and evaluation engines; demo routes and fictional Hebrew content; Hebrew-first RTL shell with English; unit, integration and end-to-end tests; documentation.

## Phase 2 - Design system and product experience (complete)

Design tokens from the supplied brand colours, with contrast-verified derived steps; Heebo typography; a component library (navigation, buttons, inputs, dialogs, tabs, status, file upload, empty, loading and error states, conversation, data display); the creator workspace (overview, my simulations, full-screen editor shell, knowledge bases, workshops, analytics, settings, AI providers); a separate participant workspace (introduction and character profile, numbered conversation, end confirmation, feedback report with evidence citations); an in-app design-system page and DESIGN.md. Sample data is used only where a backend does not exist yet, and it is labelled.

## Phase 3 - Shared Supabase integration (complete)

Dedicated schema `ngg_simulation` in the existing shared project (17 entity groups, 23 tables), dedicated `ngg_simulation_api` role with least-privilege grants and no RLS bypass, RLS on every table, private buckets with organisation-scoped Storage policies, application-level limits and retention, Worker sign-in through Supabase Auth with HttpOnly cookies and separate application access, sign-in and no-access screens, 95 database security tests and an end-to-end sign-in test, migration lint, single-transaction bundle, pre-flight check, catalog fingerprint and rollback. Details: [docs/SUPABASE_INTEGRATION.md](docs/SUPABASE_INTEGRATION.md).

**Not applied yet:** applying the migrations to the shared project is a manual, approved procedure (docs/MANUAL_ACTIONS.md).

## Phase 4 - Live AI gateway

- Adapters: Groq, Gemini, Workers AI, OpenRouter (`:free` only), Ollama.
- Durable Object for shared quota state, cooldowns, affinity and per-provider scheduling.
- Hebrew quality benchmark: a fixed set of fictional conversations scored by NGG reviewers for each candidate model, covering staying in role, Hebrew fluency, gender agreement, injection resistance, evaluation consistency and citation accuracy.
- Live role-play and evaluation with clear degradation to the labelled scripted tier; testing unsaved drafts in the editor's test console.
- Usage counters per provider and model.

**Exit criteria:** a provider outage or exhausted quota falls back without user-visible failure, and no request ever reaches a provider not approved for its data class.

## Phase 5 - Server-side authoring, publishing and participant links

Creator screens on the database instead of demo fixtures and browser storage (drafts, versions, duplication, publish); access management screen for administrators (replacing SQL-editor provisioning); participant link creation and redemption through the Phase 3 functions; persisted participant sessions; results for creators; CI on GitHub Actions once the allowance is confirmed.

## Phase 6 - Knowledge base

Document upload to the `ngg-simulation-knowledge` bucket (registration, quotas and policies exist since Phase 3); linking to simulations; chunking and retrieval within free-tier limits; grounding for the character and the evaluator.

## Phase 7 - Authoring depth

Templates per category, version history and comparison, review and approval before publishing, and creator collaboration on drafts. Design options carried over from the Phase 2 review: behaviour anchors per criterion (what each score level looks like), highlighting the quoted span inside a cited turn, observation-form headings and a printed-sheet header on the report, and completion state per editor tab.

## Phase 8 - Workshop orchestration

Workshops and cohorts; enrolment and invitations; scheduling within provider quotas with fair queuing; live facilitator dashboard; staggered start support.

## Phase 9 - Learning analytics and usage management

Scores by criterion and over time; cohort comparison; exports; usage and quota dashboards for administrators. Replaces the Phase 2 sample analytics.

## Phase 10 - Voice interaction (optional)

Browser speech input and output. Hebrew support in browser speech APIs varies by browser and operating system, so this will be validated on NGG's target devices before it is committed.
