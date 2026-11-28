import type { ProviderId } from '@ngg/shared';
import type { AppConfig, Bindings } from '../config';
import { GeminiProvider } from './providers/gemini';
import { readOpenAiStyleLimits } from './providers/http';
import { OpenAiCompatibleProvider } from './providers/openai-compatible';
import type { FetchLike } from './providers/openai-compatible';
import { WorkersAiProvider } from './providers/workers-ai';
import type { WorkersAiBinding } from './providers/workers-ai';
import type { AiSettings, ModelProfile } from './settings';
import { ProviderError } from './types';
import type { AIProvider } from './types';

/** Providers that have an adapter in this version. */
export const LIVE_PROVIDERS: readonly ProviderId[] = [
  'gemini',
  'groq',
  'openrouter',
  'workers-ai',
  'ollama',
];

/**
 * OpenRouter 429s: OpenRouter governs free capacity per account, so its own limits are
 * account-wide; a spent daily free allowance is a quota, not a burst.
 */
function interpretOpenRouter429(body: string) {
  const daily = /per[- ]?day|daily|free-models-per-day/i.test(body);
  return {
    kind: daily ? ('quota_exhausted' as const) : ('rate_limited' as const),
    scope: 'provider' as const,
  };
}

/**
 * Tripwire for the zero-cost rule: a response from anything but a `:free` model, or with a
 * non-zero cost, disables OpenRouter until an administrator looks (treated as an auth failure).
 */
function checkOpenRouterFree(json: { model?: string; usage?: Record<string, unknown> }): void {
  const cost = json.usage?.cost;
  const paidModel = typeof json.model === 'string' && !json.model.endsWith(':free');
  const charged = typeof cost === 'number' && cost > 0;
  if (paidModel || charged) {
    console.error(JSON.stringify({ event: 'openrouter_not_free', paidModel, charged }));
    throw new ProviderError('auth', 'openrouter served a non-free request', undefined, 'provider');
  }
}

export interface RegistryOptions {
  fetch?: FetchLike;
  appTitle?: string;
}

/**
 * Builds the adapters that may be used: live mode only, listed in AI_PROVIDER_ORDER, with
 * credentials (or the Workers AI binding) present. Keys are read here and kept in the adapter.
 */
export function buildProviders(
  env: Bindings,
  config: AppConfig,
  settings: AiSettings,
  options: RegistryOptions = {},
): Map<ProviderId, AIProvider> {
  const providers = new Map<ProviderId, AIProvider>();
  if (config.mode !== 'live') return providers;
  for (const id of config.providerOrder) {
    if (!config.credentialsPresent[id]) continue;
    switch (id) {
      case 'gemini':
        providers.set(id, new GeminiProvider(env.GEMINI_API_KEY ?? '', options.fetch));
        break;
      case 'groq':
        providers.set(
          id,
          new OpenAiCompatibleProvider({
            id,
            kind: 'cloud-free-tier',
            baseUrl: 'https://api.groq.com/openai/v1',
            apiKey: env.GROQ_API_KEY,
            jsonMode: 'object',
            maxTokensField: 'max_completion_tokens',
            reasoningField: 'reasoning_effort',
            readLimits: readOpenAiStyleLimits,
            ...(options.fetch ? { fetch: options.fetch } : {}),
          }),
        );
        break;
      case 'openrouter':
        providers.set(
          id,
          new OpenAiCompatibleProvider({
            id,
            kind: 'cloud-free-tier',
            baseUrl: 'https://openrouter.ai/api/v1',
            apiKey: env.OPENROUTER_API_KEY,
            headers: { 'X-OpenRouter-Title': options.appTitle ?? 'NGG Simulation Studio' },
            jsonMode: 'object',
            maxTokensField: 'max_tokens',
            acceptModel: (model) => model.endsWith(':free'),
            joinSystemMessages: true,
            checkResponse: checkOpenRouterFree,
            interpret429: interpretOpenRouter429,
            extraBody: (request) => ({
              provider: {
                // Never fall back to another provider or model, and never route to endpoints
                // that collect data unless NGG chose to allow it for fictional content.
                allow_fallbacks: false,
                data_collection: settings.openRouterDataCollection,
                ...(request.responseFormat === 'json' ? { require_parameters: true } : {}),
              },
            }),
            ...(options.fetch ? { fetch: options.fetch } : {}),
          }),
        );
        break;
      case 'workers-ai':
        if (env.AI) providers.set(id, new WorkersAiProvider(env.AI as WorkersAiBinding));
        break;
      case 'ollama':
        providers.set(
          id,
          new OpenAiCompatibleProvider({
            id,
            kind: 'self-hosted',
            baseUrl: `${(env.OLLAMA_BASE_URL ?? '').replace(/\/+$/, '')}/v1`,
            jsonMode: 'object',
            maxTokensField: 'max_tokens',
            ...(options.fetch ? { fetch: options.fetch } : {}),
          }),
        );
        break;
      default:
        break;
    }
  }
  return providers;
}

/** Allowlisted models whose provider is available. */
export function availableModels(
  settings: AiSettings,
  providers: ReadonlyMap<ProviderId, AIProvider>,
): ModelProfile[] {
  return settings.models.filter((model) => providers.has(model.provider));
}
