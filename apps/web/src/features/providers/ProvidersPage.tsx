import type { ProviderId, ProviderStatus } from '@ngg/shared';
import { Badge } from '../../components/ui/Badge';
import type { Tone } from '../../components/ui/Badge';
import { PageHeader, Sheet } from '../../components/ui/Layout';
import { Notice } from '../../components/ui/Notice';
import { ErrorState, SkeletonRows } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr } from '../../components/ui/Table';
import { useI18n } from '../../i18n/context';
import { useHealth } from '../../lib/health-context';
import { usePageTitle } from '../../lib/use-page-title';

/** Configuration variables per provider. Names only: values live in Worker secrets. */
const ENV_VARS: Record<ProviderId, string | null> = {
  mock: null,
  gemini: 'GEMINI_API_KEY',
  groq: 'GROQ_API_KEY',
  'workers-ai': 'WORKERS_AI_ENABLED',
  openrouter: 'OPENROUTER_API_KEY',
  ollama: 'OLLAMA_BASE_URL',
};

function state(provider: ProviderStatus): {
  key: 'active' | 'notConfigured' | 'notBuilt' | 'configuredInactive';
  tone: Tone;
} {
  if (provider.enabled) return { key: 'active', tone: 'success' };
  if (!provider.implemented) return { key: 'notBuilt', tone: 'neutral' };
  if (!provider.configured) return { key: 'notConfigured', tone: 'warning' };
  return { key: 'configuredInactive', tone: 'info' };
}

export function ProvidersPage() {
  const { t } = useI18n();
  usePageTitle(t('providers.title'));
  const health = useHealth();

  return (
    <>
      <PageHeader title={t('providers.title')} description={t('providers.description')} />
      {health.status === 'loading' && (
        <Sheet>
          <SkeletonRows label={t('common.loading')} />
        </Sheet>
      )}
      {health.status === 'error' && (
        <Sheet>
          <ErrorState error={health.error} onRetry={health.reload} />
        </Sheet>
      )}
      {health.status === 'success' && (
        <div className="space-y-6">
          <Sheet title={t('providers.routingTitle')} bodyClassName="space-y-3 p-4">
            <p className="max-w-[65ch] text-sm text-ink-muted">
              {t('providers.routingDescription')}
            </p>
            <ol className="flex flex-wrap items-center gap-2">
              {health.data.providerOrder.map((id, index) => (
                <li
                  key={id}
                  className="inline-flex items-center gap-2 rounded-control border border-rule-strong px-2.5 py-1 text-sm"
                >
                  <span className="grid size-5 place-items-center rounded-full bg-plum-900 text-[11px] font-semibold tabular-nums text-white">
                    {index + 1}
                  </span>
                  {t(`providers.names.${id}`)}
                </li>
              ))}
            </ol>
            {health.data.mode === 'demo' && (
              <p className="text-meta text-ink-muted">{t('providers.routingDemo')}</p>
            )}
          </Sheet>

          <Sheet title={t('providers.register')}>
            <Table label={t('providers.register')}>
              <THead>
                <Th>{t('providers.columns.provider')}</Th>
                <Th className="hidden md:table-cell">{t('providers.columns.kind')}</Th>
                <Th>{t('providers.columns.status')}</Th>
                <Th className="hidden lg:table-cell">{t('providers.columns.dataClasses')}</Th>
                <Th className="hidden sm:table-cell">{t('providers.columns.env')}</Th>
              </THead>
              <tbody>
                {health.data.providers.map((provider) => {
                  const current = state(provider);
                  const variable = ENV_VARS[provider.id];
                  return (
                    <Tr key={provider.id}>
                      <Td className="min-w-44 font-medium">
                        {t(`providers.names.${provider.id}`)}
                      </Td>
                      <Td className="hidden text-ink-muted md:table-cell">
                        {t(`providers.kinds.${provider.kind}`)}
                      </Td>
                      <Td>
                        <Badge tone={current.tone}>{t(`providers.states.${current.key}`)}</Badge>
                      </Td>
                      <Td className="hidden lg:table-cell">
                        <span className="text-ink-muted">
                          {provider.approvedDataClasses
                            .map((c) => t(`dataClasses.${c}`))
                            .join(' · ')}
                        </span>
                      </Td>
                      <Td className="hidden sm:table-cell">
                        {variable ? (
                          <code
                            dir="ltr"
                            className="rounded-[4px] bg-canvas px-1.5 py-0.5 text-meta text-ink"
                          >
                            {variable}
                          </code>
                        ) : (
                          <span className="text-ink-muted">{t('providers.builtIn')}</span>
                        )}
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          </Sheet>

          <div className="grid gap-6 lg:grid-cols-2">
            <Sheet title={t('providers.policyTitle')} bodyClassName="p-4">
              <ul className="list-disc space-y-2 ps-5 text-sm text-ink-muted marker:text-plum-300">
                <li>{t('providers.policy.zeroCost')}</li>
                <li>{t('providers.policy.dataClasses')}</li>
                <li>{t('providers.policy.quotas')}</li>
              </ul>
            </Sheet>
            <Sheet title={t('providers.configureTitle')} bodyClassName="p-4">
              <Notice tone="info">{t('providers.configureDescription')}</Notice>
            </Sheet>
          </div>
        </div>
      )}
    </>
  );
}
