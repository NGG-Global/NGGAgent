import { CharacterStateSchema } from '@ngg/shared';
import type { CharacterState, EvaluatorOutput, Locale, SimulationDefinition } from '@ngg/shared';
import { AIGateway } from '../ai/gateway';
import { MockProvider } from '../ai/providers/mock';
import type { MockResponder } from '../ai/providers/mock';
import { InMemoryAffinityStore, InMemoryQuotaGuard } from '../ai/stores';
import { ProviderError } from '../ai/types';
import type { ChatRequest } from '../ai/types';
import { detectSignals } from '../engines/signals';
import type { ConversationSignal } from '../engines/signals';
import { STANCE_ORDER } from '../engines/stance';
import { fnv1a32 } from '../lib/hash';

/**
 * Deterministic stand-ins for the character and the evaluator, used to rehearse any draft
 * while no live provider is configured. They exercise the real path (engines, gateway,
 * validation, labelling) with generic, clearly simulated content. They do not interpret the
 * designer's behaviour rules; the one configured element they reflect is gradual disclosure,
 * revealed stage by stage once the character's stance is open.
 */

type Lines = Record<CharacterState, readonly string[]>;

// Hebrew lines avoid gendered first-person forms, since the character's gender is not modelled.
const LINES: Record<Locale, Lines> = {
  he: {
    defensive: [
      'לא נראה לי שזה הוגן. יש כאן צד שלא מקבל מקום.',
      'קשה לי לשמוע את זה ככה, בלי שנשאלתי מה קרה.',
      'אם המסקנה כבר נקבעה, לא ברור לי מה יש לי להוסיף.',
    ],
    guarded: [
      'אפשר לדבר על זה. מה בדיוק מטריד?',
      'היו כמה דברים שהשפיעו, אבל זה בטיפול.',
      'בסדר. מה חשוב לך שנבין מהשיחה הזאת?',
    ],
    neutral: [
      'זה נכון חלקית. יש עוד צד לסיפור, ואפשר לפרט אותו.',
      'מובן למה זה עלה. בואו נסתכל על העובדות.',
      'אפשר להסתכל על זה יחד. מה לדעתך הצעד הראשון?',
    ],
    open: [
      'האמת היא שיש משהו שלא אמרתי עד עכשיו.',
      'טוב ששאלת. זה לא פשוט לי לדבר על זה.',
      'יש לזה רקע שלא סיפרתי עליו.',
    ],
    engaged: [
      'זה עוזר לי. מה הצעד הבא מבחינתך?',
      'אפשר לנסות את זה. נקבע מתי לבדוק איך זה הולך?',
      'תודה על ההקשבה. נראה לי שיש לנו כיוון.',
    ],
  },
  en: {
    defensive: [
      "I don't think that's fair. There's another side to this.",
      "It's hard to hear it put that way, without being asked what happened.",
      "If the conclusion is already made, I'm not sure what I can add.",
    ],
    guarded: [
      'We can talk about it. What exactly is the concern?',
      "A few things got in the way, but I'm dealing with it.",
      'All right. What do you want us to take from this conversation?',
    ],
    neutral: [
      "That's partly true. There's more to the story, and I can explain.",
      'I can see why this came up. Let us look at the facts.',
      'We can look at this together. What would you suggest as a first step?',
    ],
    open: [
      "To be honest, there's something I haven't said yet.",
      "I'm glad you asked. It's not easy for me to talk about.",
      "There's some background I haven't shared.",
    ],
    engaged: [
      "That helps. What's the next step from your side?",
      'We can try that. Shall we set a time to see how it goes?',
      'Thanks for listening. I think we have a way forward.',
    ],
  },
};

const OFF_TOPIC: Record<Locale, string> = {
  he: 'לא ברור לי מה הכוונה. אפשר לחזור לנושא שלנו?',
  en: "I'm not sure what you mean. Can we get back to what we were discussing?",
};

const CLOSING: Record<Locale, { positive: string; negative: string }> = {
  he: {
    positive: 'טוב שדיברנו. נמשיך מכאן.',
    negative: 'נראה לי שנצטרך לחזור לזה בהזדמנות אחרת.',
  },
  en: {
    positive: "I'm glad we talked. Let's carry on from here.",
    negative: "I think we'll need to come back to this another time.",
  },
};

function rehearsalRoleplay(definition: SimulationDefinition): MockResponder {
  const language = definition.character.language;
  const stages = definition.behavior.disclosure
    .map((stage) => stage.information.trim())
    .filter(Boolean);
  return (request) => {
    const meta = request.metadata ?? {};
    if (meta.flagged === true) return OFF_TOPIC[language];

    const stance = CharacterStateSchema.catch('guarded').parse(meta.stance);
    const said = request.messages.filter((m) => m.role === 'assistant').map((m) => m.content);
    const lastLearner =
      [...request.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const lines = LINES[language][stance];
    const start = fnv1a32(`${String(meta.turnIndex)}|${lastLearner}`) % lines.length;
    const ordered = lines.map((_, offset) => lines[(start + offset) % lines.length] ?? '');
    let line =
      ordered.find((candidate) => !said.some((s) => s.startsWith(candidate))) ?? ordered[0] ?? '';

    // Gradual disclosure: once open, reveal the next stage the character has not yet revealed.
    if (stance === 'open' || stance === 'engaged') {
      const next = stages.find((information) => !said.some((s) => s.includes(information)));
      if (next) line = `${line} ${next}`;
    }
    if (meta.final !== true) return line;
    const positive = STANCE_ORDER.indexOf(stance) >= STANCE_ORDER.indexOf('neutral');
    return `${line} ${positive ? CLOSING[language].positive : CLOSING[language].negative}`;
  };
}

interface LearnerUtterance {
  n: number;
  text: string;
  signals: Set<ConversationSignal>;
}

function readLearnerUtterances(request: ChatRequest): LearnerUtterance[] {
  const payload = [...request.messages].reverse().find((m) => m.role === 'user')?.content ?? '{}';
  try {
    const parsed = JSON.parse(payload) as {
      transcript?: { n?: unknown; speaker?: unknown; text?: unknown }[];
    };
    return (parsed.transcript ?? []).flatMap((entry) =>
      entry.speaker === 'learner' && typeof entry.text === 'string' && typeof entry.n === 'number'
        ? [{ n: entry.n, text: entry.text, signals: detectSignals(entry.text) }]
        : [],
    );
  } catch {
    throw new ProviderError('invalid_response', 'Mock evaluator could not read the transcript');
  }
}

const POSITIVE: readonly ConversationSignal[] = [
  'empathy',
  'question',
  'specificity',
  'next-steps',
];
const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));
const quote = (text: string) => `"${text.length > 120 ? `${text.slice(0, 119)}…` : text}"`;

const COPY = {
  he: {
    noEvidence: 'לא נמצאה בתמליל אמירה שממחישה את הקריטריון.',
    suggestion: (label: string) =>
      `כדי לחזק את "${label}", כדאי לשלב שאלה פתוחה, שיקוף של מה שנשמע ודוגמה מוגדרת.`,
    summary:
      'זוהי הערכה מדומה של מצב ההדגמה. היא בודקת את מבנה המשוב ואת ההגדרות, לא את איכות השיחה.',
    strength: (label: string) => `${label}: נמצאה דוגמה בתמליל.`,
    improvement: (label: string) => `${label}: כדאי לחזק בשיחה הבאה.`,
  },
  en: {
    noEvidence: 'Nothing in the transcript illustrates this criterion.',
    suggestion: (label: string) =>
      `To strengthen "${label}", add an open question, reflect what you heard and give a concrete example.`,
    summary:
      'This is a simulated demo assessment. It checks the feedback structure and the settings, not the quality of the conversation.',
    strength: (label: string) => `${label}: an example was found in the transcript.`,
    improvement: (label: string) => `${label}: worth strengthening next time.`,
  },
} as const;

function rehearsalEvaluation(definition: SimulationDefinition): MockResponder {
  const copy = COPY[definition.character.language];
  return (request) => {
    const utterances = readLearnerUtterances(request);
    const positive = new Set(
      utterances.flatMap((u) => [...u.signals].filter((s) => POSITIVE.includes(s))),
    );
    const blame = utterances.filter((u) => u.signals.has('blame')).length;
    const supporting = utterances.filter((u) => POSITIVE.some((s) => u.signals.has(s)));

    const criteria = definition.evaluation.criteria.map((criterion, index) => {
      const jitter = (fnv1a32(`${criterion.id}|${utterances.length}`) % 13) - 6;
      const score = clamp(50 + 9 * positive.size - 12 * blame + jitter);
      const evidence = supporting[index % Math.max(supporting.length, 1)];
      return {
        criterionId: criterion.id,
        label: criterion.label.trim(),
        score,
        evidence: evidence ? quote(evidence.text) : copy.noEvidence,
        evidenceRefs: evidence ? [evidence.n] : [],
        suggestion: copy.suggestion(criterion.label.trim()),
      };
    });

    const output: EvaluatorOutput = {
      criteria: criteria.map(({ criterionId, score, evidence, evidenceRefs, suggestion }) => ({
        criterionId,
        score,
        evidence,
        evidenceRefs,
        suggestion,
      })),
      summary: copy.summary,
      strengths: criteria
        .filter((c) => c.score >= 70)
        .slice(0, 3)
        .map((c) => copy.strength(c.label)),
      improvements: criteria
        .filter((c) => c.score < 70)
        .slice(0, 3)
        .map((c) => copy.improvement(c.label)),
      // Critical mistakes need judgement; the mock never claims one.
      criticalMistakes: [],
    };
    return JSON.stringify(output);
  };
}

/** A gateway whose only provider is the deterministic mock, bound to one draft definition. */
export function rehearsalGateway(definition: SimulationDefinition): AIGateway {
  return new AIGateway({
    providers: [
      new MockProvider({
        roleplay: rehearsalRoleplay(definition),
        evaluation: rehearsalEvaluation(definition),
      }),
    ],
    order: ['mock'],
    quota: new InMemoryQuotaGuard(),
    affinity: new InMemoryAffinityStore(),
    timeoutMs: 5000,
  });
}
