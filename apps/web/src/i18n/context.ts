import { createContext, useContext } from 'react';
import type { Locale, TextDirection } from '@ngg/shared';
import type { MessageKey, MessageParams, Messages } from './types';

export interface I18nContextValue {
  locale: Locale;
  dir: TextDirection;
  messages: Messages;
  t: (key: MessageKey, params?: MessageParams) => string;
  formatNumber: (value: number) => string;
  setLocale: (locale: Locale) => void;
}

export const I18nContext = createContext<I18nContextValue | null>(null);

export function useI18n(): I18nContextValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n must be used inside <I18nProvider>');
  return value;
}
