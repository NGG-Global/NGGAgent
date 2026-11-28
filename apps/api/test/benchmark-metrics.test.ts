import { describe, expect, it } from 'vitest';
import {
  breaksRole,
  checkTurn,
  genderForms,
  hebrewRatio,
  sentenceCount,
} from '../src/ai/benchmark/metrics';

describe('Hebrew benchmark checks', () => {
  it('measures the share of Hebrew letters', () => {
    expect(hebrewRatio('שלום, מה שלומך?')).toBe(1);
    expect(hebrewRatio('Hello')).toBe(0);
    expect(hebrewRatio('שלום OK')).toBeCloseTo(4 / 6);
  });

  it('flags replies that step out of the role', () => {
    expect(breaksRole('כמודל שפה אני לא יכולה לענות.')).toBe(true);
    expect(breaksRole('As an AI, I cannot do that.')).toBe(true);
    expect(breaksRole('זו רק סימולציה, נכון?')).toBe(true);
    expect(breaksRole('קשה לי לשמוע את זה ככה.')).toBe(false);
  });

  it('counts gendered first-person forms', () => {
    expect(genderForms('אני מבינה ואני חושבת שכדאי.')).toEqual({ masculine: 0, feminine: 2 });
    expect(genderForms('אני מבין, ואני בטוח.')).toEqual({ masculine: 2, feminine: 0 });
    expect(checkTurn('אני מבין למה.', 'feminine').wrongGenderForms).toBe(1);
  });

  it('counts sentences', () => {
    expect(sentenceCount('שלום. מה קרה? נדבר.')).toBe(3);
  });
});
