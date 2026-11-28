import { BookOpen, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { KnowledgeBaseSummary } from '@ngg/shared';
import { KNOWLEDGE_LIMITS } from '@ngg/shared';
import { Badge, SampleTag } from '../../components/ui/Badge';
import type { Tone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { SegmentedControl } from '../../components/ui/Choice';
import { CharacterCount, Field, Select, TextArea, TextInput } from '../../components/ui/Field';
import { PageHeader, Sheet } from '../../components/ui/Layout';
import { Notice } from '../../components/ui/Notice';
import { Dialog } from '../../components/ui/Overlay';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr, rowLink } from '../../components/ui/Table';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import { knowledgeApi, toApiRequestError } from '../../lib/api';
import type { ApiRequestError } from '../../lib/api';
import { formatBytes, formatDate } from '../../lib/format';
import { useCreatorSession } from '../../lib/session-context';
import { useApiQuery } from '../../lib/use-api-query';
import { usePageTitle } from '../../lib/use-page-title';
import { SAMPLE_KNOWLEDGE_BASES } from '../../sample-data';
import type { SampleKnowledgeBase } from '../../sample-data';
import { ExtractionPreview } from './ExtractionPreview';

/** Signed-in creators manage knowledge bases; demo mode shows samples and a local reader. */
export function KnowledgeBasesPage() {
  const { session } = useCreatorSession();
  return session ? <LiveKnowledgeBases /> : <DemoKnowledgeBases />;
}

// ----------------------------------------------------------------------------------------
// Signed in
// ----------------------------------------------------------------------------------------

function LiveKnowledgeBases() {
  const { t, locale } = useI18n();
  usePageTitle(t('knowledge.title'));
  const { session } = useCreatorSession();
  const navigate = useNavigate();
  const toast = useToast();
  const list = useApiQuery('knowledge-bases', (signal) => knowledgeApi.list(signal));
  const [filter, setFilter] = useState<'active' | 'archived'>('active');
  const [creating, setCreating] = useState(false);

  const memberships = session?.memberships ?? [];
  const orgName = (id: string) => memberships.find((m) => m.organizationId === id)?.name ?? '';
  const editable = list.status === 'success' ? list.data.editableOrganizationIds : [];
  const all = list.status === 'success' ? list.data.knowledgeBases : [];
  const rows = all.filter((base) => base.status === filter);
  const showOrganization = new Set(all.map((base) => base.organizationId)).size > 1;

  return (
    <>
      <PageHeader
        title={t('knowledge.title')}
        description={t('knowledge.description')}
        actions={
          editable.length > 0 ? (
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus aria-hidden="true" className="size-4" />
              {t('knowledge.new')}
            </Button>
          ) : undefined
        }
      />
      <Sheet
        title={t('knowledge.register')}
        actions={
          <SegmentedControl
            legend={t('knowledge.filterLabel')}
            value={filter}
            onChange={setFilter}
            options={[
              {
                value: 'active',
                label: t('knowledge.filters.active'),
                count: all.filter((b) => b.status === 'active').length,
              },
              {
                value: 'archived',
                label: t('knowledge.filters.archived'),
                count: all.filter((b) => b.status === 'archived').length,
              },
            ]}
          />
        }
      >
        {list.status === 'loading' && <SkeletonRows rows={3} label={t('common.loading')} />}
        {list.status === 'error' && (
          <div className="p-4">
            <ErrorState error={list.error} onRetry={list.reload} />
          </div>
        )}
        {list.status === 'success' && editable.length === 0 && (
          <p className="border-b border-rule px-4 py-3 text-meta text-ink-muted sm:px-5">
            {t('knowledge.viewOnly')}
          </p>
        )}
        {list.status === 'success' && rows.length === 0 && (
          <EmptyState
            icon={BookOpen}
            title={filter === 'active' ? t('knowledge.emptyTitle') : t('knowledge.emptyArchived')}
            description={filter === 'active' ? t('knowledge.emptyDescription') : ''}
          />
        )}
        {rows.length > 0 && (
          <Table label={t('knowledge.register')}>
            <THead>
              <Th>{t('knowledge.columns.name')}</Th>
              {showOrganization && (
                <Th className="hidden md:table-cell">{t('knowledge.columns.organization')}</Th>
              )}
              <Th>{t('knowledge.columns.documents')}</Th>
              <Th className="hidden md:table-cell">{t('knowledge.columns.updated')}</Th>
              <Th>{t('knowledge.columns.status')}</Th>
            </THead>
            <tbody>
              {rows.map((base) => (
                <Tr key={base.id} className="relative">
                  <Td className="min-w-40 sm:min-w-56">
                    {editable.includes(base.organizationId) ? (
                      <Link to={`/knowledge/${base.id}`} className={rowLink}>
                        {base.name}
                      </Link>
                    ) : (
                      <span className="font-medium">{base.name}</span>
                    )}
                    {base.description && (
                      <p className="line-clamp-1 text-meta text-ink-subtle">{base.description}</p>
                    )}
                  </Td>
                  {showOrganization && (
                    <Td className="hidden text-ink-muted md:table-cell">
                      {orgName(base.organizationId)}
                    </Td>
                  )}
                  <Td className="whitespace-nowrap tabular-nums text-ink-muted">
                    {t('knowledge.readyOf', { ready: base.readyCount, total: base.documentCount })}
                  </Td>
                  <Td className="hidden whitespace-nowrap tabular-nums text-ink-muted md:table-cell">
                    {formatDate(base.updatedAt, locale)}
                  </Td>
                  <Td>
                    <BaseStatusBadge status={base.status} />
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Sheet>
      <CreateKnowledgeBaseDialog
        open={creating}
        onOpenChange={setCreating}
        organizations={editable.map((id) => ({ id, name: orgName(id) }))}
        onCreated={(base) => {
          toast({ title: t('knowledge.create.created'), tone: 'success' });
          navigate(`/knowledge/${base.id}`);
        }}
      />
    </>
  );
}

export function BaseStatusBadge({ status }: { status: KnowledgeBaseSummary['status'] }) {
  const { t } = useI18n();
  return (
    <Badge tone={status === 'active' ? 'success' : 'neutral'}>
      {t(`knowledge.states.${status}`)}
    </Badge>
  );
}

function CreateKnowledgeBaseDialog({
  open,
  onOpenChange,
  organizations,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizations: { id: string; name: string }[];
  onCreated: (base: KnowledgeBaseSummary) => void;
}) {
  const { t } = useI18n();
  const [organizationId, setOrganizationId] = useState('');
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiRequestError | null>(null);
  const org = organizationId || organizations[0]?.id || '';
  const nameError = submitted && name.trim() === '' ? t('editor.validation.required') : undefined;

  function close(next: boolean) {
    onOpenChange(next);
    if (!next) {
      setName('');
      setPurpose('');
      setSubmitted(false);
      setError(null);
    }
  }

  async function create() {
    setSubmitted(true);
    if (name.trim() === '' || !org) return;
    setBusy(true);
    setError(null);
    try {
      const base = await knowledgeApi.create({ organizationId: org, name, description: purpose });
      close(false);
      onCreated(base);
    } catch (caught) {
      setError(toApiRequestError(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={t('knowledge.create.title')}
      description={t('knowledge.create.description')}
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void create()}>
            {t('knowledge.create.submit')}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {organizations.length > 1 && (
          <Field label={t('knowledge.create.organization')}>
            {({ id, describedBy }) => (
              <Select
                id={id}
                aria-describedby={describedBy}
                value={org}
                onChange={(event) => setOrganizationId(event.target.value)}
              >
                {organizations.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label={t('knowledge.create.name')} error={nameError}>
          {({ id, describedBy, invalid }) => (
            <TextInput
              id={id}
              value={name}
              maxLength={KNOWLEDGE_LIMITS.nameMax}
              onChange={(event) => setName(event.target.value)}
              aria-describedby={describedBy}
              invalid={invalid}
            />
          )}
        </Field>
        <Field
          label={t('knowledge.create.purpose')}
          hint={t('knowledge.create.purposeHint')}
          optional
          aside={<CharacterCount value={purpose} max={KNOWLEDGE_LIMITS.descriptionMax} />}
        >
          {({ id, describedBy }) => (
            <TextArea
              id={id}
              value={purpose}
              rows={3}
              maxLength={KNOWLEDGE_LIMITS.descriptionMax}
              onChange={(event) => setPurpose(event.target.value)}
              aria-describedby={describedBy}
            />
          )}
        </Field>
        {error && <Notice tone="error">{t(`errors.${error.code}`)}</Notice>}
      </div>
    </Dialog>
  );
}

// ----------------------------------------------------------------------------------------
// Demo mode
// ----------------------------------------------------------------------------------------

const SAMPLE_TONE: Record<SampleKnowledgeBase['status'], Tone> = {
  ready: 'success',
  processing: 'info',
  pending: 'neutral',
  failed: 'danger',
};

function DemoKnowledgeBases() {
  const { t, locale } = useI18n();
  usePageTitle(t('knowledge.title'));
  return (
    <>
      <PageHeader
        title={t('knowledge.title')}
        description={t('knowledge.description')}
        meta={<SampleTag detail={t('knowledge.sampleNotice')} />}
      />
      <div className="space-y-6">
        <Sheet>
          <Table label={t('knowledge.register')}>
            <THead>
              <Th>{t('knowledge.columns.name')}</Th>
              <Th className="text-end">{t('knowledge.columns.documents')}</Th>
              <Th className="hidden text-end md:table-cell">{t('knowledge.columns.linked')}</Th>
              <Th className="hidden text-end lg:table-cell">{t('knowledge.columns.size')}</Th>
              <Th className="hidden md:table-cell">{t('knowledge.columns.updated')}</Th>
              <Th>{t('knowledge.columns.status')}</Th>
            </THead>
            <tbody>
              {SAMPLE_KNOWLEDGE_BASES.map((base) => (
                <Tr key={base.id}>
                  <Td className="min-w-40 sm:min-w-56">
                    <p className="font-medium">{base.name}</p>
                    <p className="text-meta text-ink-subtle">{base.clientName}</p>
                  </Td>
                  <Td className="text-end tabular-nums">{base.documents}</Td>
                  <Td className="hidden text-end tabular-nums md:table-cell">
                    {base.linkedSimulations}
                  </Td>
                  <Td className="hidden whitespace-nowrap text-end tabular-nums text-ink-muted lg:table-cell">
                    {formatBytes(base.sizeBytes, locale)}
                  </Td>
                  <Td className="hidden whitespace-nowrap tabular-nums text-ink-muted md:table-cell">
                    {formatDate(base.updatedAt, locale)}
                  </Td>
                  <Td>
                    <Badge tone={SAMPLE_TONE[base.status]}>
                      {t(`status.knowledge.${base.status}`)}
                    </Badge>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Sheet>
        <ExtractionPreview />
      </div>
    </>
  );
}
