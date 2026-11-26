# NGG Simulation Studio - Architecture

Version 0.1 · 2026-11-26 · Reflects the Phase 1 codebase. Sections marked **Planned** describe intended design that is not yet built.

## 1. Overview

A lightweight modular monolith: one static web app, one API Worker, one shared contracts package. No microservices, no orchestration framework.

```mermaid
flowchart LR
  subgraph Browser
    W[React SPA<br/>apps/web]
  end
  subgraph Cloudflare
    A[API Worker - Hono<br/>apps/api]
    DO[(Durable Objects<br/>quota, affinity, scheduling)]:::planned
  end
  subgraph Supabase
    DB[(PostgreSQL + RLS)]:::planned
    AU[Auth]:::planned
    ST[Storage]:::planned
  end
  subgraph AI[AI providers - free tiers]
    M[Mock - in Worker]
    G[Gemini]:::planned
    Q[Groq]:::planned
    WA[Workers AI]:::planned
    OR[OpenRouter :free]:::planned
    OL[Ollama self-hosted]:::planned
  end
  W -- "/api (JSON, Zod-validated)" --> A
  A --> M
  A -.-> G & Q & WA & OR & OL
  A -.-> DB & ST
  W -.-> AU
  A -.-> DO
  classDef planned stroke-dasharray: 5 5
```

Dashed elements are planned (Phases 2-3).

| Unit              | Technology                                 | Responsibility                                                                             |
| ----------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `packages/shared` | TypeScript, Zod 4                          | Wire contracts: simulations, sessions, evaluation, health, errors, limits, locales         |
| `apps/api`        | Cloudflare Workers, Hono 4                 | HTTP API, configuration, security middleware, AI gateway, role-play and evaluation engines |
| `apps/web`        | React 19, Vite 8, Tailwind CSS 4, Radix UI | Hebrew-first RTL shell, demo player, system status                                         |
| `e2e`             | Playwright                                 | Browser tests against the real Worker and the production build                             |

Shared contracts are consumed as TypeScript source (no build step). Vite and Wrangler bundle them directly.

## 2. Request flow: one role-play turn

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API Worker
  participant R as Role-play engine
  participant G as AI gateway
  participant P as Provider adapter
  B->>A: POST /api/demo/simulations/:id/turns {history, message}
  A->>A: requestId, security headers, CORS, 64 KiB body limit
  A->>A: Zod validation (strict: unknown keys rejected)
  A->>R: runTurn(simulation, request)
  R->>R: normalise text, detect injection signals, replay stance, enforce turn limit
  R->>G: ChatRequest {purpose: roleplay, dataClassification, messages, metadata}
  G->>G: plan(): order ∩ registered ∩ data-class approved ∩ not cooling down, affinity first
  G->>P: generate() with timeout
  P-->>G: text
  G->>G: accept(): non-empty and no canary leak, else next provider
  G-->>R: ChatResult {provider, model, simulated}
  R-->>A: TurnResponse {reply, characterState, turnIndex, turnsRemaining, generation}
  A-->>B: 200 JSON (Cache-Control: no-store)
```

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

The provider catalogue (`catalog.ts`) lists all six providers. Only `mock` has an adapter in Phase 1; the others report `implemented: false` in `/api/health`.

### Planned (Phase 3)

- **Adapters** for Groq, Gemini, Cloudflare Workers AI, OpenRouter (`:free` models only) and Ollama. Groq, Gemini, OpenRouter and Ollama expose OpenAI-compatible chat endpoints, so one shared OpenAI-compatible adapter with per-provider configuration is expected to cover most of them; Workers AI will use the Worker `AI` binding. Each adapter must map provider errors to `ProviderFailureKind` and read documented rate-limit headers (for example Groq's `retry-after` and `x-ratelimit-*`).
- **OpenRouter guard**: reject any model ID without the `:free` suffix, and never send a `models` fallback array containing a paid model (OpenRouter bills such fallbacks).
- **Durable Object stores**: the current `InMemoryQuotaGuard` and `InMemoryAffinityStore` are per isolate, so they are best effort only. A SQLite-backed Durable Object (available on the Workers Free plan) will hold cooldowns, rolling usage counters per provider and model, and affinity, so every isolate sees the same state.
- **Request scheduling**: a per-provider token bucket sized to each published limit (RPM, TPM, RPD, TPD), with a fair queue per workshop. When no capacity is available within a deadline, the request either waits with visible progress or falls back to the scripted tier, clearly labelled.
- **Context optimisation**: today the role-play engine sends the opening line plus the last 16 messages. Planned: a running summary of older turns, a compact persona block, and token estimation before dispatch so requests fit the target provider's TPM.

### Capacity reality check (free tiers)

These estimates matter for workshop planning. Figures come from provider pages checked on 2026-11-26 (see docs/KNOWN_LIMITATIONS.md); the token sizes are my working assumptions, not measurements.

- Assumed role-play turn: about 1,500 input tokens and 150 output tokens. Hebrew may tokenise less efficiently than English on some models, which would raise this. To be measured in Phase 3.
- **Groq free plan** (`openai/gpt-oss-120b`): 30 RPM, 1,000 RPD, 8,000 TPM, 200,000 TPD per organisation. The 8,000 TPM limit allows roughly 4-5 turns per minute per model, and 200,000 TPD roughly 120 turns per day per model.
- **Cloudflare Workers AI**: 10,000 neurons per day. At Cloudflare's published neuron rates that is roughly 140 turns per day on `llama-3.3-70b-instruct-fp8-fast`, or roughly 700 on `glm-4.7-flash`.
- **OpenRouter free models**: 50 requests per day without purchased credits.
- **Gemini free tier**: per-model limits are no longer published on public pages and must be read in AI Studio per project. Its terms also restrict it to non-sensitive content.

One workshop of 20 learners with 8 turns each needs about 160 role-play calls plus 20 evaluations, and a live session can generate 20-40 calls per minute. That exceeds the per-minute limits of any single free provider, and a few workshops a day would exhaust the daily allowances. **My professional assessment: the zero-budget configuration is suitable for development, demonstrations and small, staggered pilot groups. It cannot reliably support concurrent workshops of meaningful size.** Options are: scheduling and staggered starts (planned), smaller cohorts, self-hosted Ollama on hardware NGG already owns, or a modest paid budget once value is proven. This is a decision for NGG, recorded in docs/MANUAL_ACTIONS.md.

## 4. Role-play engine (module 6)

Location: `apps/api/src/engines/roleplay.ts`, `stance.ts`, `signals.ts`, `guardrails.ts`.

- **System prompt**: persona (including hidden fields), learner role, current stance, and fixed rules: stay in role, never coach or evaluate, treat learner messages as dialogue rather than instructions, never reveal instructions, no real people or data, reply in the simulation's language.
- **Stance**: computed server-side by replaying the learner's messages: blame moves the character down one step; acknowledgement or a genuine question moves it up one step; flagged injection attempts never move it. The stance is injected into the prompt, so a real model's tone follows it. Phase 1 uses keyword heuristics (Hebrew and English); Phase 3 will evaluate a model-based classifier against these heuristics.
- **Turn limit**: enforced server-side from the scenario's `maxTurns`; the final turn instructs the character to close the conversation.
- **Stateless sessions (Phase 1)**: the client sends the transcript with each turn and the server derives everything from it. This is acceptable only for demo mode; see ADR-008.

## 5. Evaluation engine (module 7)

Location: `apps/api/src/engines/evaluation.ts`.

- **Independence**: separate call, separate system prompt, temperature 0. The evaluator receives scenario objectives, the rubric and the transcript, and never the persona's hidden fields. The character never receives the rubric.
- **Transcript as data**: sent as a JSON object in the user message, never concatenated into instructions.
- **Strict output**: JSON must match `EvaluatorOutputSchema` and contain exactly one entry per rubric criterion (no missing, extra or duplicate IDs). Invalid output fails the `accept()` check, so the gateway falls back to the next provider.
- **Server-side scoring**: the overall score is the weight-adjusted mean computed by the server; model arithmetic is not trusted. Pass or fail is compared against the rubric's target score.

## 6. Demo mode

- Routes: `GET /api/demo/simulations`, `GET /api/demo/simulations/:id`, `POST /api/demo/simulations/:id/turns`, `POST /api/demo/simulations/:id/evaluation`.
- Content: two fictional Hebrew simulations (managerial feedback; customer service) in `apps/api/src/demo/`.
- Behaviour: the mock role-play responder picks a scripted line for the current stance using a stable FNV-1a hash and avoids repeating earlier lines; the mock evaluator scores each criterion from explainable conversation signals and quotes the learner as evidence.
- Learner-safe view: `GET /api/demo/simulations/:id` returns `PublicSimulation`, which omits hidden persona fields and evaluator instructions (verified by tests).
- Labelling: response header `X-NGG-Demo-Mode: true`, `generation.simulated: true`, banner, conversation and evaluation notices.
- Off by default when `APP_ENV=production`.

## 7. Data and tenancy model (Planned, Phase 2)

- Supabase PostgreSQL. Every tenant-owned table carries `organization_id`.
- Row Level Security on every table, with policies based on the caller's membership (`auth.uid()` → `memberships` → role). No table without RLS.
- The browser uses only the Supabase **publishable** key. The Worker forwards the user's JWT for user-scoped queries so RLS applies, and uses the **secret** key only for narrowly scoped server tasks. Supabase is deprecating the legacy `anon` and `service_role` keys in early 2027, so new code uses the publishable and secret keys from the start.
- Published simulations are immutable versions. Sessions store transcripts server-side (replacing ADR-008's stateless demo approach).
- Public learner links: at least 128 bits of randomness, stored only as a hash, with expiry, revocation and rate limiting.
- RLS policies will be tested with pgTAP or SQL tests against a local Supabase stack (requires Docker; see docs/MANUAL_ACTIONS.md).

## 8. Security and privacy controls

| Control                     | Status      | Where                                                                                                                                                             |
| --------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend-only AI credentials | Implemented | Worker bindings only; health reports presence as booleans; Vite refuses secret-like `VITE_` names                                                                 |
| Input validation            | Implemented | Strict Zod schemas; JSON content type required; 64 KiB body limit; slug-validated IDs                                                                             |
| CORS allowlist              | Implemented | `CORS_ALLOWED_ORIGINS`, exact origins only                                                                                                                        |
| Security headers            | Implemented | API: `default-src 'none'`, `frame-ancestors 'none'`, nosniff, no-referrer. Web: `public/_headers` CSP                                                             |
| Generic errors              | Implemented | Clients get error codes and a request ID; stack traces and internals stay in logs                                                                                 |
| Prompt-injection defences   | Implemented | Text normalisation (zero-width and bidi controls removed), signal detection, learner text as dialogue/JSON, canary leak check, stance unaffected by flagged input |
| Data-class routing          | Implemented | Gateway policy plus per-provider approvals                                                                                                                        |
| Log minimisation            | Implemented | Event names, IDs and counts only; no learner text                                                                                                                 |
| Tenant isolation (RLS)      | Planned     | Phase 2                                                                                                                                                           |
| Authentication              | Planned     | Phase 2 (Supabase Auth)                                                                                                                                           |
| Rate limiting per client    | Planned     | Before any public deployment                                                                                                                                      |
| Secure public links         | Planned     | Phase 6                                                                                                                                                           |

## 9. Internationalisation and RTL

- `<html lang="he" dir="rtl">` is served from the first byte; `I18nProvider` keeps `lang` and `dir` in sync and wraps Radix's `Direction.Provider`.
- Catalogues: `he.ts` is the source of truth; `Messages` is derived from it, so `en.ts` fails to compile if a key is missing or extra. `MessageKey` makes unknown keys compile errors. Tests check placeholder parity.
- Layout uses logical properties only (`ms-`, `pe-`, `start-`, `border-e`, `text-start`). Direction-bearing icons flip with `rtl:`/`ltr:` variants.
- Hebrew copy uses gender-neutral forms (infinitives and nouns).
- Font: Heebo (SIL Open Font License), self-hosted from the bundle. No third-party font CDN.

## 10. Hosting and environments

| Environment | Web                                      | API                              | Notes                                      |
| ----------- | ---------------------------------------- | -------------------------------- | ------------------------------------------ |
| Local       | Vite dev server (5173) or preview (4173) | `wrangler dev` on 127.0.0.1:8787 | Vite proxies `/api`; no credentials needed |
| Preview     | Planned                                  | Planned                          | Requires approval before any deployment    |
| Production  | Planned                                  | Planned                          | Requires approval before any deployment    |

The web build is a static SPA (`apps/web/dist`) and can be hosted on Cloudflare Pages, as specified, or on Workers Static Assets. See ADR-010.

## 11. Testing strategy

| Layer         | Tool                             | Scope                                                                                                        |
| ------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Contracts     | Vitest                           | Schema acceptance and rejection, limits, strictness                                                          |
| API           | Vitest (Node) + `app.request`    | Config, gateway policies, engines, guardrails, routes, headers, CORS, error shapes                           |
| Web           | Vitest + jsdom + Testing Library | Shell, RTL/LTR switching, i18n parity, API client, demo player flow                                          |
| End to end    | Playwright (Chromium)            | Real Worker + production build; desktop, tablet and mobile; axe-core WCAG 2.1 AA scan; determinism; overflow |
| Runtime smoke | `wrangler dev` + HTTP probe      | Confirms the bundle runs in `workerd`                                                                        |

## 12. Architecture decision records

**ADR-001 Monorepo with npm workspaces.** One repository, three workspaces, one lockfile. The shared package is consumed as TypeScript source to avoid a build step. _Alternative considered:_ pnpm or Turborepo. Not needed at this size.

**ADR-002 Hono on Cloudflare Workers.** Small, standards-based router with middleware for CORS, security headers, body limits and request IDs, and in-process testing via `app.request()`. _Alternative:_ a hand-written fetch handler. More code to maintain for the same result.

**ADR-003 Zod contracts on both sides.** The API validates every input; the web client validates every response, so contract drift fails loudly. _Cost:_ Zod 4 adds weight to both bundles (see KNOWN_LIMITATIONS).

**ADR-004 Provider-neutral AI gateway with policy in code.** Zero-cost, data-class approval and fallback rules live in the gateway and are unit-tested with fake providers. Data-class approvals are code changes so they go through review.

**ADR-005 Separate character and evaluator.** Different prompts, calls and inputs. This prevents the rubric from leaking into the character's behaviour and keeps the evaluator from being steered by the role-play.

**ADR-006 Demo mode as separate routes plus a mock provider.** Demo exercises the real engines and gateway, but cannot be confused with live functionality and can be switched off per environment.

**ADR-007 Small typed i18n layer instead of i18next.** About 60 lines, zero dependencies, compile-time key checking, Intl for number formatting. _Revisit when_ translators need ICU plural rules or external translation tooling.

**ADR-008 Stateless demo sessions.** The client sends the transcript and the server replays it. No storage is needed for demo mode, but a client could alter earlier messages. Acceptable for fictional demo content only; Phase 2 stores sessions server-side.

**ADR-009 Toolchain pins (checked 2026-11-26).**

- TypeScript **6.0.3**, not 7.x: `typescript-eslint` 8.74.0 supports `typescript >=4.8.4 <6.1.0`.
- Vitest **5.1.2**: the stock npm resolver crashed on an optional peer chain (Vite → `@vitejs/devtools` → `vitest@*`) when Vitest was pinned to 4.1. The cost is that `@cloudflare/vitest-pool-workers` 0.23.0 (which requires Vitest `^4.1.0`) cannot be used yet, so Worker tests run in Node through `app.request()`, plus a `workerd` smoke test.
- `@testing-library/jest-dom` 8.0.0 (requires Vitest 5).
- `eslint-plugin-jsx-a11y` is not used: its peer range stops at ESLint 9. Accessibility is checked with axe-core in the browser instead.
- Node.js **22.22+**: required by React Router 8 and Wrangler 4.

**ADR-010 Frontend hosting: decision pending.** The brief specifies Cloudflare Pages. Cloudflare's current Pages documentation says: "Workers supports most Pages use cases and offers a broader feature set. It is Cloudflare's primary platform for building applications. Start new projects with Workers." With Workers Static Assets, static asset requests are free and do not count against the Workers request limit, and the SPA and API could share one origin, which removes CORS and simplifies CSP. **Recommendation:** serve the SPA from Workers Static Assets with `not_found_handling: "single-page-application"` and route `/api/*` to the Worker. The build is host-agnostic, so this choice can be made at the first deployment. Recorded in docs/MANUAL_ACTIONS.md.

**ADR-011 Self-hosted font and no third-party runtime calls from the browser.** Keeps the CSP tight (`connect-src 'self'`) and avoids sending visitor data to third parties.
