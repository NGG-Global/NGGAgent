import { CircleAlert, CircleCheck, Pause, Play, PlugZap, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import type {
  AdminModel,
  AdminProvider,
  AiAdminStatus,
  ProviderId,
  ProviderTestResult,
} from '@ngg/shared';
import { Badge } from '../../components/ui/Badge';
import type { Tone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { PageHeader, Sheet } from '../../components/ui/Layout';
import { Notice } from '../../components/ui/Notice';
import { ConfirmDialog } from '../../components/ui/Overlay';
import { ErrorState, SkeletonRows } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr } from '../../components/ui/Table';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import type { MessageKey } from '../../i18n/types';
import { adminAiApi, toApiRequestError } from '../../lib/api';
import { formatDate, formatDateTime } from '../../lib/format';
import { useHealth } from '../../lib/health-context';
import { useApiQuery } from '../../lib/use-api-query';
import { usePageTitle } from '../../lib/use-page-title';

/** Configuration names per provider. Names only: values live in Worker secrets. */
const ENV_VARS: Record<Exclude<ProviderId, 'mock'>, string> = {
  gemini: 'GEMINI_API_KEY',
  groq: 'GROQ_API_KEY',
  'workers-ai': 'AI (binding)',
  openrouter: 'OPENROUTER_API_KEY',
  ollama: 'OLLAMA_BASE_URL',
};

const PRIVACY_TONE: Record<AdminProvider['privacy'], Tone> = {
  'no-training': 'success',
  'free-tier-review': 'warning',
  'upstream-dependent': 'warning',
  'self-hosted': 'info',
  local: 'neutral',
};

const number = (value: number | null | undefined, locale: string) =>
  value === null || value === undefined ? '—' : value.toLocaleString(locale);

function limitText(
  limits: AdminModel['limits'],
  t: (key: MessageKey, p?: Record<string, string | number>) => string,
  locale: string,
) {
  const parts: string[] = [];
  if (limits.rpm !== undefined)
    parts.push(t('providers.units.rpm', { n: number(limits.rpm, locale) }));
  if (limits.rpd !== undefined)
    parts.push(t('providers.units.rpd', { n: number(limits.rpd, locale) }));
  if (limits.tpm !== undefined)
    parts.push(t('providers.units.tpm', { n: number(limits.tpm, locale) }));
  if (limits.concurrency !== undefined)
    parts.push(t('providers.units.concurrency', { n: limits.concurrency }));
  return parts.length > 0 ? parts.join(' · ') : '—';
}

function modelState(model: AdminModel, now: number): { key: MessageKey; tone: Tone } {
  const observed = model.observed;
  if (!observed) return { key: 'providers.modelStates.idle', tone: 'neutral' };
  if (observed.cooldownUntil !== null && observed.cooldownUntil > now)
    return { key: 'providers.modelStates.cooldown', tone: 'warning' };
  if (observed.circuit === 'open')
    return { key: 'providers.modelStates.circuitOpen', tone: 'danger' };
  if (observed.circuit === 'half_open')
    return { key: 'providers.modelStates.probing', tone: 'warning' };
  // Healthy only on evidence: a model that has never answered is not shown as healthy.
  if (observed.lastSuccessAt === null && observed.lastFailure === null)
    return { key: 'providers.modelStates.idle', tone: 'neutral' };
  return { key: 'providers.modelStates.healthy', tone: 'success' };
}

export function ProvidersPage() {
  const { t } = useI18n();
  usePageTitle(t('providers.title'));
  const status = useApiQuery('admin-ai-status', (signal) => adminAiApi.status(signal));

  return (
    <>
      <PageHeader title={t('providers.title')} description={t('providers.description')} />
      {status.status === 'loading' && (
        <Sheet>
          <SkeletonRows label={t('common.loading')} />
        </Sheet>
      )}
      {status.status === 'error' &&
        (status.error.code === 'forbidden' ? (
          <BasicView />
        ) : (
          <Sheet>
            <ErrorState error={status.error} onRetry={status.reload} />
          </Sheet>
        ))}
      {status.status === 'success' && <AdminView initial={status.data} onReload={status.reload} />}
    </>
  );
}

/** For creators who are not administrators: what is configured, without usage or controls. */
function BasicView() {
  const { t } = useI18n();
  const health = useHealth();
  return (
    <div className="space-y-6">
      <Notice tone="info">{t('providers.adminOnly')}</Notice>
      {health.status === 'success' && (
        <Sheet title={t('providers.register')}>
          <Table label={t('providers.register')}>
            <THead>
              <Th>{t('providers.columns.provider')}</Th>
              <Th>{t('providers.columns.status')}</Th>
              <Th className="hidden lg:table-cell">{t('providers.columns.dataClasses')}</Th>
            </THead>
            <tbody>
              {health.data.providers.map((provider) => (
                <Tr key={provider.id}>
                  <Td className="font-medium">{t(`providers.names.${provider.id}`)}</Td>
                  <Td>
                    <Badge
                      tone={provider.enabled ? 'success' : provider.configured ? 'info' : 'neutral'}
                    >
                      {t(
                        provider.enabled
                          ? 'providers.states.active'
                          : provider.configured
                            ? 'providers.states.configuredInactive'
                            : 'providers.states.notConfigured',
                      )}
                    </Badge>
                  </Td>
                  <Td className="hidden text-ink-muted lg:table-cell">
                    {provider.approvedDataClasses.map((c) => t(`dataClasses.${c}`)).join(' · ')}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Sheet>
      )}
    </div>
  );
}

function AdminView({ initial, onReload }: { initial: AiAdminStatus; onReload: () => void }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const [data, setData] = useState(initial);
  const [confirmKill, setConfirmKill] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [tests, setTests] = useState<Partial<Record<ProviderId, ProviderTestResult>>>({});
  const now = Date.parse(data.generatedAt);

  async function act<T>(key: string, action: () => Promise<T>, done: (value: T) => void) {
    setBusy(key);
    try {
      done(await action());
    } catch (caught) {
      toast({ title: t(`errors.${toApiRequestError(caught).code}`), tone: 'error' });
    } finally {
      setBusy(null);
    }
  }

  const killed = data.killSwitch.effective;
  const models = data.providers.flatMap((provider) =>
    provider.models.map((model) => ({ provider, model })),
  );

  return (
    <div className="space-y-6">
      <Sheet
        title={t('providers.gatewayTitle')}
        actions={
          <Button size="sm" variant="ghost" onClick={onReload}>
            <RotateCcw aria-hidden="true" className="size-4" />
            {t('providers.refresh')}
          </Button>
        }
        bodyClassName="space-y-4 p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={data.live && !killed ? 'success' : killed ? 'danger' : 'neutral'}>
            {t(
              killed
                ? 'providers.gateway.paused'
                : data.live
                  ? 'providers.gateway.live'
                  : 'providers.gateway.off',
            )}
          </Badge>
          {data.problem && (
            <span className="text-sm text-ink-muted">
              {t(`providers.problems.${data.problem}`)}
            </span>
          )}
          {data.global && (
            <span className="text-sm text-ink-muted tabular-nums">
              {t('providers.gateway.today', {
                used: number(data.global.dayRequests, locale),
                limit: number(data.global.requestsPerDay, locale),
              })}
              {' · '}
              {t('providers.gateway.inFlight', {
                n: data.global.inFlight,
                max: data.global.concurrency,
              })}
            </span>
          )}
        </div>
        {data.queue && (
          <p className="text-meta text-ink-muted tabular-nums">
            {t('providers.gateway.queue', {
              dialogue: data.queue.dialogue,
              recovery: data.queue.recovery,
              evaluation: data.queue.evaluation,
              admin: data.queue.admin,
            })}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3 border-t border-rule pt-4">
          {data.killSwitch.environment ? (
            <p className="text-sm text-ink-muted">{t('providers.gateway.environmentKill')}</p>
          ) : (
            <Button
              variant={killed ? 'primary' : 'danger'}
              size="sm"
              disabled={!data.coordinator || busy !== null}
              loading={busy === 'kill'}
              onClick={() =>
                killed
                  ? void act('kill', () => adminAiApi.setKillSwitch(false), setData)
                  : setConfirmKill(true)
              }
            >
              {killed ? (
                <Play aria-hidden="true" className="size-4" />
              ) : (
                <Pause aria-hidden="true" className="size-4" />
              )}
              {t(killed ? 'providers.gateway.resume' : 'providers.gateway.pause')}
            </Button>
          )}
          <span className="text-meta text-ink-muted">{t('providers.gateway.pauseHint')}</span>
        </div>
      </Sheet>

      <Sheet title={t('providers.register')}>
        <Table label={t('providers.register')}>
          <THead>
            <Th>{t('providers.columns.provider')}</Th>
            <Th>{t('providers.columns.status')}</Th>
            <Th className="hidden lg:table-cell">{t('providers.columns.privacy')}</Th>
            <Th className="hidden xl:table-cell">{t('providers.columns.env')}</Th>
            <Th>
              <span className="sr-only">{t('columns.actions')}</span>
            </Th>
          </THead>
          <tbody>
            {data.providers.map((provider) => {
              const test = tests[provider.id];
              const cooling = provider.cooldownUntil !== null && provider.cooldownUntil > now;
              return (
                <Tr key={provider.id}>
                  <Td className="min-w-40 align-top">
                    <p className="font-medium">{t(`providers.names.${provider.id}`)}</p>
                    <p className="text-meta text-ink-subtle">
                      {t('providers.modelCount', { n: provider.models.length })}
                      {provider.limits.rpd !== undefined &&
                        ` · ${t('providers.accountLimit', { limits: limitText(provider.limits, t, locale) })}`}
                    </p>
                  </Td>
                  <Td className="align-top">
                    <div className="flex flex-col items-start gap-1">
                      <Badge
                        tone={
                          provider.enabled ? 'success' : provider.configured ? 'info' : 'neutral'
                        }
                      >
                        {t(
                          provider.enabled
                            ? 'providers.states.active'
                            : provider.configured
                              ? 'providers.states.configuredInactive'
                              : 'providers.states.notConfigured',
                        )}
                      </Badge>
                      {cooling && provider.cooldownUntil !== null && (
                        <span className="text-meta text-warning">
                          {t('providers.coolingUntil', {
                            time: formatDateTime(
                              new Date(provider.cooldownUntil).toISOString(),
                              locale,
                            ),
                          })}
                        </span>
                      )}
                      {test && (
                        <span
                          className={`inline-flex items-center gap-1 text-meta ${test.ok ? 'text-success' : 'text-danger'}`}
                          role="status"
                        >
                          {test.ok ? (
                            <CircleCheck aria-hidden="true" className="size-3.5" />
                          ) : (
                            <CircleAlert aria-hidden="true" className="size-3.5" />
                          )}
                          {test.ok
                            ? t('providers.testOk', { ms: test.latencyMs ?? 0 })
                            : t('providers.testFailed', {
                                reason: t(`providers.failures.${failureKey(test.failure)}`),
                              })}
                        </span>
                      )}
                    </div>
                  </Td>
                  <Td className="hidden align-top lg:table-cell">
                    <Badge tone={PRIVACY_TONE[provider.privacy]} dot={false}>
                      {t(`providers.privacy.${provider.privacy}`)}
                    </Badge>
                    <p className="mt-1 text-meta text-ink-muted">
                      {provider.approvedDataClasses.map((c) => t(`dataClasses.${c}`)).join(' · ')}
                    </p>
                  </Td>
                  <Td className="hidden align-top xl:table-cell">
                    <code
                      dir="ltr"
                      className="rounded-[4px] bg-canvas px-1.5 py-0.5 text-meta text-ink"
                    >
                      {ENV_VARS[provider.id as Exclude<ProviderId, 'mock'>]}
                    </code>
                  </Td>
                  <Td className="align-top">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Button
                        size="sm"
                        disabled={!provider.enabled || busy !== null}
                        loading={busy === `test:${provider.id}`}
                        onClick={() =>
                          void act(
                            `test:${provider.id}`,
                            () => adminAiApi.testProvider(provider.id),
                            (result) =>
                              setTests((current) => ({ ...current, [provider.id]: result })),
                          )
                        }
                      >
                        <PlugZap aria-hidden="true" className="size-4" />
                        {t('providers.test')}
                      </Button>
                      {cooling && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy !== null}
                          onClick={() =>
                            void act(
                              `reset:${provider.id}`,
                              () => adminAiApi.resetProvider(provider.id),
                              setData,
                            )
                          }
                        >
                          {t('providers.reset')}
                        </Button>
                      )}
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      </Sheet>

      <Sheet title={t('providers.modelsTitle')}>
        <div className="border-b border-rule p-3 sm:p-4">
          <Notice tone="info">{t('providers.estimateNotice')}</Notice>
        </div>
        {models.length === 0 ? (
          <p className="p-4 text-sm text-ink-muted">{t('providers.noModels')}</p>
        ) : (
          <Table label={t('providers.modelsTitle')}>
            <THead>
              <Th>{t('providers.models.model')}</Th>
              <Th className="hidden md:table-cell">{t('providers.models.use')}</Th>
              <Th className="hidden lg:table-cell">{t('providers.models.limits')}</Th>
              <Th>{t('providers.models.usage')}</Th>
              <Th className="hidden sm:table-cell">{t('providers.models.health')}</Th>
            </THead>
            <tbody>
              {models.map(({ provider, model }) => {
                const state = modelState(model, now);
                const observed = model.observed;
                return (
                  <Tr key={model.key}>
                    <Td className="min-w-44 align-top">
                      <p className="font-medium">{model.label ?? model.model}</p>
                      <p dir="ltr" className="text-start text-meta text-ink-subtle">
                        {model.model}
                      </p>
                      <p className="text-meta text-ink-subtle">
                        {t(`providers.names.${provider.id}`)}
                        {model.verifiedAt &&
                          ` · ${t('providers.models.verified', { date: formatDate(`${model.verifiedAt}T12:00:00Z`, locale) })}`}
                      </p>
                    </Td>
                    <Td className="hidden align-top text-meta text-ink-muted md:table-cell">
                      <p>{model.purposes.map((p) => t(`providers.purposes.${p}`)).join(' · ')}</p>
                      <p>{t(`providers.hebrew.${model.hebrew}`)}</p>
                      {model.json && <p>{t('providers.models.json')}</p>}
                    </Td>
                    <Td className="hidden align-top text-meta text-ink-muted tabular-nums lg:table-cell">
                      {limitText(model.limits, t, locale)}
                    </Td>
                    <Td className="align-top text-meta tabular-nums">
                      {observed ? (
                        <>
                          <p>
                            {t('providers.models.today', {
                              n: number(observed.used.dayRequests, locale),
                            })}
                          </p>
                          <p className="text-ink-muted">
                            {t('providers.models.remaining', {
                              minute: number(observed.estimatedRemaining.minuteRequests, locale),
                              day: number(observed.estimatedRemaining.dayRequests, locale),
                            })}
                          </p>
                        </>
                      ) : (
                        <span className="text-ink-muted">—</span>
                      )}
                    </Td>
                    <Td className="hidden align-top sm:table-cell">
                      <Badge tone={state.tone}>{t(state.key)}</Badge>
                      {observed && (
                        <p className="mt-1 text-meta text-ink-muted tabular-nums">
                          {observed.latencyEwmaMs !== null &&
                            t('providers.models.latency', {
                              ms: Math.round(observed.latencyEwmaMs),
                            })}
                          {observed.lastHour.failureRate !== null &&
                            ` · ${t('providers.models.failures', { pct: Math.round(observed.lastHour.failureRate * 100) })}`}
                        </p>
                      )}
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Sheet>

      <Sheet title={t('providers.policyTitle')} bodyClassName="p-4">
        <ul className="list-disc space-y-2 ps-5 text-sm text-ink-muted marker:text-plum-300">
          <li>{t('providers.policy.zeroCost')}</li>
          <li>{t('providers.policy.dataClasses')}</li>
          <li>{t('providers.policy.quotas')}</li>
          <li>{t('providers.policy.decisions')}</li>
        </ul>
      </Sheet>

      <ConfirmDialog
        open={confirmKill}
        onOpenChange={setConfirmKill}
        title={t('providers.gateway.confirmTitle')}
        description={t('providers.gateway.confirmBody')}
        confirmLabel={t('providers.gateway.pause')}
        tone="danger"
        onConfirm={() => {
          setConfirmKill(false);
          void act('kill', () => adminAiApi.setKillSwitch(true), setData);
        }}
      />
    </div>
  );
}

const FAILURES = new Set([
  'rate_limited',
  'quota_exhausted',
  'unavailable',
  'timeout',
  'invalid_response',
  'rejected',
  'auth',
  'bad_request',
  'kill_switch',
  'budget_exhausted',
  'capacity',
  'no_coordinator',
  'no_models',
  'demo_mode',
]);

type FailureKey =
  | 'rate_limited'
  | 'quota_exhausted'
  | 'unavailable'
  | 'timeout'
  | 'invalid_response'
  | 'rejected'
  | 'auth'
  | 'bad_request'
  | 'kill_switch'
  | 'budget_exhausted'
  | 'capacity'
  | 'no_coordinator'
  | 'no_models'
  | 'demo_mode'
  | 'other';

function failureKey(failure: string | null): FailureKey {
  return failure && FAILURES.has(failure) ? (failure as FailureKey) : 'other';
}
