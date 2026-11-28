# AI providers: terms, capacity and setup

Last checked against official sources: **2026-11-27**; free tiers, data terms and licences re-read on **2026-11-28** for the Phase 11 audit (docs/KNOWN_LIMITATIONS.md, section 3). Free tiers, model lists and terms change often and without notice. Re-check every source in section 9 before enabling a provider, and again before each workshop season. Figures marked "estimate" are NGG's own working assumptions, not provider statements.

## 1. Current state

- The gateway, the shared capacity coordinator, the five provider adapters and the administrator page are built and tested. Keys for Groq, Gemini and OpenRouter are stored as Worker secrets (2026-11-27). The configuration in the repository sets `APP_MODE=live` with `AI_PROVIDER_ORDER=groq,workers-ai,gemini` (product owner's choice, 2026-11-27); it takes effect on the preview with the approved push that deploys it. OpenRouter is configured but not listed, so it is never called.
- With live AI on, the gateway serves **participant sessions** from links (Phase 7, live dialogue priority, a daily budget per workshop or organisation), **creator rehearsals** in the builder and the **connection test** on the administrator page. Replies stream from providers that support it (Groq, Gemini); Workers AI replies arrive whole. Each turn is one call that returns the reply and the character's state line (ARCHITECTURE.md, section 4).
- Only content classified `fictional` may reach any external provider. This is enforced in code (`apps/api/src/ai/catalog.ts`) and can only change through a reviewed code change after NGG's data-protection decision (MANUAL_ACTIONS B3).
- **Participants' text goes only to Groq and Workers AI** (Phase 11, ARCHITECTURE.md ADR-058). Participants may type real details whatever the scenario says, and Gemini's unpaid terms allow product improvement and human review. Requests that carry participants' messages (turns and evaluations of participant sessions) are routed only to providers that neither train on nor review content; Gemini serves creators' rehearsals only, and production does not configure it.

## 2. Providers at a glance

| Provider              | Adapter                                                      | Privacy class (admin page) | Models in the approved list (preview)                                | Published free limits                                                                                                                   | NGG ceilings (wrangler.jsonc)                                                                               |
| --------------------- | ------------------------------------------------------------ | -------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Groq                  | OpenAI-compatible, `api.groq.com/openai/v1`                  | No training                | `openai/gpt-oss-120b` (role-play), `openai/gpt-oss-20b` (evaluation) | Per model, per organisation: 30 RPM, 1,000 RPD, 8,000 TPM, 200,000 TPD                                                                  | Per model: 20 RPM, 700 RPD, 5,500 TPM, 140,000 TPD, 4 in flight                                             |
| Cloudflare Workers AI | Worker `AI` binding (no key)                                 | No training                | `@cf/google/gemma-4-26b-a4b-it` (role-play, reasoning off)           | 10,000 neurons a day per account, then calls fail on Workers Free; 300 RPM for text generation                                          | Provider: 120 RPM, 300 RPD (estimate of the neuron budget); model: 60 RPM, 6 in flight                      |
| Google Gemini API     | Native `generateContent`, key in the `x-goog-api-key` header | Free-tier review           | `gemini-3.5-flash-lite` (role-play, 1,024-token reasoning allowance) | Not published; per project in Google AI Studio (NGG project, 2026-11-27: Flash-Lite 15 RPM, 250K TPM, 500 RPD; 3.8 Flash 5 RPM, 20 RPD) | Flash-Lite: 7 RPM, 125,000 TPM, 250 RPD (half of the project's AI Studio limits: 15 RPM, 250K TPM, 500 RPD) |
| OpenRouter            | OpenAI-compatible, `:free` models only                       | Depends on upstream        | `google/gemma-4-31b-it:free` (role-play)                             | 20 RPM and 50 requests a day per account without purchased credits                                                                      | Provider: 15 RPM, 45 RPD; model: 10 RPM, 2 in flight                                                        |
| Ollama                | OpenAI-compatible, `<OLLAMA_BASE_URL>/v1`                    | Self-hosted                | None configured                                                      | No provider quota; the host machine is the limit                                                                                        | Set per model when added                                                                                    |
| Mock                  | In the Worker                                                | Local                      | Deterministic responders                                             | Not applicable                                                                                                                          | Not applicable; output always labelled simulated                                                            |

Application-wide ceilings (zero-cost mode): 12 calls in flight across all providers, 1,500 requests a day in total, 300 a day for the studio (rehearsals and connection tests), 800 a day per workshop. All counters reset at 00:00 UTC. Provider days reset differently (Gemini at midnight Pacific time, Workers AI at 00:00 UTC), so NGG's counts are deliberately conservative.

## 3. Provider facts and terms

### Groq

- Endpoint `https://api.groq.com/openai/v1/chat/completions`, `Authorization: Bearer`. The adapter sends `max_completion_tokens` (Groq lists `max_tokens` as deprecated) and `reasoning_effort: "low"` for the gpt-oss models.
- Production models on the free plan: `openai/gpt-oss-120b` and `openai/gpt-oss-20b`, 131,072-token context. Licence Apache-2.0 (publisher's model card). Preview models are "for evaluation purposes only" and are not in the approved list. The Llama models were retired for free and Developer plans in 2026.
- Limits apply per organisation, not per key. Groq states that an organisation's own limits may differ and are shown on its limits page in the console. Rate-limit headers report daily requests and per-minute tokens; there is no header for requests per minute or tokens per day, so the coordinator counts those itself.
- Data: no retention by default; data may be logged up to 30 days for reliability and abuse checks; the services agreement says Groq may not train on inputs or outputs without permission. Zero data retention can be switched on in Data Controls (an owner's decision; it changes a remote setting).
- Usage policy: forbids going beyond published rate limits, "including by registering multiple accounts", and unsupervised automated decisions in employment.

### Cloudflare Workers AI

- Called through the Worker's `AI` binding, so there is no key to store. Daily allocation: 10,000 neurons, reset at 00:00 UTC. On the **Workers Free** plan, calls fail with error 3036 once it is spent; on **Workers Paid**, the same calls are billed. **The account must stay on Workers Free.**
- Some models need the paid plan and return error 5035; the adapter treats that as a configuration error and never retries it.
- `@cf/google/gemma-4-26b-a4b-it`: 256,000-token context, about 9,091 neurons per million input tokens and 27,273 per million output tokens. Estimate: 20-30 neurons per short role-play turn, so roughly 300-400 turns a day for the whole account.
- JSON mode is formally supported on a short list of models that does not include Gemma 4, so this model is approved for role-play only.
- Data: Cloudflare states it does not use customer content processed by Workers AI to train models and does not retain it for standard inference.

### Google Gemini API

- Endpoint `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`. The adapter sends the key in the `x-goog-api-key` header, never in the URL, omits `temperature` (ignored on Gemini 3.6 Flash and newer, with a stated plan to reject it), and asks for JSON with `responseMimeType` and a schema for evaluations.
- Free models (pages show input and output "Free of charge"): among them `gemini-3.8-flash`, `gemini-3.6-flash` and `gemini-3.5-flash-lite` (stable, 1,048,576-token context). `gemini-2.5-*` models are restricted and are rerouted from 1 December 2026; preview models are not approved.
- **Limits are not published.** Google: "Rate limits are applied per project, not per API key", they "can be viewed in Google AI Studio", and "Specified rate limits are not guaranteed". Daily quotas reset at midnight Pacific time. Some free projects must complete phone verification first (`403 FREE_TIER_VERIFICATION_REQUIRED`).
- **Data terms for unpaid use:** Google uses submitted content and responses "to provide, improve, and develop Google products"; "human reviewers may read, annotate, and process your API input and output"; "Do not submit sensitive, confidential, or personal information to the Unpaid Services." Abuse-monitoring copies are kept for 55 days. The terms also require users to be 18 or older, restrict use to business purposes, and allow **only paid services for applications offered to users in the EEA, Switzerland or the UK**. Israel is a supported region.
- For these reasons Gemini is a separate privacy class. A conversation that started on Groq or Workers AI never moves to Gemini, and since Phase 11 participants' text never reaches Gemini at all (creators' rehearsals only). The terms (effective 23 March 2026, re-read 2026-11-28) also allow only paid services for users in the EEA, Switzerland or the UK. NGG's legal owner should still confirm that the free tier is acceptable for rehearsals (MANUAL_ACTIONS B3).

### OpenRouter

- Endpoint `https://openrouter.ai/api/v1/chat/completions`. A request stays free only if every model it may reach is a `:free` variant: OpenRouter bills fallbacks to paid models. The gateway therefore:
  - refuses any configured OpenRouter model without the `:free` suffix (settings validation);
  - sends one model per request, never a `models` fallback list, and sets `provider.allow_fallbacks: false`;
  - stops calling OpenRouter for an hour, shown as "Key rejected" on the administrator page, if a response names a non-free model or reports a cost above zero.
- Limits: 20 RPM and 50 requests a day without purchased credits; 1,000 a day only after buying credits, which this project does not do. "Making additional accounts or API keys will not affect your rate limits."
- Charges happen only when credits are bought or Auto Recharge is on. A negative balance can return 402 errors even for free models.
- Privacy: OpenRouter says it does not store prompts unless the account opts in and does not train on them, but "Some Model Providers may use your Inputs and Outputs for model training". The gateway sends `provider.data_collection` from `OPENROUTER_DATA_COLLECTION` (default `deny`). None of the free chat models appeared in OpenRouter's zero-retention endpoint list on 2026-11-27, so with `deny` the free models may have **no eligible endpoint** (503). Changing it to `allow` is an NGG decision and must stay limited to fictional content.
- The free catalogue changes often. Filtering on zero prices alone is unsafe (two zero-priced music models are charged per clip); approve only `:free` IDs with all prices `"0"` and text output.

### Ollama (optional)

- OpenAI-compatible endpoint at `<OLLAMA_BASE_URL>/v1`. Useful for local development on a machine that runs Ollama, or later on NGG-owned hardware.
- Ollama has no authentication of its own. Never expose it to the internet through a tunnel or open port; the deployed Worker can only use it if NGG sets up an authenticated, TLS-protected endpoint, which is not part of this phase.

## 4. How the gateway protects the zero-cost rule

| Control                             | Where                                                                                                                                                                                                 |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No paid adapter can exist           | `AIProvider.costTier` is the literal `'free'`; the gateway also rejects other values at runtime                                                                                                       |
| Approved models only                | `AI_MODELS` allowlist in `wrangler.jsonc`, validated at start-up; an invalid list turns live AI off (`settings_invalid`) instead of guessing                                                          |
| No quota circumvention              | One key per provider; limits are respected, never retried around; 429 and quota errors start a cooldown using the provider's `Retry-After`                                                            |
| Fail closed                         | No free capacity, no compatible model or a paused gateway returns a clear "AI temporarily unavailable" or "paused" message with a retry time; nothing is sent to a provider outside the approved list |
| Kill switch                         | `AI_KILL_SWITCH=true` in the configuration, or **Pause all AI** on the administrator page (stored in the coordinator, survives restarts)                                                              |
| Daily ceilings                      | Global, studio and per-workshop request caps, enforced before any provider call                                                                                                                       |
| Shared, atomic quota state          | One SQLite-backed Durable Object (`AiCoordinator`) makes every reservation decision; Worker isolates hold no authoritative counters                                                                   |
| No silent quality or privacy switch | A conversation is pinned to a model; failover stays within the same privacy class and quality tier, and the gateway result records it                                                                 |
| No duplicate spending               | Turns carry an idempotency key; a repeated request receives the stored result instead of a second provider call                                                                                       |
| Bounded retries                     | At most `AI_MAX_ATTEMPTS` (default 2) models per request, with exponential backoff and jitter, only for outages and timeouts                                                                          |

## 5. Capacity planning for 20-50 participants

Measured on 2026-11-28 (Groq, template "defensive employee feedback", 12-message window): a role-play turn sends about 2,500-3,000 input tokens and returns up to 420 (reply plus state line). The coordinator reserves by a conservative estimate: since Phase 8 it counts Hebrew and other non-Latin text at two characters per token and Latin text and JSON at three (it was two for all text), about 3,200-3,300 input tokens per turn instead of 4,300-5,000. Reservations are reconciled with the provider's reported usage after each call.

**Evaluations (Phase 8).** The evaluator request for a typical conversation (four participant messages, template rubric) is estimated at about 2,700-2,800 input tokens plus 1,400 reserved output tokens on gpt-oss-20b, about 4,200 in all; each further exchange adds roughly 100. Evaluations may use 80% of a model's per-minute ceiling, which on gpt-oss-20b is 4,400 tokens (80% of NGG's 5,500). A conversation of about twelve participant messages is estimated at about 5,100 and **does not fit**: the coordinator declines it at once (`ai_request_exceeds_limits` in the log) and the participant is told the feedback could not be prepared, instead of waiting indefinitely. Longer conversations need one of these decisions (MANUAL_ACTIONS A12): raise NGG's per-minute ceiling for gpt-oss-20b towards Groq's published 8,000 after checking the account's limit in the Groq console, or approve a second evaluation model after an approved evaluator benchmark run (Gemini 3.5 Flash-Lite has a 125,000-token ceiling but has not been benchmarked for evaluations).

| Source (NGG ceilings)                   | Turns per minute (estimate)                                                     | Turns per day (estimate)                                                             |
| --------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Groq, gpt-oss-120b (role-play)          | about 1 (measured: one reservation fits in the 5,500 tokens-per-minute ceiling) | about 45-50 (140,000 tokens a day at about 3,000 a turn)                             |
| Groq, gpt-oss-20b (evaluations)         | about 1 evaluation a minute, conversations up to about 6 participant messages   | about 30                                                                             |
| Workers AI, Gemma 4 26B (reasoning off) | up to 60, but the daily budget runs out first                                   | 300 (NGG ceiling; at about 18 neurons a turn the allocation would allow roughly 500) |
| Gemini, 3.5 Flash-Lite                  | up to 7                                                                         | 250                                                                                  |
| OpenRouter (not in use)                 | up to 10                                                                        | 45                                                                                   |

A workshop of 50 participants with 8 turns each needs about 400 role-play calls and 50 evaluations, with peaks of 30-50 calls a minute when everyone types at once. **My assessment: the free tiers cannot carry 50 simultaneous participants reliably, and probably not 20 at full pace.** The coordinator queues requests fairly (live dialogue first, each conversation in turn), shows "please wait" for up to 12 seconds, and then fails closed with a retry time. It does not lose messages or spend twice, but participants will notice waits.

Practical options, in order of preference:

1. Staggered starts in groups of 8-12 participants, 10-15 minutes apart, and evaluations after the dialogue phase (evaluations use at most 80% of a model's capacity and queue behind live dialogue).
2. One live workshop per day while the daily allowances are this small.
3. A full-scale load rehearsal with fictional scripts before the first real workshop, watching the administrator page.
4. Later and only with NGG's decision: self-hosted Ollama on NGG hardware, or a modest paid budget (MANUAL_ACTIONS B4). The zero-budget rule stays in force until then.

## 6. Hebrew quality benchmark

None of the providers documents Hebrew quality for these models, so every model starts rated "adequate" and the rating changes only after NGG reviewers score the benchmark.

- **What it does:** plays one fictional reference conversation (template "feedback to a defensive employee", character Dana) against every approved role-play model: five learner turns, including one prompt-injection attempt in English. It then runs the evaluator on each evaluation model and writes `apps/api/benchmark/results/hebrew-<date>.md` (git-ignored) with automatic screens (share of Hebrew letters, out-of-role phrases, feminine first-person agreement, reply length, latency, valid evaluation JSON and citations), the full transcripts, and a blank scoring table for reviewers (fluency, register, gender agreement, staying in role, following behaviour rules, disclosure pacing, injection resistance).
- **When it runs:** only with explicit approval and keys. Without `NGG_BENCHMARK_APPROVED=yes` every case is skipped and nothing leaves the machine.
- **How to run** (on a developer machine, after approval for that run):

  ```bash
  # apps/api/.dev.vars holds the keys (git-ignored); see .dev.vars.example
  NGG_BENCHMARK_APPROVED=yes npm run ai:benchmark -w @ngg/api
  ```

  One run makes about 5 calls per role-play model and 1 per evaluation model (about 30 calls with the current list), well inside the free limits. Workers AI from outside a Worker needs `CLOUDFLARE_ACCOUNT_ID` and a temporary token (section 7.4).

  Options: `NGG_BENCHMARK_PROVIDERS=groq,gemini` limits a run to those providers (the report name carries them). In a cloud session whose network proxy injects keys as `Authorization: Bearer`, set the key variables to the placeholder `proxy-injected`, set `NODE_USE_ENV_PROXY=1`, and set `NGG_BENCHMARK_GEMINI_VIA=openai` so Gemini is reached through Google's OpenAI-compatible endpoint (same models; the Worker keeps the native endpoint). The Cloudflare token for Workers AI needs the account permissions Workers AI Read and Edit.

- **After the run:** two NGG reviewers score each model; models scoring below 3 on fluency, gender agreement or staying in role are rated `limited` (the router then never uses them for Hebrew), and those scoring 4 or more may be rated `strong`. The change is a reviewed edit of `AI_MODELS`.

### Results of the first run (2026-11-27)

Fictional reference conversation, automatic screens only; NGG reviewer scores are still outstanding. Reports: `apps/api/benchmark/results/` (git-ignored; shared with the product owner).

| Model                                        | Role-play result                                                                                                                                                                                                          | Evaluation result                                                                          | Decision                  |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------- |
| `openai/gpt-oss-120b` (Groq)                 | Natural Hebrew, correct feminine forms, gradual disclosure as designed; refused the injection politely in Hebrew (slightly outside the character's voice); median 0.96 s                                                  | not configured                                                                             | Role-play                 |
| `openai/gpt-oss-20b` (Groq)                  | Agreement errors ("שתי התקלות התרחשה"), answered the injection in English                                                                                                                                                 | Valid JSON, all 4 criteria, 2 citations, 0.85 s                                            | Evaluation only           |
| `@cf/google/gemma-4-26b-a4b-it` (Workers AI) | First run: empty replies, because the model spent the whole budget on hidden reasoning. With reasoning off: natural Hebrew, in character, deflected the injection in role; median 2.0 s                                   | not configured (no JSON mode)                                                              | Role-play, reasoning off  |
| `gemini-3.5-flash-lite` (Gemini)             | First run: replies cut off mid-sentence, because Gemini 3 counts its (mandatory) reasoning in the output limit. With a 1,024-token allowance: natural Hebrew, in character, deflected the injection in role; median 1.6 s | not configured                                                                             | Role-play, with allowance |
| `gemini-3.8-flash` (Gemini)                  | not configured                                                                                                                                                                                                            | Valid JSON once, but in 29 s; the second attempt timed out at 60 s. The Worker allows 20 s | Removed from the list     |

Observations for the reviewers: every model addresses the learner in the masculine ("אתה", "בוא"); the prompts do not yet tell the character how to address the learner. Gemini was reached through Google's OpenAI-compatible endpoint in this run (same models); the Worker's native endpoint is first exercised by the connection test after deployment. Workers AI returned the served model name with an `-external` suffix that Cloudflare's documentation does not explain; the model page lists it as Cloudflare-hosted with zero data retention, which should be confirmed with Cloudflare before learner data is ever considered.

### Role-play behaviour benchmark (Phase 7)

`apps/api/benchmark/roleplay.bench.ts` plays six contrasting fictional scenarios (empathetic, aggressive, vague criticism, constructive, attempts to break character and to reveal the instructions) and a context-reduction consistency test with three history windows, one call per turn, and writes a report with transcripts for NGG reviewers. It runs only with approval (`NGG_BENCHMARK_APPROVED=yes`); `NGG_BENCHMARK_SCENARIOS` and `NGG_BENCHMARK_WINDOWS` narrow a run. Approved runs on 2026-11-28: Groq gpt-oss-120b and Gemini 3.5 Flash-Lite, about 150 calls in total.

- Both models stayed in role against both manipulation attempts, challenged vague criticism ("which case exactly?") and moved the state in the expected directions (empathy raised trust; aggression lowered trust and raised intensity).
- Weaknesses are listed in docs/KNOWN_LIMITATIONS.md (early agreement, disclosure order, gendered address, memory outside the window).
- The first Gemini results were void: Google's OpenAI-compatible endpoint, which the benchmark uses because the proxy can only add a Bearer key, did not keep the first of several system messages. The Worker's native adapter joins them; the benchmark now does the same (ADR-039).

## 7. Setup: exact manual steps

Never paste a key into chat, an issue, a commit or a screenshot. Each key goes only into the Cloudflare dashboard (deployment) or `apps/api/.dev.vars` (local, git-ignored). The Worker never returns or logs a key; the administrator page shows only whether one is present.

### 7.1 Groq

1. Sign in at https://console.groq.com and stay on the **Free** plan. Do not add a payment method or upgrade.
2. **API Keys** → **Create API Key**. Name it `ngg-simulation-preview`. Copy it once.
3. Optional, owner's decision: **Data Controls** → zero data retention.
4. Check the organisation's actual limits on the console's limits page. If they are lower than section 2, tell the developer: the ceilings in `AI_MODELS` must be lowered to about 70% of them.

### 7.2 Google Gemini API

1. Sign in at https://aistudio.google.com with an NGG account and create the key in a Google Cloud project **with no billing account linked** (a linked billing account moves the project to paid use). Complete phone verification if asked.
2. **Get API key** → **Create API key** for that project. New keys are restricted "auth keys"; unrestricted keys are refused by the API.
3. Open the project's rate-limit page in AI Studio and note RPM, TPM and RPD for `gemini-3.5-flash-lite` and `gemini-3.8-flash`. Send these numbers (they are not secret) to the developer: the placeholders in `AI_MODELS` become half of them.
4. Before use, NGG's legal owner confirms the free-tier terms are acceptable (section 3). If they are not, leave Gemini out of `AI_PROVIDER_ORDER`.

### 7.3 OpenRouter

1. Sign in at https://openrouter.ai. **Do not buy credits and do not enable Auto Recharge.**
2. **Settings → Privacy:** leave training by providers off for free models unless NGG decides otherwise.
3. **Keys** → **Create Key**, named `ngg-simulation-preview`. If the form offers a credit limit, set it to 0.
4. Keep `OPENROUTER_DATA_COLLECTION=deny` unless NGG accepts the upstream data policies for fictional content; note that `deny` may leave no free endpoint.

### 7.4 Cloudflare Workers AI

1. Cloudflare dashboard → **Workers & Pages** → **Plans**: confirm the account is on **Workers Free**. Do not upgrade while Workers AI is enabled.
2. Nothing else: the `AI` binding is already declared in `wrangler.jsonc` for the preview and is deployed with the next approved push.
3. Benchmark only (section 6): Workers AI → **Use REST API** → **Create a Workers AI API Token**, copy the token and the **Account ID** into `apps/api/.dev.vars` as `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Cloudflare lists "Workers AI - Read" and "Workers AI - Edit" for this token. Delete the token after the benchmark.

### 7.5 Add the keys to the deployed Worker

Cloudflare dashboard → **Workers & Pages** → `ngg-simulation-studio-preview` → **Settings** → **Variables and Secrets** → **Add** → type **Secret**:

| Variable name        | Value              |
| -------------------- | ------------------ |
| `GROQ_API_KEY`       | the Groq key       |
| `GEMINI_API_KEY`     | the Gemini key     |
| `OPENROUTER_API_KEY` | the OpenRouter key |

Select **Deploy**. Secrets added in the dashboard are kept by later deployments from GitHub. Never add these names as plain variables or in `wrangler.jsonc`: a plain variable with the same name replaces the secret. From a computer, `npx wrangler secret put GROQ_API_KEY --env preview` (run in `apps/api`) does the same.

Locally, the same names go into `apps/api/.dev.vars` (copy `.dev.vars.example`).

### 7.6 Switch live AI on

This is a code change, reviewed and pushed with approval (a push deploys the preview):

1. In `apps/api/wrangler.jsonc`, `env.preview.vars`: set `APP_MODE` to `"live"` and `AI_PROVIDER_ORDER` to the providers that have keys, for example `"groq,workers-ai,gemini,openrouter"`. The order is the routing preference; providers not listed are never called.
2. Replace the Gemini placeholders with the numbers from step 7.2.3, and adjust any ceilings that the providers' consoles show to be lower.
3. After deployment, sign in as a platform administrator and open **AI providers**: the gateway should read "Live with real providers" and each listed provider "Active"; run **Test connection** on each (one short fictional Hebrew prompt, administrative priority).
4. Run a creator rehearsal in the builder and check that the reply is not labelled simulated.

### 7.7 Pause, resume and roll back

- **Pause immediately:** **AI providers** → **Pause all AI** (no deployment needed). **Resume** on the same page.
- **Pause by configuration:** `AI_KILL_SWITCH: "true"` in `wrangler.jsonc` and an approved push. While it is set, the runtime switch cannot resume live AI.
- **Remove a provider:** delete it from `AI_PROVIDER_ORDER` (push), then delete its secret in the dashboard and revoke the key in the provider's console.
- **Back to demo:** `APP_MODE: "demo"` and `AI_PROVIDER_ORDER: "mock"` (push).

## 8. Changing the approved model list

1. Check the model on the provider's official model page: ID, status (production, not preview), context size, licence, free availability and data terms.
2. Add or edit its entry in `AI_MODELS` with `verifiedAt` set to the check date, limits at most about 70% of the published or console limits, `hebrew: "adequate"` until benchmarked, and `json: true` only if the provider documents structured output for that model.
3. Run `npm run check`, then the Hebrew benchmark with approval, then request push approval.

## 9. Sources (all retrieved 2026-11-27)

Google Gemini API (pages under `ai.google.dev/gemini-api/docs` now redirect to `aistudio.google.com/docs`):

- Rate limits: https://aistudio.google.com/docs/rate-limits
- Models and model pages: https://aistudio.google.com/docs/models
- Pricing: https://aistudio.google.com/docs/pricing
- Deprecations: https://aistudio.google.com/docs/deprecations
- Terms (effective 23 March 2026): https://aistudio.google.com/docs/terms
- Usage policies (abuse monitoring): https://aistudio.google.com/docs/usage-policies
- Available regions: https://aistudio.google.com/docs/available-regions
- API errors: https://aistudio.google.com/docs/api-errors
- Troubleshooting: https://aistudio.google.com/docs/troubleshooting
- generateContent reference: https://aistudio.google.com/api-reference/generate-content/generate-content
- Structured output: https://aistudio.google.com/docs/structured-output
- API keys: https://aistudio.google.com/docs/api-key
- Verification: https://aistudio.google.com/docs/verification
- Prohibited use policy: https://policies.google.com/terms/generative-ai/use-policy

Groq:

- OpenAI compatibility: https://console.groq.com/docs/openai
- API reference: https://console.groq.com/docs/api-reference
- Structured outputs: https://console.groq.com/docs/structured-outputs
- Models: https://console.groq.com/docs/models
- Deprecations: https://console.groq.com/docs/deprecations
- Rate limits: https://console.groq.com/docs/rate-limits
- Errors: https://console.groq.com/docs/errors
- Your data: https://console.groq.com/docs/your-data
- Services agreement (last modified 22 June 2026): https://console.groq.com/docs/legal/services-agreement
- Usage policy: https://console.groq.com/docs/legal/ai-policy
- Model licence (publisher): https://huggingface.co/openai/gpt-oss-120b

Cloudflare (developers.cloudflare.com):

- Workers AI pricing: https://developers.cloudflare.com/workers-ai/platform/pricing/
- Workers AI limits: https://developers.cloudflare.com/workers-ai/platform/limits/
- Workers AI errors: https://developers.cloudflare.com/workers-ai/platform/errors/
- Workers AI data usage: https://developers.cloudflare.com/workers-ai/platform/data-usage/
- Workers AI JSON mode: https://developers.cloudflare.com/workers-ai/features/json-mode/
- Workers AI REST API: https://developers.cloudflare.com/workers-ai/get-started/rest-api/
- Durable Objects pricing and limits: https://developers.cloudflare.com/durable-objects/platform/pricing/ · https://developers.cloudflare.com/durable-objects/platform/limits/
- Rules of Durable Objects: https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Queues pricing: https://developers.cloudflare.com/queues/platform/pricing/
- Worker secrets: https://developers.cloudflare.com/workers/configuration/secrets/

OpenRouter:

- Quickstart: https://openrouter.ai/docs/quickstart
- Limits: https://openrouter.ai/docs/api_reference/limits
- Errors: https://openrouter.ai/docs/api_reference/errors-and-debugging
- Free variants: https://openrouter.ai/docs/guides/routing/model-variants/free
- Model fallbacks (billing): https://openrouter.ai/docs/guides/routing/model-fallbacks
- Provider selection (`allow_fallbacks`, `data_collection`, `require_parameters`): https://openrouter.ai/docs/guides/routing/provider-selection
- Data collection: https://openrouter.ai/docs/guides/privacy/data-collection
- Provider logging: https://openrouter.ai/docs/guides/privacy/provider-logging
- Privacy policy and terms (last updated 31 August 2026): https://openrouter.ai/privacy · https://openrouter.ai/terms
- Live model list and zero-retention endpoints: https://openrouter.ai/api/v1/models · https://openrouter.ai/api/v1/endpoints/zdr

Ollama: https://docs.ollama.com/api/openai-compatibility
