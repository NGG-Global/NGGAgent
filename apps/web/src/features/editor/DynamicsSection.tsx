import { Plus, Trash2 } from 'lucide-react';
import { BUILDER_LIMITS as L, ThresholdOutcomeSchema, newItemId } from '@ngg/shared';
import type { StateVariableKey } from '@ngg/shared';
import { Button, IconButton } from '../../components/ui/Button';
import { Checkbox } from '../../components/ui/Choice';
import { Disclosure } from '../../components/ui/Disclosure';
import { Sheet } from '../../components/ui/Layout';
import { useI18n } from '../../i18n/context';
import { at } from './model';
import { NumberField, SelectField, TextField } from './fields';
import { useEditor } from './editor-context';

/**
 * The character's state variables and the conditions that end a conversation. Variables are
 * simulation mechanics (shown to creators in rehearsal, never to participants); the model
 * proposes changes and the server bounds them.
 */
export function DynamicsSection() {
  const { t } = useI18n();
  const { definition, update, readOnly, hasErrorUnder } = useEditor();
  const { variables, completion, maxStepPerTurn } = definition.dynamics;
  const enabled = variables.filter((v) => v.enabled).map((v) => v.key);
  const label = (key: StateVariableKey) => t(`editor.dynamics.variables.${key}`);
  const thresholdNoun = t('editor.dynamics.threshold');

  return (
    <>
      <Sheet title={t('editor.dynamics.title')} bodyClassName="space-y-5 p-4 sm:p-5">
        <p className="text-meta text-ink-muted">{t('editor.dynamics.hint')}</p>
        <ul className="space-y-5">
          {variables.map((variable, index) => (
            <li
              key={variable.key}
              className="space-y-4 border-t border-rule pt-4 first:border-t-0 first:pt-0"
            >
              <Checkbox
                label={label(variable.key)}
                description={t(`editor.dynamics.meanings.${variable.key}`)}
                checked={variable.enabled}
                disabled={readOnly}
                onCheckedChange={(checked) =>
                  update((d) => void (at(d.dynamics.variables, index).enabled = checked))
                }
              />
              {variable.enabled && (
                <div className="space-y-4 ps-7">
                  <NumberField
                    path={`dynamics.variables.${index}.initial`}
                    label={t('editor.dynamics.initial')}
                    hint={t('editor.dynamics.initialHint')}
                    value={variable.initial}
                    min={0}
                    max={100}
                    onChange={(v) =>
                      update((d) => void (at(d.dynamics.variables, index).initial = v ?? 50))
                    }
                  />
                  <Disclosure
                    topic={t('editor.dynamics.guidanceTopic', { name: label(variable.key) })}
                  >
                    <div className="grid gap-4 md:grid-cols-2">
                      <TextField
                        path={`dynamics.variables.${index}.raisedBy`}
                        label={t('editor.dynamics.raisedBy')}
                        placeholder={t(`editor.dynamics.defaults.${variable.key}.up`)}
                        value={variable.raisedBy}
                        maxLength={L.variableGuidance}
                        multiline
                        rows={2}
                        optional
                        audience="hidden"
                        onChange={(v) =>
                          update((d) => void (at(d.dynamics.variables, index).raisedBy = v))
                        }
                      />
                      <TextField
                        path={`dynamics.variables.${index}.loweredBy`}
                        label={t('editor.dynamics.loweredBy')}
                        placeholder={t(`editor.dynamics.defaults.${variable.key}.down`)}
                        value={variable.loweredBy}
                        maxLength={L.variableGuidance}
                        multiline
                        rows={2}
                        optional
                        audience="hidden"
                        onChange={(v) =>
                          update((d) => void (at(d.dynamics.variables, index).loweredBy = v))
                        }
                      />
                    </div>
                  </Disclosure>
                </div>
              )}
            </li>
          ))}
        </ul>
        <NumberField
          path="dynamics.maxStepPerTurn"
          label={t('editor.dynamics.maxStep')}
          hint={t('editor.dynamics.maxStepHint')}
          value={maxStepPerTurn}
          min={L.stepMin}
          max={L.stepMax}
          onChange={(v) => update((d) => void (d.dynamics.maxStepPerTurn = v ?? 15))}
        />
      </Sheet>

      <Sheet title={t('editor.dynamics.completionTitle')} bodyClassName="space-y-5 p-4 sm:p-5">
        <p className="text-meta text-ink-muted">{t('editor.dynamics.completionHint')}</p>
        <Checkbox
          label={t('editor.dynamics.characterMayEnd')}
          description={t('editor.dynamics.characterMayEndHint')}
          checked={completion.characterMayEnd}
          disabled={readOnly}
          onCheckedChange={(checked) =>
            update((d) => void (d.dynamics.completion.characterMayEnd = checked))
          }
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <NumberField
            path="dynamics.completion.minTurnsBeforeEnd"
            label={t('editor.dynamics.minTurns')}
            hint={t('editor.dynamics.minTurnsHint')}
            value={completion.minTurnsBeforeEnd}
            min={1}
            max={L.minTurnsBeforeEndMax}
            onChange={(v) => update((d) => void (d.dynamics.completion.minTurnsBeforeEnd = v ?? 3))}
          />
          <NumberField
            path="dynamics.completion.timeLimitMinutes"
            label={t('editor.dynamics.timeLimit')}
            hint={t('editor.dynamics.timeLimitHint')}
            value={completion.timeLimitMinutes}
            min={L.minutesMin}
            max={L.minutesMax}
            onChange={(v) => update((d) => void (d.dynamics.completion.timeLimitMinutes = v))}
          />
        </div>

        <Disclosure
          topic={t('editor.dynamics.thresholdsTopic')}
          forceOpen={hasErrorUnder('dynamics.completion.thresholds')}
        >
          <div className="space-y-4">
            <p className="text-meta text-ink-muted">{t('editor.dynamics.thresholdsHint')}</p>
            {completion.thresholds.length > 0 && (
              <ol className="space-y-4">
                {completion.thresholds.map((threshold, index) => (
                  <li
                    key={threshold.id}
                    className="space-y-4 border-t border-rule pt-4 first:border-t-0 first:pt-0"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <h4 className="text-sm font-semibold text-ink">
                        {t('editor.list.item', { noun: thresholdNoun, n: index + 1 })}
                      </h4>
                      {!readOnly && (
                        <IconButton
                          label={t('editor.list.remove', { noun: thresholdNoun, n: index + 1 })}
                          icon={<Trash2 aria-hidden="true" />}
                          onClick={() =>
                            update((d) => void d.dynamics.completion.thresholds.splice(index, 1))
                          }
                        />
                      )}
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <SelectField
                        path={`dynamics.completion.thresholds.${index}.variable`}
                        label={t('editor.dynamics.thresholdVariable')}
                        value={threshold.variable}
                        options={variables.map((v) => ({
                          value: v.key,
                          label: label(v.key),
                          disabled: !v.enabled,
                        }))}
                        onChange={(v) =>
                          update(
                            (d) => void (at(d.dynamics.completion.thresholds, index).variable = v),
                          )
                        }
                      />
                      <SelectField
                        path={`dynamics.completion.thresholds.${index}.direction`}
                        label={t('editor.dynamics.thresholdDirection')}
                        value={threshold.direction}
                        options={(['atLeast', 'atMost'] as const).map((value) => ({
                          value,
                          label: t(`editor.dynamics.directions.${value}`),
                        }))}
                        onChange={(v) =>
                          update(
                            (d) => void (at(d.dynamics.completion.thresholds, index).direction = v),
                          )
                        }
                      />
                      <NumberField
                        path={`dynamics.completion.thresholds.${index}.value`}
                        label={t('editor.dynamics.thresholdValue')}
                        value={threshold.value}
                        min={0}
                        max={100}
                        onChange={(v) =>
                          update(
                            (d) =>
                              void (at(d.dynamics.completion.thresholds, index).value = v ?? 50),
                          )
                        }
                      />
                      <SelectField
                        path={`dynamics.completion.thresholds.${index}.outcome`}
                        label={t('editor.dynamics.thresholdOutcome')}
                        value={threshold.outcome}
                        options={ThresholdOutcomeSchema.options.map((value) => ({
                          value,
                          label: t(`editor.dynamics.outcomes.${value}`),
                        }))}
                        onChange={(v) =>
                          update(
                            (d) => void (at(d.dynamics.completion.thresholds, index).outcome = v),
                          )
                        }
                      />
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {!readOnly && completion.thresholds.length < L.thresholds && enabled.length > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  update((d) => {
                    d.dynamics.completion.thresholds.push({
                      id: newItemId('threshold', d.dynamics.completion.thresholds),
                      variable: enabled[0] ?? 'trust',
                      direction: 'atLeast',
                      value: 85,
                      outcome: 'agreement',
                    });
                  })
                }
              >
                <Plus aria-hidden="true" className="size-4" />
                {t('editor.list.add', { noun: thresholdNoun })}
              </Button>
            )}
          </div>
        </Disclosure>
      </Sheet>
    </>
  );
}
