/**
 * Text normalisation for knowledge documents, shared by the browser (preview) and the API
 * (authoritative). Pure functions only.
 */

// Zero-width characters and bidi embedding/override/isolate controls can hide text from a
// reviewer while a model still reads it. LRM/RLM (U+200E/U+200F) are kept: Hebrew text uses
// them legitimately. The same set is removed from learner messages.
const INVISIBLE_OR_OVERRIDE = /[\u200B-\u200D\u2060\uFEFF\u202A-\u202E\u2066-\u2069]/g;
// C0/C1 control characters except tab and newline.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;

export interface NormalizedKnowledgeText {
  text: string;
  /** Invisible or direction-override characters were removed. */
  hiddenRemoved: boolean;
}

export function normalizeKnowledgeText(input: string): NormalizedKnowledgeText {
  const unified = input.normalize('NFC').replace(/\r\n?/g, '\n');
  const visible = unified.replace(INVISIBLE_OR_OVERRIDE, '');
  const text = visible
    .replace(CONTROL_CHARS, '')
    .replace(/\t/g, ' ')
    .replace(/[ \u00A0]+$/gm, '')
    .replace(/[ \u00A0]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  // A BOM at the very start is an encoding marker, not hidden content.
  const hiddenRemoved = visible.length !== unified.replace(/^\uFEFF/, '').length;
  return { text, hiddenRemoved };
}

/** Rough language of a text from its letters: Hebrew, English (Latin), mixed or unknown. */
export function detectKnowledgeLanguage(text: string): 'he' | 'en' | 'mixed' | 'unknown' {
  const sample = text.slice(0, 20_000);
  const hebrew = (sample.match(/[א-ת]/g) ?? []).length;
  const latin = (sample.match(/[A-Za-z]/g) ?? []).length;
  const letters = hebrew + latin;
  if (letters < 20) return 'unknown';
  if (hebrew / letters >= 0.8) return 'he';
  if (latin / letters >= 0.8) return 'en';
  return 'mixed';
}
