import type { ProviderId } from '@ngg/shared';
import type { AppConfig, Bindings } from '../config';
import { AIGateway } from './gateway';
import type { CoordinatorClient } from './gateway';
import { availableModels, buildProviders } from './registry';
import type { RegistryOptions } from './registry';
import { AiSettingsError, parseAiSettings } from './settings';
import type { AiSettings, ModelProfile } from './settings';
import type { AIProvider } from './types';

export type AiProblem = 'demo_mode' | 'settings_invalid' | 'no_coordinator' | 'no_models';

export interface AiServices {
  settings: AiSettings | null;
  providers: ReadonlyMap<ProviderId, AIProvider>;
  models: readonly ModelProfile[];
  coordinator: CoordinatorClient | null;
  /** The live gateway, or null when live AI is not available (see `problem`). */
  gateway: AIGateway | null;
  problem: AiProblem | null;
}

export interface AiServiceOptions extends RegistryOptions {
  /** Replaces the Durable Object in tests. */
  coordinator?: CoordinatorClient;
}

/**
 * The coordinator Durable Object stub (one global instance), if the binding exists. A stub is an
 * I/O object bound to the request that created it: the Workers runtime refuses to use it from
 * another request, so it is created per request and never cached.
 */
export function coordinatorFromEnv(env: Bindings): CoordinatorClient | null {
  const namespace = env.AI_COORDINATOR;
  if (!namespace) return null;
  return namespace.getByName('global') as CoordinatorClient;
}

/** What can be shared across requests: parsed settings and adapters (no request-bound I/O). */
export interface AiBase {
  settings: AiSettings | null;
  providers: ReadonlyMap<ProviderId, AIProvider>;
  models: readonly ModelProfile[];
  problem: 'demo_mode' | 'settings_invalid' | null;
}

export function buildAiBase(
  env: Bindings,
  config: AppConfig,
  options: RegistryOptions = {},
): AiBase {
  let settings: AiSettings;
  try {
    settings = parseAiSettings(env as Record<string, unknown>);
  } catch (error) {
    if (!(error instanceof AiSettingsError)) throw error;
    console.error(JSON.stringify({ event: 'ai_settings_invalid', message: error.message }));
    return { settings: null, providers: new Map(), models: [], problem: 'settings_invalid' };
  }
  if (config.mode !== 'live') {
    return { settings, providers: new Map(), models: [], problem: 'demo_mode' };
  }
  const providers = buildProviders(env, config, settings, options);
  return { settings, providers, models: availableModels(settings, providers), problem: null };
}

/**
 * Live AI for one request. Fails closed: invalid settings, a missing coordinator or no approved
 * model leave the gateway off, and callers fall back to the labelled mock only where that is
 * allowed (rehearsals in the builder), never silently.
 */
export function withCoordinator(
  base: AiBase,
  config: AppConfig,
  coordinator: CoordinatorClient | null,
): AiServices {
  const common = { settings: base.settings, providers: base.providers, models: base.models };
  if (base.problem === 'settings_invalid') {
    return { ...common, coordinator: null, gateway: null, problem: 'settings_invalid' };
  }
  if (base.problem === 'demo_mode') {
    return { ...common, coordinator, gateway: null, problem: 'demo_mode' };
  }
  if (!coordinator)
    return { ...common, coordinator: null, gateway: null, problem: 'no_coordinator' };
  const settings = base.settings;
  if (!settings || base.models.length === 0) {
    return { ...common, coordinator, gateway: null, problem: 'no_models' };
  }
  return {
    ...common,
    coordinator,
    gateway: new AIGateway({
      providers: [...base.providers.values()],
      models: base.models,
      order: config.providerOrder,
      coordinator,
      timeoutMs: config.aiRequestTimeoutMs,
      maxAttempts: settings.maxAttempts,
      queueWaitMs: settings.queueWaitMs,
    }),
    problem: null,
  };
}

export function buildAiServices(
  env: Bindings,
  config: AppConfig,
  options: AiServiceOptions = {},
): AiServices {
  return withCoordinator(
    buildAiBase(env, config, options),
    config,
    options.coordinator ?? coordinatorFromEnv(env),
  );
}
