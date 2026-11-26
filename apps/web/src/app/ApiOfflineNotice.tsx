import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { useI18n } from '../i18n/context';
import { useHealth } from '../lib/health-context';

export function ApiOfflineNotice() {
  const { t } = useI18n();
  const health = useHealth();
  if (health.status !== 'error') return null;
  return (
    <div className="px-4 pt-4 sm:px-6">
      <Alert
        tone="error"
        title={t('api.offline')}
        className="mx-auto max-w-6xl"
        action={
          <Button variant="secondary" size="sm" onClick={health.reload}>
            {t('api.retry')}
          </Button>
        }
      >
        {t('api.offlineDetail')}
      </Alert>
    </div>
  );
}
