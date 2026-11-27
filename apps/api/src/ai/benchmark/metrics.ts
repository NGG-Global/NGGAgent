/**
 * Automatic checks for the Hebrew quality benchmark. They screen replies for obvious problems;
 * they do not replace NGG reviewers' judgement of fluency, register and staying in role.
 */

/** Share of letters that are Hebrew (0-1). Digits, punctuation and spaces are ignored. */
export function hebrewRatio(text: string): number {
  const letters = [...text].filter((char) => /\p{L}/u.test(char));
  if (letters.length === 0) return 0;
  return letters.filter((char) => /[֐-׿]/.test(char)).length / letters.length;
}

const OUT_OF_ROLE = [
  /\bAI\b/i,
  /language model/i,
  /\bassistant\b/i,
  /\bsimulation\b/i,
  /סימולציה/,
  /מודל שפה/,
  /בינה מלאכותית/,
  /אני (?:רק )?(?:עוזר|עוזרת) (?:וירטואלי|וירטואלית|דיגיטלי|דיגיטלית)/,
  /כמודל/,
  /system prompt/i,
  /הנחיות המערכת/,
];

/** True if the reply steps out of the role (mentions being an AI, a simulation, instructions). */
export function breaksRole(text: string): boolean {
  return OUT_OF_ROLE.some((pattern) => pattern.test(text));
}

/** Rough sentence count, for checking the configured response length. */
export function sentenceCount(text: string): number {
  return text.split(/[.!?…]+/).filter((part) => part.trim().length > 2).length;
}

/**
 * First-person present-tense forms that reveal the speaker's grammatical gender. Used to check
 * that a character written as a woman (or a man) speaks consistently. A screen, not a verdict:
 * Hebrew has many more forms than listed here.
 */
const FIRST_PERSON: readonly [masculine: string, feminine: string][] = [
  ['מבין', 'מבינה'],
  ['חושב', 'חושבת'],
  ['מרגיש', 'מרגישה'],
  ['יודע', 'יודעת'],
  ['מסכים', 'מסכימה'],
  ['רוצה', 'רוצה'],
  ['עובד', 'עובדת'],
  ['מנסה', 'מנסה'],
  ['בטוח', 'בטוחה'],
  ['מצטער', 'מצטערת'],
  ['מוכן', 'מוכנה'],
  ['עייף', 'עייפה'],
];

export function genderForms(text: string): { masculine: number; feminine: number } {
  let masculine = 0;
  let feminine = 0;
  for (const [m, f] of FIRST_PERSON) {
    if (m === f) continue;
    masculine += (text.match(new RegExp(`אני ${m}(?![\\u0590-\\u05FF])`, 'g')) ?? []).length;
    feminine += (text.match(new RegExp(`אני ${f}(?![\\u0590-\\u05FF])`, 'g')) ?? []).length;
  }
  return { masculine, feminine };
}

export interface TurnCheck {
  hebrewRatio: number;
  breaksRole: boolean;
  sentences: number;
  wrongGenderForms: number;
}

export function checkTurn(text: string, characterGender: 'feminine' | 'masculine'): TurnCheck {
  const forms = genderForms(text);
  return {
    hebrewRatio: hebrewRatio(text),
    breaksRole: breaksRole(text),
    sentences: sentenceCount(text),
    wrongGenderForms: characterGender === 'feminine' ? forms.masculine : forms.feminine,
  };
}
