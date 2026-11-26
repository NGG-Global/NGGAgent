import { z } from 'zod';

export const SUPPORTED_LOCALES = ['he', 'en'] as const;
export const DEFAULT_LOCALE = 'he' satisfies (typeof SUPPORTED_LOCALES)[number];

export const LocaleSchema = z.enum(SUPPORTED_LOCALES);
export type Locale = z.infer<typeof LocaleSchema>;

export type TextDirection = 'rtl' | 'ltr';

const RTL_LOCALES: ReadonlySet<Locale> = new Set(['he']);

export function textDirection(locale: Locale): TextDirection {
  return RTL_LOCALES.has(locale) ? 'rtl' : 'ltr';
}
