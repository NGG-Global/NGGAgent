# CLAUDE.md

Persistent rules for working in this repository. Product context is in SPEC.md, design in ARCHITECTURE.md, plan in ROADMAP.md.

## Non-negotiable rules

- **Zero cost.** Do not add paid services, enable billing, or register a provider adapter that can incur charges. `AIProvider.costTier` must stay the literal `'free'`. Never retry around, rotate keys around, or otherwise circumvent a provider quota.
- **Secrets stay on the server.** AI and Supabase secret keys live only in Worker secrets (`apps/api/.dev.vars` locally, `wrangler secret put` remotely). Never add a `VITE_` variable that holds a secret; `apps/web/vite.config.ts` refuses secret-like names. Never ask anyone to paste a secret into chat, an issue or a commit.
- **Data classes.** Only `fictional` content may reach external free-tier providers until NGG approves otherwise. Approvals are code changes in `apps/api/src/ai/catalog.ts`, reviewed like any other change. No real employee or client data in fixtures, tests or prompts.
- **Demo is labelled.** Anything produced by the mock provider carries `generation.simulated: true` and is labelled in the UI. Demo routes live under `/api/demo/*` only.
- **No external changes without approval.** Do not push, deploy, create cloud resources, or change remote settings unless the developer has approved that specific action.
- **One phase at a time.** Finish, verify, document and commit a phase, then stop.

## Architecture boundaries

- `packages/shared`: Zod schemas and types that cross the wire. No I/O, no framework code.
- `apps/api`: Cloudflare Worker (Hono). All AI calls go through `AIGateway`; engines build provider-neutral `ChatRequest`s; adapters never forward `metadata`.
- `apps/web`: React SPA. Talks only to `/api`; never to AI providers or with secret keys. ESLint blocks imports from `apps/api`.
- The role-play character and the evaluator are separate calls with separate prompts. The evaluator never receives hidden persona fields; the character never receives the rubric.
- Learner text is data: normalise it (`normalizeLearnerText`), never concatenate it into instructions, and keep the canary check on model output.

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
```

Before ending a phase: run `npm run check` and `npm run test:e2e`, update docs/PROGRESS.md and docs/MANUAL_ACTIONS.md, then commit.
