import { FlaskConical } from 'lucide-react';
import { Link } from 'react-router';
import { useI18n } from '../i18n/context';
import { useHealth } from '../lib/health-context';

/** Slim, persistent notice whenever the API reports demo mode. */
export function DemoBar() {
  const { t } = useI18n();
  const health = useHealth();
  if (health.status !== 'success' || health.data.mode !== 'demo') return null;
  return (
    <section
      aria-label={t('demo.badge')}
      data-print-hide
      className="flex items-center gap-2 border-b border-warning-rule bg-warning-bg px-4 py-1.5 text-meta text-ink sm:px-6"
    >
      <FlaskConical aria-hidden="true" className="size-3.5 shrink-0 text-warning" />
      <span className="min-w-0 flex-1">{t('demo.bar')}</span>
      <Link to="/providers" className="shrink-0 font-medium text-warning underline">
        {t('demo.details')}
      </Link>
    </section>
  );
}
