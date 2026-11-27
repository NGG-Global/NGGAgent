# NGG Simulation Studio - Roadmap

Each phase ends with tests, lint, typecheck and build passing, updated docs/PROGRESS.md and docs/MANUAL_ACTIONS.md, and a commit. Work stops at the end of each phase for review. Nothing is pushed, deployed or created in external services without the developer's approval.

The product owner redefined Phase 2 on 2026-11-26 as the design system and product experience, Phase 3 as the integration with an existing shared Supabase project, and on 2026-11-27 Phase 4 as the complete no-code agent and simulation builder. The phases that followed moved down accordingly. Phase numbers shown in the application's copy follow this table.

| Phase | Name                                        | Status                                                         |
| ----- | ------------------------------------------- | -------------------------------------------------------------- |
| 1     | Foundation                                  | **Complete**                                                   |
| 2     | Design system and product experience        | **Complete**                                                   |
| 3     | Shared Supabase integration                 | **Complete** (applied to the shared project 2026-11-26/27)     |
| 4     | No-code agent and simulation builder        | **Complete** (migration 6 to be applied to the shared project) |
| 5     | Live AI gateway                             | Next                                                           |
| 6     | Publishing and participant links            | Planned                                                        |
| 7     | Knowledge base                              | Planned                                                        |
| 8     | Authoring depth: versions, review, approval | Planned                                                        |
| 9     | Workshop orchestration                      | Planned                                                        |
| 10    | Learning analytics and usage management     | Planned                                                        |
| 11    | Voice interaction (optional)                | Planned                                                        |

## Phase 1 - Foundation (complete)

Monorepo and toolchain; shared contracts; API Worker with security middleware; AI gateway core (policy, fallback, affinity, cooldowns) with a deterministic mock provider; role-play and evaluation engines; demo routes and fictional Hebrew content; Hebrew-first RTL shell with English; unit, integration and end-to-end tests; documentation.

## Phase 2 - Design system and product experience (complete)

Design tokens from the supplied brand colours, with contrast-verified derived steps; Heebo typography; a component library (navigation, buttons, inputs, dialogs, tabs, status, file upload, empty, loading and error states, conversation, data display); the creator workspace (overview, my simulations, full-screen editor shell, knowledge bases, workshops, analytics, settings, AI providers); a separate participant workspace (introduction and character profile, numbered conversation, end confirmation, feedback report with evidence citations); an in-app design-system page and DESIGN.md. Sample data is used only where a backend does not exist yet, and it is labelled.

## Phase 3 - Shared Supabase integration (complete)

Dedicated schema `ngg_simulation` in the existing shared project (17 entity groups, 23 tables), dedicated `ngg_simulation_api` role with least-privilege grants and no RLS bypass, RLS on every table, private buckets with organisation-scoped Storage policies, application-level limits and retention, Worker sign-in through Supabase Auth with HttpOnly cookies and separate application access, sign-in and no-access screens, 95 database security tests and an end-to-end sign-in test, migration lint, single-transaction bundle, pre-flight check, catalog fingerprint and rollback. Details: [docs/SUPABASE_INTEGRATION.md](docs/SUPABASE_INTEGRATION.md).

Applied to the shared project by its owner on 2026-11-26/27 (docs/PROGRESS.md).

## Phase 4 - No-code agent and simulation builder (complete)

One generic, versioned simulation definition (general, character, scenario, behaviour, knowledge, evaluation, advanced) edited in a full-screen builder with progressive disclosure and Hebrew guidance; semantic behaviour rules and gradual disclosure compiled into the character's instructions; evaluator settings (observable behaviours, weights, scoring anchors, critical mistakes, qualitative-only mode) compiled into a separate evaluator prompt; create, edit, duplicate, archive and restore; autosave with revisions, conflict detection and unsaved-change protection; validation with a readiness list; participant preview and rehearsal of unsaved drafts with the mock provider; versioned JSON import and export; three fictional Hebrew templates; persistence in `ngg_simulation.simulation_drafts` (migration 6) for signed-in creators and in the browser in demo mode.

**Not applied yet:** migration 6 must be applied to the shared project before this phase is deployed to the preview (docs/MANUAL_ACTIONS.md, A6).

## Phase 5 - Live AI gateway

- Adapters: Groq, Gemini, Workers AI, OpenRouter (`:free` only), Ollama.
- Durable Object for shared quota state, cooldowns, affinity and per-provider scheduling.
- Hebrew quality benchmark: a fixed set of fictional conversations scored by NGG reviewers for each candidate model, covering staying in role, Hebrew fluency, gender agreement, injection resistance, evaluation consistency and citation accuracy.
- Live role-play and evaluation with clear degradation to the labelled scripted tier; the builder's rehearsal switches from the mock to live models.
- Model preferences from the builder (balanced, quality, speed) applied to routing.
- Usage counters per provider and model.

**Exit criteria:** a provider outage or exhausted quota falls back without user-visible failure, and no request ever reaches a provider not approved for its data class.

## Phase 6 - Publishing and participant links

Publishing a draft as an immutable version (projecting the builder definition into the audience-separated version tables); access management screen for administrators (replacing SQL-editor provisioning); participant link creation and redemption through the Phase 3 functions; persisted participant sessions, including qualitative-only reports; results for creators; CI on GitHub Actions once the allowance is confirmed.

## Phase 7 - Knowledge base

Document upload to the `ngg-simulation-knowledge` bucket (registration, quotas and policies exist since Phase 3); image uploads for covers and avatars to `ngg-simulation-assets`; chunking and retrieval within free-tier limits; grounding for the character and the evaluator through the links the builder already records.

## Phase 8 - Authoring depth

More templates per category, version history and comparison, review and approval before publishing, and creator collaboration on drafts (live co-editing; Phase 4 detects concurrent saves). Design options carried over from the Phase 2 review: highlighting the quoted span inside a cited turn, observation-form headings and a printed-sheet header on the report, and completion state per editor tab.

## Phase 9 - Workshop orchestration

Workshops and cohorts; enrolment and invitations; scheduling within provider quotas with fair queuing; live facilitator dashboard; staggered start support.

## Phase 10 - Learning analytics and usage management

Scores by criterion and over time; cohort comparison; exports; usage and quota dashboards for administrators. Replaces the Phase 2 sample analytics.

## Phase 11 - Voice interaction (optional)

Browser speech input and output. Hebrew support in browser speech APIs varies by browser and operating system, so this will be validated on NGG's target devices before it is committed.
