import { useI18n } from '../../i18n/context';
import type { ApiRequestError } from '../../lib/api';
import { Alert } from './Alert';
import { Button } from './Button';

/** Maps an API error code to a localised message. Server messages are not shown to users. */
export function ErrorAlert({ error, onRetry }: { error: ApiRequestError; onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <Alert
      tone="error"
      title={t(`errors.${error.code}`)}
      action={
        onRetry && (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        )
      }
    >
      {error.requestId && (
        <span className="text-xs opacity-80">{t('errors.reference', { id: error.requestId })}</span>
      )}
    </Alert>
  );
}
