import { Download, Pencil, RotateCcw, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';
import { KNOWLEDGE_LIMITS } from '@ngg/shared';
import type {
  KnowledgeBaseDetail,
  KnowledgeDocumentDetail,
  KnowledgeVersionSummary,
} from '@ngg/shared';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { CharacterCount, Field, TextArea, TextInput } from '../../components/ui/Field';
import { BackLink, FactList, PageHeader, Sheet } from '../../components/ui/Layout';
import { ActionMenu } from '../../components/ui/Menu';
import { Notice } from '../../components/ui/Notice';
import { ConfirmDialog, Dialog } from '../../components/ui/Overlay';
import { ErrorState, SkeletonRows } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr } from '../../components/ui/Table';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import { knowledgeApi, toApiRequestError } from '../../lib/api';
import type { ApiRequestError } from '../../lib/api';
import { formatBytes, formatDate, formatDateTime, isolateLtr } from '../../lib/format';
import { useApiQuery } from '../../lib/use-api-query';
import { usePageTitle } from '../../lib/use-page-title';
import { UploadDialog } from './KnowledgeBasePage';
import { versionType } from './labels';
import { DocumentStatusBadge, VersionStatusBadge, WarningList } from './parts';

export function KnowledgeDocumentPage() {
  const { knowledgeBaseId = '', documentId = '' } = useParams();
  const { t } = useI18n();
  const base = useApiQuery(`knowledge-base:${knowledgeBaseId}`, (signal) =>
    knowledgeApi.detail(knowledgeBaseId, signal),
  );
  const doc = useApiQuery(`knowledge-document:${documentId}`, (signal) =>
    knowledgeApi.document(documentId, signal),
  );
  usePageTitle(doc.status === 'success' ? doc.data.document.title : t('knowledge.title'));

  const reload = () => {
    doc.reload();
    base.reload();
  };
  return (
    <>
      <BackLink to={`/knowledge/${knowledgeBaseId}`} className="mb-2 -ms-2">
        {base.status === 'success' ? base.data.knowledgeBase.name : t('knowledge.document.back')}
      </BackLink>
      {(doc.status === 'loading' || base.status === 'loading') && (
        <SkeletonRows rows={4} label={t('common.loading')} />
      )}
      {doc.status === 'error' && <ErrorState error={doc.error} onRetry={doc.reload} />}
      {doc.status !== 'error' && base.status === 'error' && (
        <ErrorState error={base.error} onRetry={base.reload} />
      )}
      {doc.status === 'success' && base.status === 'success' && (
        <DocumentView detail={doc.data} base={base.data} reload={reload} />
      )}
    </>
  );
}

type DialogName = 'version' | 'rename' | 'remove' | 'delete' | null;

function DocumentView({
  detail,
  base,
  reload,
}: {
  detail: KnowledgeDocumentDetail;
  base: KnowledgeBaseDetail;
  reload: () => void;
}) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const { document: doc, versions } = detail;
  const removed = doc.status === 'removed';
  const archived = base.knowledgeBase.status === 'archived';
  const editable = !removed && !archived;
  const [selectedId, setSelectedId] = useState(doc.current?.id ?? doc.latest.id);
  const selected = versions.find((version) => version.id === selectedId) ?? doc.latest;
  const [editing, setEditing] = useState(false);
  const [dialog, setDialog] = useState<DialogName>(null);
  const [busy, setBusy] = useState(false);

  async function act(work: () => Promise<unknown>, done: string, after?: () => void) {
    setBusy(true);
    try {
      await work();
      toast({ title: done, tone: 'success' });
      if (after) after();
      else reload();
    } catch (error) {
      toast({ title: t(`errors.${toApiRequestError(error).code}`), tone: 'error' });
    } finally {
      setBusy(false);
      setDialog(null);
    }
  }

  const fileVersion = versions.find((version) => version.file);
  const menu = [
    ...(editable
      ? [
          {
            label: t('knowledge.document.rename'),
            icon: <Pencil className="size-4" />,
            onSelect: () => setDialog('rename'),
          },
        ]
      : []),
    ...(fileVersion?.file
      ? [
          {
            label: t('knowledge.document.download'),
            icon: <Download className="size-4" />,
            onSelect: () =>
              window.location.assign(
                knowledgeApi.fileUrl(selected.file ? selected.id : fileVersion.id),
              ),
          },
        ]
      : []),
    removed
      ? {
          label: t('knowledge.document.restore'),
          icon: <RotateCcw className="size-4" />,
          onSelect: () =>
            void act(() => knowledgeApi.setRemoved(doc.id, false), t('knowledge.document.restore')),
        }
      : {
          label: t('knowledge.document.remove'),
          icon: <Trash2 className="size-4" />,
          onSelect: () => setDialog('remove'),
        },
    ...(removed && base.canDeletePermanently
      ? [
          {
            label: t('knowledge.document.delete'),
            icon: <Trash2 className="size-4" />,
            onSelect: () => setDialog('delete'),
          },
        ]
      : []),
  ];

  const facts = factsFor(selected, t, locale);
  return (
    <>
      <PageHeader
        title={doc.title}
        meta={<DocumentStatusBadge document={doc} />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {editable && doc.kind === 'file' && (
              <Button variant="secondary" onClick={() => setDialog('version')}>
                <Upload aria-hidden="true" className="size-4" />
                {t('knowledge.document.newVersion')}
              </Button>
            )}
            <ActionMenu label={t('knowledge.document.actions')} actions={menu} />
          </div>
        }
      />
      <div className="space-y-4">
        {removed && doc.purgeAfter && (
          <Notice tone="warning">
            {t('knowledge.document.removedNotice', { date: formatDate(doc.purgeAfter, locale) })}
          </Notice>
        )}
        {doc.latest.status === 'needs_ocr' && (
          <Notice
            tone="warning"
            title={t('knowledge.ocr.title')}
            action={
              editable ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setSelectedId(doc.latest.id);
                    setEditing(true);
                  }}
                >
                  {t('knowledge.ocr.action')}
                </Button>
              ) : undefined
            }
          >
            {t('knowledge.ocr.body')}
          </Notice>
        )}
        {doc.current && doc.latest.id !== doc.current.id && doc.latest.status !== 'needs_ocr' && (
          <Notice tone="info">
            {doc.latest.status === 'awaiting_file' || doc.latest.status === 'awaiting_text'
              ? t('knowledge.document.inProgress')
              : t('knowledge.document.notCurrent', { n: doc.current.versionNo })}
          </Notice>
        )}
        {doc.latest.failure && (
          <Notice tone="error">{t(`knowledge.failures.${doc.latest.failure}`)}</Notice>
        )}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          <TextSheet
            key={selected.id}
            documentId={doc.id}
            version={selected}
            editable={editable}
            editing={editing}
            onEditingChange={setEditing}
            maxTextChars={base.limits.maxTextChars}
            onSaved={(versionNo) => {
              toast({ title: t('knowledge.document.saved', { n: versionNo }), tone: 'success' });
              setEditing(false);
              reload();
            }}
          />
        </div>
        <div className="min-w-0 space-y-6">
          <Sheet title={t('knowledge.document.details')} bodyClassName="space-y-3 p-4">
            <FactList items={facts} />
            <WarningList warnings={selected.warnings} />
          </Sheet>
          <Sheet title={t('knowledge.document.versions')}>
            <Table label={t('knowledge.document.versions')}>
              <THead>
                <Th>{t('knowledge.docColumns.version')}</Th>
                <Th>{t('knowledge.docColumns.status')}</Th>
                <Th className="text-end">
                  <span className="sr-only">{t('knowledge.document.view')}</span>
                </Th>
              </THead>
              <tbody>
                {versions.map((version) => (
                  <Tr
                    key={version.id}
                    aria-current={version.id === selected.id ? 'true' : undefined}
                  >
                    <Td className="whitespace-nowrap">
                      <span className="font-medium tabular-nums">
                        {t('knowledge.versionLabel', { n: version.versionNo })}
                      </span>
                      <span className="block text-meta text-ink-muted">
                        {t(`knowledge.document.origins.${version.origin}`)}
                      </span>
                      {version.isCurrent && (
                        <Badge tone="accent" className="mt-1">
                          {t('knowledge.document.current')}
                        </Badge>
                      )}
                    </Td>
                    <Td>
                      <VersionStatusBadge status={version.status} />
                    </Td>
                    <Td className="text-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={version.id === selected.id}
                        onClick={() => {
                          setSelectedId(version.id);
                          setEditing(false);
                        }}
                      >
                        {t('knowledge.document.view')}
                      </Button>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </Sheet>
        </div>
      </div>

      <UploadDialog
        open={dialog === 'version'}
        onOpenChange={(open) => setDialog(open ? 'version' : null)}
        baseId={base.knowledgeBase.id}
        documentId={doc.id}
        maxFileBytes={base.limits.maxFileBytes}
        maxTextChars={base.limits.maxTextChars}
        onFinished={reload}
      />
      <RenameDocumentDialog
        open={dialog === 'rename'}
        onOpenChange={(open) => setDialog(open ? 'rename' : null)}
        title={doc.title}
        busy={busy}
        onSave={(title) =>
          void act(() => knowledgeApi.rename(doc.id, title), t('knowledge.rename.done'))
        }
      />
      <ConfirmDialog
        open={dialog === 'remove'}
        onOpenChange={(open) => setDialog(open ? 'remove' : null)}
        title={t('knowledge.document.removeTitle')}
        description={t('knowledge.document.removeBody')}
        confirmLabel={t('knowledge.document.remove')}
        loading={busy}
        onConfirm={() =>
          void act(() => knowledgeApi.setRemoved(doc.id, true), t('knowledge.document.remove'))
        }
      />
      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={(open) => setDialog(open ? 'delete' : null)}
        title={t('knowledge.document.deleteTitle')}
        description={t('knowledge.document.deleteBody')}
        confirmLabel={t('knowledge.document.delete')}
        tone="danger"
        loading={busy}
        onConfirm={() =>
          void act(
            () => knowledgeApi.deleteDocument(doc.id),
            t('knowledge.document.deleted'),
            () => navigate(`/knowledge/${base.knowledgeBase.id}`),
          )
        }
      />
    </>
  );
}

function factsFor(
  version: KnowledgeVersionSummary,
  t: ReturnType<typeof useI18n>['t'],
  locale: ReturnType<typeof useI18n>['locale'],
) {
  const facts: { label: string; value: ReactNode }[] = [
    {
      label: t('knowledge.document.facts.type'),
      value: t(`knowledge.types.${versionType(version)}`),
    },
    {
      label: t('knowledge.document.facts.origin'),
      value: t(`knowledge.document.origins.${version.origin}`),
    },
  ];
  if (version.file) {
    facts.push(
      // File names mix scripts and may start with digits or Latin: isolate their direction.
      { label: t('knowledge.document.facts.file'), value: <bdi>{version.file.name}</bdi> },
      {
        label: t('knowledge.document.facts.size'),
        value: isolateLtr(formatBytes(version.file.sizeBytes, locale)),
      },
    );
  }
  if (version.pageCount !== null) {
    facts.push({ label: t('knowledge.document.facts.pages'), value: String(version.pageCount) });
  }
  if (version.pagesWithText !== null) {
    facts.push({
      label: t('knowledge.document.facts.pagesWithText'),
      value: String(version.pagesWithText),
    });
  }
  if (version.language) {
    facts.push({
      label: t('knowledge.document.facts.language'),
      value: t(`knowledge.document.languages.${version.language}`),
    });
  }
  facts.push(
    { label: t('knowledge.document.facts.chars'), value: version.charCount.toLocaleString(locale) },
    { label: t('knowledge.document.facts.passages'), value: String(version.chunkCount) },
    {
      label: t('knowledge.document.facts.created'),
      value: formatDateTime(version.createdAt, locale),
    },
  );
  if (version.createdBy)
    facts.push({ label: t('knowledge.document.facts.by'), value: version.createdBy });
  return facts;
}

function TextSheet({
  documentId,
  version,
  editable,
  editing,
  onEditingChange,
  maxTextChars,
  onSaved,
}: {
  documentId: string;
  version: KnowledgeVersionSummary;
  editable: boolean;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  maxTextChars: number;
  onSaved: (versionNo: number) => void;
}) {
  const { t } = useI18n();
  const text = useApiQuery(`knowledge-text:${version.id}`, (signal) =>
    knowledgeApi.versionText(version.id, signal),
  );
  const loaded = text.status === 'success' ? text.data.text : '';
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiRequestError | null>(null);
  const value = draft ?? loaded;
  const correctable = ['ready', 'needs_ocr', 'empty'].includes(version.status);

  async function save() {
    if (value.trim() === '') return;
    setBusy(true);
    setError(null);
    try {
      const doc = await knowledgeApi.correct(documentId, version.id, value);
      setDraft(null);
      onSaved(doc.current?.versionNo ?? doc.latest.versionNo);
    } catch (caught) {
      setError(toApiRequestError(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      title={`${t('knowledge.document.text')} · ${t('knowledge.versionLabel', { n: version.versionNo })}`}
      actions={
        editable && correctable && !editing ? (
          <Button variant="secondary" size="sm" onClick={() => onEditingChange(true)}>
            <Pencil aria-hidden="true" className="size-4" />
            {t('knowledge.document.correct')}
          </Button>
        ) : undefined
      }
      bodyClassName="space-y-3 p-4 sm:p-5"
    >
      {text.status === 'loading' && <SkeletonRows rows={5} label={t('common.loading')} />}
      {text.status === 'error' && <ErrorState error={text.error} onRetry={text.reload} />}
      {text.status === 'success' &&
        !editing &&
        (loaded === '' ? (
          <p className="text-sm text-ink-muted">{t('knowledge.document.noText')}</p>
        ) : (
          <pre
            dir="auto"
            className="max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-control border border-rule bg-canvas p-3 font-sans text-sm leading-6 text-ink"
          >
            {loaded}
          </pre>
        ))}
      {text.status === 'success' && editing && (
        <>
          <Field
            label={t('knowledge.document.correct')}
            hint={t('knowledge.document.correctHint')}
            aside={<CharacterCount value={value} max={maxTextChars} />}
          >
            {({ id, describedBy }) => (
              <TextArea
                id={id}
                dir="auto"
                rows={16}
                value={value}
                maxLength={maxTextChars}
                onChange={(event) => setDraft(event.target.value)}
                aria-describedby={describedBy}
              />
            )}
          </Field>
          {error && <Notice tone="error">{t(`errors.${error.code}`)}</Notice>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                setDraft(null);
                onEditingChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={value.trim() === '' || value === loaded}
              onClick={() => void save()}
            >
              {t('knowledge.document.saveCorrection')}
            </Button>
          </div>
        </>
      )}
    </Sheet>
  );
}

function RenameDocumentDialog({
  open,
  onOpenChange,
  title,
  busy,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  busy: boolean;
  onSave: (title: string) => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState(title);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('knowledge.document.renameTitle')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={value.trim() === ''}
            onClick={() => onSave(value.trim())}
          >
            {t('knowledge.rename.submit')}
          </Button>
        </>
      }
    >
      <Field label={t('knowledge.text.titleField')}>
        {({ id, describedBy }) => (
          <TextInput
            id={id}
            dir="auto"
            value={value}
            maxLength={KNOWLEDGE_LIMITS.titleMax}
            onChange={(event) => setValue(event.target.value)}
            aria-describedby={describedBy}
          />
        )}
      </Field>
    </Dialog>
  );
}
