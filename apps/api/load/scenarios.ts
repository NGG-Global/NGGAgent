import type { Scenario } from './harness';
import type { ProviderBehaviour, ProviderName } from './providers';

/**
 * Providers as configured for the deployed preview, with typical latencies. Their hidden limits
 * equal NGG's ceilings here; the throttling and failure scenarios make them stricter.
 */
const GROQ: ProviderBehaviour = {
  latency: { roleplay: [1_500, 4_000], evaluation: [5_000, 12_000] },
};
const WORKERS_AI: ProviderBehaviour = {
  latency: { roleplay: [3_000, 8_000], evaluation: [8_000, 15_000] },
};
const GEMINI: ProviderBehaviour = {
  latency: { roleplay: [4_000, 10_000], evaluation: [8_000, 15_000] },
};
export const NORMAL: Record<ProviderName, ProviderBehaviour> = {
  groq: GROQ,
  'workers-ai': WORKERS_AI,
  gemini: GEMINI,
};

/**
 * Feedback needs a larger per-minute token ceiling for GPT-OSS 20B than the deployed 5,500
 * (an evaluation request is about 5,400 tokens before its reply budget). Raising it is the
 * open decision A12 step 6; every scenario except `deployed-evaluation-ceiling` assumes 8,000.
 */
const EVALUATION_CEILING = { 'groq:openai/gpt-oss-20b': { tpm: 8000 } };

const base = {
  turns: 6,
  evaluationTiming: 'after_dialogue' as const,
  providers: NORMAL,
  modelLimits: EVALUATION_CEILING,
  databaseConcurrentPerOrg: 100,
  deadlineMinutes: 120,
};

/** Everyone arrives within 20 seconds and the workshop admits them all at once. */
export const SIZES = [10, 20, 30, 50, 100] as const;
export const together = (n: number): Scenario => ({
  ...base,
  id: `together-${n}`,
  title: `${n} participants arriving together, all admitted at once`,
  participants: n,
  simultaneous: n,
  arrival: { kind: 'together' },
  seed: 1000 + n,
});

export const SCENARIOS: Scenario[] = [
  ...SIZES.map(together),
  {
    ...base,
    id: 'staggered-50',
    title: '50 participants arriving over 15 minutes',
    participants: 50,
    simultaneous: 50,
    arrival: { kind: 'spread', overMinutes: 15 },
    seed: 2050,
  },
  {
    ...base,
    id: 'waiting-room-100',
    title: '100 participants, at most 20 in conversation (waiting room)',
    participants: 100,
    simultaneous: 20,
    arrival: { kind: 'together' },
    seed: 3100,
  },
  {
    ...base,
    id: 'shipped-database-limit-30',
    title: '30 participants with the shipped database limit (8 per organisation)',
    participants: 30,
    simultaneous: 30,
    databaseConcurrentPerOrg: 8,
    arrival: { kind: 'together' },
    seed: 3030,
  },
  {
    ...base,
    id: 'throttling-30',
    title: '30 participants; providers throttle below NGG’s ceilings (429)',
    participants: 30,
    simultaneous: 30,
    arrival: { kind: 'together' },
    providers: {
      groq: { ...GROQ, actualRpm: 8 },
      'workers-ai': { ...WORKERS_AI, actualRpm: 12 },
      gemini: { ...GEMINI, actualRpm: 3 },
    },
    seed: 4030,
  },
  {
    ...base,
    id: 'provider-failure-30',
    title: '30 participants; Workers AI fails for 6 minutes, 5% random failures elsewhere',
    participants: 30,
    simultaneous: 30,
    arrival: { kind: 'together' },
    providers: {
      groq: { ...GROQ, failureRate: 0.05 },
      'workers-ai': { ...WORKERS_AI, outage: { fromMinute: 2, toMinute: 8 } },
      gemini: { ...GEMINI, failureRate: 0.05 },
    },
    seed: 5030,
  },
  {
    ...base,
    id: 'daily-exhaustion-30',
    title: '30 participants; providers’ daily allowances run out mid-workshop',
    participants: 30,
    simultaneous: 30,
    arrival: { kind: 'together' },
    providers: {
      groq: { ...GROQ, dailyCap: 40 },
      'workers-ai': { ...WORKERS_AI, dailyCap: 50 },
      gemini: { ...GEMINI, dailyCap: 20 },
    },
    deadlineMinutes: 60,
    seed: 6030,
  },
  {
    ...base,
    id: 'database-contention-50',
    title: '50 participants; one database connection with 5 ms per statement',
    participants: 50,
    simultaneous: 50,
    arrival: { kind: 'together' },
    queryDelayMs: 5,
    seed: 7050,
  },
  {
    ...base,
    id: 'reconnections-duplicates-30',
    title: '30 participants; 40% double-submit, 40% lose a reply and their cookie',
    participants: 30,
    simultaneous: 30,
    arrival: { kind: 'together' },
    duplicateShare: 0.4,
    reconnectShare: 0.4,
    seed: 8030,
  },
  {
    ...base,
    id: 'simultaneous-evaluations-50',
    title: '50 participants ask for feedback at the same moment (immediate timing)',
    participants: 50,
    simultaneous: 50,
    arrival: { kind: 'together' },
    evaluationTiming: 'immediate',
    evaluationBarrier: true,
    seed: 9050,
  },
  {
    ...base,
    id: 'facilitator-feedback-30',
    title: '30 participants; feedback prepared by the facilitator after the conversations',
    participants: 30,
    simultaneous: 30,
    arrival: { kind: 'together' },
    evaluationTiming: 'manual',
    facilitatorProcessing: true,
    deadlineMinutes: 45,
    seed: 9130,
  },
  {
    ...base,
    id: 'deployed-evaluation-ceiling-10',
    title: '10 participants with the deployed evaluation ceiling (5,500 tokens a minute)',
    participants: 10,
    simultaneous: 10,
    arrival: { kind: 'together' },
    modelLimits: {},
    deadlineMinutes: 40,
    seed: 9210,
  },
];
