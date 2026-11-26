# NGG Simulation Studio - Product Specification

Version 0.1 · 2026-11-26 · Status: baseline for Phase 1

## 1. Purpose

NGG Simulation Studio lets instructional designers create, configure, test, publish and distribute AI-powered conversational learning simulations without writing code. Learners practise a difficult conversation with a simulated character and receive structured, evidence-based feedback from an independent evaluator.

The first use case is **managerial feedback conversations**. The platform must also support leadership training, customer service, sales, conflict management, interviews, onboarding and other interpersonal scenarios through configuration, not new code.

## 2. Users and roles

| Role                   | Description                                           | Typical actions                                               |
| ---------------------- | ----------------------------------------------------- | ------------------------------------------------------------- |
| Platform administrator | NGG staff who operate the platform                    | Manage organisations, providers, quotas and platform settings |
| Organisation admin     | Client-side or NGG owner of one organisation (tenant) | Manage users, roles and organisation settings                 |
| Instructional designer | Non-technical author of simulations                   | Build characters, scenarios and rubrics; test; publish        |
| Facilitator            | Runs workshops                                        | Create workshops, enrol learners, monitor progress live       |
| Learner                | Practises conversations                               | Complete simulations, read feedback                           |
| Analyst (read-only)    | Reviews outcomes                                      | View analytics and export reports                             |

Learners may also join through a secure public link without an account (Phase 6), subject to the organisation's policy.

## 3. Modules

| #   | Module                              | Scope                                                                                                       | Phase              |
| --- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------ |
| 1   | Creator workspace                   | List, organise, version and duplicate simulations; templates                                                | 1 (demo list), 4   |
| 2   | Organisation and access management  | Organisations, memberships, roles, invitations, strict tenant isolation in the database                     | 2                  |
| 3   | No-code agent builder               | Visual editors for persona, scenario, objectives and rubric; validation; test console                       | 4                  |
| 4   | Knowledge base management           | Upload and manage background documents; link to simulations; retrieval during conversations                 | 5                  |
| 5   | Multi-provider AI gateway           | Provider adapters, routing, fallback, session affinity, quota management, scheduling, zero-cost enforcement | 1 (core + mock), 3 |
| 6   | Dynamic role-play engine            | Character prompting, stance tracking, context window management, guardrails                                 | 1 (demo), 3        |
| 7   | Independent evaluation engine       | Rubric-based assessment with evidence, server-side scoring, strict output validation                        | 1 (demo), 3        |
| 8   | Simulation publishing               | Publish immutable versions; secure, expiring, revocable learner links                                       | 6                  |
| 9   | Workshop orchestration              | Cohorts, scheduling under provider quotas, live facilitator view                                            | 7                  |
| 10  | Learning analytics                  | Scores by criterion over time, group comparisons, exports                                                   | 8                  |
| 11  | Voice interaction (optional)        | Browser speech input and output as an alternative to typing                                                 | 9                  |
| 12  | Administration and usage management | System status, provider status, usage and quota monitoring                                                  | 1 (status), 8      |

## 4. Core concepts

- **Simulation**: a versioned package of persona, scenario, rubric, locale, category and data classification.
- **Persona**: the character. Name and role are visible to learners. Background, personality, hidden motivation and speaking style are hidden.
- **Scenario**: learner role, briefing, objectives (1-8) and a turn limit.
- **Rubric**: 1-10 weighted criteria and a target (passing) score. Criterion descriptions are instructions for the evaluator only.
- **Session**: one learner attempt: ordered turns, then an evaluation.
- **Stance**: the character's observable attitude (defensive, guarded, neutral, open, engaged), which changes with the learner's conduct.
- **Evaluation**: per-criterion score (0-100), evidence quoted from the learner, a suggestion, a summary, strengths and improvements. The overall score is a weighted mean computed by the server.
- **Data classification**: `fictional`, `internal` or `personal`. Determines which AI providers may receive the content.

## 5. Functional requirements (platform-wide)

1. A non-technical designer can create a complete simulation without code (Phase 4).
2. A learner can complete a simulation in Hebrew on desktop, tablet or mobile.
3. The character stays in role, adapts its stance to the learner's conduct, and resists attempts to change its instructions.
4. The evaluation is produced independently of the character and cites evidence from the conversation.
5. The platform keeps working when one AI provider is rate-limited or unavailable, by falling back to another approved provider.
6. Every AI-generated payload records which provider and model produced it and whether it was simulated.
7. Administrators can see system status and provider status without seeing any secret.

## 6. Non-functional requirements

| Area            | Requirement                                                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Language        | Hebrew-first; native RTL; all UI text in message catalogues; English available; further locales added without code changes         |
| Accessibility   | Target WCAG 2.1 AA. No serious or critical axe-core violations on any shipped page                                                 |
| Responsive      | Usable from 360 px wide phones to large desktops, without horizontal page scrolling                                                |
| Security        | Backend-only AI credentials; validated input; strict CORS; security headers; prompt-injection defences; tenant isolation in the DB |
| Privacy         | Data minimisation; fictional data during the pilot; no learner text in logs; per-provider data-class approval                      |
| Cost            | Zero additional spend. Free tiers only; quotas respected; paid providers cannot be registered                                      |
| Availability    | Best effort. Free tiers carry no availability guarantee, so the platform must degrade clearly rather than fail silently            |
| Maintainability | Typed contracts shared between web and API; tests for every engine and route; small, explicit modules                              |

## 7. Business constraints

- No additional budget. No paid services or billing may be activated.
- Claude Code is a development tool only; it is not the application's runtime AI provider.
- Free-tier infrastructure carries no production availability guarantee.
- Provider quotas must never be circumvented.
- Sensitive employee data must not be sent to providers that NGG has not approved.

## 8. Demo mode

Demo mode lets anyone run the platform without credentials, accounts or network access to AI providers.

- Runs on fictional fixtures and a deterministic mock provider: the same input always gives the same output.
- Uses separate API routes (`/api/demo/*`) and can be disabled per environment; it is off by default in production.
- Is labelled in every layer: the `X-NGG-Demo-Mode` response header, `generation.simulated: true` in payloads, a persistent banner, and notices on the conversation and the evaluation.
- Exercises the real architecture path: web → API → engines → AI gateway → provider adapter.

## 9. Phase 1 acceptance criteria

- The project installs with `npm ci` and launches locally with `npm run dev`.
- The navigation shell works in Hebrew (RTL) and English (LTR) on desktop, tablet and mobile.
- The demo simulation runs end to end through the real Worker and returns a labelled, simulated evaluation.
- Typecheck, lint, format check, unit and integration tests, production build and end-to-end tests pass.

## 10. Out of scope for Phase 1

Authentication, persistence, real AI providers, authoring, knowledge base, publishing, workshops, analytics, voice, deployment and CI.
