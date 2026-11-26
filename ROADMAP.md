# NGG Simulation Studio - Roadmap

Each phase ends with tests, lint, typecheck and build passing, updated docs/PROGRESS.md and docs/MANUAL_ACTIONS.md, and a commit. Work stops at the end of each phase for review. Nothing is pushed, deployed or created in external services without the developer's approval.

| Phase | Name                                    | Status       |
| ----- | --------------------------------------- | ------------ |
| 1     | Foundation                              | **Complete** |
| 2     | Identity, tenancy and data              | Next         |
| 3     | Live AI gateway                         | Planned      |
| 4     | Creator workspace and no-code builder   | Planned      |
| 5     | Knowledge base                          | Planned      |
| 6     | Publishing and learner experience       | Planned      |
| 7     | Workshop orchestration                  | Planned      |
| 8     | Learning analytics and usage management | Planned      |
| 9     | Voice interaction (optional)            | Planned      |

## Phase 1 - Foundation (complete)

Monorepo and toolchain; shared contracts; API Worker with security middleware; AI gateway core (policy, fallback, affinity, cooldowns) with a deterministic mock provider; role-play and evaluation engines; demo routes and fictional Hebrew content; Hebrew-first RTL shell with English; demo player; system status; unit, integration and end-to-end tests; documentation.

## Phase 2 - Identity, tenancy and data

- Supabase project (free plan) and local Supabase stack for development.
- Schema: organisations, memberships, roles, simulations (versioned), sessions, turns, evaluations, usage events.
- Row Level Security on every table, with automated policy tests.
- Supabase Auth sign-in; role-based navigation; organisation and access management screens.
- API: JWT verification; user-scoped database access so RLS applies; server-side session storage (replaces stateless demo sessions for live use).
- CI on GitHub Actions, after the Actions allowance is confirmed.

**Exit criteria:** a user from organisation A can never read or write organisation B's data, proven by automated tests.

## Phase 3 - Live AI gateway

- Adapters: Groq, Gemini, Workers AI, OpenRouter (`:free` only), Ollama.
- Durable Object for shared quota state, cooldowns, affinity and per-provider scheduling.
- Hebrew quality benchmark: a fixed set of fictional conversations scored by NGG reviewers for each candidate model, covering staying in role, Hebrew fluency, gender agreement, injection resistance and evaluation consistency.
- Live role-play and evaluation with clear degradation to the labelled scripted tier.
- Usage counters per provider and model.

**Exit criteria:** a provider outage or exhausted quota falls back without user-visible failure, and no request ever reaches a provider not approved for its data class.

## Phase 4 - Creator workspace and no-code agent builder

Simulation library; persona, scenario, objectives and rubric editors with validation; versioning and duplication; templates per category; a test console that runs the draft against the mock and live tiers.

## Phase 5 - Knowledge base

Document upload to Supabase Storage; linking to simulations; chunking and retrieval within free-tier limits; grounding for the character and the evaluator.

## Phase 6 - Publishing and learner experience

Immutable published versions; secure, expiring, revocable learner links; persisted learner sessions; learner results page.

## Phase 7 - Workshop orchestration

Workshops and cohorts; enrolment; scheduling within provider quotas with fair queuing; live facilitator dashboard; staggered start support.

## Phase 8 - Learning analytics and usage management

Scores by criterion and over time; cohort comparison; exports; usage and quota dashboards for administrators.

## Phase 9 - Voice interaction (optional)

Browser speech input and output. Hebrew support in browser speech APIs varies by browser and operating system, so this will be validated on NGG's target devices before it is committed.
