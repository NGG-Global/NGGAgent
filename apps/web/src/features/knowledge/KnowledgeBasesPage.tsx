import { BookOpen, Plus } from 'lucide-react';
import { useState } from 'react';
import { Badge, SampleTag } from '../../components/ui/Badge';
import type { Tone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { CharacterCount, Field, TextArea, TextInput } from '../../components/ui/Field';
import { FileDropzone } from '../../components/ui/FileDropzone';
import type { SelectedFile } from '../../components/ui/FileDropzone';
import { PageHeader, Sheet } from '../../components/ui/Layout';
import { Dialog } from '../../components/ui/Overlay';
import { EmptyState } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr } from '../../components/ui/Table';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import { formatBytes, formatDate } from '../../lib/format';
import { usePageTitle } from '../../lib/use-page-title';
import { SAMPLE_KNOWLEDGE_BASES } from '../../sample-data';
import type { SampleKnowledgeBase } from '../../sample-data';

const STATUS_TONE: Record<SampleKnowledgeBase['status'], Tone> = {
  ready: 'success',
  processing: 'info',
  pending: 'neutral',
  failed: 'danger',
};

const FILE_RULE = {
  extensions: ['.pdf', '.docx', '.txt', '.md'],
  maxBytes: 10 * 1024 * 1024,
  maxFiles: 10,
} as const;

export function KnowledgeBasesPage() {
  const { t, locale } = useI18n();
  usePageTitle(t('knowledge.title'));
  const toast = useToast();
  const [bases, setBases] = useState<SampleKnowledgeBase[]>([...SAMPLE_KNOWLEDGE_BASES]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [submitted, setSubmitted] = useState(false);

  const nameError = submitted && name.trim() === '' ? t('editor.validation.required') : undefined;

  function reset() {
    setName('');
    setPurpose('');
    setFiles([]);
    setSubmitted(false);
  }

  function create() {
    setSubmitted(true);
    if (name.trim() === '') return;
    setBases((current) => [
      {
        id: `kb-local-${Date.now()}`,
        name: name.trim(),
        clientName: '—',
        documents: files.length,
        linkedSimulations: 0,
        sizeBytes: files.reduce((sum, file) => sum + file.size, 0),
        updatedAt: new Date().toISOString(),
        status: 'pending',
      },
      ...current,
    ]);
    setOpen(false);
    reset();
    toast({
      title: t('knowledge.create.created'),
      description: t('knowledge.create.createdDescription'),
      tone: 'info',
    });
  }

  return (
    <>
      <PageHeader
        title={t('knowledge.title')}
        description={t('knowledge.description')}
        meta={<SampleTag detail={t('knowledge.sampleNotice')} />}
        actions={
          <Button variant="primary" onClick={() => setOpen(true)}>
            <Plus aria-hidden="true" className="size-4" />
            {t('knowledge.new')}
          </Button>
        }
      />

      <Sheet>
        {bases.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title={t('knowledge.emptyTitle')}
            description={t('knowledge.emptyDescription')}
          />
        ) : (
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
              {bases.map((base) => (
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
                    <Badge tone={STATUS_TONE[base.status]}>
                      {t(`status.knowledge.${base.status}`)}
                    </Badge>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Sheet>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) reset();
        }}
        title={t('knowledge.create.title')}
        description={t('knowledge.create.description')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" onClick={create}>
              {t('knowledge.create.submit')}
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          <Field label={t('knowledge.create.name')} error={nameError}>
            {({ id, describedBy, invalid }) => (
              <TextInput
                id={id}
                value={name}
                maxLength={120}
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
            aside={<CharacterCount value={purpose} max={500} />}
          >
            {({ id, describedBy }) => (
              <TextArea
                id={id}
                value={purpose}
                rows={3}
                maxLength={500}
                onChange={(event) => setPurpose(event.target.value)}
                aria-describedby={describedBy}
              />
            )}
          </Field>
          <FileDropzone
            label={t('knowledge.create.files')}
            files={files}
            onChange={setFiles}
            rule={FILE_RULE}
          />
        </div>
      </Dialog>
    </>
  );
}
