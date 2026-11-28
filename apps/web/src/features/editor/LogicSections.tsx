import { Plus, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  BUILDER_LIMITS as L,
  DifficultySchema,
  EvaluationModeSchema,
  EvaluationScaleSchema,
  anchorBands,
  ModalitySchema,
  ModelPreferenceSchema,
  ResponseLengthSchema,
  newItemId,
} from '@ngg/shared';
import type { KnowledgeBaseOption } from '@ngg/shared';
import { Button, IconButton } from '../../components/ui/Button';
import { Checkbox } from '../../components/ui/Choice';
import { Disclosure } from '../../components/ui/Disclosure';
import { Sheet } from '../../components/ui/Layout';
import { Notice } from '../../components/ui/Notice';
import { ErrorState, SkeletonRows } from '../../components/ui/States';
import { useI18n } from '../../i18n/context';
import { isolateLtr } from '../../lib/format';
import type { QueryResult } from '../../lib/use-api-query';
import { SectionIntro } from './ContentSections';
import { DynamicsSection } from './DynamicsSection';
import { at } from './model';
import { ChoiceRow, GroupTitle, ListField, NumberField, SelectField, TextField } from './fields';
import { useEditor } from './editor-context';

const SCALE = [1, 2, 3, 4, 5] as const;

/** One numbered item with a heading row and a remove action. */
function ItemFrame({
  title,
  removeLabel,
  onRemove,
  children,
}: {
  title: string;
  removeLabel: string;
  onRemove: () => void;
  children: ReactNode;
}) {
  const { readOnly } = useEditor();
  return (
    <li className="space-y-4 border-t border-rule pt-4 first:border-t-0 first:pt-0">
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-sm font-semibold text-ink">{title}</h4>
        {!readOnly && (
          <IconButton label={removeLabel} icon={<Trash2 aria-hidden="true" />} onClick={onRemove} />
        )}
      </div>
      {children}
    </li>
  );
}

export function BehaviorSection() {
  const { t } = useI18n();
  const { definition, update, readOnly, hasErrorUnder } = useEditor();
  const b = definition.behavior;
  const ruleNoun = t('editor.behavior.rule');
  const stageNoun = t('editor.behavior.stage');
  const examples = [
    ['vagueWhen', 'vagueThen'],
    ['curiousWhen', 'curiousThen'],
    ['accuseWhen', 'accuseThen'],
  ] as const;
  const moreHasErrors = [
    'emotionalTriggers',
    'requiredBehaviors',
    'prohibitedBehaviors',
    'terminationConditions',
  ].some((key) => hasErrorUnder(`behavior.${key}`));

  return (
    <div className="space-y-6">
      <SectionIntro>{t('editor.behavior.intro')}</SectionIntro>
      <Sheet title={t('editor.behavior.level')} bodyClassName="space-y-5 p-4 sm:p-5">
        <ChoiceRow
          path="behavior.difficulty"
          label={t('editor.behavior.difficulty')}
          hint={t('editor.behavior.difficultyHint')}
          value={b.difficulty}
          options={DifficultySchema.options.map((value) => ({
            value,
            label: t(`editor.behavior.difficulties.${value}`),
          }))}
          onChange={(v) => update((d) => void (d.behavior.difficulty = v))}
        />
      </Sheet>

      <Sheet title={t('editor.behavior.rules')} bodyClassName="space-y-4 p-4 sm:p-5">
        <p className="text-meta text-ink-muted">{t('editor.behavior.rulesHint')}</p>
        {b.rules.length > 0 && (
          <ol className="space-y-4">
            {b.rules.map((rule, index) => (
              <ItemFrame
                key={rule.id}
                title={t('editor.list.item', { noun: ruleNoun, n: index + 1 })}
                removeLabel={t('editor.list.remove', { noun: ruleNoun, n: index + 1 })}
                onRemove={() => update((d) => void d.behavior.rules.splice(index, 1))}
              >
                <div className="grid gap-4 md:grid-cols-2">
                  <TextField
                    path={`behavior.rules.${index}.when`}
                    label={t('editor.behavior.when')}
                    placeholder={t('editor.behavior.whenPlaceholder')}
                    value={rule.when}
                    onChange={(v) => update((d) => void (at(d.behavior.rules, index).when = v))}
                    maxLength={L.ruleText}
                    multiline
                    rows={2}
                  />
                  <TextField
                    path={`behavior.rules.${index}.then`}
                    label={t('editor.behavior.then')}
                    placeholder={t('editor.behavior.thenPlaceholder')}
                    value={rule.then}
                    onChange={(v) => update((d) => void (at(d.behavior.rules, index).then = v))}
                    maxLength={L.ruleText}
                    multiline
                    rows={2}
                  />
                </div>
              </ItemFrame>
            ))}
          </ol>
        )}
        {!readOnly && b.rules.length < L.rules && (
          <div className="space-y-3">
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                update((d) =>
                  d.behavior.rules.push({
                    id: newItemId('rule', d.behavior.rules),
                    when: '',
                    then: '',
                  }),
                )
              }
            >
              <Plus aria-hidden="true" className="size-4" />
              {t('editor.list.add', { noun: ruleNoun })}
            </Button>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-meta text-ink-muted">{t('editor.behavior.suggestions')}:</span>
              {examples.map(([whenKey, thenKey]) => {
                const when = t(`editor.behavior.examples.${whenKey}`);
                const exists = b.rules.some((rule) => rule.when === when);
                return (
                  <Button
                    key={whenKey}
                    size="sm"
                    disabled={exists}
                    onClick={() =>
                      update((d) =>
                        d.behavior.rules.push({
                          id: newItemId('rule', d.behavior.rules),
                          when,
                          then: t(`editor.behavior.examples.${thenKey}`),
                        }),
                      )
                    }
                  >
                    <Plus aria-hidden="true" className="size-3.5" />
                    {when}
                  </Button>
                );
              })}
            </div>
          </div>
        )}
      </Sheet>

      <Sheet title={t('editor.behavior.disclosure')} bodyClassName="space-y-4 p-4 sm:p-5">
        <p className="text-meta text-ink-muted">{t('editor.behavior.disclosureHint')}</p>
        {b.disclosure.length > 0 && (
          <ol className="space-y-4">
            {b.disclosure.map((stage, index) => (
              <ItemFrame
                key={stage.id}
                title={t('editor.list.item', { noun: stageNoun, n: index + 1 })}
                removeLabel={t('editor.list.remove', { noun: stageNoun, n: index + 1 })}
                onRemove={() => update((d) => void d.behavior.disclosure.splice(index, 1))}
              >
                <TextField
                  path={`behavior.disclosure.${index}.condition`}
                  label={t('editor.behavior.condition')}
                  placeholder={t('editor.behavior.conditionPlaceholder')}
                  value={stage.condition}
                  onChange={(v) =>
                    update((d) => void (at(d.behavior.disclosure, index).condition = v))
                  }
                  maxLength={L.ruleText}
                />
                <TextField
                  path={`behavior.disclosure.${index}.information`}
                  label={t('editor.behavior.information')}
                  value={stage.information}
                  onChange={(v) =>
                    update((d) => void (at(d.behavior.disclosure, index).information = v))
                  }
                  maxLength={L.disclosureInfo}
                  multiline
                  rows={2}
                />
              </ItemFrame>
            ))}
          </ol>
        )}
        {!readOnly && b.disclosure.length < L.disclosureStages && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              update((d) =>
                d.behavior.disclosure.push({
                  id: newItemId('stage', d.behavior.disclosure),
                  condition: '',
                  information: '',
                }),
              )
            }
          >
            <Plus aria-hidden="true" className="size-4" />
            {t('editor.list.add', { noun: stageNoun })}
          </Button>
        )}
      </Sheet>

      <DynamicsSection />

      <Disclosure topic={t('editor.behavior.moreTopic')} forceOpen={moreHasErrors}>
        <Sheet bodyClassName="space-y-6 p-4 sm:p-5">
          <ListField
            path="behavior.emotionalTriggers"
            label={t('editor.behavior.triggers')}
            hint={t('editor.behavior.triggersHint')}
            noun={t('editor.behavior.trigger')}
            values={b.emotionalTriggers}
            onChange={(v) => update((d) => void (d.behavior.emotionalTriggers = v))}
            max={L.triggers}
            maxLength={L.listItem}
          />
          <ListField
            path="behavior.requiredBehaviors"
            label={t('editor.behavior.required')}
            hint={t('editor.behavior.requiredHint')}
            noun={t('editor.behavior.behavior')}
            values={b.requiredBehaviors}
            onChange={(v) => update((d) => void (d.behavior.requiredBehaviors = v))}
            max={L.behaviors}
            maxLength={L.listItem}
          />
          <ListField
            path="behavior.prohibitedBehaviors"
            label={t('editor.behavior.prohibited')}
            hint={t('editor.behavior.prohibitedHint')}
            noun={t('editor.behavior.behavior')}
            values={b.prohibitedBehaviors}
            onChange={(v) => update((d) => void (d.behavior.prohibitedBehaviors = v))}
            max={L.behaviors}
            maxLength={L.listItem}
          />
          <ListField
            path="behavior.terminationConditions"
            label={t('editor.behavior.termination')}
            hint={t('editor.behavior.terminationHint')}
            noun={t('editor.behavior.conditionNoun')}
            values={b.terminationConditions}
            onChange={(v) => update((d) => void (d.behavior.terminationConditions = v))}
            max={L.termination}
            maxLength={L.listItem}
          />
        </Sheet>
      </Disclosure>
    </div>
  );
}

export function KnowledgeSection({ options }: { options: QueryResult<KnowledgeBaseOption[]> }) {
  const { t } = useI18n();
  const { definition, update, readOnly } = useEditor();

  const group = (side: 'character' | 'evaluator') => {
    const selected = new Set(definition.knowledge[side]);
    return (
      <Sheet title={t(`editor.knowledge.${side}`)} bodyClassName="space-y-3 p-4 sm:p-5">
        <p className="text-meta text-ink-muted">{t(`editor.knowledge.${side}Hint`)}</p>
        {options.status === 'loading' && <SkeletonRows rows={2} label={t('common.loading')} />}
        {options.status === 'error' && (
          <ErrorState error={options.error} onRetry={options.reload} />
        )}
        {options.status === 'success' && options.data.length === 0 && (
          <p className="text-sm text-ink-muted">{t('editor.knowledge.empty')}</p>
        )}
        {options.status === 'success' &&
          options.data.map((kb) => (
            <Checkbox
              key={kb.id}
              label={kb.name}
              description={[
                kb.description,
                t('editor.knowledge.documents', { count: kb.documentCount }),
                kb.archived ? t('editor.knowledge.archived') : '',
              ]
                .filter(Boolean)
                .join(' · ')}
              checked={selected.has(kb.id)}
              disabled={
                readOnly ||
                (!selected.has(kb.id) &&
                  (kb.archived === true || selected.size >= L.knowledgeBases))
              }
              onCheckedChange={(checked) =>
                update((d) => {
                  const list = d.knowledge[side].filter((id) => id !== kb.id);
                  d.knowledge[side] = checked ? [...list, kb.id] : list;
                })
              }
            />
          ))}
      </Sheet>
    );
  };

  return (
    <div className="space-y-6">
      <SectionIntro>{t('editor.knowledge.intro')}</SectionIntro>
      {group('character')}
      {group('evaluator')}
    </div>
  );
}

/** A band of the scale as text that stays left to right inside Hebrew ("1–2", "3"). */
function bandLabel(band: { min: number; max: number }): string {
  return isolateLtr(band.min === band.max ? String(band.min) : `${band.min}–${band.max}`);
}

export function EvaluationSection() {
  const { t } = useI18n();
  const { definition, update, readOnly, hasErrorUnder } = useEditor();
  const e = definition.evaluation;
  const criterionNoun = t('editor.evaluation.criterion');
  const mistakeNoun = t('editor.evaluation.mistake');
  const totalWeight = e.criteria.reduce((sum, c) => sum + c.weight, 0);
  const bands = anchorBands(e.scale);

  return (
    <div className="space-y-6">
      <SectionIntro>{t('editor.evaluation.intro')}</SectionIntro>
      <Sheet bodyClassName="space-y-5 p-4 sm:p-5">
        <ChoiceRow
          path="evaluation.mode"
          label={t('editor.evaluation.mode')}
          hint={t('editor.evaluation.modeHint')}
          value={e.mode}
          options={EvaluationModeSchema.options.map((value) => ({
            value,
            label: t(`editor.evaluation.modes.${value}`),
          }))}
          onChange={(v) => update((d) => void (d.evaluation.mode = v))}
        />
        <ChoiceRow
          path="evaluation.scale"
          label={t('editor.evaluation.scale')}
          hint={t('editor.evaluation.scaleHint')}
          value={e.scale}
          options={EvaluationScaleSchema.options.map((value) => ({
            value,
            label: t(`editor.evaluation.scales.${value}`),
          }))}
          onChange={(v) => update((d) => void (d.evaluation.scale = v))}
        />
        {e.mode === 'scored' && (
          <NumberField
            path="evaluation.passingScore"
            label={t('editor.evaluation.passing')}
            hint={t('editor.evaluation.passingHint')}
            value={e.passingScore}
            min={0}
            max={100}
            onChange={(v) => update((d) => void (d.evaluation.passingScore = v))}
          />
        )}
      </Sheet>

      <Sheet
        title={t('editor.evaluation.criteria')}
        meta={
          e.mode === 'scored' ? (
            <span className="text-meta text-ink-muted tabular-nums">
              {t('editor.evaluation.weightTotal', { total: totalWeight })}
            </span>
          ) : undefined
        }
        bodyClassName="space-y-4 p-4 sm:p-5"
      >
        {hasErrorUnder('evaluation.criteria') && e.criteria.length === 0 && (
          <p className="text-meta font-medium text-danger">{t('editor.validation.minItems')}</p>
        )}
        <ol className="space-y-4">
          {e.criteria.map((criterion, index) => {
            const base = `evaluation.criteria.${index}`;
            return (
              <ItemFrame
                key={criterion.id}
                title={t('editor.list.item', { noun: criterionNoun, n: index + 1 })}
                removeLabel={t('editor.list.remove', { noun: criterionNoun, n: index + 1 })}
                onRemove={() => update((d) => void d.evaluation.criteria.splice(index, 1))}
              >
                <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
                  <TextField
                    path={`${base}.label`}
                    label={t('editor.evaluation.label')}
                    hint={t('editor.evaluation.labelHint')}
                    value={criterion.label}
                    onChange={(v) =>
                      update((d) => void (at(d.evaluation.criteria, index).label = v))
                    }
                    maxLength={L.criterionLabel}
                  />
                  {e.mode === 'scored' && (
                    <ChoiceRow
                      path={`${base}.weight`}
                      label={t('editor.evaluation.weight')}
                      value={criterion.weight}
                      options={SCALE.map((value) => ({ value, label: String(value) }))}
                      onChange={(v) =>
                        update((d) => void (at(d.evaluation.criteria, index).weight = v))
                      }
                    />
                  )}
                </div>
                <TextField
                  path={`${base}.description`}
                  label={t('editor.evaluation.description')}
                  hint={t('editor.evaluation.descriptionHint')}
                  value={criterion.description}
                  onChange={(v) =>
                    update((d) => void (at(d.evaluation.criteria, index).description = v))
                  }
                  maxLength={L.criterionDescription}
                  multiline
                  rows={2}
                  audience="hidden"
                />
                <Disclosure
                  topic={t('editor.evaluation.detailsTopic')}
                  forceOpen={
                    hasErrorUnder(`${base}.observableBehaviors`) ||
                    hasErrorUnder(`${base}.anchors`) ||
                    hasErrorUnder(`${base}.strongExamples`) ||
                    hasErrorUnder(`${base}.weakExamples`)
                  }
                >
                  <div className="space-y-5">
                    <ListField
                      path={`${base}.observableBehaviors`}
                      label={t('editor.evaluation.behaviors')}
                      hint={t('editor.evaluation.behaviorsHint')}
                      noun={t('editor.evaluation.behavior')}
                      values={criterion.observableBehaviors}
                      onChange={(v) =>
                        update(
                          (d) => void (at(d.evaluation.criteria, index).observableBehaviors = v),
                        )
                      }
                      max={L.observableBehaviors}
                      maxLength={L.listItem}
                      audience="hidden"
                    />
                    <div className="space-y-3">
                      <GroupTitle>{t('editor.evaluation.anchors')}</GroupTitle>
                      <p className="text-meta text-ink-muted">
                        {t('editor.evaluation.anchorsHint')}
                      </p>
                      {(['low', 'mid', 'high'] as const).map((level) => (
                        <TextField
                          key={level}
                          path={`${base}.anchors.${level}`}
                          label={t(`editor.evaluation.${level}`, {
                            range: bandLabel(bands[level]),
                          })}
                          value={criterion.anchors[level]}
                          onChange={(v) =>
                            update(
                              (d) => void (at(d.evaluation.criteria, index).anchors[level] = v),
                            )
                          }
                          maxLength={L.anchor}
                          optional
                        />
                      ))}
                    </div>
                    {(['strongExamples', 'weakExamples'] as const).map((kind) => (
                      <ListField
                        key={kind}
                        path={`${base}.${kind}`}
                        label={t(`editor.evaluation.${kind}`)}
                        hint={t('editor.evaluation.examplesHint')}
                        noun={t('editor.evaluation.example')}
                        values={criterion[kind]}
                        onChange={(v) =>
                          update((d) => void (at(d.evaluation.criteria, index)[kind] = v))
                        }
                        max={L.examples}
                        maxLength={L.exampleText}
                        audience="hidden"
                      />
                    ))}
                  </div>
                </Disclosure>
              </ItemFrame>
            );
          })}
        </ol>
        {!readOnly && e.criteria.length < L.criteria && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              update((d) =>
                d.evaluation.criteria.push({
                  id: newItemId('criterion', d.evaluation.criteria),
                  label: '',
                  description: '',
                  observableBehaviors: [],
                  weight: 3,
                  anchors: { low: '', mid: '', high: '' },
                  strongExamples: [],
                  weakExamples: [],
                }),
              )
            }
          >
            <Plus aria-hidden="true" className="size-4" />
            {t('editor.list.add', { noun: criterionNoun })}
          </Button>
        )}
      </Sheet>

      <Sheet title={t('editor.evaluation.mistakes')} bodyClassName="space-y-3 p-4 sm:p-5">
        <p className="text-meta text-ink-muted">{t('editor.evaluation.mistakesHint')}</p>
        <ol className="space-y-2">
          {e.criticalMistakes.map((mistake, index) => (
            <li key={mistake.id} className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <TextField
                  path={`evaluation.criticalMistakes.${index}.description`}
                  label={t('editor.list.item', { noun: mistakeNoun, n: index + 1 })}
                  value={mistake.description}
                  onChange={(v) =>
                    update((d) => void (at(d.evaluation.criticalMistakes, index).description = v))
                  }
                  maxLength={L.listItem}
                />
              </div>
              {!readOnly && (
                <IconButton
                  className="mt-7"
                  label={t('editor.list.remove', { noun: mistakeNoun, n: index + 1 })}
                  icon={<Trash2 aria-hidden="true" />}
                  onClick={() => update((d) => void d.evaluation.criticalMistakes.splice(index, 1))}
                />
              )}
            </li>
          ))}
        </ol>
        {!readOnly && e.criticalMistakes.length < L.criticalMistakes && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              update((d) =>
                d.evaluation.criticalMistakes.push({
                  id: newItemId('mistake', d.evaluation.criticalMistakes),
                  description: '',
                }),
              )
            }
          >
            <Plus aria-hidden="true" className="size-4" />
            {t('editor.list.add', { noun: mistakeNoun })}
          </Button>
        )}
      </Sheet>
    </div>
  );
}

export function AdvancedSection() {
  const { t } = useI18n();
  const { definition, update } = useEditor();
  const a = definition.advanced;
  return (
    <div className="space-y-6">
      <SectionIntro>{t('editor.advanced.intro')}</SectionIntro>
      <Sheet title={t('editor.advanced.conversation')} bodyClassName="space-y-5 p-4 sm:p-5">
        <NumberField
          path="advanced.maxTurns"
          label={t('editor.advanced.maxTurns')}
          hint={t('editor.advanced.maxTurnsHint')}
          value={a.maxTurns}
          min={L.turnsMin}
          max={L.turnsMax}
          onChange={(v) => update((d) => void (d.advanced.maxTurns = v))}
        />
        <ChoiceRow
          path="advanced.responseLength"
          label={t('editor.advanced.length')}
          value={a.responseLength}
          options={ResponseLengthSchema.options.map((value) => ({
            value,
            label: t(`editor.advanced.lengths.${value}`),
          }))}
          onChange={(v) => update((d) => void (d.advanced.responseLength = v))}
        />
        <ChoiceRow
          path="advanced.modality"
          label={t('editor.advanced.modality')}
          hint={t('editor.advanced.modalityHint')}
          value={a.modality}
          options={ModalitySchema.options.map((value) => ({
            value,
            label: t(`editor.advanced.modalities.${value}`),
            disabled: value === 'voice' && a.modality !== 'voice',
          }))}
          onChange={(v) => update((d) => void (d.advanced.modality = v))}
        />
      </Sheet>

      <Sheet title={t('editor.advanced.models')} bodyClassName="space-y-5 p-4 sm:p-5">
        <Notice tone="info">{t('editor.advanced.modelsHint')}</Notice>
        <div className="grid gap-5 sm:grid-cols-2">
          {(['characterModel', 'evaluatorModel'] as const).map((key) => (
            <SelectField
              key={key}
              path={`advanced.${key}`}
              label={t(`editor.advanced.${key}`)}
              value={a[key]}
              options={ModelPreferenceSchema.options.map((value) => ({
                value,
                label: t(`editor.advanced.modelOptions.${value}`),
              }))}
              onChange={(v) => update((d) => void (d.advanced[key] = v))}
            />
          ))}
        </div>
      </Sheet>

      <Sheet title={t('editor.advanced.instructions')} bodyClassName="space-y-5 p-4 sm:p-5">
        <TextField
          path="advanced.characterInstructions"
          label={t('editor.advanced.characterInstructions')}
          hint={t('editor.advanced.characterInstructionsHint')}
          value={a.characterInstructions}
          onChange={(v) => update((d) => void (d.advanced.characterInstructions = v))}
          maxLength={L.instructions}
          multiline
          rows={5}
          audience="hidden"
          optional
        />
        <TextField
          path="advanced.evaluatorInstructions"
          label={t('editor.advanced.evaluatorInstructions')}
          hint={t('editor.advanced.evaluatorInstructionsHint')}
          value={a.evaluatorInstructions}
          onChange={(v) => update((d) => void (d.advanced.evaluatorInstructions = v))}
          maxLength={L.instructions}
          multiline
          rows={5}
          audience="hidden"
          optional
        />
      </Sheet>
    </div>
  );
}
