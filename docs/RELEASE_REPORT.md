# Release report: pilot readiness (Phase 11)

Date: 2026-11-28. Prepared as an independent engineering, security and release review of the code as it stands, not of earlier phase reports. Companion documents: docs/SECURITY_REVIEW.md (findings), docs/DEPLOYMENT.md (manual steps), docs/KNOWN_LIMITATIONS.md (free-tier terms read on 2026-11-28), docs/CAPACITY_PLANNING.md.

## Verdict

**NGG Simulation Studio is ready for a limited, supervised pilot, not for enterprise production.** It is fit for one organisation, fictional or non-confidential content, up to 8 participants in conversation at a time and about 15 complete participations (conversation and feedback) a day. That holds once the manual steps in docs/DEPLOYMENT.md are done and the open decisions below are taken. Its AI quality has been checked by people only on small fictional samples, the evaluator has never run on a real model, and the platform runs on free tiers with no availability guarantee. The decisive open items are listed in section 9.

## 1. What this report is based on

| Evidence                         | Result (2026-11-28)                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`                  | passed: typecheck, lint (zero warnings), format, migration lint (11 files), 673 tests (shared 24, API 380, web 97, database 172), production builds                                                                                                                                                                                                                                   |
| End-to-end tests (Playwright)    | 57 passed on desktop, tablet and phone sizes with axe-core accessibility scans (Chromium)                                                                                                                                                                                                                                                                                             |
| Load tests (`npm run test:load`) | 16 scenarios, 10 to 100 participants, every invariant held (about 37 minutes); re-run after the participant-text rule (CAPACITY_PLANNING.md, section 5.4)                                                                                                                                                                                                                             |
| Journey test                     | `apps/api/test/pilot-journey.test.ts`: the whole pilot path in one run through the real Worker app and database functions (section 2)                                                                                                                                                                                                                                                 |
| Security review                  | Secret scan of all 32 commits, `npm audit`, an independent code review, verification of every finding; 1 high and 1 high (data handling) finding fixed (docs/SECURITY_REVIEW.md)                                                                                                                                                                                                      |
| Zero-budget audit                | Official pricing, limit and terms pages of every enabled dependency read on 2026-11-28 (section 5)                                                                                                                                                                                                                                                                                    |
| Production build                 | `wrangler deploy --env production --dry-run`: 993 KiB (248 KiB compressed); bindings Durable Object, Hyperdrive, Workers AI; production configuration parsed by tests                                                                                                                                                                                                                 |
| Visual QA                        | 27 screenshots of the creator workspace (overview, simulations, editor, workshops, analytics, providers) and the participant flow (introduction, conversation, feedback) at phone, tablet and desktop widths, in demo mode with the real Worker; no console or page errors and no layout defects found. Phase 10's branded participant and branding screens were checked the same day |
| Live providers                   | **Not run in this phase.** The controlled live Hebrew check is prepared and tested in-process (`npm run pilot:live-check`), waiting for approval                                                                                                                                                                                                                                      |

"Automated" below means the real application code and the real database functions (PostgreSQL on PGlite, the same migrations as the shared project) with scripted AI providers. It proves the logic, the security boundaries and the data flow, not the quality of real model output.

## 2. Verified features

| Workflow step               | How it was verified                                                                                                                                                                                                               | Level                                                                                     |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Creator authentication      | Password sign-in through the Worker; tokens only in HttpOnly cookies; refused without an NGG profile, when suspended, with a wrong password; forged tokens refused locally                                                        | Automated; live on the preview since 2026-11-27                                           |
| Organisation management     | The documented SQL procedure (`bootstrap_platform_admin`, `admin_create_organization`, `admin_upsert_profile`, `admin_grant_membership`), audited; one first administrator only. **No screen**: administrators use the SQL Editor | Automated; used on the shared project in Phase 3                                          |
| Agent creation              | From a template, saved as a draft with revisions                                                                                                                                                                                  | Automated                                                                                 |
| Behaviour configuration     | Behaviour rules, disclosure stages, state variables and endings saved and compiled into the character prompt; rules interpreted by the model, never as keywords                                                                   | Automated; live role-play measured in Phase 7 (about 150 approved calls, Groq and Gemini) |
| Knowledge attachment        | A knowledge base with a text document attached to the character; the rehearsal prompt contains the excerpt as labelled data; evaluator-only material never reaches the character                                                  | Automated                                                                                 |
| Evaluation rubric           | Criteria with observable behaviours, anchors and scale saved and validated; rubric reaches the evaluator only                                                                                                                     | Automated                                                                                 |
| Draft testing               | Live rehearsal of an unsaved draft (now requires a database-confirmed creator role)                                                                                                                                               | Automated; live on the preview since 2026-11-27                                           |
| Publishing                  | Immutable versions; later draft changes do not alter them; unpublishing; republishing as a new version                                                                                                                            | Automated                                                                                 |
| Participant access          | Anonymous link with learner-safe preview only; access codes; sign-in links for organisation members; expiry; maximum starts and conversations at once                                                                             | Automated                                                                                 |
| Conversation                | Turns with idempotency keys; the model's state line never reaches the participant; participants' text routed only to Groq and Workers AI                                                                                          | Automated; live Groq and Gemini role-play in Phase 7                                      |
| Evaluation                  | Feedback from the evaluator projection; quotations verified word for word; one job per session                                                                                                                                    | Automated only: **never run on a real model**                                             |
| Workshop admission controls | Workshop link with an access code, open, a full workshop queues the next participant, close stops admissions while conversations continue; Phase 9 load tests for 10-100 participants                                             | Automated; load tests with simulated providers                                            |
| Link revocation             | A revoked link admits nobody and shows no branding; an existing session can still finish                                                                                                                                          | Automated                                                                                 |
| Privacy and branding        | Privacy notice, nicknames, participant deletion (with session notes), organisation retention, branding with accessible accent                                                                                                     | Automated                                                                                 |

## 3. Mock-only or unverified live

- **Evaluation on a real model:** the evaluator prompt, quotation verification and retries were tested only with scripted output. A free model may reject or mis-cite more than the tests assume.
- **Workers AI role-play** (Gemma 4 26B): it carries most participant conversations in production, but its role-play quality was not measured on the live model.
- **Hebrew quality:** every model is rated "adequate" until two NGG reviewers score the benchmark reports. Observed weaknesses: early agreement, disclosure out of order, masculine address forms (KNOWN_LIMITATIONS).
- **Capacity:** every figure in section 6 is an estimate or a simulated-provider load test. No workshop has run on the live service.
- **The demo mode and the scripted participant demo (`/p/...`):** deterministic mock, labelled; off in production.
- **The retention job** has never run on the shared project (no Cron Trigger was enabled); production enables it.

## 4. Security findings

Details and evidence: docs/SECURITY_REVIEW.md.

| ID        | Severity             | Summary                                                                                                                                              | Status                       |
| --------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| H1        | High                 | Live rehearsals checked the Supabase identity, not NGG access                                                                                        | Fixed, regression-tested     |
| P1        | High (data handling) | Participants' text could reach Gemini's unpaid tier (product improvement, human review)                                                              | Fixed, regression-tested     |
| M1        | Medium               | No per-client limit on public link endpoints; logos uncached                                                                                         | Partly mitigated             |
| M2        | Medium               | A leaked link can use up its organisation's daily sessions                                                                                           | Accepted, operating rules    |
| M3        | Medium               | Forged credentials could drive calls to Supabase Auth                                                                                                | Mitigated, regression-tested |
| L1-L5, I1 | Low / info           | Health detail, identifiers in participant data, error messages in logs (fixed), viewers read workshops, creators' direct storage access, demo routes | Fixed or accepted            |

No credentials were found in the repository or its history; `npm audit` reports no vulnerabilities. Prompt secrecy is not claimed: the rubric and evaluator instructions are kept out of the character's prompt by design, but the character's own hidden information can be coaxed out by a determined participant.

## 5. Zero-budget audit

Every enabled dependency, re-checked on 2026-11-28 against its official pages (figures and links in docs/KNOWN_LIMITATIONS.md, section 3):

| Dependency                                                           | Can it charge?                                                                                          | Protection                                                                                                      | Human check (DEPLOYMENT.md, P2)              |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Cloudflare Workers, Static Assets, Durable Objects, Hyperdrive, Cron | Not on the Free plan without a payment method; beyond free limits requests fail                         | NGG's daily and concurrency ceilings; Workers AI ceiling of 300 calls a day                                     | Free plan, no payment method                 |
| Cloudflare Workers AI                                                | Free plan: fails beyond 10,000 neurons a day. **Workers Paid: billed beyond it**                        | Ceiling of 300 short calls a day (about 9,000 neurons at today's prompt sizes); no paid-only models allowlisted | The account stays on Workers Free            |
| Workers Logs                                                         | Move to Cloudflare Observability pricing on 1 December 2026; Free-plan effect not stated                | Logs are minimal; `wrangler tail` works without Workers Logs                                                    | Observability setting                        |
| Supabase (shared project)                                            | Spend caps are described for Pro; whether a Free organisation can be billed beyond quotas is not stated | NGG's `app_limits` (database size, storage, sessions, rates)                                                    | Free organisation, no payment method         |
| Groq                                                                 | Only after upgrading to the Developer tier with a payment method                                        | Ceilings below the published free limits; 429s are respected, never worked around                               | Free plan; confirm gpt-oss-20b limits        |
| Google Gemini                                                        | Becomes paid if its Google Cloud project is linked to a billing account                                 | Not used in production; preview rehearsals only                                                                 | The AI Studio project has no billing account |
| OpenRouter                                                           | A fallback list with a paid model is billed                                                             | Not in the provider order; `:free` only, no fallback list, provider fallbacks off, a paid response disables it  | No credits purchased                         |
| GitHub Actions                                                       | Beyond the included minutes only with a payment method                                                  | About 5 minutes per deployment                                                                                  | No payment method, or a zero budget          |

**Model licensing:** gpt-oss (Apache 2.0) and Gemma 4 (Apache 2.0, per the licence page the Gemma terms link to). NGG uses outputs for developmental feedback only, never for personnel decisions, which is also consistent with the older Gemma prohibited-use policy and with Google's and Groq's usage policies. **Data terms:** Groq keeps no inference data by default (up to 30 days of logs for abuse); Workers AI lists Gemma 4 as zero data retention; Gemini's unpaid tier allows product improvement and human review, hence the participant rule (P1).

**Disabled because they could require payment or broke data terms:** Gemini and OpenRouter in production; paid-only Workers AI models (never allowlisted); the OpenRouter `models` fallback list (never sent).

## 6. Measured capacity

What was measured:

- **Load tests (simulated providers, real application and database functions, accelerated time; re-run after the participant-text rule):** up to 30 participants together, every participant finished the conversation and received feedback; at 50 together, 70% (the daily feedback limit, about 35); at 100 together, 2% finished and 78% of messages were answered, because Workers AI's 300 daily calls ran out once Gemini no longer took participants' messages. Database queries rose from about 4,400 for 10 participants to 28,000 for 30 and 115,000 for 50, above Hyperdrive's free 100,000 a day. With a long waiting room, feedback set to "after most conversations end" was never released; the facilitator must release it (CAPACITY_PLANNING.md, section 5.4)
- **Real usage:** a Groq role-play turn used about 2,700 input tokens (Phase 7, measured); Phase 9 counted about 430 database statements per participant at 10 participants.

Estimated for the production configuration (the estimator, safety factor 0.6, the fictional template, six messages, feedback after most conversations end):

| Figure                               | Production estimate | Binding limit                                                           |
| ------------------------------------ | ------------------- | ----------------------------------------------------------------------- |
| Participants in conversation at once | **8**               | The database's concurrent-session limit (`app_limits`, 8); 22 if raised |
| Dialogue requests a minute / a day   | 22 / 197            | Workers AI (300 a day, a neuron estimate) and Groq gpt-oss-120b         |
| Evaluations a minute / a day         | 0.7 / 21            | Groq gpt-oss-20b at 7,000 tokens a minute and 180,000 a day             |
| **Complete participations a day**    | **about 16**        | Evaluations                                                             |
| Admissions a minute through one link | 20                  | `link_redemptions_per_minute`                                           |

The preview as deployed today estimates **0** complete participations, because its evaluation ceiling (5,500 tokens a minute) cannot fit the feedback of a six-message conversation. Production raises it within Groq's published limits.

## 7. Remaining bugs and infrastructure limits

- **Feedback capacity** is the tightest resource (section 6). Longer conversations need more evaluation tokens; keep pilot simulations at about six participant messages.
- **Model behaviour** (observed live in Phase 7): early agreement in some scenarios, hidden information revealed out of order, masculine second-person forms in Hebrew despite the platform rule, weaker memory beyond the history window on Groq.
- **No per-client rate limit** on public endpoints (SECURITY_REVIEW.md, M1-M3).
- **One database** shared by the preview and production (organisations separate tenants); **one live AI Worker** at a time.
- **Free tiers have no availability guarantee**; Supabase pauses Free projects after 7 days of low activity; Hyperdrive allows 100,000 queries a day; the Workers CPU limit (10 ms per request) has not been measured with real provider responses.
- **Browser coverage**: end-to-end tests run on Chromium only (desktop, tablet and phone sizes); Safari and Firefox are untested.
- **No access management screen**; organisations and people are provisioned in the SQL Editor.
- All functional limitations: docs/KNOWN_LIMITATIONS.md.

## 8. Recommended pilot size

**One client organisation, one simulation, 8-10 participants in one workshop, six messages each, feedback after the conversations.** That is up to 8 in conversation at a time, with the waiting room admitting the rest as places free up, and about 15 complete participations in the day. Run the live Hebrew check (DEPLOYMENT.md, V3) and a rehearsal by three facilitators before the workshop. Expand only after two NGG reviewers have scored real conversations and feedback, and after the decisions in section 9.

Do not run several workshops on the same day, invite more than about 15 participants a day, use real employee or client data, or use the scores for personnel decisions.

## 9. Open decisions and unverified assumptions

**Decisions before the pilot (MANUAL_ACTIONS A15):**

1. Restore GitHub access and approve the push (deploys the preview with the Phase 9-11 fixes).
2. Confirm in the Groq console that gpt-oss-20b allows at least 8,000 tokens a minute and 200,000 a day (production's feedback ceiling depends on it).
3. Approve the production steps in DEPLOYMENT.md, including pausing the preview's live AI.
4. Approve the live Hebrew check (about ten provider calls) and have two reviewers read it.
5. Keep Gemini out of participant conversations (recommended) or decide otherwise after a data-protection review.

**Unverified assumptions:**

- Free-tier figures and terms as read on 2026-11-28; providers change them without notice (several Gemini prices and Cloudflare's log pricing change on 1 December 2026).
- Groq's page did not let the free and Developer plan figures be told apart; NGG's ceilings assume the free plan allows at least 8,000 tokens a minute for gpt-oss-20b.
- Workers AI neuron use per call is estimated from the listed token prices, not measured in the dashboard.
- Supabase does not state whether a Free organisation can be billed beyond its quotas.
- The shared project's Auth rate limits are per address; Cloudflare's egress addresses are shared by all NGG sign-ins.
- The evaluator's judgement has not been compared with NGG assessors.
- PostgreSQL row locks were tested in sequence, not across separate live connections.

## 10. Manual deployment steps (summary)

The full, labelled procedure is docs/DEPLOYMENT.md:

| Step | Who                         | Action                                                                                         |
| ---- | --------------------------- | ---------------------------------------------------------------------------------------------- |
| P1   | HUMAN                       | Decide the pilot scope (section 8)                                                             |
| P2   | HUMAN                       | Check Cloudflare, Supabase, Groq, Gemini and GitHub billing; renew the deployment token        |
| P3   | HUMAN                       | Confirm migrations 1-11 (`verify_applied.sql`); Phase 11 has no migration                      |
| P4   | HUMAN                       | Create the GitHub environment `production` with required reviewers                             |
| P5   | CLAUDE, after approval      | Push the Phase 9-11 commits (deploys the preview)                                              |
| P6   | CLAUDE, after approval      | Pause the preview's live AI                                                                    |
| P7   | CLAUDE tags, HUMAN approves | Tag `pilot-v1`; approve the run in GitHub                                                      |
| P8   | HUMAN                       | Add `GROQ_API_KEY` to the production Worker in the Cloudflare dashboard                        |
| P9   | HUMAN (+ CLAUDE for V3)     | Health, sign-in, publishing, a phone check, the live Hebrew check, the retention job           |
| P10  | HUMAN                       | Provision the organisation, administrators and creators in the SQL Editor; branding            |
| P11  | HUMAN                       | During the pilot: watch the dashboard; pause AI if needed; rollback via Cloudflare deployments |

Verification URL after deployment: **https://ngg-simulation-studio.dor-va.workers.dev/api/health**.
