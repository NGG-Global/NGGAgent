import { Copy } from 'lucide-react';
import { useState } from 'react';
import { LINK_LIMITS } from '@ngg/shared';
import type { ParticipantLink, PublishingState } from '@ngg/shared';
import { Badge } from '../../components/ui/Badge';
import type { Tone as BadgeTone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Checkbox } from '../../components/ui/Choice';
import { Disclosure } from '../../components/ui/Disclosure';
import { Field, TextInput } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { ConfirmDialog, Dialog } from '../../components/ui/Overlay';
import { ErrorState, SkeletonRows } from '../../components/ui/States';
import { Table, THead, Td, Th, Tr } from '../../components/ui/Table';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import type { I18nContextValue } from '../../i18n/context';
import { studioApi, toApiRequestError } from '../../lib/api';
import { formatDate, isolateLtr } from '../../lib/format';
import { useApiQuery } from '../../lib/use-api-query';

const remote = studioApi('/api/studio');

const LINK_TONE: Record<ParticipantLink['status'], BadgeTone> = {
  active: 'success',
  revoked: 'neutral',
  expired: 'neutral',
  exhausted: 'warning',
  unavailable: 'neutral',
};

/** An optional whole number within bounds; empty means "no link-specific value". */
function optionalCount(value: string, min: number, max: number): number | null {
  if (value.trim() === '') return null;
  const parsed = Math.trunc(Number(value));
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : null;
}

/** A short description of who may enter through a link. */
function accessSummary(link: ParticipantLink, t: I18nContextValue['t']): string {
  const parts = [
    ...(link.requiresCode ? [t('publishing.access.code')] : []),
    ...(link.requireSignIn ? [t('publishing.access.signIn')] : []),
  ];
  if (parts.length === 0) parts.push(t('publishing.access.open'));
  if (link.maxConcurrent !== null) {
    parts.push(t('publishing.access.concurrent', { count: link.maxConcurrent }));
  }
  return parts.join(' · ');
}

function CopyRow({ value, label, copied }: { value: string; label: string; copied: string }) {
  const toast = useToast();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <bdi
        dir="ltr"
        className="min-w-0 break-all rounded-control bg-sheet px-2 py-1 font-mono text-meta"
      >
        {value}
      </bdi>
      <Button
        size="sm"
        onClick={() =>
          void navigator.clipboard
            ?.writeText(value)
            .then(() => toast({ title: copied }))
            .catch(() => undefined)
        }
      >
        <Copy aria-hidden="true" className="size-4" />
        {label}
      </Button>
    </div>
  );
}

/**
 * Publishing the saved draft as an immutable version, and participant links to published
 * versions. The link address is shown once, when it is created: only its hash is stored.
 */
export function PublishDialog({
  open,
  onOpenChange,
  simulationId,
  getRevision,
  dirty,
  issueCount,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  simulationId: string;
  /** The saved draft's revision, read when publishing. */
  getRevision: () => number;
  dirty: boolean;
  issueCount: number;
}) {
  const { t, locale } = useI18n();
  const toast = useToast();
  // Mounted only while open (see EditorPage), so the state is fetched fresh each time.
  const query = useApiQuery(`publishing:${simulationId}`, (signal) =>
    remote.publishing(simulationId, signal),
  );
  const [state, setState] = useState<PublishingState | null>(null);
  const [busy, setBusy] = useState<'publish' | 'link' | string | null>(null);
  const [label, setLabel] = useState('');
  const [days, setDays] = useState(14);
  const [maxSessions, setMaxSessions] = useState(30);
  const [withCode, setWithCode] = useState(false);
  const [signIn, setSignIn] = useState(false);
  const [concurrent, setConcurrent] = useState('');
  const [restarts, setRestarts] = useState('');
  const [created, setCreated] = useState<{ url: string; accessCode: string | null } | null>(null);
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);

  const current = state ?? (query.status === 'success' ? query.data : null);
  const latest = current?.versions[0] ?? null;
  const published = current?.versions.find((version) => version.status === 'published') ?? null;
  // After unpublishing, the same draft may be published again as a new version.
  const canPublish =
    !dirty && issueCount === 0 && ((current?.draftChanged ?? true) || published === null);

  async function run<T>(kind: string, work: () => Promise<T>, done: (result: T) => void) {
    setBusy(kind);
    try {
      done(await work());
    } catch (caught) {
      toast({ title: t(`errors.${toApiRequestError(caught).code}`), tone: 'error' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setCreated(null);
          setConfirmUnpublish(false);
        }
      }}
      title={t('publishing.title')}
      description={t('publishing.description')}
      footer={<Button onClick={() => onOpenChange(false)}>{t('publishing.close')}</Button>}
    >
      {query.status === 'loading' && !current && (
        <SkeletonRows rows={3} label={t('common.loading')} />
      )}
      {query.status === 'error' && !current && (
        <ErrorState error={query.error} onRetry={query.reload} />
      )}
      {current && (
        <div className="space-y-6">
          <section aria-labelledby="publish-version" className="space-y-3">
            <h3 id="publish-version" className="text-sm font-semibold">
              {t('publishing.versionTitle')}
            </h3>
            <p className="text-sm text-ink-muted">
              {latest
                ? t('publishing.latest', {
                    version: latest.version,
                    date: formatDate(latest.publishedAt, locale),
                    sessions: latest.sessions,
                  })
                : t('publishing.none')}
            </p>
            {dirty && <Notice tone="warning">{t('publishing.saveFirst')}</Notice>}
            {!dirty && issueCount > 0 && (
              <Notice tone="warning">{t('publishing.incomplete', { count: issueCount })}</Notice>
            )}
            {latest && !published && <Notice tone="warning">{t('publishing.notPublished')}</Notice>}
            {published && !current.draftChanged && !dirty && (
              <Notice tone="info">{t('publishing.upToDate')}</Notice>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                disabled={!canPublish || busy !== null}
                loading={busy === 'publish'}
                onClick={() =>
                  void run(
                    'publish',
                    () => remote.publish(simulationId, getRevision()),
                    (next) => {
                      setState(next);
                      toast({
                        title: t('publishing.published', {
                          version: next.versions[0]?.version ?? 1,
                        }),
                      });
                    },
                  )
                }
              >
                {t('publishing.publish', { version: (latest?.version ?? 0) + 1 })}
              </Button>
              {published && (
                <Button
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => setConfirmUnpublish(true)}
                >
                  {t('publishing.unpublish')}
                </Button>
              )}
            </div>
            <ConfirmDialog
              open={confirmUnpublish}
              onOpenChange={setConfirmUnpublish}
              title={t('publishing.unpublishTitle')}
              description={t('publishing.unpublishBody')}
              confirmLabel={t('publishing.unpublish')}
              tone="danger"
              loading={busy === 'unpublish'}
              onConfirm={() =>
                void run(
                  'unpublish',
                  () => remote.unpublish(simulationId),
                  (next) => {
                    setState(next);
                    setCreated(null);
                    setConfirmUnpublish(false);
                    toast({ title: t('publishing.unpublished') });
                  },
                )
              }
            />
          </section>

          {latest && (
            <section
              aria-labelledby="publish-links"
              className="space-y-3 border-t border-rule pt-5"
            >
              <h3 id="publish-links" className="text-sm font-semibold">
                {t('publishing.linksTitle')}
              </h3>
              <p className="text-meta text-ink-muted">{t('publishing.linksHint')}</p>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_6rem_7rem]">
                <Field label={t('publishing.label')} optional>
                  {({ id }) => (
                    <TextInput
                      id={id}
                      value={label}
                      maxLength={LINK_LIMITS.labelMax}
                      onChange={(event) => setLabel(event.target.value)}
                    />
                  )}
                </Field>
                <Field label={t('publishing.days')}>
                  {({ id }) => (
                    <TextInput
                      id={id}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={LINK_LIMITS.maxDays}
                      value={days}
                      className="tabular-nums"
                      onChange={(event) =>
                        setDays(
                          Math.min(
                            LINK_LIMITS.maxDays,
                            Math.max(1, Number(event.target.value) || 1),
                          ),
                        )
                      }
                    />
                  )}
                </Field>
                <Field label={t('publishing.maxSessions')}>
                  {({ id }) => (
                    <TextInput
                      id={id}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={LINK_LIMITS.maxSessions}
                      value={maxSessions}
                      className="tabular-nums"
                      onChange={(event) =>
                        setMaxSessions(
                          Math.min(
                            LINK_LIMITS.maxSessions,
                            Math.max(1, Number(event.target.value) || 1),
                          ),
                        )
                      }
                    />
                  )}
                </Field>
              </div>
              <Disclosure topic={t('publishing.accessTopic')}>
                <div className="space-y-4">
                  <Checkbox
                    label={t('publishing.accessCode')}
                    description={t('publishing.accessCodeHint')}
                    checked={withCode}
                    onCheckedChange={setWithCode}
                  />
                  <Checkbox
                    label={t('publishing.requireSignIn')}
                    description={t('publishing.requireSignInHint')}
                    checked={signIn}
                    onCheckedChange={setSignIn}
                  />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      label={t('publishing.maxConcurrent')}
                      hint={t('publishing.maxConcurrentHint')}
                      optional
                    >
                      {({ id, describedBy }) => (
                        <TextInput
                          id={id}
                          aria-describedby={describedBy}
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={LINK_LIMITS.maxConcurrent}
                          value={concurrent}
                          className="tabular-nums"
                          onChange={(event) => setConcurrent(event.target.value)}
                        />
                      )}
                    </Field>
                    <Field
                      label={t('publishing.maxRestarts')}
                      hint={t('publishing.maxRestartsHint')}
                      optional
                    >
                      {({ id, describedBy }) => (
                        <TextInput
                          id={id}
                          aria-describedby={describedBy}
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={LINK_LIMITS.maxRestarts}
                          value={restarts}
                          className="tabular-nums"
                          onChange={(event) => setRestarts(event.target.value)}
                        />
                      )}
                    </Field>
                  </div>
                </div>
              </Disclosure>
              {published ? (
                <Button
                  disabled={busy !== null}
                  loading={busy === 'link'}
                  onClick={() =>
                    void run(
                      'link',
                      () =>
                        remote.createLink(simulationId, {
                          versionId: published.id,
                          label: label.trim(),
                          expiresInDays: days,
                          maxSessions,
                          accessCode: withCode,
                          requireSignIn: signIn,
                          maxConcurrent: optionalCount(concurrent, 1, LINK_LIMITS.maxConcurrent),
                          maxRestarts: optionalCount(restarts, 0, LINK_LIMITS.maxRestarts),
                        }),
                      (result) => {
                        setCreated({ url: result.url, accessCode: result.accessCode });
                        setLabel('');
                        setState({ ...current, links: [result.link, ...current.links] });
                      },
                    )
                  }
                >
                  {t('publishing.createLink', { version: published.version })}
                </Button>
              ) : null}

              {created && (
                <Notice tone="success" title={t('publishing.createdTitle')}>
                  <p className="mb-2">
                    {t(
                      created.accessCode ? 'publishing.createdHintCode' : 'publishing.createdHint',
                    )}
                  </p>
                  <div className="space-y-2">
                    <CopyRow
                      value={created.url}
                      label={t('publishing.copy')}
                      copied={t('publishing.copied')}
                    />
                    {created.accessCode && (
                      <div>
                        <p className="mb-1 text-meta font-medium">{t('publishing.createdCode')}</p>
                        <CopyRow
                          value={created.accessCode}
                          label={t('publishing.copyCode')}
                          copied={t('publishing.codeCopied')}
                        />
                      </div>
                    )}
                  </div>
                </Notice>
              )}

              {current.links.length > 0 && (
                <Table label={t('publishing.linksTitle')}>
                  <THead>
                    <Th>{t('publishing.columns.label')}</Th>
                    <Th>{t('publishing.columns.version')}</Th>
                    <Th>{t('publishing.columns.status')}</Th>
                    <Th>{t('publishing.columns.access')}</Th>
                    <Th>{t('publishing.columns.sessions')}</Th>
                    <Th>{t('publishing.columns.expires')}</Th>
                    <Th>
                      <span className="sr-only">{t('publishing.columns.actions')}</span>
                    </Th>
                  </THead>
                  <tbody>
                    {current.links.map((link) => (
                      <Tr key={link.id}>
                        <Td>{link.label || t('publishing.noLabel')}</Td>
                        <Td className="tabular-nums">{link.version}</Td>
                        <Td>
                          <Badge tone={LINK_TONE[link.status]}>
                            {t(`publishing.status.${link.status}`)}
                          </Badge>
                        </Td>
                        <Td className="text-meta text-ink-muted">{accessSummary(link, t)}</Td>
                        <Td className="tabular-nums">
                          {isolateLtr(`${link.sessionsStarted}/${link.maxSessions}`)}
                        </Td>
                        <Td>{formatDate(link.expiresAt, locale)}</Td>
                        <Td>
                          {link.status === 'active' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              loading={busy === link.id}
                              disabled={busy !== null}
                              onClick={() =>
                                void run(
                                  link.id,
                                  () => remote.revokeLink(simulationId, link.id),
                                  (next) => setState(next),
                                )
                              }
                            >
                              {t('publishing.revoke')}
                            </Button>
                          )}
                        </Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </section>
          )}
        </div>
      )}
    </Dialog>
  );
}
