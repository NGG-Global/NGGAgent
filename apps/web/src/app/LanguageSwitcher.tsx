import { Languages } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { useI18n } from '../i18n/context';

/** The visible language name is part of the accessible name (WCAG 2.5.3 Label in Name). */
export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n();
  const next = locale === 'he' ? 'en' : 'he';
  return (
    <Button variant="ghost" size="sm" onClick={() => setLocale(next)}>
      <Languages aria-hidden="true" className="size-4" />
      <span className="sr-only">{t('language.switchLabel')}: </span>
      <span lang={next}>{t('language.switchTo')}</span>
    </Button>
  );
}
