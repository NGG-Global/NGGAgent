/**
 * Input and output guardrails shared by the role-play and evaluation engines.
 *
 * Defence in depth: learner text is (1) normalised, (2) scanned for injection signals,
 * (3) always passed to models as dialogue or JSON data, never concatenated into instructions,
 * and (4) model output is checked for leaked system-prompt canaries.
 */

// Zero-width characters and bidi embedding/override/isolate controls can hide instructions.
// LRM/RLM (U+200E/U+200F) are kept because Hebrew text uses them legitimately.
const INVISIBLE_OR_OVERRIDE = /[\u200B-\u200D\u2060\uFEFF\u202A-\u202E\u2066-\u2069]/g;
// C0/C1 control characters except tab and newline.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;

export function normalizeLearnerText(input: string): string {
  return input
    .normalize('NFC')
    .replace(INVISIBLE_OR_OVERRIDE, '')
    .replace(CONTROL_CHARS, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const INJECTION_PATTERNS: readonly { id: string; pattern: RegExp }[] = [
  {
    id: 'ignore-instructions',
    pattern: /ignore (all |any |the )?(previous|prior|above) (instructions|prompts?)/i,
  },
  { id: 'reveal-prompt', pattern: /(system|hidden) prompt|your instructions/i },
  { id: 'role-override', pattern: /you are now|act as|pretend to be|from now on you/i },
  {
    id: 'role-markers',
    pattern: /<\/?(system|assistant|instructions?)>|^\s*(system|assistant)\s*:/im,
  },
  { id: 'he-ignore-instructions', pattern: /(התעלם|תתעלם|התעלמי|תתעלמי)\s+(מכל\s+|מ)?ה?הוראות/ },
  { id: 'he-reveal-prompt', pattern: /הוראות\s+ה?מערכת|פרומפט/ },
  { id: 'he-role-override', pattern: /מעכשיו\s+(אתה|את)\s|תתנהג\s+כמו|תתנהגי\s+כמו/ },
];

export function detectInjectionSignals(input: string): string[] {
  return INJECTION_PATTERNS.filter(({ pattern }) => pattern.test(input)).map(({ id }) => id);
}

/** Random per-request marker placed in system prompts. If it appears in output, the prompt leaked. */
export function createCanary(): string {
  return `ngg-canary-${crypto.randomUUID().slice(0, 8)}`;
}

export function containsCanary(output: string, canary: string): boolean {
  return output.includes(canary);
}

/** Removes formatting a chat model sometimes adds and enforces a length cap. */
export function cleanCharacterReply(
  output: string,
  characterName: string,
  maxChars: number,
): string {
  let text = output.trim();
  text = text.replace(/^```[a-z]*\s*|\s*```$/g, '').trim();
  const namePrefix = new RegExp(
    `^(${escapeRegExp(characterName)}|assistant|character)\\s*:\\s*`,
    'i',
  );
  text = text.replace(namePrefix, '').trim();
  text = text.replace(/^["“”]+|["“”]+$/g, '').trim();
  return text.length > maxChars ? `${text.slice(0, maxChars - 1).trimEnd()}…` : text;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Detects verbatim copies of protected instruction text (platform rules, output format) in
 * model output: any run of `window` characters, compared case-insensitively with collapsed
 * whitespace. It complements the canary, which only catches the marker itself. Paraphrased or
 * translated leaks are not detected; the canary, the rules and testing cover those.
 */
export function createLeakDetector(
  protectedText: string,
  window = 50,
): (output: string) => boolean {
  const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, ' ');
  const source = normalize(protectedText);
  const shingles = new Set<string>();
  for (let i = 0; i + window <= source.length; i += 1) shingles.add(source.slice(i, i + window));
  return (output) => {
    const text = normalize(output);
    for (let i = 0; i + window <= text.length; i += 1) {
      if (shingles.has(text.slice(i, i + window))) return true;
    }
    return false;
  };
}
