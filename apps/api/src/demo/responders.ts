import type { EvaluatorOutput, Simulation } from '@ngg/shared';
import type { MockResponder } from '../ai/providers/mock';
import { ProviderError } from '../ai/types';
import type { ChatRequest } from '../ai/types';
import { detectSignals } from '../engines/signals';
import type { ConversationSignal } from '../engines/signals';
import { STANCE_ORDER } from '../engines/stance';
import { fnv1a32 } from '../lib/hash';
import { mockMetaFrom, mockTurn, stateLine } from './mock-state';
import type { DemoScript, EvaluationFocus } from './scripts';

function scriptFor(
  request: ChatRequest,
  scripts: Readonly<Record<string, DemoScript>>,
): DemoScript {
  const id = request.metadata?.simulationId;
  const script = typeof id === 'string' ? scripts[id] : undefined;
  if (!script) throw new ProviderError('rejected', 'No demo script for this simulation');
  return script;
}

/** Scripted character: picks a line for the current mood, stable for identical input. */
export function createRoleplayResponder(
  scripts: Readonly<Record<string, DemoScript>>,
): MockResponder {
  return (request) => {
    const script = scriptFor(request, scripts);
    const meta = mockMetaFrom(request.metadata, request.language ?? 'he');
    const lastLearner =
      [...request.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const { proposal, stance } = mockTurn(meta, lastLearner);
    if (meta.flagged) return `${script.offTopic}\n${stateLine(proposal)}`;

    const alreadySaid = new Set(
      request.messages.filter((m) => m.role === 'assistant').map((m) => m.content),
    );
    const lines = script.linesByStance[stance];
    const start =
      fnv1a32(
        `${String(request.metadata?.simulationId)}|${String(request.metadata?.turnIndex)}|${lastLearner}`,
      ) % lines.length;
    const ordered = lines.map((_, offset) => lines[(start + offset) % lines.length] ?? '');
    let line = ordered.find((candidate) => !alreadySaid.has(candidate)) ?? ordered[0] ?? '';
    if (request.metadata?.final === true || proposal.end !== null) {
      const positive =
        proposal.end === 'agreement' ||
        (proposal.end === null && STANCE_ORDER.indexOf(stance) >= STANCE_ORDER.indexOf('neutral'));
      line = `${line} ${positive ? script.closing.positive : script.closing.negative}`;
    }
    return `${line}\n${stateLine(proposal)}`;
  };
}

const SUGGESTIONS: Record<EvaluationFocus, string> = {
  empathy: "כדאי לשקף את הרגש שעולה בשיחה (למשל: 'נשמע שזו תקופה לא פשוטה') לפני שעוברים לפתרונות.",
  question: "כדאי לשלב יותר שאלות פתוחות שמתחילות ב'מה' או ב'איך', כדי להבין את התמונה המלאה.",
  specificity: "כדאי לעגן את הדברים באירוע מוגדר ובהשפעה שלו, ולהימנע ממילים כמו 'תמיד' ו'אף פעם'.",
  'next-steps': 'כדאי לסיים בצעדים מוגדרים: מה ייעשה, עד מתי ואיך יתבצע המעקב.',
  respect: 'כדאי לשמור על ניסוח ענייני שמתמקד בהתנהגות ולא באדם.',
};

const SIGNAL_FOR_FOCUS: Record<Exclude<EvaluationFocus, 'respect'>, ConversationSignal> = {
  empathy: 'empathy',
  question: 'question',
  specificity: 'specificity',
  'next-steps': 'next-steps',
};

interface LearnerUtterance {
  n: number;
  text: string;
}

function readLearnerUtterances(request: ChatRequest): LearnerUtterance[] {
  const payload = [...request.messages].reverse().find((m) => m.role === 'user')?.content ?? '{}';
  try {
    const parsed = JSON.parse(payload) as {
      transcript?: { n?: unknown; speaker?: unknown; text?: unknown }[];
    };
    return (parsed.transcript ?? []).flatMap((entry) =>
      entry.speaker === 'learner' && typeof entry.text === 'string' && typeof entry.n === 'number'
        ? [{ n: entry.n, text: entry.text }]
        : [],
    );
  } catch {
    throw new ProviderError('invalid_response', 'Mock evaluator could not read the transcript');
  }
}

const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));
const quote = (text: string) => `"${text.length > 120 ? `${text.slice(0, 119)}…` : text}"`;

/**
 * Heuristic evaluator: scores each criterion from simple, explainable signals in the
 * learner's messages. Deterministic and clearly labelled as simulated in the UI.
 */
export function createEvaluationResponder(
  scripts: Readonly<Record<string, DemoScript>>,
  findSimulation: (id: string) => Simulation | undefined,
): MockResponder {
  return (request) => {
    const script = scriptFor(request, scripts);
    const simulation = findSimulation(String(request.metadata?.simulationId));
    if (!simulation) throw new ProviderError('rejected', 'Unknown simulation');

    const signalsPerMessage = readLearnerUtterances(request).map(({ n, text }) => ({
      n,
      message: text,
      signals: detectSignals(text),
    }));
    const count = (signal: ConversationSignal) =>
      signalsPerMessage.filter((m) => m.signals.has(signal)).length;
    const blame = count('blame');

    const scoreFor = (focus: EvaluationFocus): number => {
      switch (focus) {
        case 'empathy':
          return clamp(
            40 + 25 * Math.min(count('empathy'), 2) + (count('question') > 0 ? 10 : 0) - 15 * blame,
          );
        case 'question':
          return clamp(40 + 25 * Math.min(count('question'), 2) - 10 * blame);
        case 'specificity':
          return clamp(45 + 25 * Math.min(count('specificity'), 2) - 20 * blame);
        case 'next-steps':
          return clamp(35 + 35 * Math.min(count('next-steps'), 2));
        case 'respect':
          return clamp(90 - 30 * blame);
      }
    };

    const evidenceFor = (focus: EvaluationFocus): { evidence: string; evidenceRefs: number[] } => {
      if (focus === 'respect') {
        const blaming = signalsPerMessage.find((m) => m.signals.has('blame'));
        return blaming
          ? { evidence: quote(blaming.message), evidenceRefs: [blaming.n] }
          : { evidence: 'לא נמצאו בתמליל ניסוחים מאשימים או מכלילים.', evidenceRefs: [] };
      }
      const matches = signalsPerMessage.filter((m) => m.signals.has(SIGNAL_FOR_FOCUS[focus]));
      const first = matches[0];
      return first
        ? { evidence: quote(first.message), evidenceRefs: matches.slice(0, 3).map((m) => m.n) }
        : { evidence: 'לא נמצאה בתמליל אמירה שממחישה את הקריטריון.', evidenceRefs: [] };
    };

    const criteria = simulation.rubric.criteria.map((criterion) => {
      const focus = script.criterionFocus[criterion.id] ?? 'respect';
      return {
        criterionId: criterion.id,
        label: criterion.label,
        score: scoreFor(focus),
        ...evidenceFor(focus),
        suggestion: SUGGESTIONS[focus],
      };
    });

    const average = criteria.reduce((sum, c) => sum + c.score, 0) / criteria.length;
    const summary =
      average >= 80
        ? 'שיחה טובה: הדברים נאמרו באופן ענייני והשיחה התקדמה להסכמות.'
        : average >= 60
          ? 'בסיס סביר, עם מקום לחיזוק בחלק מהקריטריונים.'
          : 'השיחה לא השיגה את רוב היעדים. מומלץ לחזור עליה ולהתמקד בהקשבה ובשאלות פתוחות.';

    const output: EvaluatorOutput = {
      criteria: criteria.map(({ criterionId, score, evidence, evidenceRefs, suggestion }) => ({
        criterionId,
        score,
        evidence,
        evidenceRefs,
        suggestion,
      })),
      summary,
      strengths: criteria
        .filter((c) => c.score >= 75)
        .slice(0, 3)
        .map((c) => `${c.label}: ניכרה עבודה טובה בתחום הזה.`),
      improvements: criteria
        .filter((c) => c.score < 70)
        .slice(0, 3)
        .map((c) => `${c.label}: ${c.suggestion}`),
      criticalMistakes: [],
    };
    return JSON.stringify(output);
  };
}
