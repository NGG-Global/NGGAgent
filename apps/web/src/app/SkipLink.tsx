import { useI18n } from '../i18n/context';

export function SkipLink() {
  const { t } = useI18n();
  return (
    <a
      href="#main"
      className="sr-only z-[70] rounded-control bg-sheet px-4 py-2 font-medium text-ink shadow-overlay focus:not-sr-only focus:fixed focus:start-4 focus:top-3"
    >
      {t('app.skipToContent')}
    </a>
  );
}
