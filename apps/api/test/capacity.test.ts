import { describe, expect, it } from 'vitest';
import { CapacityEstimateSchema } from '@ngg/shared';
import type { CapacityRequest } from '@ngg/shared';
import { CoordinatorCore, MemoryCoordinatorStorage } from '../src/ai/coordinator/core';
import { coordinatorConfig, parseAiSettings } from '../src/ai/settings';
import type { AiSettings } from '../src/ai/settings';
import { characterProjection, evaluatorProjection } from '../src/studio/projections';
import { TEMPLATES } from '../src/templates';
import { SAFETY_FACTOR, estimateCapacity } from '../src/workshops/capacity';
import type { CapacityInputs, DatabaseLimits } from '../src/workshops/capacity';

const template = TEMPLATES[0];
if (!template) throw new Error('no template');
const definition = template.definition;

const model = (overrides: Record<string, unknown>) => ({
  provider: 'groq',
  model: 'openai/gpt-oss-120b',
  purposes: ['roleplay', 'evaluation'],
  hebrew: 'adequate',
  tier: 'standard',
  contextTokens: 131072,
  maxOutputTokens: 2048,
  json: true,
  limits: { rpm: 30, rpd: 1000, tpm: 8000, tpd: 200_000, concurrency: 4 },
  ...overrides,
});

function settingsWith(models: unknown[], extra: Record<string, string> = {}): AiSettings {
  return parseAiSettings({ AI_MODELS: JSON.stringify(models), ...extra });
}

const DATABASE: DatabaseLimits = {
  maxConcurrentSessions: 100,
  maxConcurrentSessionsPerOrg: 8,
  maxSessionsPerOrgPerDay: 500,
  requestsPerMinutePerSession: 10,
  linkRedemptionsPerMinute: 20,
};

const REQUEST: CapacityRequest = {
  versionId: '00000000-0000-4000-8000-000000000001',
  expectedParticipants: 20,
  maxSimultaneous: 10,
  expectedDurationMinutes: 15,
  maxTurns: 8,
  evaluationTiming: 'after_dialogue',
  requestBudget: 2000,
};

function inputs(overrides: Partial<CapacityInputs> = {}): CapacityInputs {
  const settings = overrides.settings ?? settingsWith([model({})]);
  return {
    request: REQUEST,
    character: characterProjection(definition),
    evaluator: evaluatorProjection(definition),
    settings,
    models: settings.models,
    coordinator: null,
    database: DATABASE,
    live: true,
    now: new Date('2026-11-28T10:00:00Z'),
    ...overrides,
  };
}

describe('capacity estimate', () => {
  it('produces a valid estimate that keeps configured, observed, measured and estimated figures apart', () => {
    const estimate = CapacityEstimateSchema.parse(estimateCapacity(inputs()));
    expect(estimate.models[0]?.configured).toEqual({
      rpm: 30,
      rpd: 1000,
      tpm: 8000,
      tpd: 200_000,
      concurrency: 4,
    });
    expect(estimate.models[0]?.observed).toBeNull();
    expect(estimate.warnings).toContain('no_coordinator');
    expect(estimate.measurements.map((m) => m.id)).toContain('roleplay_input_tokens_groq');
    expect(new Set(estimate.constraints.map((c) => c.source))).toEqual(
      new Set(['estimated', 'configured']),
    );
    expect(estimate.supply.safetyFactor).toBe(SAFETY_FACTOR);
  });

  it('never treats the sum of nominal quotas as usable capacity', () => {
    const two = settingsWith([
      model({ limits: { rpm: 30, rpd: 1000, concurrency: 50 } }),
      model({
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        limits: { rpm: 30, rpd: 1000, concurrency: 50 },
      }),
    ]);
    const estimate = estimateCapacity(inputs({ settings: two, models: two.models }));
    const nominal = 30 + 30;
    expect(estimate.supply.dialoguePerMinute + estimate.supply.evaluationPerMinute).toBeLessThan(
      nominal * SAFETY_FACTOR + 0.01,
    );
    // Each model serves both purposes: its daily quota is shared, never counted twice.
    const daily = estimate.supply.dialogueToday + estimate.supply.evaluationToday;
    expect(daily).toBeLessThanOrEqual(2 * 1000 * SAFETY_FACTOR);
    for (const m of estimate.models) {
      expect(m.estimated.requestsToday).toBeLessThanOrEqual(1000 * SAFETY_FACTOR);
    }
  });

  it('deducts the day already used and reacts to unavailable models', async () => {
    const settings = settingsWith([model({})]);
    let now = 1_800_000_000_000;
    const core = new CoordinatorCore(
      coordinatorConfig(settings),
      new MemoryCoordinatorStorage(),
      () => now,
    );
    const key = settings.models[0]?.key ?? '';
    for (let i = 0; i < 20; i += 1) {
      const r = await core.reserve({
        priority: 'dialogue',
        sessionKey: `s${i}`,
        budgetKeys: [],
        candidates: [{ modelKey: key, group: 'g', inputTokens: 100, outputTokens: 100 }],
        waitMs: 0,
      });
      if (r.kind !== 'granted') throw new Error('not granted');
      await core.commit({ reservationId: r.reservationId, outcome: 'success', latencyMs: 2000 });
      now += 3000;
    }
    const fresh = estimateCapacity(inputs({ settings }));
    const used = estimateCapacity(inputs({ settings, coordinator: await core.status() }));
    expect(used.models[0]?.observed?.dayRequests).toBe(20);
    expect(used.models[0]?.observed?.latencyP50Ms).toBe(2000);
    expect(used.models[0]?.estimated.requestsToday).toBeLessThan(
      fresh.models[0]?.estimated.requestsToday ?? 0,
    );

    for (let i = 0; i < 5; i += 1) {
      const r = await core.reserve({
        priority: 'dialogue',
        sessionKey: `f${i}`,
        budgetKeys: [],
        candidates: [{ modelKey: key, group: 'g', inputTokens: 100, outputTokens: 100 }],
        waitMs: 0,
      });
      if (r.kind !== 'granted') break;
      await core.commit({
        reservationId: r.reservationId,
        outcome: 'failure',
        failure: 'unavailable',
        latencyMs: 100,
      });
    }
    const down = estimateCapacity(inputs({ settings, coordinator: await core.status() }));
    expect(down.warnings).toContain('model_unavailable');
    expect(down.supply.dialoguePerMinute).toBe(0);
    expect(down.verdict).toBe('exceeds');
  });

  it('flags an evaluation that no model can take, and a single provider', () => {
    const settings = settingsWith([
      model({ purposes: ['roleplay'] }),
      model({
        model: 'openai/gpt-oss-20b',
        purposes: ['evaluation'],
        limits: { rpm: 30, rpd: 1000, tpm: 3000, concurrency: 4 },
      }),
    ]);
    const estimate = estimateCapacity(inputs({ settings, models: settings.models }));
    expect(estimate.warnings).toEqual(
      expect.arrayContaining(['evaluation_too_large', 'single_provider']),
    );
    expect(estimate.supply.evaluationToday).toBe(0);
    expect(estimate.verdict).toBe('exceeds');
  });

  it('respects the database limits and the workshop request budget', () => {
    const estimate = estimateCapacity(inputs({ request: { ...REQUEST, requestBudget: 50 } }));
    expect(estimate.warnings).toEqual(
      expect.arrayContaining(['database_limit', 'budget_too_small']),
    );
    const db = estimate.constraints.find((c) => c.id === 'database_concurrent_sessions');
    expect(db).toMatchObject({ demand: 10, limit: 8, exceeded: true, source: 'configured' });
    expect(estimate.capacity.simultaneousParticipants).toBeLessThanOrEqual(8);
    const budget = estimate.constraints.find((c) => c.id === 'workshop_request_budget');
    expect(budget?.exceeded).toBe(true);
  });

  it('accounts for synchronised starts and simultaneous completion', () => {
    const settings = settingsWith([model({ limits: { rpm: 10, rpd: 5000, concurrency: 20 } })]);
    const burst = estimateCapacity(
      inputs({
        settings,
        request: { ...REQUEST, maxSimultaneous: 8, evaluationTiming: 'immediate' },
      }),
    );
    expect(burst.demand.peakRequestsPerMinute).toBe(8);
    expect(burst.demand.averageRequestsPerMinute).toBeLessThan(burst.demand.peakRequestsPerMinute);
    expect(burst.warnings).toEqual(
      expect.arrayContaining(['synchronized_start', 'simultaneous_completion']),
    );
    // Feedback after the conversations ease off asks for less at the peak.
    const later = estimateCapacity(
      inputs({
        settings,
        request: { ...REQUEST, maxSimultaneous: 8, evaluationTiming: 'after_dialogue' },
      }),
    );
    expect(later.demand.evaluationPeakPerMinute).toBe(2);
  });

  it('labels a demo-mode estimate and is deterministic for the same inputs', () => {
    const a = estimateCapacity(inputs({ live: false }));
    const b = estimateCapacity(inputs({ live: false }));
    expect(a.warnings).toContain('demo_mode');
    expect(a.warnings).not.toContain('no_coordinator');
    expect(a).toEqual(b);
  });
});
