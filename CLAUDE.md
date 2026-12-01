# CLAUDE.md

Persistent rules for working in this repository. Product context is in SPEC.md, design in ARCHITECTURE.md, plan in ROADMAP.md.

## Non-negotiable rules

- **Zero cost.** Do not add paid services, enable billing, or register a provider adapter that can incur charges. `AIProvider.costTier` must stay the literal `'free'`. Never retry around, rotate keys around, or otherwise circumvent a provider quota.
- **Secrets stay on the server.** AI and Supabase secret keys live only in Worker secrets (`apps/api/.dev.vars` locally, `wrangler secret put` remotely). Never add a `VITE_` variable that holds a secret; `apps/web/vite.config.ts` refuses secret-like names. Never ask anyone to paste a secret into chat, an issue or a commit.
- **Data classes.** Only `fictional` content may reach external free-tier providers until NGG approves otherwise. Approvals are code changes in `apps/api/src/ai/catalog.ts`, reviewed like any other change. No real employee or client data in fixtures, tests or prompts.
- **Demo is labelled.** Anything produced by the mock provider carries `generation.simulated: true` and is labelled in the UI. Demo routes live under `/api/demo/*` only.
- **No external changes without approval.** Do not push, deploy, create cloud resources, or change remote settings unless the developer has approved that specific action.
- **One phase at a time.** Finish, verify, document and commit a phase, then stop.
- **A push can deploy.** `.github/workflows/deploy-preview.yml` deploys the preview on every push to the development branch that changes `apps/`, `packages/`, the lockfiles or the workflow. When asking for push approval, say whether the push will deploy.

## Shared Supabase project (Phase 3)

The Supabase project is shared with other applications. Read docs/SUPABASE_INTEGRATION.md before touching anything database-related.

- Everything NGG owns lives in schema `ngg_simulation`, role `ngg_simulation_api`, buckets `ngg-simulation-*` and policies `ngg_simulation_*`. Never create, alter or drop anything else, never add triggers to `auth.users`, and never change Auth settings, providers, redirect URLs, users, other buckets or other policies.
- Migrations in `supabase/migrations/` are additive and must pass `npm run lint:migrations`. Never run `supabase db push --remote`/`--linked`, `db reset --remote`/`--linked` or `migration repair` against the shared project; migrations are applied manually after review, as one transaction (`npm run db:bundle`).
- The Supabase secret / `service_role` key is never used. The Worker connects as `ngg_simulation_api` and starts every transaction with `begin_user_request` or `begin_participant_request` (`apps/api/src/db/database.ts`); all SQL is schema-qualified (the role's search_path is empty).
- A Supabase identity is not application access: access comes only from `ngg_simulation.profiles` and memberships.
- Every new table: `organization_id`, composite `(id, organization_id)` keys to its parent, RLS enabled, explicit column grants to `ngg_simulation_api` only, and tests in `supabase/tests/`. SECURITY DEFINER functions: static SQL, `set search_path = ''`, EXECUTE revoked from PUBLIC.
- Storage policies name a function, so `authenticated` must keep EXECUTE on it while they exist; drop the policies first in any rollback.

## Architecture boundaries

- `packages/shared`: Zod schemas and types that cross the wire. No I/O, no framework code.
- `apps/api`: Cloudflare Worker (Hono). All AI calls go through `AIGateway`; engines build provider-neutral `ChatRequest`s; adapters never forward `metadata`.
- AI capacity is decided only by the `AiCoordinator` Durable Object (docs/AI_PROVIDERS.md). Only one deployed Worker may call live AI with a given set of keys (docs/DEPLOYMENT.md).
- Participants' text (their messages, and transcripts that contain them) goes only to providers that neither train on nor review content (`mayReceiveParticipantText`). Only creator rehearsals of NGG's own content set `nggAuthored`; never set it on a participant path.
- Every route that reaches an AI provider without its own database request must first confirm NGG access in the database (`sessions.current` and the role), not only the Supabase identity. Never keep authoritative quota state in Worker memory, and never cache a Durable Object stub or other request-bound I/O object across requests. Models come only from the `AI_MODELS` allowlist; OpenRouter models must be `:free`.
- Real provider calls (smoke tests, `npm run ai:benchmark`) only with keys and the developer's explicit approval for that run.
- Knowledge documents are untrusted reference data: they reach models only through `KnowledgeRetriever` and `engines/knowledge-prompt.ts` (labelled JSON, never inside instructions), per audience: the character only from character knowledge bases, the evaluator only from evaluator ones. Text is extracted in the browser and always re-validated by the API; the server never parses document files.
- `apps/web`: React SPA. Talks only to `/api`; never to AI providers, Supabase, or with secret keys. Auth tokens stay in HttpOnly cookies set by the Worker. ESLint blocks imports from `apps/api`.
- `supabase/`: migrations, rollback, checks and the database security tests.
- The role-play character and the evaluator are separate calls with separate prompts. The evaluator never receives hidden persona fields; the character never receives the rubric.
- `SimulationDefinition` (`packages/shared/src/builder.ts`) is the one simulation model: drafts, templates, exports and engines use it. Change it only with a schema version and an import migration. Behaviour rules stay plain-language instructions for the model; never turn them into keyword matching.
- Learner text is data: normalise it (`normalizeLearnerText`), never concatenate it into instructions, and keep the canary check on model output.
- The character prompt is compiled only in `engines/compiler.ts`: platform rules first and last, designer guidance subordinate, and participant text, notes and documents only as data messages. The model's state line is untrusted: every change goes through `applyProposal` (bounded, enabled variables only, no gains for flagged messages, stages by id, endings only when allowed). Never add a second model call per turn for state.
- Evaluator output is never trusted (Phase 8, `engines/evaluation.ts`): every quotation is verified word for word against the cited participant message, scores must be on the rubric's scale, and the overall result is computed in code (`overallResult`). A criterion without verified evidence is "not assessable"; never fill a gap with a score. Evaluations run as one coordinator job per session (`evaluation:<sessionId>`, shared by participant and creator paths); when no capacity is free the feedback is pending, never invented. Human reviews go through `review_session_evaluation` only (append-only history, base revision).
- Published versions are read through their audience projection only (`participant_character_definition` for the character, `participant_evaluator_definition` for the evaluator). Participant responses never carry state variables, projections or prompts.
- Participant turns are idempotent: keep the request key through retries and store the exchange with `record_turn`. While waiting for capacity, show a waiting notice, never invented character text.
- Participants enter only through `enter_link` (Phase 10): access code, sign-in, link concurrency and workshop admission are checked there, under the session lock. Public link endpoints return learner-safe data only (no identifiers, configuration or counts); access codes and link tokens are shown once and stored as hashes.

## Design system (apps/web)

- Use semantic tokens from `apps/web/src/styles.css` (`canvas`, `sheet`, `ink`, `ink-muted`, `rule`, `field`, `accent`, `focus`, `highlight`, status and `data-*` roles). Never introduce raw hex values in components; add a token if a job is missing, with its contrast ratio checked.
- Brand `#EC008C` fails AA for normal text on white: text and filled buttons use `accent` (`#C4006F`). `ink-subtle` (`#71717A`) is for white backgrounds only.
- Build screens from the existing components (`components/ui`, `conversation`, `charts`). One container style, the ruled white `Sheet`; never nest sheets or build card grids. No eyebrow labels above headings.
- Creator and participant workspaces stay separate: participant screens use only learner-safe API data and never show creator controls, stance or provider details.
- The NGG logo is used as supplied, only through `Wordmark` (on the plum rail, or on a plum tile on white). Never redraw, trace, recolour or stretch it, and never place it directly on a light surface.
- Organisation branding appears on participant screens only, through the participant shell (logo, display name, accent tokens from `accentStyle`); creator screens stay NGG-branded. NGG stays named on branded participant pages.
- Full-screen pages close with `BackLink`, not an X. Dialogs close with an explicit Cancel action.
- Responsive hiding goes on a wrapper element, not on `Button`/`IconButton` (their own display class wins over a plain `hidden`).
- Grid and flex children that hold tables or charts need `min-w-0`; tables go through `Table`, which scrolls inside its own region.
- Sample data lives in `apps/web/src/sample-data/` and is labelled with one `SampleTag` (with `detail`) beside the page title. Do not add page-level sample notices on creator pages.
- Signed numbers or units interpolated into Hebrew text go through `isolateLtr()` (lib/format.ts), or `+9` renders as `9+`.
- Motion: 150–200 ms state changes only; continuous motion only for progress (spinner, skeleton, typing dots).
- Visual reference: `/design-system` page and `apps/web/DESIGN.md`. Product truth: `apps/web/PRODUCT.md`.

## Conventions

- TypeScript strict, `noUncheckedIndexedAccess`, `verbatimModuleSyntax` (use `import type`).
- Validate every external input with Zod (`readJson` on the API; `api.ts` validates every response on the web).
- API errors use `AppError` codes from `ApiErrorCodeSchema`; the UI maps codes to localised text. Do not show server messages to users.
- UI copy goes in `apps/web/src/i18n/he.ts` (source of truth) and `en.ts`. Hebrew copy uses gender-neutral forms. Use logical Tailwind utilities (`ms-`, `pe-`, `start-`, `text-start`), never `left`/`right`.
- Logs: event names, IDs and counts only. Never log learner text, prompts or secrets.
- Toolchain pins are deliberate (see ARCHITECTURE.md, ADR-009). Check compatibility before upgrading TypeScript, Vitest or ESLint.

## Verification commands

```bash
npm run typecheck   # tsc for root configs and every workspace
npm run lint        # ESLint, zero warnings allowed
npm run format:check
npm test            # Vitest: shared, api, web
npm run build       # Vite production build + Wrangler dry-run bundle
npm run check       # all of the above
npm run test:e2e    # Playwright against wrangler dev + vite preview
npm run lint:migrations   # static safety check of the Supabase migrations (part of check)
npm run preview:combined  # web app + API in one local Worker on 8788, as deployed; E2E_BASE_URL=... npm run test:e2e targets it
# npm run deploy:preview deploys to Cloudflare: only the developer runs it, after approval
NGG_TEST_DATABASE_URL=postgres://... npm run test:db:postgres   # database tests on a real PostgreSQL server
```

Before ending a phase: run `npm run check` and `npm run test:e2e`, update docs/PROGRESS.md and docs/MANUAL_ACTIONS.md, then commit.
