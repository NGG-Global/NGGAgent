import { Check, Minus } from 'lucide-react';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { ErrorAlert } from '../../components/ui/ErrorAlert';
import { PageHeader } from '../../components/ui/PageHeader';
import { Spinner } from '../../components/ui/Spinner';
import { useI18n } from '../../i18n/context';
import { useHealth } from '../../lib/health-context';
import { usePageTitle } from '../../lib/use-page-title';

function YesNo({ value }: { value: boolean }) {
  const { t } = useI18n();
  return value ? (
    <span className="inline-flex items-center gap-1 text-emerald-700">
      <Check aria-hidden="true" className="size-4" />
      {t('common.yes')}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-slate-500">
      <Minus aria-hidden="true" className="size-4" />
      {t('common.no')}
    </span>
  );
}

export function SystemPage() {
  const { t } = useI18n();
  usePageTitle(t('system.title'));
  const health = useHealth();

  return (
    <>
      <PageHeader title={t('system.title')} description={t('system.intro')} />
      {health.status === 'loading' && <Spinner label={t('common.loading')} />}
      {health.status === 'error' && <ErrorAlert error={health.error} onRetry={health.reload} />}
      {health.status === 'success' && (
        <div className="space-y-6">
          <Card>
            <h2 className="mb-4 text-lg font-semibold">{t('system.statusTitle')}</h2>
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-sm text-slate-500">{t('system.connection')}</dt>
                <dd className="mt-1">
                  <Badge tone="success">{t('api.connected')}</Badge>
                </dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">{t('system.mode')}</dt>
                <dd className="mt-1">
                  <Badge tone={health.data.mode === 'demo' ? 'warning' : 'success'}>
                    {t(`system.modes.${health.data.mode}`)}
                  </Badge>
                </dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">{t('system.environment')}</dt>
                <dd className="mt-1 font-medium">
                  {t(`system.environments.${health.data.environment}`)}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">{t('system.version')}</dt>
                <dd className="mt-1 font-medium" dir="ltr">
                  {health.data.version}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">{t('system.demoRoutes')}</dt>
                <dd className="mt-1 font-medium">
                  {health.data.demoRoutesEnabled ? t('system.enabled') : t('system.disabled')}
                </dd>
              </div>
            </dl>
          </Card>

          <Card>
            <h2 className="text-lg font-semibold">{t('system.providersTitle')}</h2>
            <p className="mb-4 mt-1 text-sm text-slate-600">{t('system.providersIntro')}</p>
            <div
              className="overflow-x-auto"
              tabIndex={0}
              role="region"
              aria-label={t('system.providersCaption')}
            >
              <table className="w-full min-w-[40rem] text-start text-sm">
                <caption className="sr-only">{t('system.providersCaption')}</caption>
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    {(
                      [
                        'provider',
                        'kind',
                        'implemented',
                        'configured',
                        'enabled',
                        'dataClasses',
                      ] as const
                    ).map((column) => (
                      <th key={column} scope="col" className="px-2 py-2 text-start font-medium">
                        {t(`system.columns.${column}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {health.data.providers.map((provider) => (
                    <tr key={provider.id} className="border-b border-slate-100 last:border-0">
                      <th scope="row" className="px-2 py-3 text-start font-medium">
                        {t(`system.providers.${provider.id}`)}
                      </th>
                      <td className="px-2 py-3">{t(`system.kinds.${provider.kind}`)}</td>
                      <td className="px-2 py-3">
                        <YesNo value={provider.implemented} />
                      </td>
                      <td className="px-2 py-3">
                        <YesNo value={provider.configured} />
                      </td>
                      <td className="px-2 py-3">
                        <YesNo value={provider.enabled} />
                      </td>
                      <td className="px-2 py-3">
                        <div className="flex flex-wrap gap-1">
                          {provider.approvedDataClasses.map((dataClass) => (
                            <Badge key={dataClass}>{t(`system.dataClasses.${dataClass}`)}</Badge>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Alert tone="info" title={t('system.zeroCostTitle')}>
            {t('system.zeroCostBody')}
          </Alert>
        </div>
      )}
    </>
  );
}
