import { scaleRange } from '@ngg/shared';
import type { CharacterState, EvaluatorOutput, Locale, SimulationDefinition } from '@ngg/shared';
import { AIGateway } from '../ai/gateway';
import { MockProvider } from '../ai/providers/mock';
import type { MockResponder } from '../ai/providers/mock';
import { ProviderError } from '../ai/types';
import type { ChatRequest } from '../ai/types';
import { detectSignals } from '../engines/signals';
import type { ConversationSignal } from '../engines/signals';
import { STANCE_ORDER } from '../engines/stance';
import { fnv1a32 } from '../lib/hash';
import { mockMetaFrom, mockTurn, stateLine } from './mock-state';

/**
 * Deterministic stand-ins for the character and the evaluator, used to rehearse any draft
 * while no live provider is configured. They exercise the real path (engines, gateway,
 * validation, labelling) with generic, clearly simulated content. They do not interpret the
 * designer's behaviour rules; they reflect the configured state variables, gradual disclosure
 * and completion through the same state line a live model writes (see mock-state.ts).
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
  return (request) => {
    const meta = mockMetaFrom(request.metadata, language);
    const lastLearner =
      [...request.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const { proposal, stance } = mockTurn(meta, lastLearner);
    if (meta.flagged) return `${OFF_TOPIC[language]}\n${stateLine(proposal)}`;

    const said = request.messages.filter((m) => m.role === 'assistant').map((m) => m.content);
    const lines = LINES[language][stance];
    const start = fnv1a32(`${String(request.metadata?.turnIndex)}|${lastLearner}`) % lines.length;
    const ordered = lines.map((_, offset) => lines[(start + offset) % lines.length] ?? '');
    let line =
      ordered.find((candidate) => !said.some((s) => s.startsWith(candidate))) ?? ordered[0] ?? '';

    // Gradual disclosure: the stage the mock reveals is spoken and recorded in the state line.
    const stage = definition.behavior.disclosure.find((s) => s.id === proposal.reveal);
    if (stage) line = `${line} ${stage.information.trim()}`;
    const closing = request.metadata?.final === true || proposal.end !== null;
    if (closing) {
      const positive =
        proposal.end === 'agreement' ||
        (proposal.end === null && STANCE_ORDER.indexOf(stance) >= STANCE_ORDER.indexOf('neutral'));
      line = `${line} ${positive ? CLOSING[language].positive : CLOSING[language].negative}`;
    }
    return `${line}\n${stateLine(proposal)}`;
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
/** The mock quotes the start of the message, word for word (a real quotation, never edited). */
const quote = (text: string) => text.slice(0, 280);

const COPY = {
  he: {
    noEvidence: 'בשיחה לא נמצאה אמירה שמאפשרת להעריך את הקריטריון הזה, ולכן אין די מידע להערכה.',
    explanation: (label: string) =>
      `ההערכה של "${label}" מבוססת על האמירה המצוטטת. זוהי הערכה מדומה של מצב ההדגמה.`,
    summary:
      'זוהי הערכה מדומה של מצב ההדגמה. היא בודקת את מבנה המשוב ואת ההגדרות, לא את איכות השיחה.',
    strength: (label: string) => `${label}: נמצאה דוגמה בתמליל.`,
    improvement: (label: string) => `${label}: כדאי לחזק בשיחה הבאה.`,
    nextStep: (label: string) =>
      `כדי לחזק את "${label}", כדאי לשלב שאלה פתוחה, שיקוף של מה שנשמע ודוגמה מוגדרת.`,
    suggested: 'אני רוצה להבין את התמונה מנקודת המבט שלך. מה הכי חשוב לך שיקרה מכאן?',
    reason: 'שאלה פתוחה מזמינה את הצד השני לשתף, ומאפשרת להתקדם להסכמות.',
    short: 'השיחה הייתה קצרה, ולכן ההערכה מבוססת על מעט אמירות.',
  },
  en: {
    noEvidence:
      'Nothing in the conversation allows this criterion to be assessed, so there is not enough information.',
    explanation: (label: string) =>
      `The assessment of "${label}" rests on the quoted statement. This is a simulated demo assessment.`,
    summary:
      'This is a simulated demo assessment. It checks the feedback structure and the settings, not the quality of the conversation.',
    strength: (label: string) => `${label}: an example was found in the transcript.`,
    improvement: (label: string) => `${label}: worth strengthening next time.`,
    nextStep: (label: string) =>
      `To strengthen "${label}", add an open question, reflect what you heard and give a concrete example.`,
    suggested: 'I would like to understand how you see it. What matters most to you from here?',
    reason: 'An open question invites the other side to share and moves the conversation forward.',
    short: 'The conversation was short, so the assessment rests on few statements.',
  },
} as const;

function rehearsalEvaluation(definition: SimulationDefinition): MockResponder {
  const copy = COPY[definition.character.language];
  const { min, max } = scaleRange(definition.evaluation.scale);
  const scored = definition.evaluation.mode === 'scored';
  return (request) => {
    const utterances = readLearnerUtterances(request);
    const positive = new Set(
      utterances.flatMap((u) => [...u.signals].filter((s) => POSITIVE.includes(s))),
    );
    const blame = utterances.filter((u) => u.signals.has('blame')).length;
    const supporting = utterances.filter((u) => POSITIVE.some((s) => u.signals.has(s)));

    const criteria = definition.evaluation.criteria.map((criterion, index) => {
      const label = criterion.label.trim();
      const evidence = supporting[index % Math.max(supporting.length, 1)];
      if (!evidence) {
        return { criterionId: criterion.id, label, percent: null, evidence: null };
      }
      const jitter = (fnv1a32(`${criterion.id}|${utterances.length}`) % 13) - 6;
      const percent = clamp(50 + 9 * positive.size - 12 * blame + jitter);
      return { criterionId: criterion.id, label, percent, evidence };
    });
    const weakest = utterances.find((u) => !POSITIVE.some((s) => u.signals.has(s)));

    const output: EvaluatorOutput = {
      criteria: criteria.map(({ criterionId, label, percent, evidence }) => ({
        criterionId,
        assessable: evidence !== null,
        score:
          evidence !== null && scored && percent !== null
            ? min + Math.round((percent / 100) * (max - min))
            : null,
        evidence: evidence ? [{ n: evidence.n, quote: quote(evidence.text) }] : [],
        explanation: evidence ? copy.explanation(label) : copy.noEvidence,
      })),
      // Critical mistakes need judgement; the mock never claims one.
      criticalMistakes: [],
      strengths: criteria
        .filter((c) => c.percent !== null && c.percent >= 70)
        .slice(0, 3)
        .map((c) => copy.strength(c.label)),
      improvements: criteria
        .filter((c) => c.percent !== null && c.percent < 70)
        .slice(0, 3)
        .map((c) => copy.improvement(c.label)),
      alternatives: weakest
        ? [
            {
              n: weakest.n,
              original: quote(weakest.text),
              suggested: copy.suggested,
              reason: copy.reason,
            },
          ]
        : [],
      nextSteps: criteria
        .filter((c) => c.percent === null || c.percent < 70)
        .slice(0, 3)
        .map((c) => copy.nextStep(c.label)),
      limitations: utterances.length < 3 ? [copy.short] : [],
      summary: copy.summary,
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
    timeoutMs: 5000,
  });
}
