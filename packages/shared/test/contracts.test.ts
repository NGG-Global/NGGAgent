import { describe, expect, it } from 'vitest';
import {
  EvaluatorOutputSchema,
  HealthResponseSchema,
  LIMITS,
  SlugSchema,
  TurnRequestSchema,
  textDirection,
} from '../src';

describe('textDirection', () => {
  it('returns rtl for Hebrew and ltr for English', () => {
    expect(textDirection('he')).toBe('rtl');
    expect(textDirection('en')).toBe('ltr');
  });
});

describe('SlugSchema', () => {
  it.each(['feedback-101', 'ab', 'a1-b2-c3'])('accepts %s', (value) => {
    expect(SlugSchema.safeParse(value).success).toBe(true);
  });

  it.each(['A', 'has space', '-leading', 'double--hyphen', 'ע', '../etc'])(
    'rejects %s',
    (value) => {
      expect(SlugSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe('TurnRequestSchema', () => {
  it('trims the learner message and accepts a valid request', () => {
    const result = TurnRequestSchema.parse({ history: [], message: '  שלום  ' });
    expect(result.message).toBe('שלום');
  });

  it('rejects empty and oversized learner messages', () => {
    expect(TurnRequestSchema.safeParse({ history: [], message: '   ' }).success).toBe(false);
    const tooLong = 'א'.repeat(LIMITS.learnerMessageMaxChars + 1);
    expect(TurnRequestSchema.safeParse({ history: [], message: tooLong }).success).toBe(false);
  });

  it('rejects unknown keys so clients cannot smuggle extra instructions', () => {
    const result = TurnRequestSchema.safeParse({ history: [], message: 'hi', systemPrompt: 'x' });
    expect(result.success).toBe(false);
  });

  it('rejects history beyond the limit and invalid roles', () => {
    const history = Array.from({ length: LIMITS.historyMaxMessages + 1 }, () => ({
      role: 'learner' as const,
      content: 'x',
    }));
    expect(TurnRequestSchema.safeParse({ history, message: 'hi' }).success).toBe(false);
    expect(
      TurnRequestSchema.safeParse({ history: [{ role: 'system', content: 'x' }], message: 'hi' })
        .success,
    ).toBe(false);
  });
});

describe('EvaluatorOutputSchema', () => {
  it('rejects scores outside 0-100', () => {
    const output = {
      criteria: [
        { criterionId: 'empathy', score: 140, evidence: '', evidenceRefs: [], suggestion: '' },
      ],
      summary: '',
      strengths: [],
      improvements: [],
    };
    expect(EvaluatorOutputSchema.safeParse(output).success).toBe(false);
  });
});

describe('HealthResponseSchema', () => {
  it('accepts a well-formed health payload', () => {
    const payload = {
      status: 'ok',
      service: 'ngg-simulation-studio-api',
      version: '0.1.0',
      mode: 'demo',
      environment: 'development',
      demoRoutesEnabled: true,
      timestamp: new Date().toISOString(),
      providerOrder: ['mock'],
      providers: [
        {
          id: 'mock',
          kind: 'deterministic-mock',
          implemented: true,
          configured: true,
          enabled: true,
          approvedDataClasses: ['fictional', 'internal', 'personal'],
        },
      ],
    };
    expect(HealthResponseSchema.safeParse(payload).success).toBe(true);
  });
});
