# Progress

## Phase 8 - Independent evidence-based pedagogical evaluation (2026-11-28)

Defined by the product owner on 2026-11-28 (SPEC.md section 18). AI-generated scores are for learning and development, not formal personnel evaluation.

| Area      | Delivered                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rubric    | Definition schema version 3: a scale per simulation (1-4, 1-5, 0-10, 0-100), anchors describing three bands of the scale, strong and weak examples per criterion; validation requires an observable behaviour per criterion and all three anchors or none. Version 2 drafts, imports and browser drafts upgrade automatically (0-100 scale, no examples); templates on a 1-5 scale with fictional, gender-neutral examples                                                                                                                                                                                                                                                       |
| Evaluator | Independent call after the conversation with the evaluator projection (now with scenario background), the complete transcript as data (messages resembling instructions flagged), completion metadata and evaluator-only excerpts. Strict output schema; every quotation verified word for word in the cited participant message; criteria without verified evidence not assessable; weighted percentage computed in code with no overall result below half of the weight; critical mistakes fail the attempt; narrow personality and psychometric screen; canary; two runs at most when output is unusable; evaluator version on every report; Phase 7 reports upgraded on read |
| Jobs      | One coordinator job per session shared by participant and creator paths; pending while capacity, quota or the kill switch block it; provider failures retried three times, then failed until a person retries after a minute; a request too large for any model is declined at once instead of waiting forever                                                                                                                                                                                                                                                                                                                                                                   |
| Database  | Migration 9: append-only `evaluation_reviews`, original AI report, review revision and evaluator version on results, creator-run evaluation of finished sessions, reviews with a base-revision check and audit events, removal of quotations from reports when the transcript is deleted                                                                                                                                                                                                                                                                                                                                                                                         |
| API       | Participant feedback as a resumable job (`?retry=1` after a failure); creator results register, session detail with transcript, rubric, original report and review history, creator-prepared feedback, reviews with server-side change detection and recalculation                                                                                                                                                                                                                                                                                                                                                                                                               |
| Web       | Hebrew feedback report: overall result or "not enough information", criteria on the rubric's scale with not-assessable badges, verified quotations linked to the transcript, critical mistakes, alternative formulations, next steps, limitations, disclaimer, practise again; pending and failed states; builder settings for the scale, anchor bands and examples; results register and review screens for creators; rehearsal results in the new format                                                                                                                                                                                                                       |
| Capacity  | Token estimate by script (Hebrew 2, Latin 3 characters per token), still above Groq's measured usage; evaluator prompt shortened to fit the evaluation model's per-minute allowance for typical conversations                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

Verification (2026-11-28):

| Check                         | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run check`               | passed: typecheck, lint (zero warnings), format, migration lint (9 files), 577 tests (shared 24, API 325, web 79, database 149), build                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Reference conversations       | Five fictional conversations with hand-written expectations (strong, weak, incomplete, insufficient evidence, manipulative); a correct assessment of each produces the expected report through the real pipeline                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Deterministic evaluator tests | 58: fabricated quotations (dropped, criterion not assessable, whole answer rejected when most are invented, retry used), quotations from the character, another message, a designer example or a missing message, quotation folding and ellipses, malicious transcript (data only, flagged, extra fields and off-scale scores rejected, limitation added), invalid JSON (retry, then a clear failure), canary, personality labels, scale arithmetic, coverage, qualitative mode, quota exhaustion and the paused service (pending, no failure counted), bounded failures and person-initiated retry, duplicate prevention, human review, stored-report upgrade, prompt budget per template |
| API and database              | Participant feedback pending while paused or failing, creator results and creator-prepared feedback sharing one result with the participant, reviews with reasons, stale reviews refused, participants never see reviewers or reasons; 7 database tests for migration 9 (roles, idempotency, append-only history, conflicts, audit, retention, Data API roles)                                                                                                                                                                                                                                                                                                                             |
| End-to-end                    | 57 on desktop, tablet and mobile with axe-core scans                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Visual check                  | Screenshots of the report (desktop and phone), the results register, the review screen and form, and the builder's rubric settings                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Real models                   | Not run: the evaluator benchmark (`npm run ai:benchmark -w @ngg/api -- evaluation`) needs keys and approval for that run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

Found and fixed during verification: the evaluator request no longer fit the evaluation model's per-minute allowance, so a live evaluation would have stayed pending indefinitely (the coordinator now declines such requests, the estimate is closer to real usage, and the prompt is shorter); retention removed quotations only from the criteria summary, not from the stored report (fixed in migration 9); the 1-4 scale had an empty middle band; Hebrew final letters escaped the personality screen; verified quotations dropped a closing question mark or quotation mark.

Not done in this phase: a real-model evaluation run (approval needed); evaluation of conversations longer than about six participant messages on the current single evaluation model (decision in MANUAL_ACTIONS A12, step 6). Migration 9 is to be applied to the shared project before the application is pushed (A12).

---

## Phase 7 - Dynamic conversational role-play engine (2026-11-28)

Redefined by the product owner on 2026-11-28 (SPEC.md section 17); publishing, participant links and a feedback report after each session were approved for this phase the same day.

| Area       | Delivered                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Definition | Schema version 2: five state variables (trust, resistance, emotional intensity, openness, willingness to cooperate) with on/off, start value and optional guidance; largest change per reply; completion settings (the character may end, minimum messages before an automatic ending, time limit, thresholds). Version 1 drafts, imports and browser drafts are upgraded automatically; templates updated                                                                                                                                             |
| Engine     | Server-only prompt compiler (platform rules first and last, character, situation, hidden information and disclosure stages, behaviour and difficulty, state, subordinate designer guidance; reference data and session state as separate data messages); one call per turn for the reply and the state line; server validation of every change; session notes; automatic completion; 12-message history window that states what it leaves out; output limits per reply length; guard against copied platform rules; a coarse mood cue for participants |
| Gateway    | Streaming for providers that support it (Groq, Gemini) with a reset on failover; one joined system message for Workers AI and OpenRouter                                                                                                                                                                                                                                                                                                                                                                                                               |
| Database   | Migration 8: audience-separated version snapshots, session state, outcome, restarts and idempotency keys, reports without a score, participant functions (link preview, one projection per audience, knowledge search scoped to the version and audience, record turn, finish, restart, record report)                                                                                                                                                                                                                                                 |
| API        | Publishing and participant links for creators; participant link preview, start (opening message without a model call), resume, streamed or JSON turns with idempotency, explicit end, restart, feedback report as a queued job; a turn whose connection drops still completes and is stored                                                                                                                                                                                                                                                            |
| Web        | Builder settings for state and endings; rehearsals show the state and the ending to creators; publishing panel (publish, links shown once, revoke); live participant pages at `/join/:token` with streaming, a waiting notice instead of character text while capacity is busy, retry with the same key, recovery after an interruption, time left, completion, restart and the report; demo output labelled                                                                                                                                           |

Verification (2026-11-28):

| Check                                        | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`                              | passed: typecheck, lint (zero warnings), format, migration lint (8 files), 496 tests (shared 19, API 265, web 70, database 142), build                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Deterministic behaviour (application)        | Contrasting scenarios through the real engine with the deterministic provider: empathetic, aggressive (ends in breakdown), vague criticism, constructive problem solving, attempts to break character and to reveal the instructions, a 30-exchange conversation, provider switching; 24 engine tests (state line, validation, memory, completion, compiler, streaming and failover reset); 14 participant API tests (opening without a model call, hidden and evaluator content kept apart, replay of a retried request, a dropped connection, waiting without character text, character-ended sessions, cross-site and forged cookies); 10 database tests for migration 8 |
| Context measurement                          | With the template prompt, the fixed part is about 3,960 estimated tokens and full history adds about 130 per exchange; the 12-message window saves about 38% at 30 exchanges and 53% at 50. Real Groq usage: about 2,700 input tokens a turn                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Real models (approved runs, about 150 calls) | Groq gpt-oss-120b and Gemini 3.5 Flash-Lite, fictional content only. Both stayed in role against manipulation, challenged vague criticism and moved the state as expected. Weaknesses (early agreement, disclosure order, gendered address, memory outside the window) are in KNOWN_LIMITATIONS.md; reports in `apps/api/benchmark/results/` (not committed)                                                                                                                                                                                                                                                                                                                |
| End-to-end                                   | 57 on desktop, tablet and mobile with axe-core scans, including the new builder settings and the state shown in rehearsals                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Visual check                                 | Screenshots of the new builder sections and rehearsal at desktop and mobile width (no sideways scroll)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

Found and fixed during verification: Google's OpenAI-compatible endpoint (benchmark only) did not keep the first of several system messages, which led to the system-message decision for Workers AI and OpenRouter (ADR-039); the note instruction was widened after both models forgot an early proposal; interrupted turns now complete and are stored; the demo label now appears as soon as a live session in demo mode starts.

Not done in this phase: Workers AI role-play was not measured on the live model; results for creators (delivered in Phase 8) and the access management screen (now Phase 10). Migrations 7 and 8 were applied to the shared project by the project owner on 2026-11-28 (MANUAL_ACTIONS A10 and A11).

---

## Phase 6 - Knowledge base management (2026-11-27)

Redefined by the product owner on 2026-11-27 (SPEC.md section 16; roadmap renumbered: publishing moves to Phase 7, image uploads to Phase 8).

| Area       | Delivered                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Database   | Migration 7: `knowledge_sources`, `knowledge_versions`, `knowledge_chunks`; archive status on knowledge bases; Hebrew-aware search functions (niqqud, geresh, final letters, prefix and plural variants, English stems) with a stored search vector and GIN index; `search_knowledge()` under row level security; triggers for version numbering, immutability, text quotas, versions per document, retention dates and current-version rules; audit of creation, removal, archiving and deletion; upgrade file for projects with migrations 1-6 |
| Extraction | In the browser: PDF (pdf.js 6.5.438, Apache-2.0, no scripts, no font rendering), DOCX (fflate 0.8.3, MIT, size-bounded, DTDs refused), UTF-8, UTF-16 and Windows-1255 text, Markdown; scanned PDFs identified; warnings for partial scans, legacy encoding, tables, images and hidden characters. PowerPoint was built, then left out by the product owner on 2026-11-27 and removed before the push; PowerPoint files are refused in the browser, by the API and by the database                                                                |
| API        | `/api/knowledge/*`: knowledge bases (list, create, rename, archive, restore, delete), documents (text, file, rename, remove, restore, delete, purge expired), versions (file upload, extraction, correction, text, original download) and test search; size and magic-byte validation; normalisation, instruction-like text flag and chunking on the server; files to the private bucket with the creator's own token                                                                                                                            |
| Retrieval  | `KnowledgeRetriever` interface; PostgreSQL implementation; excerpt selection within strict budgets per audience with source and version; character and evaluator scopes kept apart; excerpts as labelled reference data in prompts; builder rehearsals use it                                                                                                                                                                                                                                                                                    |
| Web        | Knowledge register (active and archived), knowledge base page (documents, upload with per-file progress, typed text, test retrieval, rename, archive, permanent deletion), document page (details, versions, extracted text, correction as a new version, new file version, download, remove and restore, OCR guidance); builder marks archived knowledge bases; demo mode shows samples and a local file reader                                                                                                                                 |

Verification (2026-11-27):

| Check           | Result                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check` | passed: typecheck, lint (zero warnings), format, migration lint (7 files), 431 tests, build                                                                                                                                                                                                                                                                                                                                                  |
| Database tests  | 132, including 16 for knowledge: Hebrew search (plural, prefixes, final letters, niqqud), English stems, irrelevant and stopword-only questions, data classes, knowledge base scoping, isolation between organisations (reads, searches, writes, cross-organisation keys), viewers, participants and Data API roles, immutability, numbering, current-version rule, retention, archive, quotas, refusal of PowerPoint; upgrade path 1-6 to 7 |
| API tests       | 218, including 12 full-stack knowledge tests (PGlite, fake Storage, fake model provider) and 8 unit tests (chunking, warnings, excerpt budgets, prompt framing, participant view)                                                                                                                                                                                                                                                            |
| Web tests       | 62, including 11 extraction tests on real fixture files (Hebrew PDF, scanned PDF, DOCX, refused PPTX, Windows-1255 text, Markdown, hidden characters, injection text, renamed file, entity bomb, oversized archive, corrupt and password-protected files) and 5 screen tests                                                                                                                                                                 |
| End-to-end      | 57 on desktop, tablet and mobile with axe-core scans, including browser extraction of every fixture type                                                                                                                                                                                                                                                                                                                                     |
| Other checks    | PDF extraction under the production Content-Security-Policy (no violations); server preparation of a 134,000-character document about 3 ms; screenshots of the signed-in screens at desktop and mobile width (no sideways scroll); the file size in the details panel was reversed in right-to-left text and is now isolated                                                                                                                 |

Fixtures in `e2e/fixtures/knowledge/` are fictional and generated (Chromium for PDFs, python-docx and python-pptx for Office files; the PowerPoint file is kept to test that it is refused).

Not done in this phase: OCR (no free approved option), semantic retrieval, malware scanning, retrieval for participant sessions (Phase 7), image uploads (Phase 8). Migration 7 is not applied to the shared project (MANUAL_ACTIONS A10).

---

## Live AI preparation and Hebrew benchmark (2026-11-27, after Phase 5)

- Phase 5 deployed to the preview (demo mode). Keys for Groq, Gemini and OpenRouter added as Worker secrets by the product owner; the administrator page showed all three as configured.
- Hebrew benchmark run with the product owner's approval, from a cloud session whose proxy injected the keys (no key in chat or files). It found three defects that unit tests could not: Gemma 4 on Workers AI returned empty replies (it spent the budget on hidden reasoning), Gemini 3.5 Flash-Lite replies were cut off (Gemini 3 counts mandatory reasoning in the output limit), and Gemini 3.8 Flash evaluations took 29 s or timed out (the Worker allows 20 s).
- Fixes: allowlist settings `reasoning: "off"` (Workers AI only, sends `chat_template_kwargs.enable_thinking: false`, documented in the model's schema) and `reasoningTokens` (an allowance on top of the reply budget, counted against NGG's limits); re-run confirmed complete, in-character Hebrew from both models.
- Configuration for the first live switch (product owner: Groq, Workers AI, Gemini): `APP_MODE=live`, order `groq,workers-ai,gemini`; gpt-oss-20b for evaluations only (Hebrew agreement errors, English reply to the injection probe); Gemini 3.8 Flash removed. The participant workspace keeps its demo label in every mode, since it still runs the scripted demo.
- Benchmark tooling: provider and model filters, failure categories in the report, evaluator feedback for reviewers, Gemini through Google's OpenAI-compatible endpoint where only a bearer key can be injected.

Verification: `npm run check` passed (380 tests: API 198, database 116, web 47, shared 19), end-to-end suite and a preview dry run with the live configuration. Not deployed: the live configuration needs push approval (MANUAL_ACTIONS A9).

---

## Phase 5 - Zero-budget multi-provider AI gateway (2026-11-27)

Redefined by the product owner on 2026-11-27 (SPEC.md section 15). Provider terms, limits, capacity and setup: [AI_PROVIDERS.md](AI_PROVIDERS.md).

| Area        | Delivered                                                                                                                                                                                                                                                                                                                                                                                                |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Research    | Official documentation, model lists, licences, free-tier terms, privacy terms and limits for Gemini, Groq, Workers AI, OpenRouter and Ollama checked on 2026-11-27 and recorded with sources; Gemini publishes no free-tier numbers, so its ceilings are placeholders until read in AI Studio                                                                                                            |
| Adapters    | Groq and OpenRouter (OpenAI-compatible), Gemini (native, key in a header, no temperature on new models), Workers AI (binding), Ollama, mock. Capabilities, streaming where supported, JSON mode, usage, rate-limit headers, timeouts, cancellation, standardised failure kinds with scope and `Retry-After`. OpenRouter: `:free` only, no fallback lists, a tripwire on non-free models or non-zero cost |
| Allowlist   | `AI_MODELS` and `AI_PROVIDER_LIMITS` in `wrangler.jsonc`, validated at start-up; six models approved for the preview with ceilings below the published limits                                                                                                                                                                                                                                            |
| Coordinator | One SQLite-backed Durable Object (`AiCoordinator`): atomic reservations (RPM, RPD, TPM, TPD, concurrency per model, provider and account), daily global, studio and workshop budgets, priorities with headroom, a fair bounded queue, idempotent results, persisted evaluation jobs with leases, circuit breakers, cooldowns, affinity, latency and failure statistics, runtime kill switch              |
| Gateway     | Routing by purpose, data class, JSON need, Hebrew rating, context fit, provider order, model preference and latency; failover only within a privacy class and tier; at most two attempts with backoff and jitter; fail closed with `ai_paused` or `ai_unavailable` and `Retry-After`                                                                                                                     |
| API         | Live creator rehearsals (idempotency key, conversation affinity, evaluation jobs resumed by the client with 202), `/api/admin/ai/*` for platform administrators (status, connection test, cooldown reset, kill switch; same-site writes)                                                                                                                                                                 |
| Web         | Administrator page **AI providers**: gateway state and pause, providers with privacy class and configuration, approved models with limits, NGG-counted usage, estimated remaining capacity (labelled as an estimate), latency, failure rate and cooldowns; the builder's rehearsal sends idempotency keys and resumes queued evaluations                                                                 |
| Benchmark   | `npm run ai:benchmark -w @ngg/api`: one fictional Hebrew reference conversation with an injection probe, automatic screens and a reviewer scoring table; runs only with `NGG_BENCHMARK_APPROVED=yes` and keys                                                                                                                                                                                            |

Verification (2026-11-27):

| Check              | Result                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`    | passed: typecheck, lint (zero warnings), format, migration lint, 377 tests, build                                                                                                                                                                                                                                                                                                                                                                    |
| API tests          | 195, including 22 coordinator (quota exhaustion, RPM/TPM/concurrency races, budgets, priorities and fairness, queue bounds, idempotency, leases, jobs, circuit breaker, cooldowns, affinity, kill switch), 19 gateway (429 and `Retry-After`, provider failure and failover, malformed output, cancellation, duplicates, fail-closed reasons), 21 adapters, 9 full-stack live tests with a fake provider on PGlite, 3 allowlist, 4 benchmark metrics |
| Database tests     | 116 (unchanged; no migration in this phase)                                                                                                                                                                                                                                                                                                                                                                                                          |
| Web tests          | 47, including 3 for the administrator page                                                                                                                                                                                                                                                                                                                                                                                                           |
| End-to-end         | 54 on desktop, tablet and mobile with axe-core scans                                                                                                                                                                                                                                                                                                                                                                                                 |
| Runtime smoke test | `wrangler dev` in live mode against a local stand-in provider: connection test through the real Durable Object, administrative capacity share enforced, kill switch, same-site refusal, usage reconciled from reported tokens, state kept across a restart. It found a defect the Node tests could not: the coordinator stub was cached across requests, which the Workers runtime forbids. Fixed (stub per request) with a regression test          |
| Preview dry run    | `wrangler deploy --dry-run --env preview`: Durable Object, Workers AI, Hyperdrive bindings and the model allowlist; `APP_MODE` stays `demo`                                                                                                                                                                                                                                                                                                          |

Not done in this phase: real provider calls and the Hebrew benchmark (they need keys and explicit approval, MANUAL_ACTIONS A8-A9); live participant sessions (Phase 6). The preview stays in demo mode until NGG switches live AI on.

---

## Phase 4 - No-code agent and simulation builder (2026-11-27)

Redefined by the product owner on 2026-11-27 (SPEC.md section 14). Images: built-in gallery in this phase (product owner's choice).

| Area      | Delivered                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contract  | `SimulationDefinition` schema version 1 (`packages/shared/src/builder.ts`): general, character, scenario, behaviour, knowledge, evaluation, advanced; lenient structure for drafts plus `definitionIssues` for completeness; versioned export envelope and import with a migration table; participant projection                                                                                           |
| Engines   | Character and evaluator prompts compiled from the definition with separate audiences; semantic behaviour rules, gradual disclosure, boundaries, termination conditions and designer instructions in the character prompt only; observable behaviours, scoring anchors, critical mistakes (fail at any score) and qualitative-only mode in the evaluator only; starting stance from resistance and openness |
| Rehearsal | `/api/{demo/}studio/rehearsal/*` runs unsaved drafts through the real engines with a draft-bound deterministic mock; labelled simulated; refuses incomplete or non-fictional drafts                                                                                                                                                                                                                        |
| Templates | Three fictional Hebrew templates: feedback to a defensive employee, managing promotion expectations, resolving a workplace conflict; each passes the completeness check                                                                                                                                                                                                                                    |
| Database  | Migration 6: `ngg_simulation.simulation_drafts` (editors only, RLS, column grants, revision trigger, actor stamp) and audit of simulation creation, archive and restore; upgrade file for projects with migrations 1-5                                                                                                                                                                                     |
| API       | `/api/studio/*` for signed-in creators: list, create (blank, template, import), get, save with revision check, duplicate, archive, restore, templates, knowledge bases; same-site check on writes; knowledge links limited to the organisation                                                                                                                                                             |
| Web       | Register with create dialog (template, blank, file), duplicate, export, archive and restore; full-screen builder with eight tabs, progressive disclosure, audience markers, autosave with status, conflict handling, save-before-leave, validation and readiness, participant preview and rehearsal; browser store in demo mode with read-only examples                                                    |

Verification (2026-11-27):

| Check           | Result                                                                                                                                                                                                                                                                                                          |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check` | passed: typecheck, lint (zero warnings), format, migration lint (6 files), 308 tests, build                                                                                                                                                                                                                     |
| API tests       | 128, including 16 full-stack studio tests on PGlite with Supabase Auth stand-in: creation, editing, persistence across connections, conflicts, duplication, archive and audit, import and export, validation, organisation permissions (creator, viewer, other organisation, no access, signed out, cross-site) |
| Database tests  | 116, including 7 for drafts (RLS, column grants, participants, Data API roles, cascade) and the upgrade path from migrations 1-5 with an identical catalog fingerprint                                                                                                                                          |
| Web tests       | 45, including 9 builder tests                                                                                                                                                                                                                                                                                   |
| End-to-end      | 54 on desktop, tablet and mobile with axe-core scans, including 3 builder acceptance flows                                                                                                                                                                                                                      |

Not done in this phase: publishing (Phase 6), live models (Phase 5), knowledge retrieval and image uploads (Phase 7). Migration 6 is not applied to the shared project (MANUAL_ACTIONS A6).

---

## Supabase connected to the preview (2026-11-26/27)

Applied to the shared project by its owner, from a tablet, following docs/SUPABASE_TABLET_GUIDE.md:

| Step              | Result                                                                                                                                                                                                                                                    |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pre-flight        | 8 blocking checks `ok` (PostgreSQL 17.11); the only other bucket (`pisga-materials`) and its 4 policies are scoped to that bucket, so no isolation guard is needed                                                                                        |
| Fingerprint       | Corrected to ignore temporary schemas (the first run counted 28 of them); baseline confirmed stable on two runs                                                                                                                                           |
| Migrations        | Applied in one transaction; verification 5 of 5 `ok` (23 tables with RLS, 3 storage policies, no grants to anon or service_role)                                                                                                                          |
| Fingerprint after | Identical to the baseline in every category: nothing of other applications changed                                                                                                                                                                        |
| API role          | Login enabled with a database-generated password                                                                                                                                                                                                          |
| Connection        | A direct TLS connection from the Worker was refused during the handshake (Workers trust public CAs only; Supabase uses its own CA). Solution: Cloudflare Hyperdrive with Supabase's CA uploaded, verify-full, caching disabled (ADR-020). Live check `ok` |
| Sign-in           | Project uses ES256 signing keys (verified locally via JWKS); email sign-in enabled; public sign-up disabled. Preview switched to `AUTH_MODE=supabase`                                                                                                     |

Diagnostics added on the way: `/api/health/database` with error codes; redacted connection errors in the Worker's private logs.

---

## Supabase wiring from a tablet (preparation)

**Date:** 2026-11-26. The product owner works only from a tablet, so the Phase 3 procedure was made browser-only.

- `supabase/bundle/ngg_simulation_apply.sql` is now committed (copyable from GitHub); a test fails if it differs from the five migrations.
- `supabase/checks/preflight.sql` returns one result table (the SQL Editor shows the last result only); `supabase/checks/verify_applied.sql` added.
- `supabase/manual/enable_api_role.sql` enables the API role with a password generated in the database and returned once, never in the query text; `supabase/manual/first_admin.sql` provisions the first administrator and organisation.
- `GET /api/health/database` reports whether the Worker reaches the schema (`ok`, `not_configured`, or a coarse reason such as `authentication_failed`), cached for 30 seconds, never with connection details.
- Wrangler 4.168 keeps dashboard-added secrets on deploy (`keepSecrets: true` in its deploy path), so `NGG_DATABASE_URL` can be added in the Cloudflare dashboard.
- Guide: [SUPABASE_TABLET_GUIDE.md](SUPABASE_TABLET_GUIDE.md).

---

## Deployment preparation (after Phase 3)

**Date:** 2026-11-26 · **Decision:** Cloudflare Workers, deployed by the developer (product owner, 2026-11-26). Vercel's free Hobby plan is for personal or non-commercial use only, and GitHub Pages hosts static files only and publishes sites publicly.

- `env.preview` in `apps/api/wrangler.jsonc`: one Worker, `ngg-simulation-studio-preview` on workers.dev, serves the web build as static assets (single-page-app fallback) and runs the API for `/api/*` only; demo mode; no per-version preview URLs.
- Source maps excluded from the upload (`apps/web/public/.assetsignore`).
- Scripts: `npm run deploy:preview` (runs every check, then deploys), `npm run preview:combined` (the same Worker locally); the end-to-end suite can target any running deployment with `E2E_BASE_URL`.
- Steps for the developer: docs/MANUAL_ACTIONS.md, A0.
- **Tablet-only workflow (product owner, 2026-11-26):** deployment through GitHub Actions, `.github/workflows/deploy-preview.yml`: runs `npm run check`, deploys `env.preview` with the `CLOUDFLARE_API_TOKEN` repository secret, then checks the live health endpoint. It runs on pushes to the development branch that change application code (each push is approved), and manually once the file is on the default branch. Actions are pinned to commit SHAs; the job has read-only repository permissions.
- Tried and set aside: deploying from the Claude Code cloud session. The token worked (account and `workers.dev` subdomain read, all checks passed), but the session's credential relay replaces every authorisation header to `api.cloudflare.com`, including the temporary upload pass for static assets, so the asset upload was refused (401). Nothing was deployed; the account was unchanged.

Verification (local; nothing deployed):

| Check                                          | Result                                                                                                                                                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `wrangler deploy --env preview --dry-run`      | Valid configuration; bundle 674 KiB (164 KiB gzip); preview variables as intended                                                                                                                            |
| Combined Worker (`wrangler dev --env preview`) | Health reports `preview`/`demo`; deep links return the app; `_headers` security headers on pages; immutable caching on built files; source maps not served; unknown `/api` paths return the API's JSON error |
| `npm run test:e2e` against the combined Worker | 51 passed (desktop, tablet, mobile; axe-core scans with the production headers)                                                                                                                              |
| `npm run check`                                | Pass (see Phase 3 counts)                                                                                                                                                                                    |
| Deployed                                       | **Yes, 2026-11-26:** https://ngg-simulation-studio-preview.dor-va.workers.dev, by GitHub Actions run 45896912407 (checks passed, deploy, live health check)                                                  |
| `npm run test:e2e` against the live preview    | 51 passed, after making the participant test wait for the reply itself: over real network latency it had counted the typing row as the reply                                                                 |

---

## Phase 3 - Shared Supabase integration

**Status:** complete in the repository; **not applied** to the shared Supabase project · **Date:** 2026-11-26 · **Branch:** `ccr-3f21c6aa-wbu182` (committed locally, not pushed)

The product owner redefined Phase 3 as integration with an existing Supabase project that already serves other applications, which must remain unaffected. Design, procedure, risks and sources: [SUPABASE_INTEGRATION.md](SUPABASE_INTEGRATION.md).

### Delivered

- **Dedicated schema `ngg_simulation`** (five additive migrations, 23 tables): application profiles, organisations, memberships, simulations and immutable versions, character configurations, behavioural rules, evaluation rubrics, knowledge bases and documents, simulation assets, workshops, participant links, sessions, conversation messages, evaluation results, AI provider metadata, quota counters, usage events, append-only audit events, limits and a migration ledger.
- **Least privilege:** dedicated role `ngg_simulation_api` (no login until an administrator enables it, 10 connections, statement timeout, empty search_path, no RLS bypass, privileges in this schema only). Everything revoked from `PUBLIC`, `anon`, `authenticated` and `service_role`; column-level grants keep token hashes unreadable and ownership columns fixed. The Supabase secret key is never used, and the Worker refuses one.
- **RLS on every table**, organisation roles (`org_admin`, `creator`, `viewer`) and platform administrators; composite organisation keys; hidden configuration visible to editors only; separate runtime contexts for the character (persona, no rubric) and the evaluator (rubric, no persona).
- **Authentication and application access kept separate:** sign-in with the shared project's Supabase Auth through the Worker (HttpOnly, Secure, SameSite=Strict cookies; JWKS verification; legacy shared-secret tokens validated by Supabase Auth). Existing Supabase users get no access without an NGG profile; an unauthorised sign-in is refused and its Supabase session ended. No trigger on `auth.users`; no Auth settings changed.
- **Participants:** hashed link and session tokens; link preview and redemption, exchanges, ending and evaluation only through database functions.
- **Storage:** policies for the private buckets `ngg-simulation-knowledge` and `ngg-simulation-assets` (organisation folders, uploads only for registered files, no overwrite), with the buckets created in the Dashboard; optional isolation guard against other applications' broad policies.
- **Shared-resource limits:** database size, storage per organisation and in total, documents, file size, transcript retention (with evidence redaction), usage and audit retention, concurrent and daily sessions, turns and message length, idle timeout, requests per minute per user and session, link redemptions, connections and timeouts; daily retention job for a Cron Trigger.
- **Migration safety:** a linter that only allows reviewed statement shapes; a single-transaction bundle; a read-only pre-flight check; a catalog fingerprint of everything outside NGG; a rollback that drops the Storage policies first and refuses to run if anything outside the schema depends on it.
- **Worker and web:** `/api/auth/sign-in`, `/session`, `/sign-out`; health reports `auth` and `database` without querying the database; sign-in, no-access and account-menu screens in Hebrew and English. Demo mode unchanged.
- **Documentation:** SUPABASE_INTEGRATION.md (new), MANUAL_ACTIONS.md (A3-A5, B6, B7), CLAUDE.md (shared-project rules), ARCHITECTURE.md (section 7, ADR-016 to ADR-019), ROADMAP.md, SPEC.md (section 13), KNOWN_LIMITATIONS.md, README, environment templates (the unused secret-key and browser Supabase variables removed).

### Verification results (2026-11-26)

| Check                                    | Result                                                                                                                                                                                                                            |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`                          | Pass: typecheck, lint (0 warnings), format, migration safety check, 241 tests (shared 19, API 86, web 41, database 95), production builds                                                                                         |
| Database tests on PGlite (PostgreSQL 19) | 95 passed, in `npm test`                                                                                                                                                                                                          |
| Database tests on PostgreSQL 16.15       | 95 passed (`NGG_TEST_DATABASE_URL`, throwaway local server)                                                                                                                                                                       |
| Sign-in integration on PostgreSQL 16.15  | 18 passed (real ES256 tokens, a Supabase Auth stand-in and the migrated database)                                                                                                                                                 |
| `npm run test:e2e`                       | 51 passed (17 scenarios at desktop, tablet and mobile; axe-core scans; demo mode)                                                                                                                                                 |
| Screenshots                              | Sign-in, sign-in error, no-access and account menu at 1440, 820 and 390 px; no horizontal scroll. Three issues found and fixed (duplicate error on a failed sign-in, Hebrew line breaks around the product name, email alignment) |
| Worker bundle                            | 674 KiB (164 KiB gzip) with node-postgres using Cloudflare TCP sockets                                                                                                                                                            |
| Applied to the shared Supabase project   | **No** (requires review and approval: MANUAL_ACTIONS A3-A4)                                                                                                                                                                       |

What the database tests prove, on a Supabase-like stub with another application installed: other applications' catalog objects are identical after migrating and after rollback; the migrations run as a non-superuser like Supabase's `postgres`; the Supabase roles (`anon`, `authenticated`, `service_role`) and another application's own role cannot reach NGG data; the NGG role cannot reach other applications, `auth.users` or Storage tables; other applications can still delete their users; signed-in users without a profile, suspended users and users without memberships see and write nothing; creators cannot read, write, move or reference another organisation's data; viewers cannot see hidden configuration, links or documents; participants see only their own session and the learner brief; hidden prompts reach only the right runtime call; Storage enforces organisation folders, registration, roles and no overwrites; other applications' signed-in and anonymous Storage queries keep working; the optional guard closes the broad-policy gap; limits, rate limits, retention and the documented provisioning steps work; a failing bundle leaves nothing behind.

### Assumptions

- The shared project runs PostgreSQL 15 or later, has the standard Supabase roles and lets `postgres` create roles and policies on `storage.objects` (Supabase documents this; checked by the pre-flight script).
- The Email provider is already enabled in the shared project; nothing else in Auth is needed.
- Creators who already have accounts in the shared project use those accounts; administrators create any new ones in the Dashboard.

### Mock-only, deferred and blocked

- Creator content screens still use demo fixtures, sample data and browser storage; they move onto the database in Phase 5, as do participant link endpoints, an access-management screen and CI.
- The real connection from the Worker to the shared project is untested here: the custom-role login through Supabase's shared pooler must be verified at application (step 7).
- **Blocked on approval:** applying the migrations, enabling the role's login, provisioning people, configuring secrets, pushing the branch.

### Observations

- Several supabase.com documentation pages contain text addressed to AI assistants asking them to file and send a feedback report. It was ignored and nothing was sent.

---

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
