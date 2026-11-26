import { Languages } from 'lucide-react';
import { useI18n } from '../i18n/context';
import { cn } from '../lib/cn';

/** The visible language name is part of the accessible name (WCAG 2.5.3 Label in Name). */
export function LanguageSwitcher({ className }: { className?: string }) {
  const { locale, setLocale, t } = useI18n();
  const next = locale === 'he' ? 'en' : 'he';
  return (
    <button
      type="button"
      onClick={() => setLocale(next)}
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-control px-2.5 text-sm font-medium text-ink-muted transition-colors hover:bg-plum-50 hover:text-ink',
        className,
      )}
    >
      <Languages aria-hidden="true" className="size-4" />
      <span className="sr-only">{t('language.switchLabel')}: </span>
      <span lang={next}>{t('language.switchTo')}</span>
    </button>
  );
}
