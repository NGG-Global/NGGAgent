import { Check } from 'lucide-react';
import {
  AvatarToneSchema,
  BUILDER_LIMITS as L,
  CoverImageSchema,
  DataClassificationSchema,
  EmotionSchema,
  SUPPORTED_LOCALES,
  SimulationCategorySchema,
} from '@ngg/shared';
import { Avatar } from '../../components/ui/Avatar';
import { Disclosure } from '../../components/ui/Disclosure';
import { Sheet } from '../../components/ui/Layout';
import { useI18n } from '../../i18n/context';
import { cn } from '../../lib/cn';
import { CoverArt } from './CoverArt';
import { ChoiceRow, ListField, NumberField, SelectField, TextField } from './fields';
import { useEditor } from './editor-context';
import { fieldId } from './model';

export function SectionIntro({ children }: { children: string }) {
  return <p className="max-w-[65ch] text-sm leading-6 text-ink-on-canvas">{children}</p>;
}

export function GeneralSection() {
  const { t } = useI18n();
  const { definition, update, readOnly, hasErrorUnder } = useEditor();
  const g = definition.general;
  return (
    <div className="space-y-6">
      <SectionIntro>{t('editor.general.intro')}</SectionIntro>
      <Sheet bodyClassName="space-y-5 p-4 sm:p-5">
        <TextField
          path="general.name"
          label={t('editor.general.name')}
          hint={t('editor.general.nameHint')}
          value={g.name}
          onChange={(v) => update((d) => void (d.general.name = v))}
          maxLength={L.name}
          audience="shown"
        />
        <TextField
          path="general.description"
          label={t('editor.general.description')}
          hint={t('editor.general.descriptionHint')}
          value={g.description}
          onChange={(v) => update((d) => void (d.general.description = v))}
          maxLength={L.description}
          multiline
          rows={3}
          audience="shown"
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <SelectField
            path="general.category"
            label={t('editor.general.category')}
            value={g.category}
            options={SimulationCategorySchema.options.map((value) => ({
              value,
              label: t(`categories.${value}`),
            }))}
            onChange={(v) => update((d) => void (d.general.category = v))}
          />
          <NumberField
            path="general.estimatedMinutes"
            label={t('editor.general.minutes')}
            value={g.estimatedMinutes}
            min={L.minutesMin}
            max={L.minutesMax}
            onChange={(v) => update((d) => void (d.general.estimatedMinutes = v))}
          />
        </div>
        <TextField
          path="general.audience"
          label={t('editor.general.audience')}
          hint={t('editor.general.audienceHint')}
          value={g.audience}
          onChange={(v) => update((d) => void (d.general.audience = v))}
          maxLength={L.audience}
          audience="hidden"
          optional
        />
      </Sheet>

      <Sheet bodyClassName="space-y-5 p-4 sm:p-5">
        <TextField
          path="general.participantRole"
          label={t('editor.general.participantRole')}
          hint={t('editor.general.participantRoleHint')}
          value={g.participantRole}
          onChange={(v) => update((d) => void (d.general.participantRole = v))}
          maxLength={L.participantRole}
          audience="shown"
        />
        <ListField
          path="general.objectives"
          label={t('editor.general.objectives')}
          hint={t('editor.general.objectivesHint')}
          noun={t('editor.general.objective')}
          values={g.objectives}
          onChange={(v) => update((d) => void (d.general.objectives = v))}
          max={L.objectives}
          maxLength={L.listItem}
          audience="shown"
        />
      </Sheet>

      <Sheet bodyClassName="space-y-3 p-4 sm:p-5">
        <fieldset id={fieldId('general.coverImage')} className="min-w-0 space-y-1.5">
          <legend className="text-sm font-medium text-ink">{t('editor.general.cover')}</legend>
          <p className="text-meta text-ink-muted">{t('editor.general.coverHint')}</p>
          <div className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-3">
            {CoverImageSchema.options.map((cover) => {
              const selected = g.coverImage === cover;
              return (
                <label
                  key={cover}
                  className={cn(
                    'group relative block cursor-pointer overflow-hidden rounded-control ring-1 ring-rule transition-shadow duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus',
                    selected && 'ring-2 ring-plum-900',
                    readOnly && 'cursor-default',
                  )}
                >
                  <input
                    type="radio"
                    name="cover-image"
                    className="sr-only"
                    checked={selected}
                    disabled={readOnly}
                    onChange={() => update((d) => void (d.general.coverImage = cover))}
                  />
                  <CoverArt cover={cover} />
                  <span className="flex items-center justify-between gap-2 bg-sheet px-2.5 py-1.5 text-meta text-ink">
                    {t(`editor.general.covers.${cover}`)}
                    {selected && <Check aria-hidden="true" className="size-4 text-plum-900" />}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </Sheet>

      <Disclosure
        topic={t('editor.general.adminTopic')}
        forceOpen={hasErrorUnder('general.dataClassification')}
      >
        <Sheet bodyClassName="space-y-5 p-4 sm:p-5">
          <TextField
            path="general.clientName"
            label={t('editor.general.client')}
            hint={t('editor.general.clientHint')}
            value={g.clientName}
            onChange={(v) => update((d) => void (d.general.clientName = v))}
            maxLength={L.clientName}
            audience="hidden"
            optional
          />
          <SelectField
            path="general.dataClassification"
            label={t('editor.general.dataClass')}
            hint={t('editor.general.dataClassHint')}
            value={g.dataClassification}
            options={DataClassificationSchema.options.map((value) => ({
              value,
              label: t(`dataClasses.${value}`),
              disabled: value !== 'fictional',
            }))}
            onChange={(v) => update((d) => void (d.general.dataClassification = v))}
          />
        </Sheet>
      </Disclosure>
    </div>
  );
}

export function CharacterSection() {
  const { t } = useI18n();
  const { definition, update, hasErrorUnder } = useEditor();
  const c = definition.character;
  const moreHasErrors = ['experience', 'concerns', 'communicationStyle'].some((key) =>
    hasErrorUnder(`character.${key}`),
  );
  return (
    <div className="space-y-6">
      <SectionIntro>{t('editor.character.intro')}</SectionIntro>
      <Sheet title={t('editor.character.identity')} bodyClassName="space-y-5 p-4 sm:p-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            path="character.name"
            label={t('editor.character.name')}
            value={c.name}
            onChange={(v) => update((d) => void (d.character.name = v))}
            maxLength={L.characterName}
            audience="shown"
          />
          <TextField
            path="character.roleTitle"
            label={t('editor.character.roleTitle')}
            hint={t('editor.character.roleTitleHint')}
            value={c.roleTitle}
            onChange={(v) => update((d) => void (d.character.roleTitle = v))}
            maxLength={L.roleTitle}
            audience="shown"
          />
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <Avatar name={c.name || '?'} tone={c.avatarTone} size="lg" />
          <ChoiceRow
            path="character.avatarTone"
            label={t('editor.character.avatar')}
            hint={t('editor.character.avatarHint')}
            value={c.avatarTone}
            options={AvatarToneSchema.options.map((value) => ({
              value,
              label: t(`editor.character.tones.${value}`),
            }))}
            onChange={(v) => update((d) => void (d.character.avatarTone = v))}
          />
        </div>
        <TextField
          path="character.openingMessage"
          label={t('editor.character.opening')}
          hint={t('editor.character.openingHint')}
          value={c.openingMessage}
          onChange={(v) => update((d) => void (d.character.openingMessage = v))}
          maxLength={L.openingMessage}
          multiline
          rows={2}
          audience="shown"
        />
      </Sheet>

      <Sheet title={t('editor.character.persona')} bodyClassName="space-y-5 p-4 sm:p-5">
        <TextField
          path="character.background"
          label={t('editor.character.background')}
          hint={t('editor.character.backgroundHint')}
          value={c.background}
          onChange={(v) => update((d) => void (d.character.background = v))}
          maxLength={L.background}
          multiline
          audience="hidden"
        />
        <TextField
          path="character.personality"
          label={t('editor.character.personality')}
          hint={t('editor.character.personalityHint')}
          value={c.personality}
          onChange={(v) => update((d) => void (d.character.personality = v))}
          maxLength={L.personaText}
          multiline
          rows={3}
          audience="hidden"
        />
        <TextField
          path="character.motivations"
          label={t('editor.character.motivations')}
          hint={t('editor.character.motivationsHint')}
          value={c.motivations}
          onChange={(v) => update((d) => void (d.character.motivations = v))}
          maxLength={L.personaText}
          multiline
          rows={3}
          audience="hidden"
          optional
        />
      </Sheet>

      <Disclosure topic={t('editor.character.moreTopic')} forceOpen={moreHasErrors}>
        <Sheet bodyClassName="space-y-5 p-4 sm:p-5">
          <TextField
            path="character.experience"
            label={t('editor.character.experience')}
            hint={t('editor.character.experienceHint')}
            value={c.experience}
            onChange={(v) => update((d) => void (d.character.experience = v))}
            maxLength={L.personaText}
            multiline
            rows={2}
            audience="hidden"
            optional
          />
          <TextField
            path="character.concerns"
            label={t('editor.character.concerns')}
            hint={t('editor.character.concernsHint')}
            value={c.concerns}
            onChange={(v) => update((d) => void (d.character.concerns = v))}
            maxLength={L.personaText}
            multiline
            rows={2}
            audience="hidden"
            optional
          />
          <TextField
            path="character.communicationStyle"
            label={t('editor.character.style')}
            hint={t('editor.character.styleHint')}
            value={c.communicationStyle}
            onChange={(v) => update((d) => void (d.character.communicationStyle = v))}
            maxLength={L.communicationStyle}
            multiline
            rows={2}
            audience="hidden"
            optional
          />
          <div className="grid gap-5 sm:grid-cols-2">
            <SelectField
              path="character.initialEmotion"
              label={t('editor.character.emotion')}
              value={c.initialEmotion}
              options={EmotionSchema.options.map((value) => ({
                value,
                label: t(`editor.character.emotions.${value}`),
              }))}
              onChange={(v) => update((d) => void (d.character.initialEmotion = v))}
            />
            <SelectField
              path="character.language"
              label={t('editor.character.language')}
              hint={t('editor.character.languageHint')}
              value={c.language}
              options={SUPPORTED_LOCALES.map((value) => ({ value, label: t(`locales.${value}`) }))}
              onChange={(v) => update((d) => void (d.character.language = v))}
            />
          </div>
        </Sheet>
      </Disclosure>
    </div>
  );
}

export function ScenarioSection() {
  const { t } = useI18n();
  const { definition, update, hasErrorUnder } = useEditor();
  const s = definition.scenario;
  const moreHasErrors = ['expectedChallenges', 'boundaries', 'possibleOutcomes'].some((key) =>
    hasErrorUnder(`scenario.${key}`),
  );
  return (
    <div className="space-y-6">
      <SectionIntro>{t('editor.scenario.intro')}</SectionIntro>
      <Sheet bodyClassName="space-y-5 p-4 sm:p-5">
        <TextField
          path="scenario.participantInfo"
          label={t('editor.scenario.participantInfo')}
          hint={t('editor.scenario.participantInfoHint')}
          value={s.participantInfo}
          onChange={(v) => update((d) => void (d.scenario.participantInfo = v))}
          maxLength={L.participantInfo}
          multiline
          audience="shown"
        />
      </Sheet>
      <Sheet bodyClassName="space-y-5 p-4 sm:p-5">
        <TextField
          path="scenario.context"
          label={t('editor.scenario.context')}
          hint={t('editor.scenario.contextHint')}
          value={s.context}
          onChange={(v) => update((d) => void (d.scenario.context = v))}
          maxLength={L.context}
          multiline
          audience="hidden"
        />
        <TextField
          path="scenario.centralConflict"
          label={t('editor.scenario.conflict')}
          hint={t('editor.scenario.conflictHint')}
          value={s.centralConflict}
          onChange={(v) => update((d) => void (d.scenario.centralConflict = v))}
          maxLength={L.conflict}
          multiline
          rows={3}
          audience="hidden"
        />
        <TextField
          path="scenario.privateInfo"
          label={t('editor.scenario.privateInfo')}
          hint={t('editor.scenario.privateInfoHint')}
          value={s.privateInfo}
          onChange={(v) => update((d) => void (d.scenario.privateInfo = v))}
          maxLength={L.privateInfo}
          multiline
          rows={3}
          audience="hidden"
          optional
        />
      </Sheet>
      <Disclosure topic={t('editor.scenario.moreTopic')} forceOpen={moreHasErrors}>
        <Sheet bodyClassName="space-y-6 p-4 sm:p-5">
          <ListField
            path="scenario.expectedChallenges"
            label={t('editor.scenario.challenges')}
            hint={t('editor.scenario.challengesHint')}
            noun={t('editor.scenario.challenge')}
            values={s.expectedChallenges}
            onChange={(v) => update((d) => void (d.scenario.expectedChallenges = v))}
            max={L.challenges}
            maxLength={L.listItem}
            audience="hidden"
          />
          <ListField
            path="scenario.boundaries"
            label={t('editor.scenario.boundaries')}
            hint={t('editor.scenario.boundariesHint')}
            noun={t('editor.scenario.boundary')}
            values={s.boundaries}
            onChange={(v) => update((d) => void (d.scenario.boundaries = v))}
            max={L.boundaries}
            maxLength={L.listItem}
            audience="hidden"
          />
          <ListField
            path="scenario.possibleOutcomes"
            label={t('editor.scenario.outcomes')}
            hint={t('editor.scenario.outcomesHint')}
            noun={t('editor.scenario.outcome')}
            values={s.possibleOutcomes}
            onChange={(v) => update((d) => void (d.scenario.possibleOutcomes = v))}
            max={L.outcomes}
            maxLength={L.listItem}
            audience="hidden"
          />
        </Sheet>
      </Disclosure>
    </div>
  );
}
