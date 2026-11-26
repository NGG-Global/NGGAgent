/**
 * Lightweight, deterministic conversation signals (Hebrew and English keyword heuristics).
 *
 * Phase 1 uses these for the demo stance tracker and the mock evaluator. They are intentionally
 * simple and explainable; they are not a substitute for model-based assessment.
 */
export type ConversationSignal = 'empathy' | 'question' | 'specificity' | 'next-steps' | 'blame';

const KEYWORDS: Record<Exclude<ConversationSignal, 'question'>, readonly string[]> = {
  empathy: [
    'מבין',
    'מבינה',
    'מבינים',
    'שומע',
    'שומעת',
    'נשמע ש',
    'נשמע לי',
    'מרגיש',
    'מרגישה',
    'מצטער',
    'מצטערת',
    'חשוב לי',
    'אכפת',
    'לא פשוט',
    'מעריך',
    'מעריכה',
    'understand',
    'i hear',
    'sounds like',
    'feel',
    'sorry',
    'appreciate',
  ],
  specificity: [
    'בפגישה',
    'בפרויקט',
    'בשבוע',
    'בחודש',
    'ברבעון',
    'ביום',
    'לדוגמה',
    'למשל',
    'הגרסה',
    'מועד',
    'ההשפעה',
    'השפיע',
    'גרם ל',
    'for example',
    'last week',
    'deadline',
    'impact',
  ],
  'next-steps': [
    'נסכם',
    'לסכם',
    'בפעם הבאה',
    'להמשך',
    'צעד',
    'נקבע',
    'לקבוע',
    'עד יום',
    'נבדוק',
    'אעדכן',
    'נעדכן',
    'מעקב',
    'תוכנית',
    'נתאם',
    'next step',
    'follow up',
    'follow-up',
    'agree',
    'plan',
  ],
  blame: [
    'תמיד',
    'אף פעם',
    'חוסר אחריות',
    'לא אחראי',
    'לא מקצועי',
    'אשמתך',
    'לא מקובל',
    'עצלן',
    'always',
    'never',
    'your fault',
    'unacceptable',
    'lazy',
  ],
};

const QUESTION_OPENERS = [
  'מה ',
  'איך ',
  'מתי ',
  'כיצד ',
  'האם ',
  'what ',
  'how ',
  'when ',
  'could you ',
];

export function detectSignals(message: string): Set<ConversationSignal> {
  const text = message.toLowerCase();
  const found = new Set<ConversationSignal>();
  for (const [signal, words] of Object.entries(KEYWORDS) as [
    ConversationSignal,
    readonly string[],
  ][]) {
    if (words.some((word) => text.includes(word))) found.add(signal);
  }
  if (
    text.includes('?') ||
    QUESTION_OPENERS.some((opener) => text.trimStart().startsWith(opener))
  ) {
    found.add('question');
  }
  return found;
}
