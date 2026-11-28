# NGG Simulation Studio - Architecture

Version 0.2 · 2026-11-26 · Reflects the codebase at the end of Phase 2. Sections marked **Planned** describe intended design that is not yet built.

## 1. Overview

A lightweight modular monolith: one static web app, one API Worker, one shared contracts package. No microservices, no orchestration framework.

```mermaid
flowchart LR
  subgraph Browser
    W[React SPA<br/>apps/web]
  end
  subgraph Cloudflare
    A[API Worker - Hono<br/>apps/api]
    DO[(AiCoordinator<br/>Durable Object: quotas,<br/>queue, affinity, jobs)]
    HD[Hyperdrive]
  end
  subgraph Supabase[Supabase - shared project]
    DB[(PostgreSQL + RLS<br/>schema ngg_simulation)]
    AU[Auth]
    ST[Storage]:::planned
  end
  subgraph AI[AI providers - free tiers, fictional content only]
    M[Mock - in Worker]
    Q[Groq]
    WA[Workers AI binding]
    G[Gemini]
    OR[OpenRouter :free]
    OL[Ollama self-hosted]:::planned
  end
  W -- "/api (JSON, Zod-validated)" --> A
  A --> M
  A --> DO
  A -- "live mode only" --> Q & WA & G & OR
  A -.-> OL
  A --> HD --> DB
  A --> AU
  A -.-> ST
  classDef planned stroke-dasharray: 5 5
```

Dashed elements are not in use yet: Storage arrives with the knowledge base, and Ollama needs NGG-hosted hardware. External AI providers are called only when `APP_MODE=live` and keys are configured; the preview runs in demo mode until NGG switches it on (docs/AI_PROVIDERS.md).

| Unit              | Technology                                 | Responsibility                                                                             |
| ----------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `packages/shared` | TypeScript, Zod 4                          | Wire contracts: simulations, sessions, evaluation, health, errors, limits, locales         |
| `apps/api`        | Cloudflare Workers, Hono 4                 | HTTP API, configuration, security middleware, AI gateway, role-play and evaluation engines |
| `apps/web`        | React 19, Vite 8, Tailwind CSS 4, Radix UI | Hebrew-first RTL shell, demo player, system status                                         |
| `e2e`             | Playwright                                 | Browser tests against the real Worker and the production build                             |

Shared contracts are consumed as TypeScript source (no build step). Vite and Wrangler bundle them directly.

## 2. Request flow: one participant turn (Phase 7)

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API Worker
  participant D as Database (ngg_simulation)
  participant E as Role-play engine
  participant G as AI gateway + coordinator
  participant P as Provider
  B->>A: POST /api/session/turns {message}, Idempotency-Key, cookie, Accept: text/event-stream
  A->>D: begin_participant_request(session, token hash) (rate limit, idle expiry)
  A->>D: character projection, transcript, state, stored exchange for this key
  alt key already answered
    A-->>B: done (stored exchange, replayed)
  end
  A->>D: participant_search_knowledge('character', query)
  A->>E: generateTurn(history, message, state, excerpts)
  E->>E: normalise, injection signals, compile prompt (rules, character, hidden, behaviour, dynamics, guidance, reference data, session state, window)
  E->>G: one call: reply + state line
  G->>P: stream (or generate) after reservation
  P-->>G: text deltas
  G-->>E: onText (held back: state line, canary, copied rules)
  E-->>A: onDelta / onReset
  A-->>B: SSE delta / reset
  G-->>E: final text (accept: reply present, no canary, no copied rules)
  E->>E: split reply and state line, validate state, completion
  A->>D: record_turn(key, learner, reply, generation, state, completion)
  A-->>B: SSE done {learner, reply, turns left, mood cue, completion}
```

The model never sees the evaluator's rubric, and the browser never sees the state variables, the projections or the prompt. A capacity denial ends the stream with `waiting` and a retry time; the browser retries with the same key and shows a waiting notice, never character text it did not receive.

## 3. AI gateway (module 5)

Location: `apps/api/src/ai/`.

### Implemented in Phase 1

| Concern                   | Implementation                                                                                                                                                    |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider-neutral contract | `ChatRequest` (purpose, messages, data class, response format, token budget, temperature, affinity key, metadata) and `AIProvider.generate()`                     |
| Zero-cost enforcement     | `AIProvider.costTier` is the literal type `'free'`; the gateway constructor also rejects any other value at runtime                                               |
| Data-class policy         | Each provider declares `approvedDataClasses`. A request is never routed to a provider not approved for its classification                                         |
| Ordered fallback          | Providers are tried in configured order (`AI_PROVIDER_ORDER`). Providers not listed are never called                                                              |
| Quota respect             | `rate_limited`, `quota_exhausted`, `unavailable` and `timeout` failures put the provider into a cooldown (provider `Retry-After` wins). No retries around a quota |
| Session affinity          | A conversation stays on the provider that last served it while that provider is healthy, which keeps the character's voice consistent                             |
| Output acceptance         | Engines pass an `accept()` check (e.g. canary leak, schema validity). Rejected output counts as a failure and triggers fallback                                   |
| Token ceiling             | Every request's `maxOutputTokens` is capped by the gateway                                                                                                        |
| Timeouts                  | Each provider call races a timeout and is aborted on expiry                                                                                                       |
| Mock provider             | `MockProvider` with per-purpose deterministic responders; never leaves the Worker; output always `simulated: true`                                                |

Phase 1 shipped the mock only. Phase 5 replaced the per-isolate stores with the components below.

### Phase 5: multi-provider gateway

```
engine (ChatRequest, routing options)
  -> router: approved models that fit purpose, data class, JSON need, Hebrew rating, context size
  -> coordinator (Durable Object): reserve a slot on one model, or queue, or deny
  -> adapter call with timeout and cancellation
  -> accept() check (canary, schema)
  -> coordinator: commit usage, observed headers, latency, success or failure
```

| Concern                 | Implementation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Adapters                | `providers/openai-compatible.ts` (Groq, OpenRouter, Ollama), `providers/gemini.ts` (native `generateContent`), `providers/workers-ai.ts` (Worker `AI` binding), `providers/mock.ts`. Each declares capabilities (multi-turn, system instructions, streaming, JSON mode, usage and rate-limit headers) and maps errors to `rate_limited`, `quota_exhausted`, `unavailable`, `timeout`, `invalid_response`, `rejected`, `auth`, `bad_request` or `cancelled`, with `Retry-After` and model or account scope. Adapters never forward `metadata` and never log bodies |
| Model allowlist         | `AI_MODELS` in `wrangler.jsonc`: provider, model ID, purposes, Hebrew rating, tier, context and output sizes, JSON support, limits, licence and verification date (`settings.ts`). Invalid settings turn live AI off. OpenRouter entries must be `:free`                                                                                                                                                                                                                                                                                                          |
| Routing                 | `router.ts`: filters by purpose, available provider, approved data class, JSON need, Hebrew not `limited`, and estimated context fit; ranks by provider order, Hebrew rating, the builder's model preference (balanced, quality, speed) and observed latency                                                                                                                                                                                                                                                                                                      |
| Capacity coordinator    | `coordinator/core.ts` (storage-agnostic, unit-tested) inside one SQLite-backed Durable Object, `AiCoordinator` (`coordinator/durable.ts`). Atomic reservations against per-model and per-provider RPM, RPD, TPM, TPD and concurrency, a global concurrency and daily cap, and daily studio and workshop budgets; leases expire if a Worker dies mid-call; estimated tokens are reconciled with reported usage; Groq's rate-limit headers tighten the local view                                                                                                   |
| Priorities and fairness | Live dialogue, session recovery, evaluation, administrative tests. Evaluations may use 80% of a model and tests 30%, leaving headroom for dialogue. A bounded queue (120 waiting, 2 per session) serves by priority, then the least recently served session, then arrival                                                                                                                                                                                                                                                                                         |
| Health                  | Circuit breaker per model (3 failures in 2 minutes opens it for 30 s, doubling to 10 min; one probe when half open); cooldowns from 429s and `Retry-After`; an `auth` failure stops the provider for an hour                                                                                                                                                                                                                                                                                                                                                      |
| Affinity and failover   | A conversation is pinned to a model for 6 hours. Failover is allowed only within the same compatibility group (privacy class and tier), and the canonical transcript is replayed to the new model                                                                                                                                                                                                                                                                                                                                                                 |
| Retries                 | At most `AI_MAX_ATTEMPTS` models per request (default 2), excluding models already tried; exponential backoff with jitter for outages and timeouts only                                                                                                                                                                                                                                                                                                                                                                                                           |
| Idempotency             | Requests with a key share one result: a duplicate waits for the first or receives the stored result for 15 minutes                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Jobs                    | Evaluations are persisted jobs in the coordinator (`job:<id>`, 2-hour lifetime). Without capacity the API answers 202 with a retry time and the client resumes the job; leases prevent two runs at once                                                                                                                                                                                                                                                                                                                                                           |
| Kill switch             | `AI_KILL_SWITCH` in configuration, or the runtime switch on the administrator page (stored in the coordinator)                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Administrator page      | `/api/admin/ai/*` (platform administrators only): providers, models, privacy classes, limits, NGG-counted usage and estimated remaining capacity, latency, failure rate, cooldowns, connection test, cooldown reset, kill switch                                                                                                                                                                                                                                                                                                                                  |

The live gateway serves creator rehearsals and connection tests in this phase; participant sessions use it from Phase 7. Provider terms, limits and setup steps: docs/AI_PROVIDERS.md.

### Capacity reality check (free tiers)

These estimates matter for workshop planning. Figures come from provider pages checked on 2026-11-26 and re-checked on 2026-11-27 (docs/AI_PROVIDERS.md, sections 2 and 5); the token sizes are working assumptions, not measurements.

- Assumed role-play turn: about 1,500 input tokens and 150 output tokens, plus reasoning tokens on the gpt-oss models. Hebrew may tokenise less efficiently than English on some models, which would raise this. The Hebrew benchmark records actual usage per model.
- **Groq free plan** (`openai/gpt-oss-120b`): 30 RPM, 1,000 RPD, 8,000 TPM, 200,000 TPD per organisation. The 8,000 TPM limit allows roughly 4-5 turns per minute per model, and 200,000 TPD roughly 120 turns per day per model.
- **Cloudflare Workers AI**: 10,000 neurons per day. At Cloudflare's published neuron rates that is roughly 140 turns per day on `llama-3.3-70b-instruct-fp8-fast`, or roughly 700 on `glm-4.7-flash`.
- **OpenRouter free models**: 50 requests per day without purchased credits.
- **Gemini free tier**: per-model limits are no longer published on public pages and must be read in AI Studio per project. Its terms also restrict it to non-sensitive content.

Phase 9 replaced these working assumptions with an estimator that compiles real requests and reads the coordinator's live counters; the current figures, the database and platform limits and the load-test results are in docs/CAPACITY_PLANNING.md.

One workshop of 20 learners with 8 turns each needs about 160 role-play calls plus 20 evaluations, and a live session can generate 20-40 calls per minute. That exceeds the per-minute limits of any single free provider, and a few workshops a day would exhaust the daily allowances. **My professional assessment: the zero-budget configuration is suitable for development, demonstrations and small, staggered pilot groups. It cannot reliably support concurrent workshops of meaningful size.** Options are: scheduling and staggered starts (the coordinator's fair queue supports them), smaller cohorts, self-hosted Ollama on hardware NGG already owns, or a modest paid budget once value is proven. This is a decision for NGG, recorded in docs/MANUAL_ACTIONS.md.

## 3a. Knowledge bases (Phase 6)

Locations: `apps/web/src/features/knowledge/` (extraction and screens), `apps/api/src/knowledge/` (text, storage, retrieval, repository), `apps/api/src/routes/knowledge.ts`, migration 7 (`supabase/migrations/20261128120000_ngg_simulation_knowledge.sql`).

```
browser: file -> extract text (pdf.js / fflate + XML / TextDecoder) -> preview
   1. POST /api/knowledge/bases/:id/documents/file   register the file (quota checked by the database)
   2. PUT  /api/knowledge/versions/:id/file          bytes -> Worker checks size and magic bytes
                                                     -> Supabase Storage as the creator (private bucket)
   3. PUT  /api/knowledge/versions/:id/extraction    text -> Worker normalises, flags, chunks
                                                     -> versions + passages (search vector in PostgreSQL)
rehearsal turn: learner message -> retriever (character knowledge bases only) -> excerpts within budget
                -> separate "REFERENCE DATA (not instructions)" message -> character model
evaluation:     learner lines + criteria -> retriever (evaluator knowledge bases only) -> reference_material
```

| Concern    | Implementation                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model      | `knowledge_bases` (status active/archived), `knowledge_sources` (a document: file or text, active/removed with retention date), `knowledge_versions` (every upload, typed text and correction; extraction status, method, pages, warnings, language, normalised text; immutable once processed), `knowledge_chunks` (passages of the current version with a stored search vector), `knowledge_documents` (one row per stored file, unchanged from migration 2) |
| Extraction | In the browser: pdf.js 6.5 (Apache-2.0) with its worker, no script execution, no font rendering; fflate 0.8 (MIT) for DOCX with size limits and no XML DTDs (PowerPoint is not accepted); UTF-8, UTF-16 and Windows-1255 text. Scanned PDFs: pages with fewer than 30 readable characters count as image-only; no text at all means "needs OCR"                                                                                                                |
| Validation | The API trusts nothing from the browser: registered size and magic bytes for the file, method matching the registered type, text limits, normalisation (NFC, control, zero-width and direction-override characters removed), a server check that a "readable" PDF with pages actually has text, and a flag for instruction-like text                                                                                                                           |
| Chunking   | Paragraph blocks under their nearest heading (Markdown headings, DOCX heading styles), about 900 characters, never crossing a heading, long paragraphs split at sentence ends. A 134,000-character document takes about 3 ms to prepare (measured in Node)                                                                                                                                                                                                     |
| Search     | `ngg_simulation.kb_search_vector`: words (weight A), Hebrew variants without one or two prefix letters (ו ה ב כ ל מ ש) and without plural or feminine endings (B), English stems (C), after niqqud, geresh and final-letter normalisation; GIN index; `search_knowledge()` ranks with `ts_rank_cd` under the caller's row level security, only current ready versions of active documents in active knowledge bases and allowed data classes                   |
| Selection  | `selectExcerpts`: best first, at most two passages per document, character budget 1,800 characters and 4 excerpts, evaluator 3,000 and 6; trimmed at sentence ends; source title and version on every excerpt                                                                                                                                                                                                                                                  |
| Interface  | `KnowledgeRetriever.retrieve({knowledgeBaseIds, query, audience, dataClasses})`; `PostgresKnowledgeRetriever` today, a vector or hybrid retriever later without changing the engines                                                                                                                                                                                                                                                                           |
| Storage    | Bucket `ngg-simulation-knowledge` (private). The Worker calls Storage with the creator's own access token, so the migration 5 policies decide; the service key is never used; the browser never talks to Storage                                                                                                                                                                                                                                               |
| Quotas     | Per file and per organisation storage (migration 2 trigger, every file counted), text per version and per organisation and versions per document (migration 7 trigger), all in `app_limits`                                                                                                                                                                                                                                                                    |
| Retention  | Removing a document hides it at once and sets a purge date (`knowledge_removal_retention_days`, default 30). Organisation administrators delete permanently (files first, then rows) or purge expired documents on request                                                                                                                                                                                                                                     |
| Access     | Documents, versions and passages: organisation administrators and creators only; viewers see knowledge base names; participants and Supabase's Data API roles have no access                                                                                                                                                                                                                                                                                   |

## 4. Role-play engine (module 6, Phase 7)

Location: `apps/api/src/engines/compiler.ts`, `state.ts`, `roleplay.ts`, `guardrails.ts`; participant sessions in `apps/api/src/participant/`; publishing in `apps/api/src/studio/publishing.ts` and `projections.ts`.

- **Prompt compiler (server only).** One system message in fixed order: platform rules (cannot be overridden by anything later, restated at the end), character identity, personality and motivations, scenario facts, hidden information and disclosure stages (by id), behavioural constraints and difficulty, the state variables and what moves them, the designer's free-text guidance (explicitly subordinate), and the output format. Then data, each in its own message: reference excerpts (character knowledge bases only), the session state (variables, disclosed stages, notes, turn, minutes left, messages not shown), the opening message, the recent window and the new participant message. Participant text, notes and documents are never part of the instructions. The rubric and evaluator instructions are never in this prompt (they are not even loaded: see the projections below).
- **One call per turn.** The model writes the spoken reply and, after the marker `<<STATE>>`, one JSON line: integer changes per variable, the disclosure stage revealed, at most one note, and whether its reply ends the conversation. No separate call is made for emotional state.
- **Server validation.** Only enabled variables; each change capped at the designer's maximum step and kept within 0-100; a message with injection signals never earns favourable changes; stages only by id (an out-of-order reveal is recorded, because it was spoken, and logged); notes normalised, length-capped and dropped if they look like instructions; an ending only when the designer allows it and not before the minimum number of messages. A missing or unreadable state line leaves the state unchanged and is logged.
- **Completion.** In order: the character's validated ending (agreement, no agreement, breakdown), a designer threshold on a variable, the message limit, the time limit; the participant can end at any time. The outcome is stored with the session.
- **Context.** Only the opening message and the last 12 messages are sent verbatim (`DEFAULT_HISTORY_WINDOW`); earlier exchanges are represented by the state, the disclosed stages and the notes (16 at most; the number dropped is stated), and the prompt says how many messages it does not show. The full transcript stays in the database. Measured with the estimator: the template's fixed prompt is about 3,960 tokens; full history adds about 130 per exchange; at 30 exchanges the window saves about 38%, at 50 about 53%.
- **Output limits.** Reply length (short, medium, long: 300, 450, 700 tokens) plus 120 for the state line, under the gateway's ceiling.
- **Streaming.** Providers that stream (Groq, Gemini) send deltas; others send the reply once. Shown text excludes a partial marker, a bare JSON line, a partial canary and any run that copies the platform rules; a failover sends `reset`. The stored, validated reply is authoritative and replaces what was shown.
- **Mood cue.** Participants see only a coarse cue derived from the variables (defensive to engaged); creators see the variables in rehearsals.
- **Demo provider.** The deterministic mock writes the same state line from keyword signals and is always labelled simulated; the scripted demo participant rebuilds its state by replaying the mock over the transcript (ADR-008).

## 5. Evaluation engine (module 7, Phase 8)

Location: `apps/api/src/engines/evaluation.ts` (engine), `apps/api/src/evaluation/jobs.ts` (jobs), `apps/api/src/evaluation/review.ts` (human review), `apps/api/src/studio/results*.ts` (creator API). Contracts: `EvaluatorOutputSchema` and `EvaluationResponseSchema` (report schema 2) in `packages/shared/src/session.ts`, results and reviews in `packages/shared/src/results.ts`.

- **Independence**: a separate call with its own system prompt, temperature 0, after the conversation. The evaluator reads the evaluator projection of the published version: participant briefing, objectives, scenario background (context, central conflict, expected challenges), the rubric and evaluator instructions, never the persona's hidden fields, private information, boundaries, behaviour or dynamics. The character never receives the rubric.
- **Input as data**: the user message is JSON with the numbered transcript (participant messages that resemble instructions to an AI are marked `flagged`), how the session ended (`session`: reason, outcome, participant messages, turn limit) and evaluator-only reference excerpts. Nothing from it is concatenated into instructions; a canary guards against prompt leaks.
- **Rubric**: a scale per simulation (1-4, 1-5, 0-10, 0-100). The anchors describe three bands of that scale (`anchorBands`); strong and weak examples are designer illustrations the evaluator may never quote. Validation requires at least one observable behaviour per criterion and either all three anchors or none.
- **Strict output**: JSON must match `EvaluatorOutputSchema` exactly (strict objects, so no extra fields such as an overall score), with one entry per rubric criterion, scores on the scale for assessed criteria, no personality or psychometric labels (a narrow output screen), and most quotations real. Anything else is rejected through the gateway's `accept()`, which fails over to the next model.
- **Verified quotations**: every excerpt must be found word for word in the cited participant message (after folding case, Unicode forms, Hebrew points, quotation marks, dashes and spacing; an ellipsis may skip a middle part). The stored excerpt is the participant's own text. Quotations of the character, of another message or of a designer example are dropped. A criterion left without a verified excerpt becomes `not_assessable` (`unverified_evidence`) and its score is discarded; when most of an answer's quotations are invented the whole answer is rejected. Critical mistakes need a verified excerpt too; alternatives keep only verified originals.
- **Insufficient evidence**: the evaluator marks a criterion not assessable when the participant had no real opportunity to show it (`insufficient_evidence`). The overall result is the weighted mean of the assessed criteria as a percentage of the scale, computed in code; when assessed criteria carry less than half of the rubric weight there is no overall result (`insufficient_evidence`, no pass or fail). A critical mistake fails the attempt whatever the score. Qualitative mode returns no numbers.
- **Bounded retries**: one generate call tries up to two models; when every model returned unusable output the evaluation runs once more (two runs at most), with a note that an earlier answer was rejected. After that the job counts a failure.
- **Jobs**: one coordinator job per session (`evaluation:<sessionId>`), shared by the participant and creator paths, so an evaluation is never run twice; the database keeps one result per session. No capacity, a used-up free quota or the kill switch return the job to the queue (`pending`, never an invented report); provider failures and unusable output are retried at most three times, then the job fails until a person asks again after a one-minute cool-down. Evaluations run at `evaluation` priority, below live dialogue.
- **Versioning**: every report records `evaluatorVersion` (also a generated column in the database). Reports stored by the Phase 7 evaluator are upgraded on read (`readEvaluationReport`).
- **Human review**: organisation administrators and creators can change a criterion's assessment, score or explanation, or the summary, with a required reason. The server works out the changes, recomputes the overall result and stores a new revision (`review_session_evaluation`): the original AI report is kept, the history is append-only and a review based on an older revision is refused. Participants see the effective report and that it was reviewed, never the reviewer or the reason. Reviews never add or edit quotations.

## 5a. Workshop Mode (module 8, Phase 9)

Location: `apps/api/src/workshops/` (estimator, repository, routes), the admission and evaluation gate in `apps/api/src/participant/`, migration 10 (`20261201120000_ngg_simulation_workshops.sql`); contracts in `packages/shared/src/workshops.ts`; web in `apps/web/src/features/workshops/` and the waiting room in the participant intro page. Planning figures and load tests: docs/CAPACITY_PLANNING.md; operations: docs/WORKSHOP_RUNBOOK.md.

- **Configuration** lives on NGG's existing `workshops` table (new columns; `capacity` is the simultaneous limit) and points at one published version. The whole configuration can change only while the workshop is planned; afterwards the audited controls change single values (`workshop_control`).
- **Admission** is a waiting room in the database (`workshop_admissions`). The participant holds a ticket in an HttpOnly cookie; only its hash is stored. `workshop_admission` locks the workshop row, counts the participants ahead who are still present (seen in the last 90 seconds) and admits only when the allowance permits: free places, the database's own concurrent-session limits, the link's admissions this minute, and for the gradual and manual policies the admissions in the last minute or the facilitator's quota. Admission calls the existing `start_session`, which keeps its own checks. An admitted ticket that asks again gets the same session, with the session credential moved to the new request. A waiting ticket may ask as often as a session may make requests (`requests_per_minute_per_session`); a page that asks more often is told to slow down and keeps its place.
- **Turn limit snapshot.** Each admitted session records its own turn limit (`simulation_sessions.max_turns`), the lowest of the workshop's, the version's and the application's. The API enforces it, so lowering the workshop's limit later never shortens a conversation in progress.
- **Request budget.** Every AI request of a workshop session (turns, evaluations, retries) carries a cumulative budget (`workshop-total:<id>`) that the coordinator enforces atomically with the other quotas. It is never reset by a new day; budgets untouched for seven days are forgotten.
- **Evaluation timing** is decided by `participant_evaluation_gate` before any job is queued: immediate, after active conversations drop to a quarter of the simultaneous limit (or the workshop closes), or when the facilitator releases or processes feedback; feedback can also be deferred or cancelled. Pending feedback is derived from durable state (a finished session with no result and not cancelled), so nothing is lost if a page closes. The facilitator's processing runs one evaluation per request while the dashboard is open and uses the participant's own job, so nothing is evaluated twice (ADR-043).
- **Dashboard.** Counts come from the database; queue, provider health, latency percentiles and the remaining daily allowance come from the coordinator and are labelled as service-wide. The coordinator keeps the last 50 successful latencies per model for the median and p95.
- **Estimator** (`estimateCapacity`): pure and deterministic; see CAPACITY_PLANNING.md, section 2.

## 5b. Publishing, participant access and branding (module 9, Phase 10)

Location: migration 11 (`20261202120000_ngg_simulation_access.sql`); `apps/api/src/participant/` (entry, access codes, logos, deletion), `apps/api/src/studio/publishing.ts` (link options, unpublishing) and `apps/api/src/studio/branding.ts`; contracts in `packages/shared/src/participant.ts` and `branding.ts`; web in `features/editor/PublishDialog.tsx`, `features/participant/` and `features/settings/BrandingPanel.tsx`.

- **Publishing.** A version is immutable once published. Publishing again creates a new version; links and sessions keep the version they were created with. `unpublish_simulation` retires every published version and sets the simulation back to draft (audited): links answer `unavailable`, sessions already started finish on their version, and the same draft can be published again as a new version (old links do not follow it).
- **Link options.** Expiry (at most 90 days), maximum starts, an optional access code, sign-in required, a limit on conversations in progress through the link, and a restart allowance (otherwise the platform's `max_restarts_per_session`). The link token (32 random bytes) and the access code are shown once; the database keeps a SHA-256 hash of the token and a salted hash of the code.
- **One entry point.** `enter_link` is the only way in for participants, for plain and workshop links alike. Under the advisory lock that `start_session` already uses, it checks the link, the access code (20 failures in 15 minutes lock the code), sign-in and membership, and the link's conversations in progress, then starts a session or admits through the workshop's waiting room. A request that fails a check changes nothing.
- **Public endpoints.** `GET /api/links/:token` returns the learner-safe simulation, the link's status, what entry requires (`access`), the organisation's branding and the privacy facts; never organisation or simulation identifiers, configuration or counts. `GET /api/links/:token/logo` and `GET /api/session/logo` serve the logo bytes with their checked type and `nosniff`. Revoked links show no branding.
- **Sign-in links.** The API passes the user id verified from the HttpOnly sign-in cookies (`CreatorSessions.optionalUser`) and the database requires an active profile with a membership in the link's organisation. The user id is recorded on the session for sign-in links only; anonymous links record nothing about the person beyond an optional nickname.
- **Branding.** `organization_branding` (one row per organisation; RLS: members read, organisation administrators write): display name, primary colour, welcome and completion messages, a logo (PNG, JPEG or WebP, at most 200 KB, type checked by its first bytes) and an optional shorter transcript retention. The participant receives `accentColor`, the primary colour darkened in code until it reaches 4.5:1 against white, and the web applies it through the accent tokens of the participant shell only. Without branding, participants see NGG's wordmark; with branding, NGG is named in the footer.
- **Privacy.** The introduction states that facilitators can see the conversation and the feedback, how long they are kept, and that the participant can delete them; nicknames are optional. `DELETE /api/session` (same-site only) runs `participant_delete_session`: messages, feedback (with any human reviews), nickname, character state and the model's session notes are removed, the session ends, the row remains for counts and limits, and an audit event records the deletion without content. `apply_organization_retention` purges transcripts after an organisation's shorter retention and clears the session notes of every session whose transcript is gone, including those removed by the platform's `apply_retention` (which predates the notes); it runs in the scheduled job before `redact_report_evidence`. The job runs only when its Cron Trigger is enabled (MANUAL_ACTIONS A14).
- **Separation.** Participant URLs (`/join/...`) render the participant shell only, with no link to creator screens; the participant cookie is accepted on participant routes only, and every `/api/studio` route requires a signed-in member with the right role.

## 5c. Pilot deployment (Phase 11)

Location: `env.production` in apps/api/wrangler.jsonc, `.github/workflows/deploy-production.yml`, docs/DEPLOYMENT.md (steps), docs/SECURITY_REVIEW.md (findings), docs/RELEASE_REPORT.md (what is verified).

- **One Worker, one origin.** `ngg-simulation-studio` serves the web build through Workers Static Assets and runs code only for `/api/*`, so the `__Host-` SameSite=Strict cookies never cross origins. It binds the coordinator Durable Object, the same Hyperdrive configuration as the preview (one database on the free plan; organisations separate tenants), Workers AI and a daily Cron Trigger for retention.
- **Production configuration** sets `APP_ENV=production` (demo routes off, secure cookies), an empty CORS list, and the provider order `groq,workers-ai`: providers that may receive participants' text (ADR-058). The only secret is `GROQ_API_KEY`, stored in Cloudflare.
- **Release path.** Ordinary pushes deploy only the preview. Production deploys only for a `pilot-v*` tag or a manual run, behind the GitHub environment `production` with required reviewers; the workflow runs every check, deploys and verifies health, database health, the web app and that demo routes answer 404.
- **Live AI on one Worker.** Before production receives a provider key, the preview's live AI is paused (ADR-060).
- **Live check.** `npm run pilot:live-check -w @ngg/api` plays three fictional participant messages through a real link and checks the replies and the feedback; it runs only with `NGG_LIVE_CHECK_APPROVED=yes` (pilot/live-check.ts, tested in-process by test/live-check.test.ts).

## 6. Demo mode

- Participant routes: `GET /api/demo/simulations`, `GET /api/demo/simulations/:id` (learner-safe view, published only), `POST /api/demo/simulations/:id/turns`, `POST /api/demo/simulations/:id/evaluation`.
- Creator (studio) routes, added in Phase 2: `GET /api/demo/studio/simulations` (every status, with reference, client, version and update time) and `GET /api/demo/studio/simulations/:id` (full authoring model, hidden fields included). They are unauthenticated in demo mode only; role checks arrive with identity in Phase 3.
- Content: three fictional Hebrew simulations in `apps/api/src/demo/`: two published (managerial feedback; customer service) and one draft (conflict management). Drafts never appear on participant routes.
- Behaviour: the mock role-play responder picks a scripted line for the current stance using a stable FNV-1a hash and avoids repeating earlier lines; the mock evaluator scores each criterion from explainable conversation signals and quotes the learner as evidence.
- Learner-safe view: `GET /api/demo/simulations/:id` returns `PublicSimulation`, which omits hidden persona fields and evaluator instructions (verified by tests).
- Labelling: response header `X-NGG-Demo-Mode: true`, `generation.simulated: true`, banner, conversation and evaluation notices.
- Off by default when `APP_ENV=production`.

## 7. Data, tenancy and authentication (Phase 3: implemented, not yet applied to the shared project)

Full design, procedure and risks: [docs/SUPABASE_INTEGRATION.md](docs/SUPABASE_INTEGRATION.md).

- **Shared Supabase project.** NGG uses an existing project that serves other applications. Everything NGG owns is in schema `ngg_simulation`, role `ngg_simulation_api`, buckets `ngg-simulation-knowledge` and `ngg-simulation-assets`, and policies named `ngg_simulation_*`. Other applications' objects are proven unchanged by a catalog fingerprint in the tests.
- **Backend-only database access.** The Worker connects with node-postgres (TCP sockets; optional Hyperdrive) as `ngg_simulation_api`: privileges in one schema only, no RLS bypass, 10 connections, statement timeout 8 s. The schema is not exposed through the Data API. The Supabase secret / `service_role` key is never used.
- **Authentication vs application access.** Supabase Auth (email and password) proves identity; an NGG profile and organisation memberships, created only by administrators, grant access. Tokens live in HttpOnly, SameSite=Strict cookies set by the Worker; access tokens are verified against the project's JWKS, or by Supabase Auth for legacy shared-secret projects.
- **Request actor.** Each transaction starts with `begin_user_request` or `begin_participant_request`, which records the actor for the policies, checks access and applies the rate limit in one round trip (`apps/api/src/db/database.ts`).
- **RLS on all 24 tables** (23 from Phase 3, `simulation_drafts` from Phase 4), composite `(id, organization_id)` keys, column-level grants, immutable published versions, append-only audit events, hashed link and session tokens, separated runtime contexts for the character and the evaluator.
- **Limits** in `ngg_simulation.app_limits` (database size, storage, documents, retention, concurrency, rates) keep NGG within its share of the free tier.
- **Migrations** in `supabase/migrations/` are additive, linted (`npm run lint:migrations`), bundled into one transaction (`npm run db:bundle`) and applied manually after review; rollback in `supabase/rollback/`.
- **Tests:** `supabase/tests/` runs the migrations on a Supabase-like stub with another application installed (PGlite by default, or a real PostgreSQL server), and `apps/api/test/auth.test.ts` runs sign-in end to end against it with real ES256 tokens.

## 8. Security and privacy controls

| Control                     | Status      | Where                                                                                                                                                                                                                                                                        |
| --------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend-only AI credentials | Implemented | Worker bindings only; health reports presence as booleans; Vite refuses secret-like `VITE_` names                                                                                                                                                                            |
| Input validation            | Implemented | Strict Zod schemas; JSON content type required; 64 KiB body limit; slug-validated IDs                                                                                                                                                                                        |
| CORS allowlist              | Implemented | `CORS_ALLOWED_ORIGINS`, exact origins only                                                                                                                                                                                                                                   |
| Security headers            | Implemented | API: `default-src 'none'`, `frame-ancestors 'none'`, nosniff, no-referrer. Web: `public/_headers` CSP                                                                                                                                                                        |
| Generic errors              | Implemented | Clients get error codes and a request ID; stack traces and internals stay in logs                                                                                                                                                                                            |
| Prompt-injection defences   | Implemented | Text normalisation (zero-width and bidi controls removed), signal detection, learner text as dialogue/JSON, canary leak check, state unaffected by flagged input; evaluator: strict schema, verified quotations, scores computed in code, flagged messages marked for review |
| Data-class routing          | Implemented | Gateway policy plus per-provider approvals                                                                                                                                                                                                                                   |
| Log minimisation            | Implemented | Event names, IDs and counts only; no learner text                                                                                                                                                                                                                            |
| Tenant isolation (RLS)      | Implemented | Schema `ngg_simulation`: RLS on every table, composite keys, column grants; 172 database tests (docs/SUPABASE_INTEGRATION.md); migrations 1-11 applied to the shared project (10 and 11 on 2026-11-28)                                                                       |
| Authentication              | Implemented | Supabase Auth through the Worker; HttpOnly cookies; JWKS verification; application access separate from identity                                                                                                                                                             |
| Rate limiting per client    | Partial     | Database-backed per user, per session and per link; sign-in throttle per address. Per-IP limits for anonymous demo routes before any public deployment                                                                                                                       |
| Secure public links         | Implemented | Hashed tokens, expiry, revocation and limits; optional access code (salted hash, lockout after 20 failures), sign-in for organisation members, conversations in progress and restarts per link (migration 11); participant cookie is HttpOnly, SameSite Strict, path /api    |
| Human review audit          | Implemented | Append-only `evaluation_reviews` with reviewer, reason and changes; original AI report kept; stale reviews refused (migration 9)                                                                                                                                             |

## 9. Internationalisation and RTL

- `<html lang="he" dir="rtl">` is served from the first byte; `I18nProvider` keeps `lang` and `dir` in sync and wraps Radix's `Direction.Provider`.
- Catalogues: `he.ts` is the source of truth; `Messages` is derived from it, so `en.ts` fails to compile if a key is missing or extra. `MessageKey` makes unknown keys compile errors. Tests check placeholder parity.
- Layout uses logical properties only (`ms-`, `pe-`, `start-`, `border-e`, `text-start`). Direction-bearing icons flip with `rtl:`/`ltr:` variants.
- Hebrew copy uses gender-neutral forms (infinitives and nouns).
- Font: Heebo (SIL Open Font License), self-hosted from the bundle. No third-party font CDN.

## 10. Hosting and environments

| Environment | Web and API                                                                                                                                                                                | Notes                                                                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Local       | Vite dev server (5173) or preview (4173) proxying `/api` to `wrangler dev` (8787); or `npm run preview:combined` (one Worker on 8788)                                                      | No credentials needed                                                                                                                     |
| Preview     | One Worker, `ngg-simulation-studio-preview` on workers.dev: Workers Static Assets for the SPA (`not_found_handling: single-page-application`), `/api/*` to the Worker (`run_worker_first`) | Deployed by GitHub Actions (`.github/workflows/deploy-preview.yml`) after `npm run check`, on approved pushes (docs/MANUAL_ACTIONS.md A0) |
| Production  | Planned, same shape                                                                                                                                                                        | Requires approval                                                                                                                         |

The web build is a static SPA (`apps/web/dist`) served by the same Worker as the API (ADR-010). Source maps stay local (`apps/web/public/.assetsignore`). Security headers for the SPA come from `apps/web/public/_headers`; API responses set their own.

## 11. Testing strategy

| Layer         | Tool                             | Scope                                                                                                                                            |
| ------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Contracts     | Vitest                           | Schema acceptance and rejection, limits, strictness                                                                                              |
| Database      | Vitest + PGlite or PostgreSQL    | Migrations on a Supabase-like stub with another application: isolation, tenancy, participants, storage, limits, retention, rollback, fingerprint |
| API           | Vitest (Node) + `app.request`    | Config, gateway policies, engines, guardrails, routes, headers, CORS, error shapes                                                               |
| Web           | Vitest + jsdom + Testing Library | Shell, RTL/LTR switching, i18n parity, API client, demo player flow                                                                              |
| End to end    | Playwright (Chromium)            | Real Worker + production build; desktop, tablet and mobile; axe-core WCAG 2.1 AA scan; determinism; overflow                                     |
| Runtime smoke | `wrangler dev` + HTTP probe      | Confirms the bundle runs in `workerd`                                                                                                            |

## 12. Web application and design system

### Two workspaces

| Workspace   | Routes                                                                                                                                                  | Layout                                                                                            | Audience                   |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------- |
| Creator     | `/`, `/simulations`, `/simulations/new`, `/simulations/:id/edit`, `/knowledge`, `/workshops`, `/analytics`, `/providers`, `/settings`, `/design-system` | Plum navigation rail, white top bar, `#F5F5F7` canvas; the editor is full-screen with a back link | NGG learning team          |
| Participant | `/p/:id`, `/p/:id/conversation`, `/p/:id/report`                                                                                                        | White ground, no navigation rail, three-step indicator; the wordmark is not a link                | Employees of NGG's clients |

The separation holds at three levels: separate route trees and layouts; participant screens read only the learner-safe API view; and creator-only signals (character stance, provider and model) appear only in the editor's test console. Phase 1 participant links (`/simulations/:id/play`) redirect to `/p/:id`.

### Design system

- **Tokens** live in `apps/web/src/styles.css` (`@theme`). Brand primitives are as supplied by the product owner; derived steps exist only where a brand value fails WCAG AA for a job (for example `#EC008C` is 4.25:1 on white, so text and filled buttons use `#C4006F` at 5.87:1). Components use semantic roles (`canvas`, `sheet`, `ink`, `ink-muted`, `rule`, `field`, `accent`, `focus`, `highlight`, `rail-*`, status and `data-*` roles), not primitives.
- **Components** live in `apps/web/src/components/`: `ui/` (Button, IconButton, Field with TextInput, TextArea, Select and SearchField, Switch, Checkbox, SegmentedControl, Dialog, ConfirmDialog, Sheet panel, Tabs, Badge, SampleTag, RefCode, Notice, EmptyState, ErrorState, Skeleton, FileDropzone, Table, ActionMenu, Toast, Avatar, PageHeader, Sheet container, BackLink, FactList), `conversation/` (numbered Transcript, TypingRow, Composer) and `charts/` (MeterList, TrendChart, ColumnChart, SummaryStrip, ChartFrame with a table view).
- **Visual documentation** is the living `/design-system` page (contrast ratios computed at runtime from the token values) and `apps/web/DESIGN.md` with its sidecar `apps/web/.impeccable/design.json`, generated from the built system after an independent design review.
- **Code splitting**: every screen is a lazy chunk (`app/lazy-pages.ts`), so a participant downloads only the participant screens.
- **Conventions**: logical properties only; signed numbers inside Hebrew text wrapped in left-to-right isolates (`isolateLtr`); status always as text plus a marker; magenta only for the primary action, selection, cited evidence and focus; full-screen pages close with a back link; sample data carries one "Sample data" tag that opens its explanation; one container style (the ruled white sheet), never nested; 150–200 ms state transitions.

### Browser-only state (demo)

| Data                    | Where                                   | Why                                           | Replaced in |
| ----------------------- | --------------------------------------- | --------------------------------------------- | ----------- |
| Simulation drafts       | `localStorage` `ngg.studio.drafts.v1`   | No server storage yet; labelled in the editor | Phase 3     |
| Team settings           | `localStorage` `ngg.studio.settings.v1` | No organisation record yet; labelled          | Phase 3     |
| One participant attempt | `sessionStorage` per simulation         | Survives a refresh within the tab             | Phase 5     |
| Language preference     | `localStorage` `ngg.locale`             | Per-viewer convenience                        | Stays       |

Every read and write is wrapped so that blocked storage (private windows, cleared site data) falls back to memory.

## 13. Architecture decision records

**ADR-001 Monorepo with npm workspaces.** One repository, three workspaces, one lockfile. The shared package is consumed as TypeScript source to avoid a build step. _Alternative considered:_ pnpm or Turborepo. Not needed at this size.

**ADR-002 Hono on Cloudflare Workers.** Small, standards-based router with middleware for CORS, security headers, body limits and request IDs, and in-process testing via `app.request()`. _Alternative:_ a hand-written fetch handler. More code to maintain for the same result.

**ADR-003 Zod contracts on both sides.** The API validates every input; the web client validates every response, so contract drift fails loudly. _Cost:_ Zod 4 adds weight to both bundles (see KNOWN_LIMITATIONS).

**ADR-004 Provider-neutral AI gateway with policy in code.** Zero-cost, data-class approval and fallback rules live in the gateway and are unit-tested with fake providers. Data-class approvals are code changes so they go through review.

**ADR-005 Separate character and evaluator.** Different prompts, calls and inputs. This prevents the rubric from leaking into the character's behaviour and keeps the evaluator from being steered by the role-play.

**ADR-006 Demo mode as separate routes plus a mock provider.** Demo exercises the real engines and gateway, but cannot be confused with live functionality and can be switched off per environment.

**ADR-007 Small typed i18n layer instead of i18next.** About 60 lines, zero dependencies, compile-time key checking, Intl for number formatting. _Revisit when_ translators need ICU plural rules or external translation tooling.

**ADR-008 Stateless demo sessions.** The client sends the transcript and the server replays it. No storage is needed for demo mode, but a client could alter earlier messages. Acceptable for fictional demo content only; live participant sessions are server-side since Phase 7 (ADR-035).

**ADR-009 Toolchain pins (checked 2026-11-26).**

- TypeScript **6.0.3**, not 7.x: `typescript-eslint` 8.74.0 supports `typescript >=4.8.4 <6.1.0`.
- Vitest **5.1.2**: the stock npm resolver crashed on an optional peer chain (Vite → `@vitejs/devtools` → `vitest@*`) when Vitest was pinned to 4.1. The cost is that `@cloudflare/vitest-pool-workers` 0.23.0 (which requires Vitest `^4.1.0`) cannot be used yet, so Worker tests run in Node through `app.request()`, plus a `workerd` smoke test.
- `@testing-library/jest-dom` 8.0.0 (requires Vitest 5).
- `eslint-plugin-jsx-a11y` is not used: its peer range stops at ESLint 9. Accessibility is checked with axe-core in the browser instead.
- Node.js **22.22+**: required by React Router 8 and Wrangler 4.

**ADR-010 Frontend hosting: decided 2026-11-26, Workers Static Assets.** The brief specifies Cloudflare Pages. Cloudflare's current Pages documentation says: "Workers supports most Pages use cases and offers a broader feature set. It is Cloudflare's primary platform for building applications. Start new projects with Workers." With Workers Static Assets, static asset requests are free and do not count against the Workers request limit, and the SPA and API could share one origin, which removes CORS and simplifies CSP. **Recommendation:** serve the SPA from Workers Static Assets with `not_found_handling: "single-page-application"` and route `/api/*` to the Worker. Decided by the product owner on 2026-11-26. Vercel's free Hobby plan is restricted to personal or non-commercial use, and GitHub Pages hosts static files only, so neither fits. Configuration: `env.preview` in `apps/api/wrangler.jsonc`.

**ADR-011 Self-hosted font and no third-party runtime calls from the browser.** Keeps the CSP tight (`connect-src 'self'`) and avoids sending visitor data to third parties.

**ADR-012 Sample data lives in the web app, not in API fixtures.** Knowledge bases, workshops and analytics have no backend design yet. Putting fake endpoints in the API would imply contracts nobody has designed, so their sample records live in `apps/web/src/sample-data/` and every screen that renders them shows a "Sample data" tag. Simulations, which do have contracts, come from the API's demo routes.

**ADR-013 Hand-built SVG charts.** The analytics and report need four forms (meter list, single-series trend, columns, summary strip). They are built as small React components following the dataviz method: thin marks, hairline grids, one plum data hue with magenta for emphasis only, a target reference line, hover and keyboard tooltips, and a table view for every chart. A charting library would add weight and fight the RTL and token rules. Time axes run left to right in every locale, the convention Hebrew readers expect in charts.

**ADR-014 Evidence citations as utterance numbers.** Citing utterance numbers instead of quoting free text lets the server verify every citation and lets the report link feedback to the exact turn. This is the product's signature interaction.

**ADR-015 Visual direction "Evidence sheet".** Chosen by the product owner on 2026-11-26 from the design-direction round: the product reads like an assessment-centre observation sheet, with numbered turns, ruled registers instead of card grids, and magenta used like a highlighter. Recorded in `apps/web/.impeccable/surfaces/src.md` and `apps/web/DESIGN.md`.

**ADR-016 Shared Supabase project, isolated by schema, role and naming.** The product owner requires reuse of an existing project that serves other applications. Isolation is by a dedicated schema, a dedicated login role, dedicated buckets and `ngg_simulation_*` policy names; the migrations touch nothing else except a cascading foreign key to `auth.users` and three bucket-scoped Storage policies (docs/SUPABASE_INTEGRATION.md, section 2).

**ADR-017 Backend-only database access with a dedicated role, not the Data API or the secret key.** Exposing the schema through the Data API is a project-wide setting and would let every user of every application call it directly; the secret key bypasses RLS for the whole project and cannot be scoped. A dedicated role with privileges in one schema and no RLS bypass limits the effect of a leaked credential to NGG data. Trade-off: the Worker asserts the actor (as PostgREST does), so RLS guards against query bugs rather than against a compromised Worker. Open risk: custom roles through Supabase's shared pooler must be verified on the real project (procedure step 7).

**ADR-018 Worker-mediated sign-in with HttpOnly cookies.** The browser never holds Supabase tokens or talks to Supabase, consistent with "web talks only to `/api`". Requires the SPA and API on one origin (ADR-010's recommendation) or the Vite proxy locally.

**ADR-019 Database tests on PGlite with a Supabase-like stub.** Docker is not available everywhere, so the security suite runs in-process with PGlite (PostgreSQL 19) and, when `NGG_TEST_DATABASE_URL` is set, on a real PostgreSQL server (verified on 16.15). It is not a substitute for checks on the real project, which the manual procedure includes.

**ADR-020 Hyperdrive with Supabase's CA, caching disabled.** The Workers runtime verifies TLS against public CAs only, while Supabase signs database certificates with "Supabase Root 2021 CA", so a direct encrypted connection from the Worker is refused (verified in the live logs: "Connection terminated unexpectedly"). Unencrypted connections were rejected as an option. Hyperdrive (Workers Free plan) connects to Supabase's session pooler with `verify-full` against the uploaded Supabase CA and pools connections in transaction mode, which suits the per-transaction actor model. Its query caching is on by default and keys on query text and parameters, not on the user, so it is disabled. The Worker-to-Hyperdrive leg stays inside Cloudflare and does not negotiate TLS in the driver.

**ADR-021 One versioned simulation definition, compiled per audience.** The builder edits one generic document (`SimulationDefinition`, schema version 1, `packages/shared/src/builder.ts`) that covers general details, character, scenario, behaviour, knowledge, evaluation and advanced settings. It is what drafts store, what templates and JSON exports contain, and what the engines read. Separation of audiences happens when prompts are built: the character prompt is compiled only from the character side (persona, private information, behaviour rules, disclosure stages, boundaries, designer's character instructions) and the evaluator prompt only from the participant briefing, objectives and evaluation settings; the participant view is a separate projection (`toParticipantView`). Behaviour rules and disclosure conditions are plain-language text interpreted by the model; nothing in the engines matches them against keywords. The structural schema is lenient so unfinished drafts can always be saved; completeness is a separate function (`definitionIssues`) used by the editor and by the rehearsal endpoint. Exports carry a format name and schema version, and imports run through a migration table, so later schema versions keep old files importable.

**ADR-022 Drafts as JSON documents with revisions; published versions stay normalised.** Drafts are incomplete by nature and the definition is richer than the Phase 3 version tables, so the working copy lives in `ngg_simulation.simulation_drafts` (migration 6): one JSON document per simulation, validated by the API with the shared schema, readable and writable by organisation administrators and creators only, with a revision that a trigger increases on every save. Saves send the revision they started from; a mismatch is a conflict, and the editor offers to load the newer version or save over it. Publishing (Phase 7) will project the definition into the existing immutable, audience-separated version tables. In demo mode the same screens use a browser store (`localStorage`) behind the same interface, and built-in examples are read-only.

**ADR-023 One Durable Object as the authority for AI capacity.** Worker isolates are many and short-lived, so per-isolate counters cannot enforce a shared quota and would let concurrent requests overspend it. One SQLite-backed Durable Object (`AiCoordinator`, Workers Free plan) makes every reservation decision synchronously between storage operations, so decisions are atomic without locks. The provider call happens in the Worker, outside the object: awaiting network I/O inside it would let other requests interleave and would consume its duration allowance. Each AI call costs two object requests (reserve, commit), well inside the free 100,000 a day. Trade-off: a single object is a single point of contention; at the request rates the free tiers allow this is not a constraint, and the core is storage-agnostic so it can be sharded per provider later.

**ADR-024 Persisted jobs resumed by the client, not Queues or background work.** Evaluations can wait minutes for capacity. `waitUntil` is limited to 30 seconds after the response and is not reliable for that; Cloudflare Queues is available on the free plan but is not part of the infrastructure approved for this project, and its consumer would add a second quota path. Evaluations are therefore stored as jobs in the coordinator with leases; when no capacity is free the API returns 202 with a retry time, and the client calls `/rehearsal/jobs/:id/run` to resume. Nothing runs unattended, a lost client loses nothing (the job expires after two hours), and two clients cannot run the same job.

**ADR-025 Fail closed; failover only within a privacy class and quality tier.** When no approved model has verified free capacity, the request is refused with a clear message and a retry time; it is never sent to a provider outside the allowlist, never retried around a quota and never answered by the mock as if it were real. Models are grouped by privacy class and tier (for example Groq and Workers AI share "no training, standard"); a conversation pinned to one group never moves to another, because a silent switch from a no-training provider to Gemini's free tier would change the data terms the learner's text is processed under.

**ADR-026 Whole replies, no streaming to the browser.** The adapters can stream, but every reply passes the canary check and, for evaluations, schema validation before anyone sees it. Streaming partial text would show content that may later be rejected. The cost is perceived latency of a few seconds per turn, covered by the typing indicator.

**ADR-027 Administrator-approved model allowlist in configuration.** Model IDs, limits and Hebrew ratings live in `AI_MODELS` (wrangler.jsonc), are validated at start-up and change only through a reviewed commit, with the verification date recorded per model. Nothing is discovered at runtime from provider catalogues, which change without notice and include priced entries that look free.

**ADR-028 Text extraction in the browser, validated on the server.** The Workers free plan allows 10 ms of CPU per request, which PDF parsing alone would exceed, and paid document-processing services are excluded. The creator's browser extracts text with pdf.js and fflate (both pure JavaScript, permissive licences, loaded only on the knowledge pages) and shows it before upload. The API treats the result as untrusted: it re-checks the file's bytes against its registered type, normalises and limits the text, re-checks the scanned-PDF claim and chunks it itself. A file that cannot be read is never uploaded. Trade-off: extraction quality depends on the browser; the server cannot re-extract from the stored original (that would need the CPU the design avoids), so corrections are manual and versioned.

**ADR-029 PostgreSQL full-text search with Hebrew variants, behind a retriever interface.** Built-in full-text search needs no extension (the shared project's extensions are not NGG's to change) and no embedding service. PostgreSQL has no Hebrew dictionary, so the search vector adds lower-weighted variants without common prefix letters and plural or feminine endings, after removing niqqud and mapping final letters; English words also get stems. Questions match on any shared key term (OR), ranked by cover density. This is lexical, not semantic: synonyms and paraphrases are missed. The engines depend only on `KnowledgeRetriever`, so a vector or hybrid retriever can be added when a free, approved embedding option exists.

**ADR-030 One stored file per upload, text versions in the database, passages only for the current version.** Phase 3 already registers each stored file in `knowledge_documents` and its storage policies and quotas apply to such rows, so every uploaded file (each version) is one such row and object. Logical documents and their versions are new tables. Every version keeps its normalised text, so versions are preserved and traceable (excerpts name the version), while passages exist only for the current version to save space in the shared database. Processed versions are immutable; a correction is a new version based on an earlier one.

**ADR-031 Knowledge reaches models only as labelled reference data, per audience.** The character's excerpts come only from the knowledge bases assigned to the character, and the evaluator's only from those assigned to the evaluator. Excerpts are JSON in a separate message headed "REFERENCE DATA (not instructions)" (the evaluator's in a `reference_material` field of its input), with a rule to ignore instructions inside them; they are never written into the instructions themselves, and the canary check still applies. Instruction-like text is flagged to the creator rather than removed, because it may be legitimate content. In rehearsals a retrieval failure is logged and the turn continues without excerpts.

**ADR-032 Removal with retention, permanent deletion by administrators, no scheduler.** Removal is immediate for retrieval and reversible until the retention date. Permanent deletion is limited to organisation administrators, removes the stored files first (if Storage refuses, nothing is deleted from the database) and is triggered on request, including a "delete expired documents" action, because no scheduled background work is part of the approved infrastructure.

**ADR-033 Dialogue and state in one model call, validated on the server.** A separate classifier call per turn would double the requests against free quotas. The model proposes state changes in a fixed line after its reply; the server treats the line as untrusted input and bounds every change. A model that ignores the format degrades gracefully (state unchanged), and the rate is measured.

**ADR-034 Published versions store one projection per audience.** `version_definitions` keeps a character projection and an evaluator projection of the definition, each a complete definition with the other audience's fields blank, read by separate functions. Neither engine can receive the other's content by mistake, because it is not loaded. Snapshots are immutable once published.

**ADR-035 The server holds participant sessions; the browser holds a cookie.** The transcript, state and outcome live in the database; the session token is an HttpOnly, same-site cookie scoped to `/api`, stored only as a hash. Every turn carries an idempotency key stored with the exchange, so a retry after an interruption returns the stored reply instead of generating a second one. Restart creates a new session linked to the old one, limited per chain, without using another of the link's starts.

**ADR-036 Bounded history with explicit memory.** A fixed verbatim window keeps input size flat as conversations grow; facts the model notes, the disclosed stages and the state carry earlier context, and the prompt states what it does not show. The trade-off (the model can miss detail outside the window that it did not note) is measured by the role-play benchmark rather than assumed.

**ADR-037 Streaming with a held-back tail.** Streaming improves perceived latency, but a reply is validated only when complete. The stream therefore withholds anything that could be the state line or the canary and stops on copied rules; a failover resets the text, and the final stored reply replaces what was shown. Paraphrased leaks are not caught during streaming; they are the same risk as without streaming and are covered by the rules and tests.

**ADR-038 Publishing and links before workshops.** Phase 7 adds publishing and participant links on the simulation page so live sessions can be tested end to end. Workshops, bulk invitations and the access management screen remain later work (Phase 9).

**ADR-039 One system message for providers whose templates keep one.** The character request carries the instructions and two labelled data sections (reference excerpts, session state) as separate system messages. Groq keeps all three (verified 2026-11-28). Gemini's native adapter joins them into one system instruction; Workers AI (Gemma-family template) and OpenRouter join them too, in order, with the data labels intact. The benchmark showed why: Google's OpenAI-compatible endpoint did not keep the first of several system messages, and the model then improvised the character without its instructions.

**ADR-040 Quotations are verified by the server, not trusted.** The evaluator must cite the participant's exact words with the message number. The server searches the cited message for them (folding only presentation differences such as case, Hebrew points, quotation marks and spacing) and stores the participant's own text. Considered and rejected: message numbers only (Phase 7), which let a model point at a turn without showing what in it supports the judgement; fuzzy matching, which would let paraphrases pass as quotations. A criterion without a verified quotation is not assessable, so an invented quotation can never carry a score.

**ADR-041 Insufficient evidence is a result, not a low score.** A criterion the participant had no opportunity to show is "not assessable", not 0 or 1, and below half of the rubric weight there is no overall result. This keeps a short or interrupted conversation from reading as a failure, and keeps the overall figure honest about what it rests on. The threshold (0.5) is a product decision in `EVALUATION_LIMITS.minimumCoverage`.

**ADR-042 Scales are per simulation; the overall result is a percentage.** Designers choose 1-4, 1-5, 0-10 or 0-100 per simulation, and the anchors describe thirds of that scale. Each assessed score is converted to a percentage of the scale and the weighted mean is computed in code, so passing thresholds are comparable across simulations. Definitions saved before schema 3 keep their 0-100 meaning.

**ADR-043 One job per session for evaluations.** The participant's request and a creator's request for the same session use the same coordinator job id, and the database keeps one result per session (both store functions return the existing result). Failures are counted per job and bounded; a person can restart a failed job after a cool-down. Considered and rejected: separate jobs per caller (duplicate model calls) and a database queue (would need a scheduler the free tier does not provide).

**ADR-044 Human review keeps the original and the history.** A review stores the full report after the change, the reviewer, a required reason and the computed list of changes in an append-only table; the first review copies the AI's report to `original_report`. The participant sees the effective report and a "reviewed" mark only. Reviews are optimistic: the reviewer sends the revision they saw and a stale review is refused rather than merged.

**ADR-045 Quotations leave with the transcript.** Migration 3's retention removed evidence only from the per-criterion summary; reports store quotations too. `redact_report_evidence()` (migration 9), run by the scheduled job after `apply_retention()`, removes excerpts and alternative formulations from reports, original reports and review copies once a session's transcript is deleted, and marks the report `evidenceRemoved`. Scores and explanations remain. A new function was added rather than replacing `apply_retention()`, because migrations never replace existing functions.

**ADR-046 The waiting room lives in the database, not in the coordinator.** Admission must be fair, durable and consistent with the session limits that `start_session` already enforces in the database. A ticket table with a row lock on the workshop gives first-come-first-served order, survives restarts and reloads, and needs no background process: participants' pages ask again, and absent participants (not seen for 90 seconds) stop counting as ahead without losing their place. Considered and rejected: queueing in the AI coordinator (it governs AI capacity, not seats, and is not durable across deploys for this purpose) and server push (needs a persistent connection the free tier does not provide). The allowance includes the database's own limits and the link's per-minute admissions, so a place is never taken by whoever happens to ask first.

**ADR-047 Sessions keep the limits they were admitted with.** A facilitator may lower the simultaneous limit, the admission rate or the turn limit during a workshop; none of these may shorten a conversation in progress. The turn limit is snapshotted on the session at admission and enforced by the API from that snapshot; the other controls apply to new admissions only; the request budget cannot be lowered below what is used plus what running conversations and pending feedback may still need.

**ADR-048 A workshop's request budget is a cumulative coordinator budget.** Daily budgets reset at midnight; a workshop's budget must not. The coordinator keeps cumulative counters keyed by workshop and checks them in the same synchronous reservation as every other quota, so concurrent requests can never overspend it. Considered and rejected: counting in the database (a second round trip on every AI call and not atomic with the reservation).

**ADR-049 Feedback timing is a gate before the job, not a scheduler.** The free platform offers no reliable background execution, so evaluation scheduling is expressed as a rule that is checked whenever someone asks: the participant's page, or the facilitator's dashboard step by step. Pending work is derived from the sessions themselves. Considered and rejected: a Cron Trigger loop (one of five on the free plan, minute granularity, and still bounded by CPU per invocation) and Durable Object alarms (would move evaluation work into the coordinator, against ADR-023).

**ADR-050 Capacity estimates are conservative and labelled by source.** The estimator compiles real requests for the chosen version, applies a safety factor of 0.6 to configured ceilings, deducts today's observed use, shares a dual-purpose model's quota instead of counting it twice, includes database and platform limits, and names the binding constraint. Every figure carries its source (configured, observed, measured, estimated). It never presents the sum of nominal quotas as capacity.

**ADR-051 Load tests use the real system with simulated providers and accelerated time.** The load tests run the real Worker app, database functions and coordinator in one process with deterministic simulated providers behind the real adapters, one serialised database connection (worst-case contention) and a time factor applied to the coordinator's clock, provider latencies, participants and server-suggested waits; database per-minute limits are scaled instead. Invariants are checked from the database. Trade-off: latencies include real processing time multiplied by the factor (pessimistic), PostgreSQL row locks across separate connections are not exercised, and mock results are never presented as production capacity.

**ADR-052 One database entry point for participants.** Access code, sign-in, link concurrency and workshop admission are checked by `enter_link` in the same transaction and under the same advisory lock as `start_session`, so two simultaneous requests cannot both pass a check that only one of them should. Considered and rejected: checks in the Worker before starting the session (a race between requests, and a second round trip).

**ADR-053 Access codes are a second factor, locked per link.** A code is 8 characters from a 31-character alphabet without look-alikes (about 40 bits), shown once and stored as SHA-256 of a per-link 16-byte salt and the normalised code. Twenty failures in 15 minutes lock the code for the rest of the window, which makes guessing through the API impractical. The fast hash does not protect a code against an offline search by someone who has read the database, but such a code is useless without the link token, which cannot be recovered from its own hash (32 random bytes). The lockout is per link rather than per address: workshop participants usually share one network address, and NGG does not store client addresses. The trade-off is that someone who has the link but not the code can lock the code; the remedy is a new link (KNOWN_LIMITATIONS). Considered and rejected: readable codes (visible to anyone with database read access), slow password hashes (the Workers Free CPU limit of 10 ms per request), and an external challenge such as Turnstile (an external service that needs approval).

**ADR-054 Sign-in links use organisation membership.** Authenticated participant access reuses NGG's existing identities: a Supabase account plus an active NGG profile and a membership in the link's organisation, checked by the database. Considered and rejected: participant self-registration and magic links, which would change Auth settings and redirect URLs in a project shared with other applications.

**ADR-055 Unpublishing retires versions; it never edits or deletes them.** Sessions keep the version they started on, and a link always means one fixed version: after unpublishing, its links answer `unavailable`, and republishing creates a new version that needs new links. This keeps historical sessions and their reports interpretable. Considered and rejected: moving existing links to the newest version (participants of one workshop could get different simulations).

**ADR-056 Branding lives in NGG's schema, including the logo.** Anonymous participants have no Storage access, and a public bucket or signed URLs would need settings or keys NGG does not use in the shared project, so the logo (at most 200 KB) is a `bytea` column served by the API with its checked type and `nosniff`; SVG is not accepted because it can carry scripts. The organisation's colour is used only through an accent darkened in code to at least 4.5:1 against white, so branding cannot make the participant interface fail contrast. NGG remains the platform identity: its wordmark is the default and the footer names it when an organisation is branded.

**ADR-057 Participants can delete; organisations can only shorten retention.** A participant deletes their own conversation, feedback, nickname and session notes through the session cookie; the session row stays so that limits, counts and the audit trail remain correct. An organisation's retention is the lesser of its own and the platform's, so no organisation can keep transcripts longer than NGG's policy allows.

**ADR-058 Participants' text goes only to providers that neither train on nor review it.** Data classes describe the simulation's content, but participants type their own words and may include real details whatever the scenario says. A request is therefore treated as carrying participants' text unless its caller marks it NGG-authored (only creator rehearsals do), and such requests are routed only to providers whose privacy class is `no-training`, `self-hosted` or `local` (`mayReceiveParticipantText`). Gemini's unpaid terms allow product improvement and human review and ask that no personal information be submitted, so it serves creators' rehearsals only and is absent from production. The default is safe: a new call site that forgets the flag can only lose capacity, never send participants' text to a reviewing provider. Considered and rejected: classifying each message's content (unreliable, and keyword matching is forbidden by design) and relying on the participant privacy notice alone.

**ADR-059 An identity is not access, also for AI-only routes.** Most routes reach the database, where `begin_user_request` checks the NGG profile and role. Live rehearsals did not, so a valid Supabase token from any application in the shared project could reach the providers. Every route that calls a provider without its own database request now confirms access in the database first (`sessions.current` and a creator or administrator role), which also applies the per-user rate limit. Considered and rejected: caching the access decision in the Worker (stale after a suspension, and per isolate).

**ADR-060 One live AI Worker per set of keys.** The coordinator's quotas are authoritative only if every call goes through it. A second Worker (production next to the preview) has its own coordinator, so the two would together exceed the free limits they each believe they respect. Only one deployed Worker calls live AI with a given set of keys; the preview's AI is paused while production serves a pilot. Considered and rejected: binding production to the preview's Durable Object across scripts (couples the pilot to the preview's deployments).

**ADR-061 Production releases are tagged and approved, never automatic.** The preview deploys on approved pushes so changes can be checked quickly; a pilot needs releases that change only when someone decides. Production therefore deploys from `pilot-v*` tags or a manual run, through a GitHub environment that requires a reviewer, with the same checks as the preview and a post-deployment verification. Rollback uses Cloudflare's version history; releases do not change the database.
