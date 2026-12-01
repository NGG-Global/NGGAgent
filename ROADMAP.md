# NGG Simulation Studio - Roadmap

Each phase ends with tests, lint, typecheck and build passing, updated docs/PROGRESS.md and docs/MANUAL_ACTIONS.md, and a commit. Work stops at the end of each phase for review. Nothing is pushed, deployed or created in external services without the developer's approval.

The product owner redefined Phase 2 on 2026-11-26 as the design system and product experience, Phase 3 as the integration with an existing shared Supabase project, on 2026-11-27 Phase 4 as the complete no-code agent and simulation builder, Phase 5 as the zero-budget multi-provider AI gateway and Phase 6 as knowledge base management, on 2026-11-28 Phase 7 as the dynamic role-play engine, Phase 8 as independent, evidence-based pedagogical evaluation, Phase 9 as Workshop Mode with capacity planning, Phase 10 as publishing, secure participant access and organisational branding, and Phase 11 as the pilot readiness audit and deployment preparation. The phases that followed moved down accordingly. Phase numbers shown in the application's copy follow this table.

| Phase | Name                                                | Status                                                     |
| ----- | --------------------------------------------------- | ---------------------------------------------------------- |
| 1     | Foundation                                          | **Complete**                                               |
| 2     | Design system and product experience                | **Complete**                                               |
| 3     | Shared Supabase integration                         | **Complete** (applied to the shared project 2026-11-26/27) |
| 4     | No-code agent and simulation builder                | **Complete**                                               |
| 5     | Live AI gateway                                     | **Complete** (live on the preview since 2026-11-27)        |
| 6     | Knowledge base management                           | **Complete** (migration 7 applied 2026-11-28)              |
| 7     | Role-play engine, publishing and participant links  | **Complete** (migration 8 applied 2026-11-28)              |
| 8     | Independent evidence-based evaluation               | **Complete** (migration 9 applied 2026-11-28)              |
| 9     | Workshop Mode, capacity planning, admission control | **Complete** (migration 10 applied 2026-11-28)             |
| 10    | Publishing, secure participant access and branding  | **Complete** (migration 11 applied 2026-11-28)             |
| 11    | Pilot readiness audit and deployment preparation    | **Complete** (production prepared, not deployed)           |
| 12    | Authoring depth and administration                  | Planned                                                    |
| 13    | Learning analytics and usage management             | Planned                                                    |
| 14    | Voice interaction (optional)                        | Planned                                                    |

## Phase 1 - Foundation (complete)

Monorepo and toolchain; shared contracts; API Worker with security middleware; AI gateway core (policy, fallback, affinity, cooldowns) with a deterministic mock provider; role-play and evaluation engines; demo routes and fictional Hebrew content; Hebrew-first RTL shell with English; unit, integration and end-to-end tests; documentation.

## Phase 2 - Design system and product experience (complete)

Design tokens from the supplied brand colours, with contrast-verified derived steps; Heebo typography; a component library (navigation, buttons, inputs, dialogs, tabs, status, file upload, empty, loading and error states, conversation, data display); the creator workspace (overview, my simulations, full-screen editor shell, knowledge bases, workshops, analytics, settings, AI providers); a separate participant workspace (introduction and character profile, numbered conversation, end confirmation, feedback report with evidence citations); an in-app design-system page and DESIGN.md. Sample data is used only where a backend does not exist yet, and it is labelled.

## Phase 3 - Shared Supabase integration (complete)

Dedicated schema `ngg_simulation` in the existing shared project (17 entity groups, 23 tables), dedicated `ngg_simulation_api` role with least-privilege grants and no RLS bypass, RLS on every table, private buckets with organisation-scoped Storage policies, application-level limits and retention, Worker sign-in through Supabase Auth with HttpOnly cookies and separate application access, sign-in and no-access screens, 95 database security tests and an end-to-end sign-in test, migration lint, single-transaction bundle, pre-flight check, catalog fingerprint and rollback. Details: [docs/SUPABASE_INTEGRATION.md](docs/SUPABASE_INTEGRATION.md).

Applied to the shared project by its owner on 2026-11-26/27 (docs/PROGRESS.md).

## Phase 4 - No-code agent and simulation builder (complete)

One generic, versioned simulation definition (general, character, scenario, behaviour, knowledge, evaluation, advanced) edited in a full-screen builder with progressive disclosure and Hebrew guidance; semantic behaviour rules and gradual disclosure compiled into the character's instructions; evaluator settings (observable behaviours, weights, scoring anchors, critical mistakes, qualitative-only mode) compiled into a separate evaluator prompt; create, edit, duplicate, archive and restore; autosave with revisions, conflict detection and unsaved-change protection; validation with a readiness list; participant preview and rehearsal of unsaved drafts with the mock provider; versioned JSON import and export; three fictional Hebrew templates; persistence in `ngg_simulation.simulation_drafts` (migration 6) for signed-in creators and in the browser in demo mode.

Migration 6 was applied to the shared project on 2026-11-27 (docs/MANUAL_ACTIONS.md, A6).

## Phase 5 - Live AI gateway (complete)

Redefined by the product owner on 2026-11-27 as a secure, zero-budget, multi-provider gateway (SPEC.md section 15). Delivered: adapters for Groq, Gemini, Workers AI, OpenRouter (`:free` only), Ollama and the mock with standardised errors, capabilities, timeouts and cancellation; an administrator-approved model allowlist; one Durable Object for atomic quotas (RPM, RPD, TPM, TPD, concurrency per model, provider and account), budgets, priorities, a fair bounded queue, idempotency, persisted evaluation jobs, circuit breakers, cooldowns and affinity; routing by capacity, Hebrew rating, latency, health, JSON support, context size and privacy class; failover only within a privacy class and tier; a kill switch and daily ceilings; the administrator page with connection tests; a gated Hebrew benchmark. Live AI serves creator rehearsals and connection tests; participant sessions use it from Phase 6.

**Before live use:** keys, the data-protection decision and the Gemini limits from AI Studio (docs/MANUAL_ACTIONS.md, A7-A9), then the Hebrew benchmark with approval.

## Phase 6 - Knowledge base management (complete)

Redefined by the product owner on 2026-11-27 (SPEC.md section 16). Reusable, organisation-scoped knowledge bases: create, rename, archive; PDF, Word, text and Markdown files read in the browser (PowerPoint left out by the product owner) (pdf.js, fflate) and validated, normalised and chunked by the API; manual text; extraction status, errors and warnings; scanned PDFs identified as needing OCR (no paid OCR); text preview and correction as new versions; file metadata and version history; originals in the private bucket, uploaded as the creator; quotas, retention and permanent deletion. Retrieval: PostgreSQL full-text search with Hebrew normalisation (niqqud, final letters, prefixes, plural endings), meaningful chunks, strict context budgets per audience, source and version metadata, behind a retriever interface ready for vector search. Character and evaluator knowledge stay separate, and documents reach the models only as labelled reference data. Builder rehearsals use it.

Migration 7 was applied to the shared project on 2026-11-28 (docs/MANUAL_ACTIONS.md, A10).

**Moved:** image uploads for covers and avatars (previously listed with the knowledge base) are not part of the Phase 6 definition; they move to Phase 8.

## Phase 7 - Dynamic conversational role-play engine (complete)

Redefined by the product owner on 2026-11-28 (SPEC.md section 17); publishing and participant links included the same day. Server-side prompt compiler with non-overridable platform rules; dialogue and state in one model call with server validation; five configurable state variables and automatic completion (definition schema version 2, with an upgrade for version 1 drafts and exports); bounded history with session notes; streaming with held-back state line, canary and copied rules; publishing a draft as an immutable version with audience-separated projections; participant links (create, copy once, revoke); persisted, resumable participant sessions with idempotent turns, restart and a feedback report; knowledge retrieval for participant sessions scoped to the version and the audience; creators see the state in rehearsals. Deterministic behaviour tests and a real-model behaviour benchmark run only with approval.

Migrations 7 and 8 were applied to the shared project on 2026-11-28 (docs/MANUAL_ACTIONS.md, A10 and A11).

Moved to later phases: per-workshop budgets (delivered in Phase 9) and the access management screen for administrators (Phase 12), CI on GitHub Actions (once the allowance is confirmed). Results for creators were delivered in Phase 8 (register and review); analytics across sessions remain in Phase 13.

## Phase 8 - Independent evidence-based evaluation (complete)

Defined by the product owner on 2026-11-28 (SPEC.md section 18). An evaluator independent of the character, run after the conversation at a lower priority than live dialogue, as a queued and resumable job shared by the participant and creator paths. Rubrics gain a numeric scale (1-4, 1-5, 0-10, 0-100), anchor bands per scale, strong and weak examples, and stricter validation (definition schema version 3, with an upgrade for version 2 drafts and exports). Structured output with verified quotations only; criteria without verified evidence are "not assessable"; weighted results computed in code; no overall result below half of the rubric weight. Bounded retries, provider-failure recovery, duplicate prevention, prompt-injection defences, evaluator versioning, and a pending state instead of an invented report. A Hebrew feedback report with criteria on the rubric's scale, quoted evidence linked to the transcript, alternative formulations, next steps, limitations and the learning-and-development disclaimer. Creators see participant results, can prepare feedback for a finished session, and can review and override an evaluation with a required reason and an append-only audit history (migration 9). Fictional reference conversations with hand-written expectations; deterministic tests for strong, weak, incomplete and insufficient-evidence conversations, fabricated quotations, malicious transcripts, invalid JSON and quota exhaustion; a real-model evaluator benchmark that runs only with approval.

## Phase 9 - Workshop Mode, capacity planning and concurrent simulation management (complete)

Defined by the product owner on 2026-11-28 (SPEC.md section 19). Workshop configuration (published version, participants, simultaneous limit, duration, turn limit, admission policy and rate, feedback timing, admission window, request budget); a conservative capacity estimator with configured, observed, measured and estimated figures kept apart; a fair waiting room in the database with HttpOnly tickets; a turn-limit snapshot per session; a cumulative request budget per workshop in the coordinator; feedback timing (immediate, after most conversations end, facilitator) with durable pending work and facilitator processing; a facilitator dashboard with admission, feedback and budget controls and service-wide AI health; reproducible load tests for 10 to 100 participants with simulated providers; docs/CAPACITY_PLANNING.md and docs/WORKSHOP_RUNBOOK.md (migration 10).

Not in this phase: invitations and enrolment, cohorts, and the access management screen for administrators (now Phase 12).

## Phase 10 - Publishing, secure participant access and organisational branding (complete)

Defined by the product owner on 2026-11-28 (SPEC.md section 20). Link options (access code shown once with a salted hash stored and a lockout after repeated failures, sign-in for members of the organisation, conversations in progress per link, restarts per link); one database entry point for participants (`enter_link`) for plain and workshop links; unpublishing (versions retired, links stop admitting, started sessions continue); organisation branding (display name, logo stored in the database, accessible accent colour, welcome and completion messages) with NGG as the default; a privacy section on the participant introduction (who sees what, retention, deletion); pseudonymous nicknames; deletion of the conversation and feedback by the participant; a shorter retention per organisation (migration 11).

Not in this phase: a challenge against automated abuse from an external service (for example Cloudflare Turnstile; it needs approval), participant accounts outside the organisation, and the access management screen for administrators (Phase 12).

## Phase 11 - Pilot readiness audit and deployment preparation (complete)

Defined by the product owner on 2026-11-28 (SPEC.md section 21). An independent audit of the implementation rather than of earlier reports: an end-to-end journey test from organisation set-up to a revoked link; a security review with fixes (live rehearsals now require a database-confirmed creator role; participants' text never reaches a provider whose free tier reviews content; forged credentials can no longer drive calls to Supabase Auth; error messages are no longer logged); a zero-budget audit against the providers' current official pages; a production environment prepared but not deployed (one Worker with Static Assets, tag-triggered and approval-gated deployment, no Gemini); docs/DEPLOYMENT.md, docs/SECURITY_REVIEW.md and docs/RELEASE_REPORT.md; an approval-gated live Hebrew check.

## Phase 12 - Authoring depth and administration

Invitations and enrolment for workshops, cohorts, and the access management screen for administrators (moved from the former workshop phase).

Image uploads for covers and avatars to `ngg-simulation-assets` (registration, quotas and policies exist since Phase 3).

More templates per category, version history and comparison, review and approval before publishing, and creator collaboration on drafts (live co-editing; Phase 4 detects concurrent saves). Design options carried over from the Phase 2 review: highlighting the quoted span inside a cited turn, observation-form headings and a printed-sheet header on the report, and completion state per editor tab.

## Phase 13 - Learning analytics and usage management

Scores by criterion and over time; cohort comparison; exports; usage and quota dashboards for administrators; inter-rater agreement between the evaluator and human reviewers. Replaces the Phase 2 sample analytics.

## Phase 14 - Voice interaction (optional)

Browser speech input and output. Hebrew support in browser speech APIs varies by browser and operating system, so this will be validated on NGG's target devices before it is committed.
