import { Badge } from '../components/ui/Badge';
import { useI18n } from '../i18n/context';
import { useHealth } from '../lib/health-context';

export function ConnectionStatus() {
  const { t } = useI18n();
  const health = useHealth();

  if (health.status === 'loading') return <Badge tone="neutral">{t('api.checking')}</Badge>;
  if (health.status === 'error') return <Badge tone="danger">{t('api.offline')}</Badge>;
  return (
    <Badge tone="success">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-600" />
      {t('api.connected')}
    </Badge>
  );
}
