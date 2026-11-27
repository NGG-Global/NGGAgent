import { FileUp } from 'lucide-react';
import { useId, useState } from 'react';
import type { CreateSimulationSource, SimulationDefinition, TemplateId } from '@ngg/shared';
import { Button } from '../../components/ui/Button';
import { Field, Select } from '../../components/ui/Field';
import { Dialog } from '../../components/ui/Overlay';
import { ErrorState, SkeletonRows } from '../../components/ui/States';
import { useI18n } from '../../i18n/context';
import { toApiRequestError } from '../../lib/api';
import type { ApiRequestError } from '../../lib/api';
import { cn } from '../../lib/cn';
import { useApiQuery } from '../../lib/use-api-query';
import { readImportFile } from '../studio/files';
import type { StudioStore } from '../studio/store';
import { useEditableOrganizations } from '../studio/use-studio-store';

type Choice = 'blank' | `template:${TemplateId}` | 'import';

/** Start a simulation from a blank page, a template or an exported file. */
export function CreateSimulationDialog({
  open,
  onOpenChange,
  store,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  store: StudioStore;
  onCreated: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  const name = useId();
  const templates = useApiQuery(`templates:${store.kind}`, (signal) => store.templates(signal));
  const organizations = useEditableOrganizations();
  const [choice, setChoice] = useState<Choice>('template:defensive-employee-feedback');
  const [organizationId, setOrganizationId] = useState(organizations[0]?.id ?? '');
  const [imported, setImported] = useState<{
    name: string;
    definition: SimulationDefinition;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [error, setError] = useState<ApiRequestError | null>(null);
  const [creating, setCreating] = useState(false);

  async function onFile(file: File | undefined) {
    setImported(null);
    setImportError(null);
    if (!file) return;
    const result = await readImportFile(file);
    if (result.ok) {
      setImported({ name: file.name, definition: result.definition });
      setChoice('import');
    } else {
      setImportError(
        t(`simulations.create.importErrors.${result.reason}`, {
          count: result.issues.length,
          path: result.issues[0]?.path ?? '',
        }),
      );
    }
  }

  async function create() {
    let source: CreateSimulationSource;
    if (choice === 'blank') source = { kind: 'blank', locale };
    else if (choice === 'import') {
      if (!imported) return;
      source = { kind: 'import', definition: imported.definition };
    } else
      source = { kind: 'template', templateId: choice.slice('template:'.length) as TemplateId };
    setCreating(true);
    setError(null);
    try {
      const created = await store.create(source, organizationId || undefined);
      onCreated(created.simulation.id);
    } catch (caught) {
      setError(toApiRequestError(caught));
    } finally {
      setCreating(false);
    }
  }

  const option = (value: Choice, title: string, description: string, disabled = false) => (
    <label
      key={value}
      className={cn(
        'flex cursor-pointer gap-3 rounded-control border p-3 transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus',
        choice === value ? 'border-plum-900 bg-plum-50' : 'border-rule hover:border-plum-300',
        disabled && 'cursor-not-allowed opacity-60',
      )}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={choice === value}
        disabled={disabled}
        onChange={() => setChoice(value)}
        className="mt-1 size-4 shrink-0 accent-plum-900"
      />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-ink">{title}</span>
        <span className="mt-0.5 block text-meta leading-5 text-ink-muted">{description}</span>
      </span>
    </label>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('simulations.create.title')}
      description={t('simulations.create.description')}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button
            variant="primary"
            loading={creating}
            disabled={choice === 'import' && !imported}
            onClick={() => void create()}
          >
            {t('simulations.create.submit')}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {organizations.length > 1 && (
          <Field
            label={t('simulations.create.organization')}
            hint={t('simulations.create.organizationHint')}
          >
            {({ id, describedBy }) => (
              <Select
                id={id}
                aria-describedby={describedBy}
                value={organizationId}
                onChange={(event) => setOrganizationId(event.target.value)}
              >
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium text-ink">
            {t('simulations.create.startLabel')}
          </legend>
          <p className="text-meta font-medium text-ink-muted">
            {t('simulations.create.templates')}
          </p>
          {templates.status === 'loading' && <SkeletonRows rows={3} label={t('common.loading')} />}
          {templates.status === 'error' && (
            <ErrorState error={templates.error} onRetry={templates.reload} />
          )}
          {templates.status === 'success' &&
            templates.data.map((template) =>
              option(
                `template:${template.id}`,
                template.definition.general.name,
                template.definition.general.description,
              ),
            )}
          <div aria-hidden="true" className="border-t border-rule pt-1" />
          {option('blank', t('simulations.create.blank'), t('simulations.create.blankHint'))}
          {option(
            'import',
            imported
              ? t('simulations.create.fileReady', { name: imported.name })
              : t('simulations.create.import'),
            t('simulations.create.importHint'),
            !imported,
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm">
              <label className="cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus">
                <input
                  type="file"
                  accept="application/json,.json"
                  className="sr-only"
                  onChange={(event) => void onFile(event.target.files?.[0])}
                />
                <FileUp aria-hidden="true" className="size-4" />
                {t('simulations.create.chooseFile')}
              </label>
            </Button>
            {importError && (
              <p role="alert" className="text-meta font-medium text-danger">
                {importError}
              </p>
            )}
          </div>
        </fieldset>
        {error && <ErrorState error={error} className="py-2" />}
      </div>
    </Dialog>
  );
}
