import {
  Archive,
  ArchiveRestore,
  FilePlus2,
  Pencil,
  Search,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { KNOWLEDGE_FILE_TYPES, KNOWLEDGE_LIMITS } from '@ngg/shared';
import type {
  KnowledgeBaseDetail,
  KnowledgeDocumentSummary,
  KnowledgeSearchResponse,
} from '@ngg/shared';
import { Button } from '../../components/ui/Button';
import { Checkbox, Switch } from '../../components/ui/Choice';
import { CharacterCount, Field, TextArea, TextInput } from '../../components/ui/Field';
import { FileDropzone } from '../../components/ui/FileDropzone';
import type { SelectedFile } from '../../components/ui/FileDropzone';
import { BackLink, PageHeader, Sheet } from '../../components/ui/Layout';
import { ActionMenu } from '../../components/ui/Menu';
import { Notice } from '../../components/ui/Notice';
import { ConfirmDialog, Dialog } from '../../components/ui/Overlay';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr, rowLink } from '../../components/ui/Table';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import { knowledgeApi, toApiRequestError } from '../../lib/api';
import type { ApiRequestError } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { useApiQuery } from '../../lib/use-api-query';
import { usePageTitle } from '../../lib/use-page-title';
import { BaseStatusBadge } from './KnowledgeBasesPage';
import { versionType } from './labels';
import { DocumentStatusBadge } from './parts';
import { titleFromFileName, uploadKnowledgeFile } from './upload';
import type { UploadStep } from './upload';

const EXTENSIONS = Object.keys(KNOWLEDGE_FILE_TYPES);

export function KnowledgeBasePage() {
  const { knowledgeBaseId = '' } = useParams();
  const { t } = useI18n();
  const detail = useApiQuery(`knowledge-base:${knowledgeBaseId}`, (signal) =>
    knowledgeApi.detail(knowledgeBaseId, signal),
  );
  usePageTitle(detail.status === 'success' ? detail.data.knowledgeBase.name : t('knowledge.title'));

  return (
    <>
      <BackLink to="/knowledge" className="mb-2 -ms-2">
        {t('knowledge.detail.back')}
      </BackLink>
      {detail.status === 'loading' && <SkeletonRows rows={4} label={t('common.loading')} />}
      {detail.status === 'error' && <ErrorState error={detail.error} onRetry={detail.reload} />}
      {detail.status === 'success' && <KnowledgeBase detail={detail.data} reload={detail.reload} />}
    </>
  );
}

type DialogName = 'upload' | 'text' | 'rename' | 'archive' | 'delete' | null;

function KnowledgeBase({ detail, reload }: { detail: KnowledgeBaseDetail; reload: () => void }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const { knowledgeBase: base, limits } = detail;
  const archived = base.status === 'archived';
  const [dialog, setDialog] = useState<DialogName>(null);
  const [showRemoved, setShowRemoved] = useState(false);
  const [busy, setBusy] = useState(false);
  const removedCount = detail.documents.filter((doc) => doc.status === 'removed').length;
  const documents = detail.documents.filter((doc) => showRemoved || doc.status === 'active');

  async function act(work: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await work();
      toast({ title: done, tone: 'success' });
      reload();
    } catch (error) {
      toast({ title: t(`errors.${toApiRequestError(error).code}`), tone: 'error' });
    } finally {
      setBusy(false);
      setDialog(null);
    }
  }

  const menu = [
    {
      label: t('knowledge.rename.action'),
      icon: <Pencil className="size-4" />,
      onSelect: () => setDialog('rename'),
    },
    archived
      ? {
          label: t('knowledge.restore.action'),
          icon: <ArchiveRestore className="size-4" />,
          onSelect: () =>
            void act(() => knowledgeApi.setArchived(base.id, false), t('knowledge.restore.done')),
        }
      : {
          label: t('knowledge.archive.action'),
          icon: <Archive className="size-4" />,
          onSelect: () => setDialog('archive'),
        },
    ...(detail.canDeletePermanently && removedCount > 0
      ? [
          {
            label: t('knowledge.detail.purge'),
            icon: <Trash2 className="size-4" />,
            onSelect: () =>
              void (async () => {
                try {
                  const result = await knowledgeApi.purgeExpired(base.id);
                  toast({
                    title: t('knowledge.detail.purged', { count: result.deleted }),
                    tone: 'info',
                  });
                  reload();
                } catch (error) {
                  toast({ title: t(`errors.${toApiRequestError(error).code}`), tone: 'error' });
                }
              })(),
          },
        ]
      : []),
    ...(detail.canDeletePermanently && archived
      ? [
          {
            label: t('knowledge.deleteBase.action'),
            icon: <Trash2 className="size-4" />,
            onSelect: () => setDialog('delete'),
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={base.name}
        {...(base.description ? { description: base.description } : {})}
        meta={<BaseStatusBadge status={base.status} />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {!archived && (
              <>
                <Button variant="primary" onClick={() => setDialog('upload')}>
                  <Upload aria-hidden="true" className="size-4" />
                  {t('knowledge.detail.upload')}
                </Button>
                <Button variant="secondary" onClick={() => setDialog('text')}>
                  <Type aria-hidden="true" className="size-4" />
                  {t('knowledge.detail.addText')}
                </Button>
              </>
            )}
            <ActionMenu label={t('knowledge.detail.actions')} actions={menu} />
          </div>
        }
      />
      <div className="space-y-6">
        {archived && <Notice tone="info">{t('knowledge.detail.archivedNotice')}</Notice>}
        <Sheet
          title={t('knowledge.detail.documents')}
          actions={
            removedCount > 0 ? (
              <Switch
                label={t('knowledge.detail.showRemoved')}
                checked={showRemoved}
                onCheckedChange={setShowRemoved}
              />
            ) : undefined
          }
        >
          {documents.length === 0 ? (
            <EmptyState
              icon={FilePlus2}
              title={t('knowledge.detail.emptyTitle')}
              description={t('knowledge.detail.emptyDescription')}
            />
          ) : (
            <DocumentTable baseId={base.id} documents={documents} />
          )}
          <p className="border-t border-rule px-4 py-3 text-meta text-ink-muted tabular-nums sm:px-5">
            {t('knowledge.detail.usage', {
              used: limits.usedChars.toLocaleString(locale),
              max: limits.maxCharsPerOrganization.toLocaleString(locale),
              days: limits.retentionDays,
            })}
          </p>
        </Sheet>
        <SearchSheet baseId={base.id} />
      </div>

      <UploadDialog
        open={dialog === 'upload'}
        onOpenChange={(open) => setDialog(open ? 'upload' : null)}
        baseId={base.id}
        maxFileBytes={limits.maxFileBytes}
        maxTextChars={limits.maxTextChars}
        onFinished={reload}
      />
      <TextDialog
        open={dialog === 'text'}
        onOpenChange={(open) => setDialog(open ? 'text' : null)}
        baseId={base.id}
        maxTextChars={limits.maxTextChars}
        onCreated={(doc) => {
          toast({ title: t('knowledge.text.created'), tone: 'success' });
          navigate(`/knowledge/${base.id}/documents/${doc.id}`);
        }}
      />
      <RenameDialog
        open={dialog === 'rename'}
        onOpenChange={(open) => setDialog(open ? 'rename' : null)}
        detail={detail}
        onSaved={() => {
          toast({ title: t('knowledge.rename.done'), tone: 'success' });
          reload();
        }}
      />
      <ConfirmDialog
        open={dialog === 'archive'}
        onOpenChange={(open) => setDialog(open ? 'archive' : null)}
        title={t('knowledge.archive.confirmTitle')}
        description={t('knowledge.archive.confirmBody')}
        confirmLabel={t('knowledge.archive.action')}
        loading={busy}
        onConfirm={() =>
          void act(() => knowledgeApi.setArchived(base.id, true), t('knowledge.archive.done'))
        }
      />
      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={(open) => setDialog(open ? 'delete' : null)}
        title={t('knowledge.deleteBase.confirmTitle')}
        description={t('knowledge.deleteBase.confirmBody')}
        confirmLabel={t('knowledge.deleteBase.action')}
        tone="danger"
        loading={busy}
        onConfirm={() =>
          void (async () => {
            setBusy(true);
            try {
              await knowledgeApi.deleteBase(base.id);
              toast({ title: t('knowledge.deleteBase.done'), tone: 'success' });
              navigate('/knowledge');
            } catch (error) {
              toast({ title: t(`errors.${toApiRequestError(error).code}`), tone: 'error' });
              setBusy(false);
              setDialog(null);
            }
          })()
        }
      />
    </>
  );
}

function DocumentTable({
  baseId,
  documents,
}: {
  baseId: string;
  documents: readonly KnowledgeDocumentSummary[];
}) {
  const { t, locale } = useI18n();
  return (
    <Table label={t('knowledge.detail.documents')}>
      <THead>
        <Th>{t('knowledge.docColumns.title')}</Th>
        <Th className="hidden sm:table-cell">{t('knowledge.docColumns.type')}</Th>
        <Th className="hidden md:table-cell">{t('knowledge.docColumns.version')}</Th>
        <Th>{t('knowledge.docColumns.status')}</Th>
        <Th className="hidden text-end lg:table-cell">{t('knowledge.docColumns.size')}</Th>
        <Th className="hidden md:table-cell">{t('knowledge.docColumns.updated')}</Th>
      </THead>
      <tbody>
        {documents.map((doc) => {
          const shown = doc.current ?? doc.latest;
          return (
            <Tr key={doc.id} className="relative">
              <Td className="min-w-40 sm:min-w-56">
                <Link to={`/knowledge/${baseId}/documents/${doc.id}`} className={rowLink}>
                  {doc.title}
                </Link>
              </Td>
              <Td className="hidden whitespace-nowrap text-ink-muted sm:table-cell">
                {t(`knowledge.types.${versionType(shown)}`)}
              </Td>
              <Td className="hidden whitespace-nowrap tabular-nums text-ink-muted md:table-cell">
                {t('knowledge.versionLabel', { n: shown.versionNo })}
              </Td>
              <Td>
                <DocumentStatusBadge document={doc} />
              </Td>
              <Td className="hidden whitespace-nowrap text-end tabular-nums text-ink-muted lg:table-cell">
                {doc.current
                  ? t('knowledge.chars', { count: doc.current.charCount.toLocaleString(locale) })
                  : '—'}
              </Td>
              <Td className="hidden whitespace-nowrap tabular-nums text-ink-muted md:table-cell">
                {formatDate(doc.updatedAt, locale)}
              </Td>
            </Tr>
          );
        })}
      </tbody>
    </Table>
  );
}

function SearchSheet({ baseId }: { baseId: string }) {
  const { t } = useI18n();
  const inputId = useId();
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<KnowledgeSearchResponse | null>(null);
  const [error, setError] = useState<ApiRequestError | null>(null);

  async function search(event: FormEvent) {
    event.preventDefault();
    if (query.trim() === '') return;
    setBusy(true);
    setError(null);
    try {
      setResult(await knowledgeApi.search(baseId, query.trim()));
    } catch (caught) {
      setError(toApiRequestError(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title={t('knowledge.search.title')} bodyClassName="space-y-4 p-4 sm:p-5">
      <p className="text-sm text-ink-muted">
        {t('knowledge.search.description', { chars: result?.budgetChars ?? 1800 })}
      </p>
      <form
        onSubmit={(event) => void search(event)}
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
      >
        <div className="min-w-0 flex-1">
          <label htmlFor={inputId} className="mb-1 block text-sm font-medium text-ink">
            {t('knowledge.search.query')}
          </label>
          <TextInput
            id={inputId}
            dir="auto"
            value={query}
            maxLength={KNOWLEDGE_LIMITS.searchQueryMax}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <Button type="submit" variant="secondary" loading={busy}>
          <Search aria-hidden="true" className="size-4" />
          {t('knowledge.search.submit')}
        </Button>
      </form>
      <div aria-live="polite">
        {error && <Notice tone="error">{t(`errors.${error.code}`)}</Notice>}
        {result && result.excerpts.length === 0 && (
          <p className="text-sm text-ink-muted">{t('knowledge.search.none')}</p>
        )}
        {result && result.excerpts.length > 0 && (
          <ol className="divide-y divide-rule rounded-control border border-rule">
            {result.excerpts.map((excerpt, index) => (
              <li key={`${excerpt.documentTitle}-${index}`} className="space-y-1 p-3">
                <p className="text-meta font-medium text-ink-muted">
                  {t('knowledge.search.source', {
                    title: excerpt.documentTitle,
                    n: excerpt.versionNo,
                  })}
                  {excerpt.heading ? ` · ${excerpt.heading}` : ''}
                </p>
                <p dir="auto" className="whitespace-pre-wrap text-sm leading-6 text-ink">
                  {excerpt.text}
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Sheet>
  );
}

interface UploadRow {
  file: SelectedFile;
  step: UploadStep | 'needs_ocr';
  message?: string;
}

/** Upload one or more files; each is read in the browser first (see upload.ts). */
export function UploadDialog({
  open,
  onOpenChange,
  baseId,
  documentId,
  maxFileBytes,
  maxTextChars,
  onFinished,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  baseId: string;
  /** Upload a new version of this document instead of new documents. */
  documentId?: string;
  maxFileBytes: number;
  maxTextChars: number;
  onFinished: () => void;
}) {
  const { t } = useI18n();
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [fictional, setFictional] = useState(false);
  const [rows, setRows] = useState<UploadRow[] | null>(null);
  const [running, setRunning] = useState(false);
  const finished = rows !== null && !running;

  function close(next: boolean) {
    if (running) return;
    onOpenChange(next);
    if (!next) {
      if (rows) onFinished();
      setFiles([]);
      setFictional(false);
      setRows(null);
    }
  }

  async function start() {
    const queue = files.filter((item) => item.file);
    let progress: UploadRow[] = queue.map((file) => ({ file, step: 'queued' }));
    setRows(progress);
    setRunning(true);
    const set = (index: number, row: Partial<UploadRow>) => {
      progress = progress.map((item, i) => (i === index ? { ...item, ...row } : item));
      setRows(progress);
    };
    for (const [index, item] of queue.entries()) {
      if (!item.file) continue;
      const result = await uploadKnowledgeFile(
        item.file,
        documentId
          ? { kind: 'version', documentId }
          : { kind: 'document', knowledgeBaseId: baseId, title: titleFromFileName(item.name) },
        { maxTextChars, onStep: (step) => set(index, { step }) },
      );
      if (result.status === 'done') {
        set(index, { step: result.document.latest.status === 'needs_ocr' ? 'needs_ocr' : 'done' });
      } else if (result.status === 'failed') {
        set(index, { step: 'failed', message: t(`knowledge.failures.${result.failure}`) });
      } else {
        set(index, { step: 'failed', message: t(`errors.${result.code}`) });
      }
    }
    setRunning(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={documentId ? t('knowledge.document.newVersion') : t('knowledge.upload.title')}
      description={t('knowledge.upload.description')}
      footer={
        finished ? (
          <Button variant="primary" onClick={() => close(false)}>
            {t('knowledge.upload.close')}
          </Button>
        ) : (
          <>
            <Button variant="ghost" disabled={running} onClick={() => close(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={running}
              disabled={files.length === 0 || !fictional}
              onClick={() => void start()}
            >
              {t('knowledge.upload.submit')}
            </Button>
          </>
        )
      }
    >
      {rows === null ? (
        <div className="space-y-5">
          <FileDropzone
            label={t('knowledge.upload.files')}
            files={files}
            onChange={setFiles}
            rule={{ extensions: EXTENSIONS, maxBytes: maxFileBytes, maxFiles: documentId ? 1 : 10 }}
          />
          <Checkbox
            label={t('knowledge.upload.fictional')}
            description={t('knowledge.upload.fictionalHint')}
            checked={fictional}
            onCheckedChange={setFictional}
          />
        </div>
      ) : (
        <ul
          aria-label={t('knowledge.upload.progress')}
          aria-live="polite"
          className="divide-y divide-rule"
        >
          {rows.map((row) => (
            <li
              key={row.file.id}
              className="flex flex-wrap items-baseline justify-between gap-2 py-2.5"
            >
              <span dir="auto" className="min-w-0 break-words text-sm font-medium text-ink">
                {row.file.name}
              </span>
              <span
                className={
                  row.step === 'failed'
                    ? 'text-meta text-danger'
                    : row.step === 'needs_ocr'
                      ? 'text-meta text-warning'
                      : 'text-meta text-ink-muted'
                }
              >
                {row.step === 'needs_ocr'
                  ? t('knowledge.upload.needsOcr')
                  : t(`knowledge.upload.steps.${row.step}`)}
                {row.message ? ` · ${row.message}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

function TextDialog({
  open,
  onOpenChange,
  baseId,
  maxTextChars,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  baseId: string;
  maxTextChars: number;
  onCreated: (doc: KnowledgeDocumentSummary) => void;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [fictional, setFictional] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<ApiRequestError | null>(null);

  function close(next: boolean) {
    onOpenChange(next);
    if (!next) {
      setTitle('');
      setText('');
      setFictional(false);
      setSubmitted(false);
      setError(null);
    }
  }

  async function save() {
    setSubmitted(true);
    if (title.trim() === '' || text.trim() === '' || !fictional) return;
    setBusy(true);
    setError(null);
    try {
      const doc = await knowledgeApi.addText(baseId, { title, text });
      close(false);
      onCreated(doc);
    } catch (caught) {
      setError(toApiRequestError(caught));
    } finally {
      setBusy(false);
    }
  }

  const required = (value: string) =>
    submitted && value.trim() === '' ? t('editor.validation.required') : undefined;
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={t('knowledge.text.title')}
      description={t('knowledge.text.description')}
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!fictional}
            onClick={() => void save()}
          >
            {t('knowledge.text.submit')}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label={t('knowledge.text.titleField')} error={required(title)}>
          {({ id, describedBy, invalid }) => (
            <TextInput
              id={id}
              dir="auto"
              value={title}
              maxLength={KNOWLEDGE_LIMITS.titleMax}
              onChange={(event) => setTitle(event.target.value)}
              aria-describedby={describedBy}
              invalid={invalid}
            />
          )}
        </Field>
        <Field
          label={t('knowledge.text.body')}
          error={required(text)}
          aside={<CharacterCount value={text} max={maxTextChars} />}
        >
          {({ id, describedBy, invalid }) => (
            <TextArea
              id={id}
              dir="auto"
              rows={10}
              value={text}
              maxLength={maxTextChars}
              onChange={(event) => setText(event.target.value)}
              aria-describedby={describedBy}
              invalid={invalid}
            />
          )}
        </Field>
        <Checkbox
          label={t('knowledge.upload.fictional')}
          description={t('knowledge.upload.fictionalHint')}
          checked={fictional}
          onCheckedChange={setFictional}
        />
        {error && <Notice tone="error">{t(`errors.${error.code}`)}</Notice>}
      </div>
    </Dialog>
  );
}

function RenameDialog({
  open,
  onOpenChange,
  detail,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: KnowledgeBaseDetail;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(detail.knowledgeBase.name);
  const [description, setDescription] = useState(detail.knowledgeBase.description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiRequestError | null>(null);

  async function save() {
    if (name.trim() === '') return;
    setBusy(true);
    setError(null);
    try {
      await knowledgeApi.update(detail.knowledgeBase.id, { name, description });
      onOpenChange(false);
      onSaved();
    } catch (caught) {
      setError(toApiRequestError(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('knowledge.rename.title')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>
            {t('knowledge.rename.submit')}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label={t('knowledge.create.name')}>
          {({ id, describedBy }) => (
            <TextInput
              id={id}
              value={name}
              maxLength={KNOWLEDGE_LIMITS.nameMax}
              onChange={(event) => setName(event.target.value)}
              aria-describedby={describedBy}
            />
          )}
        </Field>
        <Field
          label={t('knowledge.create.purpose')}
          optional
          aside={<CharacterCount value={description} max={KNOWLEDGE_LIMITS.descriptionMax} />}
        >
          {({ id, describedBy }) => (
            <TextArea
              id={id}
              rows={3}
              value={description}
              maxLength={KNOWLEDGE_LIMITS.descriptionMax}
              onChange={(event) => setDescription(event.target.value)}
              aria-describedby={describedBy}
            />
          )}
        </Field>
        {error && <Notice tone="error">{t(`errors.${error.code}`)}</Notice>}
      </div>
    </Dialog>
  );
}
