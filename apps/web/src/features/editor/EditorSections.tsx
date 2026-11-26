import { Plus, Trash2 } from 'lucide-react';
import { DataClassificationSchema, SimulationCategorySchema, SUPPORTED_LOCALES } from '@ngg/shared';
import type { DataClassification, Locale, SimulationCategory } from '@ngg/shared';
import { SampleTag } from '../../components/ui/Badge';
import { Button, IconButton } from '../../components/ui/Button';
import { Checkbox } from '../../components/ui/Choice';
import { Field, Select, TextInput } from '../../components/ui/Field';
import { FactList, Sheet } from '../../components/ui/Layout';
import { useI18n } from '../../i18n/context';
import { SAMPLE_KNOWLEDGE_BASES } from '../../sample-data';
import { fieldId } from './draft-model';
import type { EditorDraft } from './draft-model';
import { EditorField } from './EditorField';

export interface SectionProps {
  draft: EditorDraft;
  update: (mutate: (draft: EditorDraft) => void) => void;
  errorFor: (path: string) => string | undefined;
  touch: (path: string) => void;
}

const MAX_OBJECTIVES = 8;
const MAX_CRITERIA = 10;

function bind(
  props: SectionProps,
  path: string,
  get: (d: EditorDraft) => string,
  set: (d: EditorDraft, v: string) => void,
) {
  return {
    path,
    value: get(props.draft),
    onChange: (value: string) => props.update((draft) => set(draft, value)),
    onBlur: () => props.touch(path),
    error: props.errorFor(path),
  };
}

export function DetailsSection(props: SectionProps) {
  const { t } = useI18n();
  const { draft, update, touch, errorFor } = props;
  return (
    <div className="space-y-6">
      <Sheet bodyClassName="px-4">
        <FactList
          items={[
            {
              label: t('editor.details.reference'),
              value: (
                <span dir="ltr" className="tabular-nums">
                  {draft.reference}
                </span>
              ),
            },
            {
              label: t('editor.details.version'),
              value: <span className="tabular-nums">v{draft.version}</span>,
            },
          ]}
        />
      </Sheet>
      <Sheet bodyClassName="space-y-5 p-4 sm:p-5">
        <EditorField
          {...bind(
            props,
            'title',
            (d) => d.title,
            (d, v) => (d.title = v),
          )}
          label={t('editor.details.title')}
          maxLength={160}
        />
        <EditorField
          {...bind(
            props,
            'clientName',
            (d) => d.clientName,
            (d, v) => (d.clientName = v),
          )}
          label={t('editor.details.client')}
          hint={t('editor.details.clientHint')}
          maxLength={120}
          hidden
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id={fieldId('category')} label={t('editor.details.category')}>
            {({ id }) => (
              <Select
                id={id}
                value={draft.category}
                onChange={(event) =>
                  update((d) => (d.category = event.target.value as SimulationCategory))
                }
              >
                {SimulationCategorySchema.options.map((category) => (
                  <option key={category} value={category}>
                    {t(`categories.${category}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field id={fieldId('locale')} label={t('editor.details.locale')}>
            {({ id }) => (
              <Select
                id={id}
                value={draft.locale}
                onChange={(event) => update((d) => (d.locale = event.target.value as Locale))}
              >
                {SUPPORTED_LOCALES.map((locale) => (
                  <option key={locale} value={locale}>
                    {t(`locales.${locale}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <EditorField
          {...bind(
            props,
            'summary',
            (d) => d.summary,
            (d, v) => (d.summary = v),
          )}
          label={t('editor.details.summary')}
          hint={t('editor.details.summaryHint')}
          maxLength={600}
          multiline
          rows={3}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <EditorField
            {...bind(
              props,
              'estimatedMinutes',
              (d) => d.estimatedMinutes,
              (d, v) => (d.estimatedMinutes = v),
            )}
            label={t('editor.details.minutes')}
            type="number"
          />
          <Field
            id={fieldId('dataClassification')}
            label={t('editor.details.dataClass')}
            hint={t('editor.details.dataClassHint')}
            error={errorFor('dataClassification')}
          >
            {({ id, describedBy, invalid }) => (
              <Select
                id={id}
                value={draft.dataClassification}
                aria-describedby={describedBy}
                invalid={invalid}
                onBlur={() => touch('dataClassification')}
                onChange={(event) =>
                  update((d) => (d.dataClassification = event.target.value as DataClassification))
                }
              >
                {DataClassificationSchema.options.map((dataClass) => (
                  <option key={dataClass} value={dataClass} disabled={dataClass !== 'fictional'}>
                    {t(`dataClasses.${dataClass}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      </Sheet>
    </div>
  );
}

export function CharacterSection(props: SectionProps) {
  const { t } = useI18n();
  const persona = (key: keyof EditorDraft['persona']) =>
    bind(
      props,
      `persona.${key}`,
      (d) => d.persona[key],
      (d, v) => (d.persona[key] = v),
    );
  return (
    <div className="space-y-6">
      <p className="max-w-[65ch] text-sm text-ink-on-canvas">{t('editor.character.intro')}</p>
      <Sheet bodyClassName="space-y-5 p-4 sm:p-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <EditorField {...persona('name')} label={t('editor.character.name')} maxLength={80} />
          <EditorField {...persona('role')} label={t('editor.character.role')} maxLength={120} />
        </div>
        <EditorField
          {...persona('openingLine')}
          label={t('editor.character.opening')}
          hint={t('editor.character.openingHint')}
          maxLength={600}
          multiline
          rows={2}
        />
      </Sheet>
      <Sheet bodyClassName="space-y-5 p-4 sm:p-5">
        <EditorField
          {...persona('background')}
          label={t('editor.character.background')}
          hint={t('editor.character.backgroundHint')}
          maxLength={2000}
          multiline
          hidden
        />
        <EditorField
          {...persona('personality')}
          label={t('editor.character.personality')}
          maxLength={1000}
          multiline
          rows={3}
          hidden
        />
        <EditorField
          {...persona('hiddenMotivation')}
          label={t('editor.character.motivation')}
          hint={t('editor.character.motivationHint')}
          maxLength={1000}
          multiline
          rows={3}
          hidden
        />
        <EditorField
          {...persona('speakingStyle')}
          label={t('editor.character.style')}
          maxLength={500}
          multiline
          rows={2}
          hidden
        />
      </Sheet>
    </div>
  );
}

export function ScenarioSection(props: SectionProps) {
  const { t } = useI18n();
  const { draft, update, touch, errorFor } = props;
  const objectives = draft.scenario.objectives;
  return (
    <div className="space-y-6">
      <Sheet bodyClassName="space-y-5 p-4 sm:p-5">
        <EditorField
          {...bind(
            props,
            'scenario.learnerRole',
            (d) => d.scenario.learnerRole,
            (d, v) => (d.scenario.learnerRole = v),
          )}
          label={t('editor.scenario.learnerRole')}
          hint={t('editor.scenario.learnerRoleHint')}
          maxLength={120}
        />
        <EditorField
          {...bind(
            props,
            'scenario.learnerBriefing',
            (d) => d.scenario.learnerBriefing,
            (d, v) => (d.scenario.learnerBriefing = v),
          )}
          label={t('editor.scenario.briefing')}
          hint={t('editor.scenario.briefingHint')}
          maxLength={2000}
          multiline
          rows={5}
        />
        <EditorField
          {...bind(
            props,
            'scenario.maxTurns',
            (d) => d.scenario.maxTurns,
            (d, v) => (d.scenario.maxTurns = v),
          )}
          label={t('editor.scenario.maxTurns')}
          hint={t('editor.scenario.maxTurnsHint')}
          type="number"
        />
      </Sheet>

      <Sheet title={t('editor.scenario.objectives')} bodyClassName="space-y-3 p-4 sm:p-5">
        <p className="text-meta text-ink-muted">{t('editor.scenario.objectivesHint')}</p>
        {errorFor('scenario.objectives') && (
          <p className="text-meta font-medium text-danger">{errorFor('scenario.objectives')}</p>
        )}
        <ol className="space-y-3">
          {objectives.map((objective, index) => {
            const path = `scenario.objectives.${index}`;
            const error = errorFor(path);
            return (
              <li key={index} className="flex items-start gap-2">
                <span className="mt-2.5 w-5 shrink-0 text-meta font-medium tabular-nums text-ink-subtle">
                  {index + 1}
                </span>
                <Field
                  id={fieldId(path)}
                  label={t('editor.scenario.objective', { n: index + 1 })}
                  error={error}
                  className="min-w-0 flex-1 [&>div:first-child]:sr-only"
                >
                  {({ id, describedBy, invalid }) => (
                    <TextInput
                      id={id}
                      value={objective}
                      maxLength={300}
                      aria-describedby={describedBy}
                      invalid={invalid}
                      onBlur={() => touch(path)}
                      onChange={(event) =>
                        update((d) => (d.scenario.objectives[index] = event.target.value))
                      }
                    />
                  )}
                </Field>
                <IconButton
                  label={t('editor.scenario.removeObjective', { n: index + 1 })}
                  icon={<Trash2 />}
                  disabled={objectives.length <= 1}
                  onClick={() => update((d) => d.scenario.objectives.splice(index, 1))}
                />
              </li>
            );
          })}
        </ol>
        <Button
          size="sm"
          disabled={objectives.length >= MAX_OBJECTIVES}
          onClick={() => update((d) => d.scenario.objectives.push(''))}
        >
          <Plus aria-hidden="true" className="size-4" />
          {t('editor.scenario.addObjective')}
        </Button>
      </Sheet>
    </div>
  );
}

export function EvaluationSection(props: SectionProps) {
  const { t } = useI18n();
  const { draft, update, touch, errorFor } = props;
  const criteria = draft.rubric.criteria;
  const totalWeight = criteria.reduce((sum, criterion) => sum + (Number(criterion.weight) || 0), 0);

  return (
    <div className="space-y-6">
      <p className="max-w-[65ch] text-sm text-ink-on-canvas">{t('editor.evaluation.intro')}</p>
      <Sheet bodyClassName="p-4 sm:p-5">
        <EditorField
          {...bind(
            props,
            'rubric.passingScore',
            (d) => d.rubric.passingScore,
            (d, v) => (d.rubric.passingScore = v),
          )}
          label={t('editor.evaluation.passing')}
          hint={t('editor.evaluation.passingHint')}
          type="number"
        />
      </Sheet>

      {criteria.map((criterion, index) => {
        const base = `rubric.criteria.${index}`;
        return (
          <Sheet
            key={criterion.id}
            title={t('editor.evaluation.criterion', { n: index + 1 })}
            actions={
              <IconButton
                size="sm"
                label={t('editor.evaluation.removeCriterion', { n: index + 1 })}
                icon={<Trash2 />}
                disabled={criteria.length <= 1}
                onClick={() => update((d) => d.rubric.criteria.splice(index, 1))}
              />
            }
            bodyClassName="space-y-5 p-4 sm:p-5"
          >
            <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_8rem]">
              <EditorField
                {...bind(
                  props,
                  `${base}.label`,
                  (d) => d.rubric.criteria[index]?.label ?? '',
                  (d, v) => {
                    const target = d.rubric.criteria[index];
                    if (target) target.label = v;
                  },
                )}
                label={t('editor.evaluation.label')}
                maxLength={120}
              />
              <Field
                id={fieldId(`${base}.weight`)}
                label={t('editor.evaluation.weight')}
                error={errorFor(`${base}.weight`)}
              >
                {({ id, describedBy, invalid }) => (
                  <Select
                    id={id}
                    value={criterion.weight}
                    aria-describedby={describedBy}
                    invalid={invalid}
                    onBlur={() => touch(`${base}.weight`)}
                    onChange={(event) =>
                      update((d) => {
                        const target = d.rubric.criteria[index];
                        if (target) target.weight = event.target.value;
                      })
                    }
                  >
                    {['1', '2', '3', '4', '5'].map((weight) => (
                      <option key={weight} value={weight}>
                        {weight}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            <EditorField
              {...bind(
                props,
                `${base}.description`,
                (d) => d.rubric.criteria[index]?.description ?? '',
                (d, v) => {
                  const target = d.rubric.criteria[index];
                  if (target) target.description = v;
                },
              )}
              label={t('editor.evaluation.description')}
              hint={t('editor.evaluation.descriptionHint')}
              maxLength={1000}
              multiline
              rows={3}
              hidden
            />
          </Sheet>
        );
      })}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          size="sm"
          disabled={criteria.length >= MAX_CRITERIA}
          onClick={() =>
            update((d) => {
              const next =
                d.rubric.criteria.reduce(
                  (max, c) => Math.max(max, Number(c.id.replace(/\D/g, '')) || 0),
                  0,
                ) + 1;
              d.rubric.criteria.push({
                id: `criterion-${next}`,
                label: '',
                description: '',
                weight: '3',
              });
            })
          }
        >
          <Plus aria-hidden="true" className="size-4" />
          {t('editor.evaluation.addCriterion')}
        </Button>
        <span className="text-meta tabular-nums text-ink-muted">
          {t('editor.evaluation.weightTotal', { total: totalWeight })}
        </span>
      </div>
    </div>
  );
}

export function KnowledgeSection({ draft }: SectionProps) {
  const { t } = useI18n();
  const relevant = SAMPLE_KNOWLEDGE_BASES.filter((base) => base.clientName === draft.clientName);
  const list = relevant.length > 0 ? relevant : SAMPLE_KNOWLEDGE_BASES;
  return (
    <div className="space-y-4">
      <p className="max-w-[65ch] text-sm text-ink-on-canvas">{t('editor.knowledge.intro')}</p>
      <Sheet meta={<SampleTag />} title={t('knowledge.title')} bodyClassName="divide-y divide-rule">
        {list.length === 0 && (
          <p className="p-4 text-sm text-ink-muted">{t('editor.knowledge.empty')}</p>
        )}
        {list.map((base) => (
          <div key={base.id} className="flex items-start justify-between gap-4 px-4 py-3">
            <Checkbox
              label={base.name}
              description={`${base.clientName} · ${t('knowledge.columns.documents')}: ${base.documents}`}
              checked={false}
              onCheckedChange={() => undefined}
              disabled
            />
          </div>
        ))}
      </Sheet>
    </div>
  );
}
