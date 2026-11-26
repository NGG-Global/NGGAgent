import { FlaskConical } from 'lucide-react';
import { Link } from 'react-router';
import { useI18n } from '../i18n/context';
import { useHealth } from '../lib/health-context';

/** Persistent, non-dismissible notice whenever the API reports demo mode. */
export function DemoBanner() {
  const { t } = useI18n();
  const health = useHealth();
  if (health.status !== 'success' || health.data.mode !== 'demo') return null;

  return (
    <section
      aria-label={t('demoBanner.title')}
      className="border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-950 sm:px-6"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <FlaskConical aria-hidden="true" className="size-4" />
          {t('demoBanner.title')}
        </span>
        <span className="min-w-0 flex-1">{t('demoBanner.body')}</span>
        <Link
          to="/system"
          className="font-medium underline underline-offset-2 hover:text-amber-800"
        >
          {t('demoBanner.link')}
        </Link>
      </div>
    </section>
  );
}
