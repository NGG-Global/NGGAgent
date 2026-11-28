import { describe, expect, it } from 'vitest';
import {
  BUILDER_SCHEMA_VERSION,
  EvaluatorOutputSchema,
  anchorBands,
  createBlankDefinition,
  definitionIssues,
  scaleRange,
  upgradeDefinition,
  HealthResponseSchema,
  LIMITS,
  SlugSchema,
  TurnRequestSchema,
  textDirection,
  SessionResponseSchema,
  SignInRequestSchema,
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
  const valid = {
    criteria: [
      {
        criterionId: 'empathy',
        assessable: true,
        score: 4,
        evidence: [{ n: 2, quote: 'מה קרה?' }],
        explanation: 'שאלה פתוחה.',
      },
    ],
    criticalMistakes: [],
    strengths: [],
    improvements: [],
    alternatives: [],
    nextSteps: [],
    limitations: [],
    summary: '',
  };

  it('accepts the structured assessment', () => {
    expect(EvaluatorOutputSchema.safeParse(valid).success).toBe(true);
  });

  it('rejects extra fields, so a model cannot slip in its own overall score', () => {
    expect(EvaluatorOutputSchema.safeParse({ ...valid, overallScore: 100 }).success).toBe(false);
    expect(
      EvaluatorOutputSchema.safeParse({
        ...valid,
        criteria: [{ ...valid.criteria[0], evidenceRefs: [2] }],
      }).success,
    ).toBe(false);
  });

  it('rejects the Phase 7 format', () => {
    const old = {
      criteria: [
        { criterionId: 'empathy', score: 80, evidence: '', evidenceRefs: [], suggestion: '' },
      ],
      summary: '',
      strengths: [],
      improvements: [],
    };
    expect(EvaluatorOutputSchema.safeParse(old).success).toBe(false);
  });
});

describe('rubric (definition schema 3)', () => {
  it('describes each scale in three anchor bands that cover it without gaps', () => {
    expect(anchorBands('1-4')).toEqual({
      low: { min: 1, max: 1 },
      mid: { min: 2, max: 3 },
      high: { min: 4, max: 4 },
    });
    expect(anchorBands('1-5')).toEqual({
      low: { min: 1, max: 2 },
      mid: { min: 3, max: 3 },
      high: { min: 4, max: 5 },
    });
    for (const scale of ['1-4', '1-5', '0-10', '0-100'] as const) {
      const { min, max } = scaleRange(scale);
      const bands = anchorBands(scale);
      expect(bands.low.min).toBe(min);
      expect(bands.mid.min).toBe(bands.low.max + 1);
      expect(bands.high.min).toBe(bands.mid.max + 1);
      expect(bands.high.max).toBe(max);
    }
  });

  it('upgrades a schema 2 definition: scores keep their 0-100 meaning, examples start empty', () => {
    const current = createBlankDefinition('he');
    const v2 = structuredClone(current) as unknown as Record<string, unknown> & {
      evaluation: Record<string, unknown> & { criteria: Record<string, unknown>[] };
    };
    v2.schemaVersion = 2;
    delete v2.evaluation.scale;
    for (const criterion of v2.evaluation.criteria) {
      delete criterion.strongExamples;
      delete criterion.weakExamples;
    }
    const upgraded = upgradeDefinition(v2);
    if (!upgraded.ok) throw new Error(upgraded.reason);
    expect(upgraded.definition.schemaVersion).toBe(BUILDER_SCHEMA_VERSION);
    expect(upgraded.definition.evaluation.scale).toBe('0-100');
    expect(upgraded.definition.evaluation.criteria[0]).toMatchObject({
      strongExamples: [],
      weakExamples: [],
    });
  });

  it('requires an observable behaviour per criterion and a complete set of anchors', () => {
    const definition = createBlankDefinition('he');
    const criterion = definition.evaluation.criteria[0];
    if (!criterion) throw new Error('missing criterion');
    criterion.label = 'הקשבה';
    criterion.description = 'תיאור';
    criterion.anchors = { low: 'נמוך', mid: '', high: 'גבוה' };
    criterion.strongExamples = [' '];
    const issues = definitionIssues(definition).filter((issue) =>
      issue.path.startsWith('evaluation.criteria.0'),
    );
    expect(issues.map((issue) => [issue.path, issue.code])).toEqual(
      expect.arrayContaining([
        ['evaluation.criteria.0.observableBehaviors', 'minItems'],
        ['evaluation.criteria.0.anchors.mid', 'incompleteAnchors'],
        ['evaluation.criteria.0.strongExamples.0', 'required'],
      ]),
    );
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
      auth: 'demo',
      database: 'not_configured',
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

describe('authentication contracts', () => {
  const session = {
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'creator@example.test',
      displayName: 'Creator',
      isPlatformAdmin: false,
    },
    memberships: [
      {
        organizationId: '00000000-0000-4000-8000-0000000000aa',
        slug: 'client-a',
        name: 'Client A',
        role: 'creator',
      },
    ],
    expiresAt: '2026-11-26T12:00:00.000Z',
  };

  it('accepts a session and refuses one that carries a token', () => {
    expect(SessionResponseSchema.safeParse(session).success).toBe(true);
    expect(SessionResponseSchema.safeParse({ ...session, access_token: 'x' }).success).toBe(false);
  });

  it('accepts only the three organisation roles', () => {
    const owner = { ...session, memberships: [{ ...session.memberships[0], role: 'owner' }] };
    expect(SessionResponseSchema.safeParse(owner).success).toBe(false);
  });

  it('validates sign-in input', () => {
    expect(SignInRequestSchema.safeParse({ email: 'a@example.test', password: 'x' }).success).toBe(
      true,
    );
    expect(SignInRequestSchema.safeParse({ email: 'not-an-email', password: 'x' }).success).toBe(
      false,
    );
    expect(SignInRequestSchema.safeParse({ email: 'a@example.test', password: '' }).success).toBe(
      false,
    );
  });
});
