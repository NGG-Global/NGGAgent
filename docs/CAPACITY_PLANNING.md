# Capacity planning for workshops

Last updated: 2026-11-28, Phase 11 (participants served by Groq and Workers AI only; load tests re-run, section 5.4).

This document explains how NGG Simulation Studio estimates how many participants a workshop can serve on free-tier AI providers, which limits apply, what the load tests show, and what remains uncertain. It is written for the people who plan workshops and for the developers who maintain the estimator (`apps/api/src/workshops/capacity.ts`).

**The short answer (Phase 11):** plan pilot workshops of up to **8 participants in conversation at the same time** and about **15 complete participations (conversation and feedback) a day** with the production configuration, which raises the feedback model's ceiling within Groq's published limits (docs/DEPLOYMENT.md, P2). The preview as deployed today cannot prepare feedback for a six-message conversation at all (section 3). Since Phase 11 participants' messages go only to Groq and Workers AI, so dialogue capacity is lower than Phase 9 estimated, and a day with more than about 30 participants also exceeds the free daily database queries (section 5.4). These figures are conservative estimates, not guarantees, and they have not been confirmed by a live pilot (section 6).

## 1. Four kinds of figures, never mixed

Every figure in the estimate and on the facilitator's dashboard carries its source:

| Source         | What it is                                                                                                                                             | Example                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| **Configured** | A ceiling NGG set (`AI_MODELS`, `AI_PROVIDER_LIMITS`, the daily limits, the database's `app_limits`). Kept below the providers' published free limits. | Groq gpt-oss-120b: 20 requests and 5,500 tokens a minute   |
| **Observed**   | Live counters from the AI coordinator today: requests and tokens used, response times, failures, cooldowns.                                            | 80 requests today, p95 response 4.2 s                      |
| **Measured**   | A recorded measurement from an approved test run, with its date.                                                                                       | 2,700 input tokens per role-play turn on Groq (2026-11-28) |
| **Estimated**  | Calculated from the three above.                                                                                                                       | 8 participants at once                                     |

The estimator never adds nominal provider quotas together and calls the result capacity. Real usable capacity is lower: quotas are shared between workshops, rehearsals and connection tests; providers throttle below their published limits; models slow down and fail; and a free-tier provider can change its limits without notice.

## 2. How the estimate is calculated

### 2.1 Request sizes

The estimator compiles a real role-play turn and a real evaluation request for the chosen published version, with a representative Hebrew conversation (participant messages of about 140 characters, replies of about 220, the history window full), and counts their tokens with the same estimator the coordinator uses. For the fictional "defensive employee" template with 6 turns this gives:

- **A late conversation turn:** about 4,300 input tokens and a reply budget of 1,024 tokens plus reasoning allowance (1,444 output tokens reserved for the largest roleplay model).
- **One evaluation:** about 3,600 input tokens and 1,400 output tokens, about 5,000 in total.

The recorded measurement from the Phase 7 benchmark (2,700 input tokens per Groq turn) is lower than the estimate because early turns carry less history. The estimator deliberately uses the late-turn size.

### 2.2 Supply per model

For each approved model with credentials, in the provider order:

- **Per minute:** the smallest of `rpm × share`, `tpm × share ÷ tokens per request` and `concurrency × 60 ÷ latency`, multiplied by the **safety factor 0.6**. The share is 1 for dialogue and 0.8 for evaluation (the coordinator keeps 20% of every model for live dialogue). Latency is the observed p95, or 10 seconds if the model has not been observed yet.
- **For the rest of the day:** the smallest of `rpd − requests used today` and `(tpd − tokens used today) ÷ tokens per request`, multiplied by 0.6.
- A model that cannot take one request of the workshop's size at all is marked **too large** and contributes nothing.
- A model whose circuit is open or which is cooling down after a 429 contributes nothing until it recovers.
- A model that serves both dialogue and evaluation has one quota: it is shared between the two in proportion to the demand, never counted twice.
- A provider's account-wide ceiling (`AI_PROVIDER_LIMITS`) caps the sum of its models.

### 2.3 Demand

With S participants at once, T messages per participant and D minutes per conversation:

- **Average requests a minute:** S × min(1, T ÷ D).
- **Peak requests a minute (synchronised start):** S. Everyone who starts together sends a first message in the same minute; a participant rarely sends more than one message a minute.
- **Evaluation peak:** S with immediate feedback (everyone finishing together), S ÷ 4 with feedback after most conversations end, 0 with facilitator-started feedback.
- **Totals:** participants × T dialogue requests plus one evaluation each, with an allowance of 15% for dialogue retries and failover and 30% for evaluation retries.

### 2.4 Constraints

Each constraint compares the demand with its limit and states the limit's source:

| Constraint                      | Limit                                                                                                          |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Dialogue per minute             | Estimated supply (section 2.2)                                                                                 |
| Evaluation per minute           | Estimated supply (not checked with facilitator-started feedback)                                               |
| Dialogue and evaluation today   | Estimated supply for the rest of the day                                                                       |
| Concurrent requests             | `AI_GLOBAL_CONCURRENCY` (12)                                                                                   |
| Requests today, service-wide    | `AI_DAILY_REQUEST_LIMIT` (1,500) minus today's use                                                             |
| Daily workshop budget           | `AI_WORKSHOP_DAILY_LIMIT` (800), shared by all workshops of an organisation                                    |
| The workshop's request budget   | Set by the facilitator                                                                                         |
| Active sessions in the database | `app_limits.max_concurrent_sessions` and `max_concurrent_sessions_per_org` (8 and 8)                           |
| Sessions per organisation a day | `app_limits.max_sessions_per_org_per_day` (200)                                                                |
| Admissions per minute per link  | `app_limits.link_redemptions_per_minute` (20)                                                                  |
| Requests per session a minute   | `app_limits.requests_per_minute_per_session` (30)                                                              |
| Database queries a day          | 100,000 Hyperdrive queries on the Workers Free plan; about 150 statements per participant message (load tests) |
| Coordinator operations a day    | 100,000 Durable Object requests on the Workers Free plan; about 3 per AI request                               |

The conservative capacity is the smallest of the per-minute limits (participants at once) and of the daily limits (complete participations today), and the binding constraint is named. The verdict is "within capacity" when no constraint is exceeded and none is above 80% of its limit, "close to the limit" when one is above 80%, and "exceeds capacity" otherwise.

### 2.5 Warnings

The estimate also warns about: no coordinator (today's use not deducted), an unavailable model, an evaluation request too large for every evaluation model, no evaluation model, a synchronised start that strains the quota, simultaneous completion with immediate feedback, dependence on a single provider, the database limit, slow admission through one link, a budget smaller than the demand, a low remaining daily allowance, and demo mode.

## 3. The deployed configuration (2026-11-28)

The preview uses Groq gpt-oss-120b, Workers AI Gemma 4 26B and Gemini 3.5 Flash-Lite for conversations (in that order), and Groq gpt-oss-20b for feedback (`apps/api/wrangler.jsonc`). Estimates for the fictional template, 6 messages per participant, 15-minute conversations, feedback after most conversations end, before any use today:

| Figure (estimated, safety factor 0.6)     | Value                                             | Binding limit                                                                                    |
| ----------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Dialogue requests a minute                | 26.5                                              | Workers AI 21.6, Gemini 4.2, Groq 120B 0.7 (5,500 tokens a minute is about one late turn)        |
| Dialogue requests for the rest of the day | 347                                               | Workers AI 180 (300 a day, a neuron estimate), Gemini 150, Groq 17                               |
| Evaluations a minute                      | **0** today; 0.8 with an 8,000-token ceiling      | gpt-oss-20b at 5,500 tokens a minute cannot take one 5,000-token evaluation within its 80% share |
| Evaluations for the rest of the day       | **0** today; 16 with an 8,000-token ceiling       | gpt-oss-20b's daily ceiling of 140,000 tokens: about 28 evaluations nominal                      |
| Participants in conversation at once      | **8**                                             | The database's concurrent-session limit (8); 26 if it were raised                                |
| Complete participations today             | **0** today; about 12 with an 8,000-token ceiling | Evaluations today                                                                                |
| Admissions a minute through one link      | 20                                                | `link_redemptions_per_minute`                                                                    |

What this means in practice:

1. **Feedback is the tightest resource.** With today's ceiling (5,500 tokens a minute for gpt-oss-20b) the coordinator declines the evaluation of a six-message conversation with representative message lengths at once (shorter conversations fit), so participants see "feedback is being prepared" or "could not be prepared". This is the open decision A12 step 6 in MANUAL_ACTIONS.md. Even with a higher per-minute ceiling, NGG's daily token ceiling for that model (140,000) allows about 28 evaluations a day, or about 16 after the safety factor.
2. **The database admits 8 conversations at once** for the whole service and for each organisation (`app_limits`). The waiting room respects this limit: extra participants wait in order instead of failing.
3. **Workers AI carries most conversations.** Its free allocation (10,000 neurons a day) is estimated at about 300 short calls; the real number depends on prompt length and must be checked in the Cloudflare dashboard.
4. **Groq gpt-oss-120b contributes little to workshops**: its per-minute token ceiling fits about one late turn a minute.

## 4. Platform limits outside the AI providers

These are the free-plan limits that bound a workshop besides the AI quotas. Sources and dates are in docs/KNOWN_LIMITATIONS.md ("Platform limits").

- **Cloudflare Workers Free:** 100,000 requests a day for the whole Worker (web app, API, participants' polling), 10 ms of CPU per request. In the load tests a participant with 6 messages and feedback made about 23 API requests at 10 participants and 42 at 30 (more feedback checks while waiting), and about 150 at 100 participants, where most messages had to wait. Static files of the web app add requests on top. The CPU limit was not measured with real provider responses (KNOWN_LIMITATIONS.md).
- **Durable Objects (the AI coordinator):** 100,000 requests a day; each AI request costs about three. Not a constraint at free-tier AI volumes.
- **Hyperdrive and the shared Supabase project:** the Workers Free plan allows 100,000 Hyperdrive queries a day (MANUAL_ACTIONS.md, C2). This is a real limit for workshops: the load tests counted about 430 database statements per participant at 10 participants, 920 at 30 and 2,800 at 100, because every feedback check and every retry after a waiting notice reloads the session. A workshop of 100 participants on one day could therefore use most or all of the daily allowance, and once it is used up the database is unavailable to everyone until the next day. The estimator includes this limit at 150 statements per participant message; waiting adds more. The shared project's connection limits and compute were not measured; they depend on the other applications in the project.

## 5. Load tests

### 5.1 What they are

`npm run test:load` runs reproducible workshop scenarios against the real application in one process:

- the real Worker app (routes, admission, turn engine, evaluation jobs, facilitator dashboard);
- the real database schema and functions (all ten migrations) on PGlite, behind **one serialised connection**, so concurrent requests queue for the database: a deliberate worst case for database contention;
- the real AI coordinator (quotas, queue, cooldowns, circuit breakers, idempotency, jobs) and the real provider adapters;
- deterministic simulated providers in place of Groq, Workers AI and Gemini, with the deployed model ceilings, realistic latencies (1.5–10 s for replies, 5–15 s for feedback), and optional throttling below the configured ceilings, outages, random failures and daily caps;
- virtual participants who wait in the waiting room, type for 25–70 seconds between messages, retry with the same request key when they see a waiting notice, end the conversation and poll for feedback.

**Time is accelerated** (factor 30 by default, `LOAD_SPEED`): the coordinator's quota windows, provider latencies, typing time and every server-suggested wait run 30 times faster, so a 30-minute workshop runs in about a minute. The database clock is not accelerated; its per-minute limits are multiplied by the same factor instead. Reported latencies are in simulated time, and they include real database and processing time multiplied by the factor, which makes them pessimistic. Job leases are kept in real time.

Every scenario checks these invariants, from the database itself:

- never more conversations at once than the workshop allows;
- one session per participant, also after a lost cookie and a reconnection;
- admission in order of arrival;
- no stored character reply that a provider did not produce (no invented text);
- no participant message answered by more than one provider call; duplicate submissions get the same reply;
- at most one evaluation per session;
- the workshop never uses more AI requests than its budget;
- every participant is admitted or told plainly why not.

Inputs are seeded, so a scenario replays the same way; outcomes can vary slightly between runs because concurrent requests interleave differently.

### 5.2 Scenarios and results

Run on 2026-11-28 with `npm run test:load` (time factor 30, all 16 scenarios passed every invariant; about 40 minutes of wall time). Every scenario uses the deployed preview's models, order and ceilings, 6 messages per participant of realistic length (about 140 characters, replies about 220), typing time of 25-70 seconds between messages, feedback after most conversations end unless stated, and a database limit raised to 100 concurrent sessions unless stated. All scenarios except the last assume an 8,000-token per-minute ceiling for the evaluation model (decision A12 step 6). Participants stop trying 120 simulated minutes after the start (40 in the daily-exhaustion and facilitator scenarios).

| Scenario                                                 | Participants (at once) | Complete¹ | Messages answered | Message p50 / p95 (s)² | Saw a waiting notice | Feedback ready³ | Feedback p95 (min) | Admission p95 (min) | Most AI requests queued | API requests per participant | DB statements per participant |
| -------------------------------------------------------- | ---------------------- | --------- | ----------------- | ---------------------- | -------------------- | --------------- | ------------------ | ------------------- | ----------------------- | ---------------------------- | ----------------------------- |
| Together, 10                                             | 10 (10)                | 100%      | 60/60             | 6.7 / 8.2              | 0                    | 10/10           | 9                  | 0                   | 8                       | 23                           | 434                           |
| Together, 20                                             | 20 (20)                | 100%      | 120/120           | 6.1 / 8.0              | 0                    | 20/20           | 19                 | 0                   | 16                      | 32                           | 677                           |
| Together, 30                                             | 30 (30)                | 100%      | 180/180           | 6.0 / 8.3              | 0                    | 30/30           | 30                 | 0                   | 25                      | 42                           | 922                           |
| Together, 50                                             | 50 (50)                | 70%       | 300/300           | 6.6 / 15.2             | 28                   | 35/50           | 38                 | 0                   | 33                      | 98                           | 2,265                         |
| Together, 100                                            | 100 (100)              | 16%       | 449/511           | 26.5 / 284             | 100                  | 38/100          | 80                 | 0.3                 | 64                      | 158                          | 3,026                         |
| Staggered over 15 minutes, 50                            | 50 (50)                | 70%       | 300/300           | 6.0 / 8.3              | 1                    | 35/50           | 42                 | 0                   | 34                      | 95                           | 2,200                         |
| Waiting room, 100                                        | 100 (20)               | 31%       | 569/583           | 6.9 / 20.6             | 43                   | 35/100          | 95                 | 47.6                | 67                      | 267                          | 3,623                         |
| Shipped database limit, 30                               | 30 (8 by the database) | 100%      | 180/180           | 5.9 / 8.1              | 0                    | 30/30           | 24                 | 16.3                | 13                      | 108                          | 941                           |
| Providers throttle below NGG's ceilings, 30              | 30 (30)                | 100%      | 180/180           | 41.6 / 215             | 30                   | 30/30           | 28                 | 0                   | 22                      | 66                           | 1,198                         |
| Workers AI down for 6 minutes, 5% random failures, 30    | 30 (30)                | 100%      | 180/180           | 7.9 / 432              | 30                   | 30/30           | 35                 | 0                   | 23                      | 60                           | 1,157                         |
| Daily allowances run out, 30                             | 30 (30)                | 0%        | 98/126            | 7.6 / 1,429            | 28                   | 0/30            | -                  | 0                   | 9                       | 74                           | 979                           |
| One database connection, 5 ms per statement, 50          | 50 (50)                | 70%       | 300/300           | 91.4 / 107⁴            | 0                    | 35/50           | 44                 | 1.7                 | 2                       | 37                           | 807                           |
| 40% double submissions, 40% lost replies and cookies, 30 | 30 (30)                | 100%      | 180/180           | 5.7 / 8.4              | 1                    | 30/30           | 30                 | 0                   | 1                       | 44                           | 963                           |
| Everyone asks for feedback at once (immediate), 50       | 50 (50)                | 70%       | 300/300           | 6.3 / 15.7             | 28                   | 35/50           | 38                 | 0                   | 31                      | 97                           | 2,250                         |
| Feedback started by the facilitator, 30                  | 30 (30)                | -⁵        | 180/180           | 6.2 / 8.3              | 3                    | 30 stored⁵      | -                  | 0                   | 1                       | 93                           | 1,851                         |
| Deployed evaluation ceiling (5,500 a minute), 10         | 10 (10)                | 0%        | 60/60             | 6.0 / 8.1              | 0                    | 0/10⁶           | -                  | 0                   | 0                       | 13                           | 210                           |

¹ All 6 messages answered and feedback ready within the participant's time. ² From sending to the stored reply, including waits, in simulated time. ³ Seen by the participant before they stopped waiting. ⁴ Real database waits (p95 1.7 s with one connection) multiplied by the time factor; see section 5.1. ⁵ The facilitator processed feedback after the participants had left: all 30 evaluations were stored, one per session. ⁶ Every evaluation was declined at once as too large and the participants were told it could not be prepared; no report was invented.

What the results show:

1. **The system behaves correctly under load.** In every scenario: never more conversations at once than allowed; one session per participant even after lost cookies and reconnections; admission in order of arrival (the longest overtake within a window of free places was 1.7 simulated seconds); no stored reply that a provider did not produce; no message answered twice; one evaluation per session; the workshop's request budget never exceeded.
2. **Up to about 30 participants together, the deployed providers keep up** (with the raised evaluation ceiling): every message answered in about 6-8 seconds and all feedback ready, the last within about 30 minutes.
3. **Feedback is the first limit.** At 50 participants and more, about 35 evaluations a day fit: the evaluation model's daily token ceiling (140,000) is used up. The rest wait, honestly, for the next day or a decision on evaluation capacity.
4. **Conversation capacity is the second limit.** At 100 participants together, Workers AI's daily allowance (300) runs out, Gemini's per-minute ceiling (7) becomes the bottleneck, and messages wait minutes; 16% of participants finish everything. The waiting room (20 at once) spreads the same load: 31% finish, and fewer messages wait.
5. **Failover absorbs throttling and an outage** at 30 participants: every message was answered, with waiting notices and longer tails (p95 up to about 7 minutes during the outage).
6. **When daily allowances are used up, participants wait and nothing is invented.**
7. **Database load grows with waiting.** Every waiting notice retry and every feedback check reloads the session: about 430 statements per participant at 10 participants, 900 at 30 and 2,200-3,600 at 50-100. Two workshops of 50 on one day would use Hyperdrive's 100,000 free daily queries (section 4).
8. **Duplicate protection.** The load tests found that two copies of the same message, queued together for capacity, could both be sent to the model when two places freed at once; the participant saw one reply, but free quota was spent twice. The coordinator now never grants a request while a twin is queued or in flight (fixed and covered by a unit test; no duplicate generation in the final run).

### 5.4 Re-run after the participant-text rule (Phase 11)

Run on 2026-11-28 with the same scenarios, after participants' text was limited to providers that neither train on nor review it (Gemini serves creators' rehearsals only). All 16 scenarios passed every invariant (about 37 minutes).

| Scenario (participants)        | Phase 9 complete | Phase 11 complete | Messages answered | Database queries (per participant) | Note                                                                                                                                                      |
| ------------------------------ | ---------------- | ----------------- | ----------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Together, 10                   | 100%             | 100%              | 100%              | 4,351 (435)                        | Workers AI 56, Groq 120B 4, feedback 10                                                                                                                   |
| Together, 20                   | 100%             | 100%              | 100%              | 13,559 (678)                       |                                                                                                                                                           |
| Together, 30                   | 100%             | 100%              | 100%              | 27,910 (930)                       | 7 participants saw a waiting notice                                                                                                                       |
| Together, 50                   | 70%              | 70%               | 100%              | 114,866 (2,297)                    | Feedback limit (35 a day); **above Hyperdrive's 100,000 queries a day**                                                                                   |
| Together, 100                  | 16%              | 2%                | 78%               | 272,822 (2,728)                    | Workers AI's 300 calls used up; message p95 about 8 minutes                                                                                               |
| Waiting room, 100 (20 at once) | 31%              | 0%                | 86%               | 371,457 (3,715)                    | Dialogue allowance used up (Workers AI 300, Groq 36); feedback "after most conversations end" never released while the queue kept 20 conversations active |

What changed and what it means:

1. **Up to 30 participants a day the result is unchanged**; Workers AI carries most messages and Groq the rest.
2. **Beyond about 50 messages-heavy participants a day the dialogue allowance runs out** (Workers AI's 300 daily calls plus Groq's per-minute ceiling); Gemini no longer absorbs the overflow.
3. **Database queries are a hard daily limit**: Hyperdrive's free plan allows 100,000 queries a day, which a 50-participant day already exceeds because every waiting notice and feedback check reloads the session. Keep pilot days well under 30 participants.
4. **With a long waiting room, release feedback yourself**: the "after most conversations end" timing waits until active conversations drop to a quarter of the limit, which a full queue prevents; the facilitator's "release feedback" control (WORKSHOP_RUNBOOK.md) is needed.

### 5.3 What the load tests do not show

- **Real provider behaviour.** Real free tiers throttle earlier or later than their published limits, change limits, return different errors, and slow down at busy times. Simulated providers model these as configured cases only.
- **Real database contention.** PGlite with one connection models queuing but not PostgreSQL's row locks between separate connections, Hyperdrive, network latency to the shared project, or the other applications in it. The admission's row lock and advisory lock were tested in sequence (database tests), not under truly parallel connections. `NGG_TEST_DATABASE_URL=... npm run test:db:postgres` runs the database tests against a real PostgreSQL server; the load tests do not.
- **Real browsers and networks.** Virtual participants call the app in process; mobile networks, tab suspension and slow devices are not simulated.
- **Cloudflare's per-request CPU limit and the Workers request allowance** are not enforced in the test process.

**Mock results are not production capacity.** They show that the system behaves correctly under load and which limit binds first.

## 6. Verified measurements and remaining uncertainty

Verified (recorded, dated measurements): role-play input tokens per turn on Groq (2,700, 2026-11-28) and the turn rate per participant in the Phase 7 benchmark. Nothing else in this document has been measured on the live service under workshop load.

Uncertain and to be verified:

| Item                                                                       | Why it matters                                                                                                                                               | How to verify                                         |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| gpt-oss-20b's real per-minute and daily token limits on NGG's Groq account | It is the only feedback model                                                                                                                                | Groq console, limits page (decision A12 step 6)       |
| Workers AI calls per day within 10,000 neurons                             | It carries most conversations                                                                                                                                | Cloudflare dashboard, Workers AI usage, after a pilot |
| Real response times under load                                             | Concurrency limits and waiting notices depend on them                                                                                                        | The facilitator dashboard (p50/p95) during a pilot    |
| Worker CPU time per request                                                | The free plan stops requests above 10 ms of CPU                                                                                                              | Cloudflare dashboard, Workers metrics, after a pilot  |
| Shared Supabase project load                                               | Other applications use the same database                                                                                                                     | Supabase dashboard, during and after a pilot          |
| Hebrew quality of the fallback models                                      | Every model is rated "adequate" until the Hebrew benchmark is reviewed; failover may move a conversation to another model of the same privacy class and tier | The approved Hebrew benchmark (A9)                    |

**Controlled live check.** The only way to confirm these figures is a small pilot on the preview, with explicit approval and within the free quotas: for example 3 facilitators acting as participants, 6 messages each, feedback after the conversations: about 18 conversation requests and 3 evaluations. The procedure is in WORKSHOP_RUNBOOK.md, section 6. It was not run in Phase 9.

## 7. Raising capacity without spending money

In order of effect, each needing a decision (MANUAL_ACTIONS.md):

1. **Feedback capacity (A12 step 6, A13).** Check gpt-oss-20b's real limits in the Groq console and set NGG's ceilings just below them; approve a second evaluation model after an approved benchmark run.
2. **Database concurrency (A13).** Raise `app_limits.max_concurrent_sessions` and `max_concurrent_sessions_per_org` (for example to 30) with a reviewed `update` in the shared project. This is NGG's own table; the change takes effect at once and can be reverted the same way. Check the shared project's capacity with its owner first.
3. **Spread the load.** Use gradual admission, feedback after most conversations end or started by the facilitator, and split large groups across sessions or days.
4. **Self-hosted model (B4).** Ollama on hardware NGG already owns, if an operator is available.

The zero-cost rule stays in force: no paid tier, no key rotation around a quota, no retries that work around a limit.
