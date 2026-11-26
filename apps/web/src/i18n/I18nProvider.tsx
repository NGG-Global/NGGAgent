import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Direction } from 'radix-ui';
import { DEFAULT_LOCALE, LocaleSchema, textDirection } from '@ngg/shared';
import type { Locale } from '@ngg/shared';
import { CATALOGS } from './catalogs';
import { I18nContext } from './context';
import type { I18nContextValue } from './context';
import { translate } from './translate';

const STORAGE_KEY = 'ngg.locale';

function readStoredLocale(): Locale {
  try {
    const parsed = LocaleSchema.safeParse(window.localStorage.getItem(STORAGE_KEY));
    return parsed.success ? parsed.data : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function I18nProvider({
  children,
  initialLocale,
}: {
  children: ReactNode;
  initialLocale?: Locale;
}) {
  const [locale, setLocaleState] = useState<Locale>(() => initialLocale ?? readStoredLocale());
  const dir = textDirection(locale);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
  }, [locale, dir]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Storage can be unavailable (private browsing, blocked site data). The choice then lasts for this visit only.
    }
  }, []);

  const value = useMemo<I18nContextValue>(() => {
    const messages = CATALOGS[locale];
    const numberFormat = new Intl.NumberFormat(locale);
    return {
      locale,
      dir,
      messages,
      t: (key, params) => translate(messages, key, params),
      formatNumber: (n) => numberFormat.format(n),
      setLocale,
    };
  }, [locale, dir, setLocale]);

  return (
    <I18nContext value={value}>
      <Direction.Provider dir={dir}>{children}</Direction.Provider>
    </I18nContext>
  );
}
