# NGG Simulation Studio - Product Specification

Version 0.4 · 2026-11-27 · Status: updated at the end of Phase 4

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

Learners may also join through a secure public link without an account (Phase 5), subject to the organisation's policy.

During the pilot the creator workspace is used by NGG's own learning team, who build simulations for client organisations. Clients receive participant links and results. The participant workspace carries NGG branding only. (Confirmed by the product owner, 2026-11-26.)

## 3. Modules

| #   | Module                              | Scope                                                                                                                | Phase              |
| --- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------ |
| 1   | Creator workspace                   | Overview, simulation register with filters and search, reference codes, statuses                                     | 2 (UI), 3, 7       |
| 2   | Organisation and access management  | Organisations, memberships, roles, invitations, strict tenant isolation in the database                              | 3                  |
| 3   | No-code agent builder               | Full-screen builder: general, character, scenario, behaviour, knowledge, evaluation, advanced, preview and rehearsal | 2 (shell), 4       |
| 4   | Knowledge base management           | Upload and manage background documents; link to simulations; retrieval during conversations                          | 2 (UI), 6          |
| 5   | Multi-provider AI gateway           | Provider adapters, routing, fallback, session affinity, quota management, scheduling, zero-cost enforcement          | 1 (core + mock), 4 |
| 6   | Dynamic role-play engine            | Character prompting, stance tracking, context window management, guardrails                                          | 1 (demo), 4        |
| 7   | Independent evaluation engine       | Rubric-based assessment with cited evidence, server-side scoring, strict output validation                           | 1 (demo), 2, 4     |
| 8   | Simulation publishing               | Publish immutable versions; secure, expiring, revocable participant links                                            | 5                  |
| 9   | Workshop orchestration              | Cohorts, scheduling under provider quotas, live facilitator view                                                     | 2 (UI), 8          |
| 10  | Learning analytics                  | Scores by criterion over time, group comparisons, exports                                                            | 2 (UI), 9          |
| 11  | Voice interaction (optional)        | Browser speech input and output as an alternative to typing                                                          | 10                 |
| 12  | Administration and usage management | System status, AI provider status and routing, settings, usage and quota monitoring                                  | 2, 9               |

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

1. A non-technical designer can create a complete simulation without code (editor in Phase 2; server storage in Phase 3; publishing in Phase 5).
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

## 11. Experience principles (Phase 2)

- **Premium, restrained enterprise product.** No generic AI-dashboard look: no KPI-tile grids, card grids, decorative gradients or oversized headings.
- **Native Hebrew.** Designed right-to-left from the start (logical layout, direction-aware icons, gender-neutral copy), not a mirrored English screen.
- **Two distinct workspaces.** Creators get density and control; participants get a focused, quiet flow and never see creator controls or hidden instructions.
- **Evidence first.** Turns are numbered and feedback cites them; the citation is the signature interaction.
- **Honest labelling.** Demo output, sample data and features arriving in later phases are labelled where they appear.
- **Accessible by default.** WCAG 2.1 AA contrast, full keyboard operation, visible focus, no horizontal scrolling at 390 px.

## 12. Phase 2 acceptance criteria

- Design tokens and components are documented visually (`/design-system`, `apps/web/DESIGN.md`).
- Every listed creator and participant screen exists and works in demo mode, at desktop, tablet and mobile sizes.
- Sample data is used only where no backend exists, and it is labelled.
- Playwright screenshots at three sizes were reviewed and the problems found were corrected.
- Typecheck, lint, format, unit and integration tests, build and end-to-end tests (including axe-core scans) pass.

## 13. Phase 3 scope and acceptance criteria (shared Supabase integration)

Scope, as redefined by the product owner on 2026-11-26: integrate with an existing Supabase project that serves other applications, without affecting them.

- Dedicated schema `ngg_simulation` with application profiles, organisations, memberships, simulations and versions, character configurations, behavioural rules, knowledge bases and documents, evaluation rubrics, participant access links, workshops, sessions, messages, evaluation results, AI provider metadata, quota counters, usage events and audit events.
- Reuse of `auth.users`; application access separate from authentication; administrator-provisioned creators; no automatic access for existing users.
- Strict RLS and least-privilege grants; backend-only access (schema not exposed); no project-wide privileged key.
- Private buckets `ngg-simulation-knowledge` and `ngg-simulation-assets` with organisation-level policies; existing buckets and policies untouched.
- Anonymous participants through hashed, scoped link and session tokens.
- Configurable limits for database growth, documents, transcript retention, storage, request frequency and concurrent sessions.
- Additive, reviewed migrations with a migration plan, rollback plan and manual instructions; nothing applied automatically.

Acceptance: automated tests cover cross-application access, cross-organisation access, unauthorised signed-in users, anonymous participants, private documents, hidden prompts and storage isolation; a catalog fingerprint proves other applications' objects unchanged after migration and rollback; demo mode is preserved; `npm run check` and the end-to-end tests pass.

## 14. Phase 4 scope and acceptance criteria (no-code agent and simulation builder)

Scope, as defined by the product owner on 2026-11-27: let instructional designers build sophisticated conversational role-play agents without writing code or understanding LLM architecture, with guided configuration for beginners and custom instructions for experienced designers.

- **Configuration sections.** General (name, description, category, audience, participant role, learning objectives, duration, cover image); Character (name, avatar, role and title, background, experience, personality, motivations, concerns, communication style, initial emotional state, language, opening message); Scenario (context, central conflict, what the participant knows, private information, expected challenges, boundaries, possible outcomes); Behaviour (difficulty, resistance, openness, emotional triggers, required and prohibited behaviours, semantic conditional rules, gradual disclosure, termination conditions); Knowledge (character and independent evaluator knowledge bases); Evaluation (criteria, observable behaviours, weights, scoring anchors, critical mistakes, qualitative-only option); Advanced (custom character and evaluator instructions, model preferences, maximum turns, response length, conversation modality).
- **Features.** Create (template, blank page, file import), edit, duplicate, archive and restore; autosave with save status; unsaved-change protection; validation with a readiness list; participant preview and rehearsal of unsaved drafts; versioned JSON import and export; database persistence.
- **Templates.** Three editable, fictional Hebrew templates on the generic schema: feedback to a defensive employee, managing promotion expectations, resolving a workplace conflict.
- **Rules are semantic.** Behaviour rules and disclosure conditions are plain-language instructions compiled into the character's prompt and interpreted by the model; they are not keyword matching.
- **Mock first.** Until live providers are configured, rehearsals run through the real engines with the deterministic mock provider and are labelled simulated.

Decisions: covers and avatars come from a built-in gallery in this phase; uploads arrive with the knowledge-base phase (product owner, 2026-11-27).

Acceptance: automated tests cover creation, editing, duplication, persistence (database and browser), validation, organisation permissions (creator, viewer, other organisation, no access, signed out, cross-site writes) and import and export; the templates pass the completeness check; the character and evaluator prompts keep their audiences separate; `npm run check` and the end-to-end tests pass on desktop, tablet and mobile.

## 15. Phase 5 scope and acceptance criteria (zero-budget multi-provider AI gateway)

Scope, as defined by the product owner on 2026-11-27: a secure gateway that keeps the platform usable for workshops of 20-50 simultaneous participants as far as free tiers allow, without depending on one provider and without any budget.

- **Providers.** Gemini, Groq, Cloudflare Workers AI, OpenRouter free models, the deterministic mock, and optionally Ollama, behind one interface: multi-turn conversations, system instructions, streaming where supported, structured JSON, timeouts, cancellation, usage reporting, standardised errors and capability metadata.
- **Verified configuration.** Model IDs, licences, free-tier terms, privacy terms and limits are checked against official documentation and recorded with the date; models are used only from an administrator-approved allowlist; published limits are not assumed to match the account.
- **Secrets.** Keys only in Worker secrets (`.dev.vars` locally); never in frontend variables, commits, browser storage, logs or API responses.
- **Distributed quota management.** Atomic reservations against requests per minute and per day, input and output tokens, model, provider and account quotas, and concurrency; cooldowns; estimated versus observed consumption reconciled; one shared authority rather than per-instance memory.
- **Routing.** By capacity, Hebrew capability, latency, health, structured-output support, context size and data classification; session affinity; failover from the canonical conversation state; no silent switch between incompatible privacy policies or quality levels.
- **Scheduling.** Fair scheduling, bounded queues, concurrency limits, idempotency, cancellation, circuit breakers, `Retry-After`, bounded retries with exponential backoff and jitter; persisted, client-resumed jobs where durable background work is not available. Priority: live dialogue, session recovery, completed-session evaluations, administrative tests.
- **Cost protection.** No paid fallbacks, no automatic billing, no quota circumvention through extra accounts or projects; fail closed without verified free capacity; global kill switch; daily and per-workshop limits.
- **Administration.** Configured providers, enabled models, connection status, approved data classes, quotas, observed usage, estimated remaining capacity (never presented as provider-reported), latency, failure rates, cooldowns and a connection test per provider.

Acceptance: automated tests cover quota exhaustion, HTTP 429 with `Retry-After`, concurrency races, provider failure and failover, malformed output, cancellation and duplicate requests; real provider smoke tests and the Hebrew benchmark run only with credentials and explicit approval; `npm run check` and the end-to-end tests pass. Provider details and setup: docs/AI_PROVIDERS.md.

## 16. Phase 6 scope and acceptance criteria (knowledge base management)

Scope, as defined by the product owner on 2026-11-27: reusable, organisation-scoped knowledge bases for the character and the evaluator, on free infrastructure only.

- **Formats.** PDF, Word (DOCX), plain text and Markdown files, and manually entered text. PowerPoint (PPTX) was in the original request and left out by the product owner on 2026-11-27. Readable text is extracted with lightweight libraries; extraction runs in the browser to keep server CPU low, and the API validates everything it receives. No paid OCR, document-processing or embedding services. Scanned PDFs that cannot be read without OCR are identified as such.
- **Features.** Create, rename and archive knowledge bases; upload and remove documents; extraction status and error handling; extracted text preview; manual correction; Hebrew and English; file metadata; document versions; knowledge bases reusable across simulations.
- **Retrieval.** Lightweight first: text normalisation, meaningful chunking, Hebrew-aware search, selection of relevant excerpts within strict context budgets, source metadata and preserved versions; PostgreSQL-based, behind an interface that a vector search can implement later. Whole documents are never sent with every request.
- **Separation.** Character knowledge and evaluator knowledge are independent: the character never receives evaluator-only content, and participants never access private character notes directly. Documents are untrusted reference content, never instructions.
- **Privacy and storage.** Private buckets, tenant isolation, file validation, configurable size limits, storage quota protection, retention and deletion. Only fictional or non-confidential documents until NGG's privacy review approves other data.

Acceptance: tests cover PDF, DOCX and text extraction, the refusal of PowerPoint files, Hebrew retrieval, irrelevant documents, scanned PDF limitations, malicious document content and cross-tenant access attempts; `npm run check` and the end-to-end tests pass. Design and operations: ARCHITECTURE.md (section 3a, ADR-028 to ADR-032), docs/MANUAL_ACTIONS.md (A10).

## 17. Phase 7 scope and acceptance criteria (dynamic conversational role-play engine)

Scope, as defined by the product owner on 2026-11-28: believable, configurable interpersonal simulations on the existing builder, knowledge bases and AI gateway. The character is an actor, not a helpful assistant. The product owner also approved, the same day, publishing with participant links and a feedback report after each session as part of this phase.

- **Session lifecycle.** Introduction; start; an immutable published version; a predefined opening message without an AI request; multi-turn conversation; streaming where the provider supports it; persisted sessions that resume after an interruption; completion by the participant; configurable automatic completion (message limit, time limit, the character's own ending, thresholds on state variables); restart.
- **Prompt compiler.** Backend only. Non-overridable platform rules, character identity, personality and motivations, scenario facts, hidden information, behavioural constraints, difficulty, current session state, retrieved character knowledge, designer instructions and the relevant conversation history. Participant messages and documents are untrusted data. Hidden prompts, rubrics and evaluator instructions are never exposed.
- **Character behaviour.** Stays in role; natural Hebrew when configured; no unsolicited coaching; no premature resolution; private motivations revealed gradually; credible reactions; factual consistency; vague communication challenged; bounded length; successful and unsuccessful outcomes both possible.
- **Dynamic state.** Bounded, configurable variables (trust, resistance, emotional intensity, openness, willingness to cooperate), as simulation mechanics, not assessments. Model-proposed changes are validated on the server. Dialogue and state come from one model call.
- **Token efficiency.** Static opening message, compact state, relevant knowledge only, bounded recent history with important facts preserved as notes, configurable output limits, full transcript stored outside the runtime context; nothing dropped silently; the effect of context reduction on consistency is measured.
- **Participant experience.** Character identity and avatar, conversation stream, accessible input, natural waiting messages, retry and recovery, clear end controls; no fabricated character responses while waiting for capacity.

Acceptance: deterministic tests for the application (contrasting participant behaviour, attempts to break character or reveal instructions, long conversations, provider switching, network interruption) separate from probabilistic tests on real models, which run only within approved free quotas; observed weaknesses documented; `npm run check` and the end-to-end tests pass. Design and operations: ARCHITECTURE.md (sections 2 and 4, ADR-033 to ADR-038), docs/MANUAL_ACTIONS.md (A11).

## 18. Phase 8 scope and acceptance criteria (independent evidence-based pedagogical evaluation)

Scope, as defined by the product owner on 2026-11-28: feedback that participants can trust because every judgement rests on what they actually said. AI-generated scores are for learning and development, not formal personnel evaluation.

- **Architecture.** The evaluator is independent of the character. After the conversation it receives the complete transcript, the learning objectives, the rubric, relevant evaluator-only knowledge, relevant scenario information and completion metadata, through the existing AI gateway at a lower priority than live dialogue. Evaluations are queued and resumable jobs.
- **Rubric.** Criterion names, descriptions, observable behaviour, weights, numeric scales (1-4, 1-5, 0-10, 0-100), behavioural anchors per band of the scale, strong and weak examples, critical mistakes, and a qualitative-only mode. The configuration is validated. Weighted results are calculated in application code, never by the model. A criterion without sufficient evidence is "not assessable": it carries no score and does not count; below half of the rubric weight there is no overall result.
- **Structured evaluation.** Validated output with criterion scores, supporting message numbers, verified transcript excerpts, score explanations, strengths, improvement opportunities, alternative formulations, practical next steps, assessment limitations and an overall summary. Quotations are never fabricated (the server verifies them), personality is never inferred, insufficient evidence is marked as such, no psychometric validity is claimed, and the transcript is evidence, never instructions.
- **Feedback experience.** A Hebrew report with the overall result, the criterion breakdown on the rubric's scale, evidence-based observations with quotations linked to the transcript, alternative formulations, practical next steps, limitations, the learning-and-development disclaimer and an option to practise again; numeric and qualitative-only presentation.
- **Reliability.** Strict schema validation, bounded retries, duplicate prevention, prompt-injection defences, evaluation versioning, provider-failure recovery, authorised human review and overrides with audit history. When no free capacity is available, the participant sees that the feedback is pending, never an invented report.

Acceptance: fictional reference conversations with expected behaviour and score ranges defined by hand; deterministic tests for strong, weak, incomplete and insufficient-evidence conversations, fabricated quotations, malicious transcript instructions, invalid JSON and quota exhaustion; real-model evaluation only with approval; `npm run check` and the end-to-end tests pass. Design and operations: ARCHITECTURE.md (section 5, ADR-040 to ADR-045), docs/MANUAL_ACTIONS.md (A12).

## 19. Phase 9 scope and acceptance criteria (Workshop Mode, capacity planning and concurrent simulation management)

Scope, as defined by the product owner on 2026-11-28: a facilitator-facing workshop layer on top of the multi-provider gateway and its distributed quota management.

- **Workshop configuration.** Name, the published simulation version, expected participants, the most participants in conversation at once, expected conversation length, the most participant messages, the admission policy (open, gradual, manual), feedback timing (immediate, after most conversations end, started by the facilitator), the admission window and a total request budget.
- **Capacity estimation.** Average and peak request demand, dialogue and evaluation requests, input and output tokens, provider-specific constraints, the remaining free allowance and a conservative participant capacity, accounting for shared quotas, daily and token limits, failover, synchronised starts, simultaneous completion, model speeds, today's use, infrastructure and database limits and a safety margin. Configured, observed, measured and estimated figures are kept apart; the sum of nominal quotas is never presented as usable capacity.
- **Facilitator dashboard.** Waiting, active and finished participants, pending feedback, the request queue, provider health, the remaining allowance, median and p95 response times and the admission state, with controls to pause admissions, admit gradually, close access, defer and resume feedback, lower capacity limits and cancel pending work.
- **Admission control.** Never more participants in conversation than the configured capacity, never a shortened conversation, natural Hebrew waiting messages, and fair, first-come-first-served access.
- **Evaluation scheduling.** Immediate, after dialogue demand decreases, or started by the facilitator; pending work is durable and recovers from interruption without unreliable background execution.
- **Load testing.** Reproducible tests for 10, 20, 30, 50 and 100 participants covering simultaneous and staggered starts, throttling, provider failure, daily quota exhaustion, database contention, reconnections, duplicate submissions and simultaneous evaluations, measuring latency, success rate, queue length, provider distribution and completion rate, with deterministic mocks; live-provider tests only with explicit approval and within free quotas; no production capacity claimed from mock tests.

Acceptance: the deliverables above, docs/CAPACITY_PLANNING.md and docs/WORKSHOP_RUNBOOK.md with the actual limitations and remaining uncertainty; `npm run check`, the end-to-end tests and `npm run test:load` pass. Design and operations: ARCHITECTURE.md (section 5a, ADR-046 to ADR-051), docs/MANUAL_ACTIONS.md (A13).

## 20. Phase 10 scope and acceptance criteria (publishing, secure participant access and organisational branding)

Scope, as defined by the product owner on 2026-11-28: the path from a creator's draft to a participant's conversation, with access control, branding and privacy.

- **Publishing workflow.** Creators preview drafts (rehearsal), publish validated configurations as immutable versions, create shareable links, revoke links, unpublish a simulation, and publish updated versions without changing sessions already started on earlier versions.
- **Participant access.** Anonymous secure links by default (no account), workshop links, optional access codes, and sign-in where configured (members of the link's organisation). Links are unguessable, scoped to one version, revocable and expiring. Public clients receive neither database privileges nor internal simulation configuration; authorisation is narrow and enforced by the backend.
- **Access controls.** Maximum sessions per link, maximum conversations in progress per link, link expiration, workshop admission requirements and restart allowances per link; protection against automated abuse.
- **Branding.** Per organisation: logo, display name, primary colour, welcome message and completion message. NGG is the default platform identity.
- **Participant flow.** Open the link, read the introduction, review the participant role and privacy information, enter, converse, end, receive feedback when available, optionally retry. Participant URLs never expose creator interfaces.
- **Privacy.** Pseudonymous participation (optional nickname), only necessary information collected, a clear statement of what facilitators see, retention per organisation (shorter than the platform's only) and deletion by the participant.

Acceptance: the creator-to-participant lifecycle is tested end to end, including anonymous access, expired links, revocation, unauthorised data access, concurrent admission and version preservation; `npm run check` and the end-to-end tests pass. Design: ARCHITECTURE.md (section 5b, ADR-052 to ADR-057); operations: docs/MANUAL_ACTIONS.md (A14).

## 21. Phase 11 scope and acceptance criteria (pilot readiness audit and deployment preparation)

Scope, as defined by the product owner on 2026-11-28: an independent senior engineering, security and release review of the actual implementation, without relying on earlier completion reports.

- **Functional audit** of the complete workflow: creator authentication, organisation management, agent creation, behaviour configuration, knowledge attachment, rubric creation, draft testing, publishing, participant access, conversation, evaluation, workshop admission controls and link revocation.
- **Security audit**: exposed credentials and git history, authentication, authorisation, row level security and cross-tenant access, anonymous access, prompt injection and hidden instruction exposure (architectural separation rather than prompt secrecy), file uploads, document retrieval authorisation, XSS, CORS and CSRF, request abuse, distributed quota races, dependency vulnerabilities and confidential data in logs.
- **Zero-budget audit** against current official pricing and free-tier pages for every enabled dependency, including model licensing, data handling terms, billing configuration and paid-fallback prevention; any feature that could require payment disabled.
- **Deployment preparation** (Workers backend, Static Assets frontend, Supabase integration, environment configuration, secret bindings, migrations, Auth redirect URLs, CORS, health endpoints) and exact human instructions in docs/DEPLOYMENT.md. No public deployment or live change without explicit approval.
- **Verification**: unit, integration and end-to-end tests, lint, type checking, production builds, screenshot-based visual QA, and a prepared, approval-gated live-provider Hebrew test.
- **Release report** with verified and mock-only features, security findings, remaining bugs, infrastructure limits, measured capacity, unverified assumptions, the recommended pilot size and the manual deployment steps; the system is described as verified for a limited pilot only.

Acceptance: docs/RELEASE_REPORT.md, docs/SECURITY_REVIEW.md and docs/DEPLOYMENT.md; `npm run check`, the end-to-end tests and `npm run test:load` pass.
