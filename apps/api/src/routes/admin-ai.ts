import { Hono } from 'hono';
import type { Context } from 'hono';
import { KillSwitchRequestSchema, ProviderIdSchema } from '@ngg/shared';
import type { AdminProvider, AiAdminStatus, ProviderId, ProviderTestResult } from '@ngg/shared';
import { PROVIDER_CATALOG, privacyClassFor } from '../ai/catalog';
import type { CoordinatorStatus } from '../ai/coordinator/core';
import { GatewayUnavailableError } from '../ai/gateway';
import type { AiServices } from '../ai/services';
import { STUDIO_BUDGET_KEYS } from '../ai/settings';
import type { CreatorSessions } from '../auth/session';
import { AppError } from '../http/errors';
import { requireSameSite } from '../http/same-site';
import type { AppEnv } from '../http/types';
import { readJson } from '../http/validate';

export interface AdminAiDependencies {
  resolveAi: (c: Context<AppEnv>) => AiServices;
  resolveSessions: (c: Context<AppEnv>) => CreatorSessions | null;
}

/**
 * Platform administrators only (signed in). Without sign-in (demo mode) the routes answer only
 * on a developer's machine. Responses never contain credentials or provider messages.
 */
async function requireAdmin(c: Context<AppEnv>, deps: AdminAiDependencies): Promise<string> {
  const sessions = deps.resolveSessions(c);
  if (sessions) {
    const session = await sessions.current(c);
    if (!session.user.isPlatformAdmin) throw new AppError('forbidden', 'Administrators only');
    return session.user.id;
  }
  if (c.get('config').environment !== 'development') {
    throw new AppError('forbidden', 'Administrators only');
  }
  return 'local-developer';
}

function observedFor(status: CoordinatorStatus | null, key: string) {
  const model = status?.models.find((m) => m.modelKey === key);
  if (!model) return null;
  return {
    used: model.used,
    estimatedRemaining: model.estimatedRemaining,
    inFlight: model.inFlight,
    cooldownUntil: model.cooldownUntil,
    circuit: model.circuit,
    latencyEwmaMs: model.latencyEwmaMs,
    lastHour: model.lastHour,
    lastFailure: model.lastFailure,
    lastSuccessAt: model.lastSuccessAt,
  };
}

function buildStatus(
  c: Context<AppEnv>,
  ai: AiServices,
  status: CoordinatorStatus | null,
): AiAdminStatus {
  const config = c.get('config');
  const providers: AdminProvider[] = PROVIDER_CATALOG.filter((entry) => entry.id !== 'mock').map(
    (entry) => {
      const adapter = ai.providers.get(entry.id);
      const providerStatus = status?.providers.find((p) => p.provider === entry.id);
      return {
        id: entry.id,
        kind: entry.kind,
        privacy: privacyClassFor(entry.id),
        approvedDataClasses: [...entry.approvedDataClasses],
        configured: config.credentialsPresent[entry.id],
        enabled: ai.gateway !== null && adapter !== undefined,
        capabilities: adapter ? { ...adapter.capabilities } : null,
        limits: ai.settings?.providerLimits[entry.id] ?? {},
        used: providerStatus?.used ?? null,
        cooldownUntil: providerStatus?.cooldownUntil ?? null,
        models: (ai.settings?.models ?? [])
          .filter((model) => model.provider === entry.id)
          .map((model) => ({
            key: model.key,
            model: model.model,
            label: model.label ?? null,
            purposes: model.purposes,
            hebrew: model.hebrew,
            tier: model.tier,
            contextTokens: model.contextTokens,
            maxOutputTokens: model.maxOutputTokens,
            json: model.json,
            license: model.license ?? null,
            verifiedAt: model.verifiedAt ?? null,
            limits: model.limits,
            observed: observedFor(status, model.key),
          })),
      };
    },
  );
  return {
    live: ai.gateway !== null,
    problem: ai.problem,
    killSwitch: status?.killSwitch ?? {
      environment: ai.settings?.killSwitch ?? false,
      runtime: false,
      effective: ai.settings?.killSwitch ?? false,
    },
    coordinator: ai.coordinator !== null,
    providers,
    global: status?.global ?? null,
    budgets: status?.budgets ?? [],
    queue: status?.queue ?? null,
    generatedAt: new Date().toISOString(),
  };
}

export function adminAiRoutes(deps: AdminAiDependencies) {
  return new Hono<AppEnv>()
    .get('/status', async (c) => {
      await requireAdmin(c, deps);
      const ai = deps.resolveAi(c);
      const status = ai.coordinator ? await ai.coordinator.status().catch(() => null) : null;
      return c.json(buildStatus(c, ai, status));
    })
    .post('/providers/:id/test', async (c) => {
      requireSameSite(c);
      const user = await requireAdmin(c, deps);
      const parsed = ProviderIdSchema.safeParse(c.req.param('id'));
      if (!parsed.success || parsed.data === 'mock')
        throw new AppError('not_found', 'Unknown provider');
      const provider: ProviderId = parsed.data;
      const ai = deps.resolveAi(c);
      const models = ai.models.filter((model) => model.provider === provider);
      if (!ai.gateway || models.length === 0) {
        return c.json<ProviderTestResult>({
          ok: false,
          provider,
          model: null,
          latencyMs: null,
          failure: ai.problem ?? 'not_configured',
          simulated: false,
        });
      }
      const started = Date.now();
      try {
        // A tiny fictional prompt, at administrative priority (live workshops come first).
        const result = await ai.gateway.generate(
          {
            purpose: models[0]?.purposes[0] ?? 'roleplay',
            messages: [
              { role: 'system', content: 'Reply in Hebrew with one short word.' },
              { role: 'user', content: 'בדיקת חיבור. ענו במילה אחת.' },
            ],
            dataClassification: 'fictional',
            responseFormat: 'text',
            maxOutputTokens: 64,
            temperature: 0,
            language: 'he',
          },
          {
            priority: 'admin',
            sessionKey: `admin:${user}`,
            budgetKeys: STUDIO_BUDGET_KEYS,
            onlyModels: models.map((model) => model.key),
            waitMs: 0,
            signal: c.req.raw.signal,
          },
        );
        console.warn(JSON.stringify({ event: 'ai_provider_test', provider, ok: true }));
        return c.json<ProviderTestResult>({
          ok: true,
          provider,
          model: result.model,
          latencyMs: Date.now() - started,
          failure: null,
          simulated: result.simulated,
        });
      } catch (error) {
        const failure =
          error instanceof GatewayUnavailableError
            ? (error.attempts.at(-1)?.failure ?? error.reason)
            : 'unavailable';
        console.warn(JSON.stringify({ event: 'ai_provider_test', provider, ok: false, failure }));
        return c.json<ProviderTestResult>({
          ok: false,
          provider,
          model: null,
          latencyMs: Date.now() - started,
          failure,
          simulated: false,
        });
      }
    })
    .post('/kill-switch', async (c) => {
      requireSameSite(c);
      const user = await requireAdmin(c, deps);
      const body = await readJson(c, KillSwitchRequestSchema);
      const ai = deps.resolveAi(c);
      if (!ai.coordinator)
        throw new AppError('not_implemented', 'No capacity coordinator is configured');
      await ai.coordinator.setKillSwitch(body.enabled);
      console.warn(JSON.stringify({ event: 'ai_kill_switch', enabled: body.enabled, actor: user }));
      const status = await ai.coordinator.status();
      return c.json(buildStatus(c, ai, status));
    })
    .post('/providers/:id/reset', async (c) => {
      requireSameSite(c);
      const user = await requireAdmin(c, deps);
      const parsed = ProviderIdSchema.safeParse(c.req.param('id'));
      if (!parsed.success) throw new AppError('not_found', 'Unknown provider');
      const ai = deps.resolveAi(c);
      if (!ai.coordinator)
        throw new AppError('not_implemented', 'No capacity coordinator is configured');
      await ai.coordinator.resetCooldowns(parsed.data);
      console.warn(
        JSON.stringify({ event: 'ai_cooldown_reset', provider: parsed.data, actor: user }),
      );
      return c.json(buildStatus(c, ai, await ai.coordinator.status()));
    });
}
