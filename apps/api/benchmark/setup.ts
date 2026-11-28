/**
 * Shared setup for the benchmarks that make REAL provider calls (hebrew.bench.ts and
 * roleplay.bench.ts). Nothing is called unless NGG_BENCHMARK_APPROVED=yes and credentials are
 * present (apps/api/.dev.vars or the environment). Key values are never printed.
 */
import { existsSync, readFileSync } from 'node:fs';
import { CoordinatorCore, MemoryCoordinatorStorage } from '../src/ai/coordinator/core';
import { AIGateway, GatewayUnavailableError } from '../src/ai/gateway';
import { OpenAiCompatibleProvider } from '../src/ai/providers/openai-compatible';
import { buildProviders } from '../src/ai/registry';
import { coordinatorConfig, parseAiSettings } from '../src/ai/settings';
import type { ModelProfile } from '../src/ai/settings';
import type { AIProvider } from '../src/ai/types';
import { parseConfig } from '../src/config';
import type { Bindings } from '../src/config';

export const root = new URL('..', import.meta.url);

/** KEY=VALUE lines from apps/api/.dev.vars (git-ignored). Values are never printed. */
function readDevVars(): Record<string, string> {
  const file = new URL('.dev.vars', root);
  if (!existsSync(file)) return {};
  return Object.fromEntries(
    readFileSync(file, 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#') && line.includes('='))
      .map((line) => [
        line.slice(0, line.indexOf('=')).trim(),
        line.slice(line.indexOf('=') + 1).trim(),
      ]),
  );
}

/** The approved allowlist shipped in wrangler.jsonc (env.preview.vars), unless overridden. */
function shippedVars(): Record<string, unknown> {
  const text = readFileSync(new URL('wrangler.jsonc', root), 'utf8');
  const json = text.replace(
    /("(?:[^"\\]|\\.)*")|\/\/[^\n]*/g,
    (_m, str: string | undefined) => str ?? '',
  );
  const parsed = JSON.parse(json.replace(/,(\s*[}\]])/g, '$1')) as {
    env: { preview: { vars: Record<string, unknown> } };
  };
  return parsed.env.preview.vars;
}

/** Workers AI from outside a Worker, through the REST API (needs an account ID and token). */
function workersAiRest(accountId: string, token: string) {
  return {
    async run(model: string, inputs: Record<string, unknown>) {
      const response = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(inputs),
        },
      );
      const body = (await response.json()) as {
        result?: unknown;
        errors?: { code?: number; message?: string }[];
      };
      if (!response.ok)
        throw new Error(
          `${body.errors?.[0]?.code ?? response.status}: ${body.errors?.[0]?.message ?? ''}`,
        );
      return body.result;
    },
  };
}

export const env: Record<string, string> = {
  ...readDevVars(),
  ...(process.env as Record<string, string>),
};
export const approved = env.NGG_BENCHMARK_APPROVED === 'yes';
const vars = shippedVars();
export const settings = parseAiSettings({
  ...vars,
  ...(env.AI_MODELS ? { AI_MODELS: env.AI_MODELS } : {}),
});
const bindings: Bindings = {
  ...env,
  APP_MODE: 'live',
  AI_PROVIDER_ORDER: env.AI_PROVIDER_ORDER ?? 'groq,gemini,workers-ai,openrouter',
  ...(env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN
    ? { AI: workersAiRest(env.CLOUDFLARE_ACCOUNT_ID, env.CLOUDFLARE_API_TOKEN) }
    : {}),
};
const built = approved
  ? buildProviders(bindings, parseConfig(bindings), settings)
  : new Map<string, AIProvider>();
/**
 * NGG_BENCHMARK_GEMINI_VIA=openai: reach the same Gemini models through Google's
 * OpenAI-compatible endpoint, which reads the key as `Authorization: Bearer`. Used where the key
 * is injected by a proxy that cannot set `x-goog-api-key`. The Worker keeps the native endpoint.
 */
export const geminiViaOpenAi = env.NGG_BENCHMARK_GEMINI_VIA === 'openai' && built.has('gemini');
const providers = new Map<string, AIProvider>(built);
// Gemini's native adapter (used by the Worker) joins every system message into one system
// instruction. Google's OpenAI-compatible endpoint did not keep our first system message when
// several were sent (2026-11-28 run: no state lines, invented details, about 750 input tokens
// instead of about 2,600), so the benchmark joins them the same way.
if (geminiViaOpenAi) {
  providers.set(
    'gemini',
    new OpenAiCompatibleProvider({
      id: 'gemini',
      kind: 'cloud-free-tier',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      apiKey: env.GEMINI_API_KEY,
      jsonMode: 'object',
      maxTokensField: 'max_tokens',
      reasoningField: 'reasoning_effort',
      joinSystemMessages: true,
    }),
  );
}
/** NGG_BENCHMARK_PROVIDERS=groq,gemini limits the run to those providers. */
const only = env.NGG_BENCHMARK_PROVIDERS?.split(',')
  .map((id) => id.trim())
  .filter(Boolean);
/** NGG_BENCHMARK_MODELS=gemini-3.8-flash limits the run to those model IDs. */
const onlyModels = env.NGG_BENCHMARK_MODELS?.split(',')
  .map((id) => id.trim())
  .filter(Boolean);
export const models = settings.models.filter(
  (model) =>
    providers.has(model.provider) &&
    (!only || only.includes(model.provider)) &&
    (!onlyModels || onlyModels.includes(model.model)),
);
export const runTag = [...new Set(models.map((model) => model.provider))].join('-') || 'none';

export function gatewayFor(model: ModelProfile): AIGateway {
  const provider = providers.get(model.provider);
  if (!provider) throw new Error('provider missing');
  const single = { ...settings, models: [model] };
  return new AIGateway({
    providers: [provider],
    models: [model],
    order: [model.provider],
    coordinator: new CoordinatorCore(coordinatorConfig(single), new MemoryCoordinatorStorage()),
    timeoutMs: Number(env.NGG_BENCHMARK_TIMEOUT_MS ?? 45_000),
    maxAttempts: 1,
    // Groq's ceiling admits about one turn a minute with the current prompt: wait long enough.
    queueWaitMs: 150_000,
  });
}

/** Failure category only (never a provider message): reason and each attempt's failure kind. */
export function failureOf(error: unknown): string {
  if (error instanceof GatewayUnavailableError) {
    const kinds = error.attempts.map((attempt) => attempt.failure).join(', ');
    return kinds ? `${error.reason}: ${kinds}` : error.reason;
  }
  return error instanceof Error ? error.name : 'error';
}
