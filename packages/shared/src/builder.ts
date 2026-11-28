import { z } from 'zod';
import { DataClassificationSchema } from './ai';
import { LocaleSchema } from './locale';
import type { Locale } from './locale';
import { AvatarToneSchema, SimulationCategorySchema } from './simulation';
import type { PublicSimulation } from './simulation';

/**
 * The no-code builder's simulation definition (schema version 3).
 *
 * One generic document describes any conversational role-play: general details, the
 * character, the scenario, behaviour, knowledge, evaluation and advanced settings. It is
 * what creators edit, what drafts store, what templates and JSON exports contain, and what
 * the engines compile into separate prompts for the character and for the evaluator.
 *
 * The structural schema is deliberately lenient (empty strings and empty lists are allowed),
 * so an unfinished draft can always be saved. Completeness is checked separately by
 * `definitionIssues`, which the editor shows as field errors and readiness.
 *
 * Audience of each field:
 * - participant: shown to learners (general details, participant role and briefing, the
 *   character's name, title, avatar and opening message, criterion labels);
 * - character: sent only to the character model (hidden persona, private information, behaviour);
 * - evaluator: sent only to the evaluator model (criteria details, anchors, critical mistakes);
 * - creator: never sent to a model (client name, model preferences).
 *
 * Version 2 (Phase 7) adds `dynamics`: the character's bounded state variables and the
 * conditions that end a conversation automatically. Version 3 (Phase 8) adds the rubric's
 * numeric scale and strong and weak examples per criterion. Older documents are upgraded by
 * `upgradeDefinition` (drafts, imports and local demo drafts alike).
 */

export const BUILDER_SCHEMA_VERSION = 3;

/** Maximum lengths and counts. The editor uses the same values for input limits. */
export const BUILDER_LIMITS = {
  name: 160,
  description: 600,
  audience: 300,
  clientName: 120,
  participantRole: 120,
  listItem: 300,
  objectives: 8,
  characterName: 80,
  roleTitle: 120,
  background: 2000,
  personaText: 1000,
  communicationStyle: 600,
  openingMessage: 600,
  context: 2000,
  conflict: 1000,
  participantInfo: 2000,
  privateInfo: 2000,
  challenges: 8,
  boundaries: 10,
  outcomes: 6,
  triggers: 10,
  behaviors: 10,
  rules: 15,
  ruleText: 300,
  disclosureStages: 6,
  disclosureInfo: 600,
  termination: 6,
  knowledgeBases: 10,
  criteria: 10,
  criterionLabel: 120,
  criterionDescription: 600,
  observableBehaviors: 6,
  anchor: 300,
  criticalMistakes: 8,
  instructions: 4000,
  examples: 3,
  exampleText: 300,
  minutesMin: 1,
  minutesMax: 120,
  turnsMin: 2,
  turnsMax: 60,
  variableGuidance: 300,
  thresholds: 6,
  stepMin: 5,
  stepMax: 40,
  minTurnsBeforeEndMax: 20,
} as const;

export const BuilderSectionSchema = z.enum([
  'general',
  'character',
  'scenario',
  'behavior',
  'knowledge',
  'evaluation',
  'advanced',
]);
export type BuilderSection = z.infer<typeof BuilderSectionSchema>;

/** Built-in cover artwork (no uploads in this phase). */
export const CoverImageSchema = z.enum([
  'dialogue',
  'arcs',
  'grid',
  'horizon',
  'threads',
  'blocks',
]);
export type CoverImage = z.infer<typeof CoverImageSchema>;

export const EmotionSchema = z.enum([
  'calm',
  'tense',
  'frustrated',
  'worried',
  'hurt',
  'skeptical',
  'enthusiastic',
]);
export type Emotion = z.infer<typeof EmotionSchema>;

export const DifficultySchema = z.enum(['introductory', 'standard', 'challenging', 'expert']);
export type Difficulty = z.infer<typeof DifficultySchema>;

export const ResponseLengthSchema = z.enum(['short', 'medium', 'long']);
export type ResponseLength = z.infer<typeof ResponseLengthSchema>;

/** Voice is reserved for the optional voice phase; definitions that ask for it are flagged. */
export const ModalitySchema = z.enum(['text', 'voice']);
export type Modality = z.infer<typeof ModalitySchema>;

/** Preference passed to the AI gateway once live providers exist. Never a provider name. */
export const ModelPreferenceSchema = z.enum(['balanced', 'quality', 'speed']);
export type ModelPreference = z.infer<typeof ModelPreferenceSchema>;

export const EvaluationModeSchema = z.enum(['scored', 'qualitative']);
export type EvaluationMode = z.infer<typeof EvaluationModeSchema>;

/** Identifier of an item inside a definition (criteria, rules, stages, mistakes). */
export const ItemIdSchema = z
  .string()
  .min(2)
  .max(40)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, digits and single hyphens');

/** A knowledge base reference: a database id (uuid) or a demo identifier. */
export const KnowledgeRefSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const s = (max: number) => z.string().max(max);
const list = (maxItems: number, maxLength: number = BUILDER_LIMITS.listItem) =>
  z.array(s(maxLength)).max(maxItems);
const intIn = (min: number, max: number) => z.number().int().min(min).max(max);

export const GeneralSchema = z.strictObject({
  name: s(BUILDER_LIMITS.name),
  description: s(BUILDER_LIMITS.description),
  category: SimulationCategorySchema,
  audience: s(BUILDER_LIMITS.audience),
  participantRole: s(BUILDER_LIMITS.participantRole),
  objectives: list(BUILDER_LIMITS.objectives),
  estimatedMinutes: intIn(BUILDER_LIMITS.minutesMin, BUILDER_LIMITS.minutesMax).nullable(),
  coverImage: CoverImageSchema,
  /** Creator-only: the NGG client the simulation is built for. Never shown to participants. */
  clientName: s(BUILDER_LIMITS.clientName),
  dataClassification: DataClassificationSchema,
});

export const CharacterSchema = z.strictObject({
  name: s(BUILDER_LIMITS.characterName),
  avatarTone: AvatarToneSchema,
  roleTitle: s(BUILDER_LIMITS.roleTitle),
  background: s(BUILDER_LIMITS.background),
  experience: s(BUILDER_LIMITS.personaText),
  personality: s(BUILDER_LIMITS.personaText),
  motivations: s(BUILDER_LIMITS.personaText),
  concerns: s(BUILDER_LIMITS.personaText),
  communicationStyle: s(BUILDER_LIMITS.communicationStyle),
  initialEmotion: EmotionSchema,
  language: LocaleSchema,
  openingMessage: s(BUILDER_LIMITS.openingMessage),
});

export const ScenarioDetailsSchema = z.strictObject({
  context: s(BUILDER_LIMITS.context),
  centralConflict: s(BUILDER_LIMITS.conflict),
  /** Participant-facing briefing. */
  participantInfo: s(BUILDER_LIMITS.participantInfo),
  /** Character only: what the character knows and the participant does not. */
  privateInfo: s(BUILDER_LIMITS.privateInfo),
  expectedChallenges: list(BUILDER_LIMITS.challenges),
  boundaries: list(BUILDER_LIMITS.boundaries),
  possibleOutcomes: list(BUILDER_LIMITS.outcomes),
});

/**
 * A semantic behaviour rule: a situation described in plain language and how the character
 * reacts. Rules are compiled into the character's instructions and interpreted by the model;
 * they are never matched against keywords.
 */
export const BehaviorRuleSchema = z.strictObject({
  id: ItemIdSchema,
  when: s(BUILDER_LIMITS.ruleText),
  then: s(BUILDER_LIMITS.ruleText),
});
export type BehaviorRule = z.infer<typeof BehaviorRuleSchema>;

/** One stage of gradual disclosure: what the character reveals once the condition is met. */
export const DisclosureStageSchema = z.strictObject({
  id: ItemIdSchema,
  condition: s(BUILDER_LIMITS.ruleText),
  information: s(BUILDER_LIMITS.disclosureInfo),
});
export type DisclosureStage = z.infer<typeof DisclosureStageSchema>;

export const BehaviorSchema = z.strictObject({
  difficulty: DifficultySchema,
  emotionalTriggers: list(BUILDER_LIMITS.triggers),
  requiredBehaviors: list(BUILDER_LIMITS.behaviors),
  prohibitedBehaviors: list(BUILDER_LIMITS.behaviors),
  rules: z.array(BehaviorRuleSchema).max(BUILDER_LIMITS.rules),
  disclosure: z.array(DisclosureStageSchema).max(BUILDER_LIMITS.disclosureStages),
  terminationConditions: list(BUILDER_LIMITS.termination),
});

/**
 * The character's state variables. They are simulation mechanics that steer how the character
 * is portrayed; they are not clinical or personality assessments of anyone. Each runs from 0
 * to 100; the model proposes a change with every reply and the server validates it.
 */
export const STATE_VARIABLE_KEYS = [
  'trust',
  'resistance',
  'intensity',
  'openness',
  'cooperation',
] as const;
export const StateVariableKeySchema = z.enum(STATE_VARIABLE_KEYS);
export type StateVariableKey = z.infer<typeof StateVariableKeySchema>;

export const StateVariableSchema = z.strictObject({
  key: StateVariableKeySchema,
  enabled: z.boolean(),
  initial: intIn(0, 100),
  /** Plain-language guidance for the model; empty means the built-in description. */
  raisedBy: s(BUILDER_LIMITS.variableGuidance),
  loweredBy: s(BUILDER_LIMITS.variableGuidance),
});
export type StateVariable = z.infer<typeof StateVariableSchema>;

export const ThresholdOutcomeSchema = z.enum(['agreement', 'breakdown']);
export type ThresholdOutcome = z.infer<typeof ThresholdOutcomeSchema>;

/** Ends the conversation automatically when a variable reaches a value. */
export const CompletionThresholdSchema = z.strictObject({
  id: ItemIdSchema,
  variable: StateVariableKeySchema,
  direction: z.enum(['atLeast', 'atMost']),
  value: intIn(0, 100),
  outcome: ThresholdOutcomeSchema,
});
export type CompletionThreshold = z.infer<typeof CompletionThresholdSchema>;

export const CompletionSchema = z.strictObject({
  /** Ends the conversation after this many minutes; null for no time limit. */
  timeLimitMinutes: intIn(BUILDER_LIMITS.minutesMin, BUILDER_LIMITS.minutesMax).nullable(),
  /** The character may close the conversation when a termination condition is met. */
  characterMayEnd: z.boolean(),
  /** No automatic ending (character or threshold) before this many participant messages. */
  minTurnsBeforeEnd: intIn(1, BUILDER_LIMITS.minTurnsBeforeEndMax),
  thresholds: z.array(CompletionThresholdSchema).max(BUILDER_LIMITS.thresholds),
});

export const DynamicsSchema = z.strictObject({
  /** One entry per key in STATE_VARIABLE_KEYS order. */
  variables: z
    .array(StateVariableSchema)
    .length(STATE_VARIABLE_KEYS.length)
    .refine((vars) => vars.every((v, i) => v.key === STATE_VARIABLE_KEYS[i]), {
      message: 'List each state variable once, in the standard order',
    }),
  /** The largest change the server accepts for one variable in one reply. */
  maxStepPerTurn: intIn(BUILDER_LIMITS.stepMin, BUILDER_LIMITS.stepMax),
  completion: CompletionSchema,
});
export type Dynamics = z.infer<typeof DynamicsSchema>;

const EMOTION_INTENSITY: Record<Emotion, number> = {
  calm: 20,
  tense: 60,
  frustrated: 65,
  worried: 50,
  hurt: 55,
  skeptical: 40,
  enthusiastic: 45,
};

/** Default dynamics, from the initial emotion and (for upgraded drafts) the 1-5 settings. */
export function defaultDynamics(emotion: Emotion = 'calm', resistance = 3, openness = 3): Dynamics {
  const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));
  const resist = clamp(10 + (resistance - 1) * 20);
  const initial: Record<StateVariableKey, number> = {
    trust: clamp(Math.max(10, Math.min(90, 40 + (openness - resistance) * 8))),
    resistance: resist,
    intensity: EMOTION_INTENSITY[emotion],
    openness: clamp(10 + (openness - 1) * 20),
    cooperation: clamp(100 - resist),
  };
  return {
    variables: STATE_VARIABLE_KEYS.map((key) => ({
      key,
      enabled: true,
      initial: initial[key],
      raisedBy: '',
      loweredBy: '',
    })),
    maxStepPerTurn: 15,
    completion: {
      timeLimitMinutes: null,
      characterMayEnd: true,
      minTurnsBeforeEnd: 3,
      thresholds: [],
    },
  };
}

export const KnowledgeSchema = z.strictObject({
  /** Knowledge the character may draw on. */
  character: z.array(KnowledgeRefSchema).max(BUILDER_LIMITS.knowledgeBases),
  /** Reference material for the evaluator only, independent of the character's knowledge. */
  evaluator: z.array(KnowledgeRefSchema).max(BUILDER_LIMITS.knowledgeBases),
});

export const ScoringAnchorsSchema = z.strictObject({
  low: s(BUILDER_LIMITS.anchor),
  mid: s(BUILDER_LIMITS.anchor),
  high: s(BUILDER_LIMITS.anchor),
});

export const CriterionSchema = z.strictObject({
  id: ItemIdSchema,
  label: s(BUILDER_LIMITS.criterionLabel),
  description: s(BUILDER_LIMITS.criterionDescription),
  observableBehaviors: list(BUILDER_LIMITS.observableBehaviors),
  weight: intIn(1, 5),
  anchors: ScoringAnchorsSchema,
  /** Short examples of strong and weak performance (what a participant might say). */
  strongExamples: list(BUILDER_LIMITS.examples, BUILDER_LIMITS.exampleText),
  weakExamples: list(BUILDER_LIMITS.examples, BUILDER_LIMITS.exampleText),
});
export type Criterion = z.infer<typeof CriterionSchema>;

export const CriticalMistakeSchema = z.strictObject({
  id: ItemIdSchema,
  description: s(BUILDER_LIMITS.listItem),
});

/** The numeric scale criteria are scored on. The overall result is a percentage of it. */
export const EvaluationScaleSchema = z.enum(['1-4', '1-5', '0-10', '0-100']);
export type EvaluationScale = z.infer<typeof EvaluationScaleSchema>;

export function scaleRange(scale: EvaluationScale): { min: number; max: number } {
  const [min = 0, max = 100] = scale.split('-').map(Number);
  return { min, max };
}

/**
 * The scale points each anchor describes: the lower, middle and upper part of the scale
 * (1-4: 1, 2-3, 4; 1-5: 1-2, 3, 4-5; 0-10: 0-3, 4-6, 7-10; 0-100: 0-33, 34-66, 67-100).
 */
export function anchorBands(scale: EvaluationScale) {
  const { min, max } = scaleRange(scale);
  const edge = Math.floor((max - min - 1) / 3);
  return {
    low: { min, max: min + edge },
    mid: { min: min + edge + 1, max: max - edge - 1 },
    high: { min: max - edge, max },
  };
}

export const EvaluationSettingsSchema = z.strictObject({
  mode: EvaluationModeSchema,
  scale: EvaluationScaleSchema,
  /** Percentage of the scale (0-100) the overall result must reach; scored mode only. */
  passingScore: intIn(0, 100).nullable(),
  criteria: z.array(CriterionSchema).max(BUILDER_LIMITS.criteria),
  criticalMistakes: z.array(CriticalMistakeSchema).max(BUILDER_LIMITS.criticalMistakes),
});

export const AdvancedSchema = z.strictObject({
  characterInstructions: s(BUILDER_LIMITS.instructions),
  evaluatorInstructions: s(BUILDER_LIMITS.instructions),
  characterModel: ModelPreferenceSchema,
  evaluatorModel: ModelPreferenceSchema,
  maxTurns: intIn(BUILDER_LIMITS.turnsMin, BUILDER_LIMITS.turnsMax).nullable(),
  responseLength: ResponseLengthSchema,
  modality: ModalitySchema,
});

export const SimulationDefinitionSchema = z.strictObject({
  schemaVersion: z.literal(BUILDER_SCHEMA_VERSION),
  general: GeneralSchema,
  character: CharacterSchema,
  scenario: ScenarioDetailsSchema,
  behavior: BehaviorSchema,
  dynamics: DynamicsSchema,
  knowledge: KnowledgeSchema,
  evaluation: EvaluationSettingsSchema,
  advanced: AdvancedSchema,
});
export type SimulationDefinition = z.infer<typeof SimulationDefinitionSchema>;

/** A new, empty definition with sensible defaults for every setting a beginner can skip. */
export function createBlankDefinition(locale: Locale = 'he'): SimulationDefinition {
  return {
    schemaVersion: BUILDER_SCHEMA_VERSION,
    general: {
      name: '',
      description: '',
      category: 'managerial-feedback',
      audience: '',
      participantRole: '',
      objectives: [''],
      estimatedMinutes: 10,
      coverImage: 'dialogue',
      clientName: '',
      dataClassification: 'fictional',
    },
    character: {
      name: '',
      avatarTone: 'plum',
      roleTitle: '',
      background: '',
      experience: '',
      personality: '',
      motivations: '',
      concerns: '',
      communicationStyle: '',
      initialEmotion: 'calm',
      language: locale,
      openingMessage: '',
    },
    scenario: {
      context: '',
      centralConflict: '',
      participantInfo: '',
      privateInfo: '',
      expectedChallenges: [],
      boundaries: [],
      possibleOutcomes: [],
    },
    behavior: {
      difficulty: 'standard',
      emotionalTriggers: [],
      requiredBehaviors: [],
      prohibitedBehaviors: [],
      rules: [],
      disclosure: [],
      terminationConditions: [],
    },
    dynamics: defaultDynamics(),
    knowledge: { character: [], evaluator: [] },
    evaluation: {
      mode: 'scored',
      scale: '1-5',
      passingScore: 70,
      criteria: [
        {
          id: 'criterion-1',
          label: '',
          description: '',
          observableBehaviors: [],
          weight: 3,
          anchors: { low: '', mid: '', high: '' },
          strongExamples: [],
          weakExamples: [],
        },
      ],
      criticalMistakes: [],
    },
    advanced: {
      characterInstructions: '',
      evaluatorInstructions: '',
      characterModel: 'balanced',
      evaluatorModel: 'balanced',
      maxTurns: 8,
      responseLength: 'short',
      modality: 'text',
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Completeness and business rules
// ---------------------------------------------------------------------------------------------

export const DefinitionIssueCodeSchema = z.enum([
  'required',
  'minItems',
  'incompletePair',
  'duplicateId',
  'fictionalOnly',
  'voiceUnavailable',
  'disabledVariable',
  'outOfRange',
  'incompleteAnchors',
]);
export type DefinitionIssueCode = z.infer<typeof DefinitionIssueCodeSchema>;

export interface DefinitionIssue {
  /** Dotted path into the definition, e.g. `evaluation.criteria.0.label`. */
  path: string;
  section: BuilderSection;
  code: DefinitionIssueCode;
}

const blank = (value: string) => value.trim().length === 0;

/**
 * Everything that keeps a structurally valid definition from being complete. An empty list
 * means the definition is ready to rehearse and, in a later phase, to publish. Drafts with
 * issues can still be saved.
 */
export function definitionIssues(definition: SimulationDefinition): DefinitionIssue[] {
  const issues: DefinitionIssue[] = [];
  const add = (section: BuilderSection, path: string, code: DefinitionIssueCode) =>
    issues.push({ path: `${section}.${path}`, section, code });
  const requireText = (section: BuilderSection, path: string, value: string) => {
    if (blank(value)) add(section, path, 'required');
  };
  const requireItems = (section: BuilderSection, path: string, values: readonly string[]) => {
    if (values.filter((value) => !blank(value)).length === 0) add(section, path, 'minItems');
    values.forEach((value, index) => {
      if (blank(value) && values.length > 1) add(section, `${path}.${index}`, 'required');
    });
  };
  const noBlankItems = (section: BuilderSection, path: string, values: readonly string[]) =>
    values.forEach((value, index) => {
      if (blank(value)) add(section, `${path}.${index}`, 'required');
    });
  const uniqueIds = (section: BuilderSection, path: string, items: readonly { id: string }[]) => {
    const seen = new Set<string>();
    items.forEach((item, index) => {
      if (seen.has(item.id)) add(section, `${path}.${index}.id`, 'duplicateId');
      seen.add(item.id);
    });
  };

  const { general, character, scenario, behavior, evaluation, advanced } = definition;

  requireText('general', 'name', general.name);
  requireText('general', 'description', general.description);
  requireText('general', 'participantRole', general.participantRole);
  requireItems('general', 'objectives', general.objectives);
  if (general.estimatedMinutes === null) add('general', 'estimatedMinutes', 'required');
  if (general.dataClassification !== 'fictional')
    add('general', 'dataClassification', 'fictionalOnly');

  requireText('character', 'name', character.name);
  requireText('character', 'roleTitle', character.roleTitle);
  requireText('character', 'background', character.background);
  requireText('character', 'personality', character.personality);
  requireText('character', 'openingMessage', character.openingMessage);

  requireText('scenario', 'context', scenario.context);
  requireText('scenario', 'centralConflict', scenario.centralConflict);
  requireText('scenario', 'participantInfo', scenario.participantInfo);
  noBlankItems('scenario', 'expectedChallenges', scenario.expectedChallenges);
  noBlankItems('scenario', 'boundaries', scenario.boundaries);
  noBlankItems('scenario', 'possibleOutcomes', scenario.possibleOutcomes);

  noBlankItems('behavior', 'emotionalTriggers', behavior.emotionalTriggers);
  noBlankItems('behavior', 'requiredBehaviors', behavior.requiredBehaviors);
  noBlankItems('behavior', 'prohibitedBehaviors', behavior.prohibitedBehaviors);
  noBlankItems('behavior', 'terminationConditions', behavior.terminationConditions);
  behavior.rules.forEach((rule, index) => {
    if (blank(rule.when))
      add('behavior', `rules.${index}.when`, blank(rule.then) ? 'required' : 'incompletePair');
    if (blank(rule.then))
      add('behavior', `rules.${index}.then`, blank(rule.when) ? 'required' : 'incompletePair');
  });
  behavior.disclosure.forEach((stage, index) => {
    if (blank(stage.condition))
      add(
        'behavior',
        `disclosure.${index}.condition`,
        blank(stage.information) ? 'required' : 'incompletePair',
      );
    if (blank(stage.information))
      add(
        'behavior',
        `disclosure.${index}.information`,
        blank(stage.condition) ? 'required' : 'incompletePair',
      );
  });
  uniqueIds('behavior', 'rules', behavior.rules);
  uniqueIds('behavior', 'disclosure', behavior.disclosure);

  if (evaluation.criteria.length === 0) add('evaluation', 'criteria', 'minItems');
  evaluation.criteria.forEach((criterion, index) => {
    requireText('evaluation', `criteria.${index}.label`, criterion.label);
    requireText('evaluation', `criteria.${index}.description`, criterion.description);
    // Evidence-based assessment needs at least one behaviour an assessor can observe.
    requireItems(
      'evaluation',
      `criteria.${index}.observableBehaviors`,
      criterion.observableBehaviors,
    );
    noBlankItems('evaluation', `criteria.${index}.strongExamples`, criterion.strongExamples);
    noBlankItems('evaluation', `criteria.${index}.weakExamples`, criterion.weakExamples);
    // Anchors are optional, but a partial set would mislead the assessor.
    const anchors = [criterion.anchors.low, criterion.anchors.mid, criterion.anchors.high];
    const filledAnchors = anchors.filter((anchor) => !blank(anchor)).length;
    if (filledAnchors > 0 && filledAnchors < 3) {
      (['low', 'mid', 'high'] as const).forEach((band) => {
        if (blank(criterion.anchors[band]))
          add('evaluation', `criteria.${index}.anchors.${band}`, 'incompleteAnchors');
      });
    }
  });
  uniqueIds('evaluation', 'criteria', evaluation.criteria);
  evaluation.criticalMistakes.forEach((mistake, index) =>
    requireText('evaluation', `criticalMistakes.${index}.description`, mistake.description),
  );
  uniqueIds('evaluation', 'criticalMistakes', evaluation.criticalMistakes);
  if (evaluation.mode === 'scored' && evaluation.passingScore === null)
    add('evaluation', 'passingScore', 'required');

  if (advanced.maxTurns === null) add('advanced', 'maxTurns', 'required');
  if (advanced.modality === 'voice') add('advanced', 'modality', 'voiceUnavailable');

  // Dynamics are edited on the behaviour tab.
  const dynamicsIssue = (path: string, code: DefinitionIssueCode) =>
    issues.push({ path: `dynamics.${path}`, section: 'behavior', code });
  const { completion, variables } = definition.dynamics;
  const enabled = new Set(variables.filter((v) => v.enabled).map((v) => v.key));
  const seen = new Set<string>();
  completion.thresholds.forEach((threshold, index) => {
    if (!enabled.has(threshold.variable))
      dynamicsIssue(`completion.thresholds.${index}.variable`, 'disabledVariable');
    if (seen.has(threshold.id)) dynamicsIssue(`completion.thresholds.${index}.id`, 'duplicateId');
    seen.add(threshold.id);
  });
  if (advanced.maxTurns !== null && completion.minTurnsBeforeEnd > advanced.maxTurns)
    dynamicsIssue('completion.minTurnsBeforeEnd', 'outOfRange');

  return issues;
}

/**
 * The fields a rehearsal needs: who the character is, how it opens, whom it speaks to,
 * how long the conversation may run and what the evaluator assesses.
 */
const REHEARSAL_PATHS = new Set([
  'general.participantRole',
  'general.dataClassification',
  'character.name',
  'character.openingMessage',
  'advanced.maxTurns',
  'advanced.modality',
  'evaluation.criteria',
  'evaluation.passingScore',
]);

export function rehearsalIssues(definition: SimulationDefinition): DefinitionIssue[] {
  return definitionIssues(definition).filter(
    (issue) =>
      REHEARSAL_PATHS.has(issue.path) || /^evaluation\.criteria\.\d+\.(label|id)$/.test(issue.path),
  );
}

// ---------------------------------------------------------------------------------------------
// Versioned JSON import and export
// ---------------------------------------------------------------------------------------------

export const EXPORT_FORMAT = 'ngg-simulation-studio/simulation';

export const SimulationExportSchema = z.strictObject({
  format: z.literal(EXPORT_FORMAT),
  schemaVersion: z.literal(BUILDER_SCHEMA_VERSION),
  exportedAt: z.iso.datetime(),
  simulation: SimulationDefinitionSchema,
});
export type SimulationExport = z.infer<typeof SimulationExportSchema>;

export function exportDefinition(
  definition: SimulationDefinition,
  exportedAt: Date = new Date(),
): SimulationExport {
  return {
    format: EXPORT_FORMAT,
    schemaVersion: BUILDER_SCHEMA_VERSION,
    exportedAt: exportedAt.toISOString(),
    simulation: definition,
  };
}

export type ImportResult =
  | { ok: true; definition: SimulationDefinition }
  | {
      ok: false;
      reason: 'not_json' | 'wrong_format' | 'newer_version' | 'unsupported_version' | 'invalid';
      issues: { path: string; message: string }[];
    };

/** Maximum size of an import file, generously above the largest possible definition. */
export const IMPORT_MAX_BYTES = 512 * 1024;

/**
 * Upgrades older definitions to the current schema, one version at a time, so old exports,
 * stored drafts and local demo drafts keep loading. Each step accepts only the shape it
 * upgrades; anything else is left for the schema to reject.
 */
const MIGRATIONS: Readonly<Record<number, (simulation: unknown) => unknown>> = {
  // 1 -> 2: the 1-5 resistance and openness settings become state variables (dynamics).
  1: (simulation) => {
    if (typeof simulation !== 'object' || simulation === null) return simulation;
    const v1 = simulation as Record<string, unknown>;
    const behavior = { ...((v1.behavior ?? {}) as Record<string, unknown>) };
    const character = (v1.character ?? {}) as Record<string, unknown>;
    const level = (value: unknown) =>
      typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5 ? value : 3;
    const emotion = EmotionSchema.safeParse(character.initialEmotion);
    const dynamics = defaultDynamics(
      emotion.success ? emotion.data : 'calm',
      level(behavior.resistance),
      level(behavior.openness),
    );
    delete behavior.resistance;
    delete behavior.openness;
    return { ...v1, schemaVersion: 2, behavior, dynamics };
  },
  // 2 -> 3: scores keep their 0-100 meaning; criteria gain empty example lists.
  2: (simulation) => {
    if (typeof simulation !== 'object' || simulation === null) return simulation;
    const v2 = simulation as Record<string, unknown>;
    const evaluation = { ...((v2.evaluation ?? {}) as Record<string, unknown>) };
    const criteria = Array.isArray(evaluation.criteria) ? evaluation.criteria : [];
    return {
      ...v2,
      schemaVersion: 3,
      evaluation: {
        ...evaluation,
        scale: '0-100',
        criteria: criteria.map((criterion: unknown) =>
          typeof criterion === 'object' && criterion !== null
            ? { ...criterion, strongExamples: [], weakExamples: [] }
            : criterion,
        ),
      },
    };
  },
};

export type UpgradeResult =
  | { ok: true; definition: SimulationDefinition }
  | { ok: false; reason: 'newer_version' | 'unsupported_version' | 'invalid'; error?: z.ZodError };

/** A stored or imported definition of any supported version, as the current version. */
export function upgradeDefinition(value: unknown, fromVersion?: number): UpgradeResult {
  let version =
    fromVersion ??
    (typeof value === 'object' && value !== null && 'schemaVersion' in value
      ? Number((value as { schemaVersion: unknown }).schemaVersion)
      : BUILDER_SCHEMA_VERSION);
  if (!Number.isInteger(version)) return { ok: false, reason: 'invalid' };
  if (version > BUILDER_SCHEMA_VERSION) return { ok: false, reason: 'newer_version' };
  let simulation = value;
  while (version < BUILDER_SCHEMA_VERSION) {
    const migrate = MIGRATIONS[version];
    if (!migrate) return { ok: false, reason: 'unsupported_version' };
    simulation = migrate(simulation);
    version += 1;
  }
  const result = SimulationDefinitionSchema.safeParse(simulation);
  return result.success
    ? { ok: true, definition: result.data }
    : { ok: false, reason: 'invalid', error: result.error };
}

export function parseImport(text: string): ImportResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'not_json', issues: [] };
  }
  const envelope = z
    .looseObject({ format: z.string(), schemaVersion: z.number().int(), simulation: z.unknown() })
    .safeParse(json);
  if (!envelope.success || envelope.data.format !== EXPORT_FORMAT) {
    return { ok: false, reason: 'wrong_format', issues: [] };
  }
  const result = upgradeDefinition(envelope.data.simulation, envelope.data.schemaVersion);
  if (!result.ok) {
    return {
      ok: false,
      reason: result.reason,
      issues: (result.error?.issues ?? []).slice(0, 20).map((issue) => ({
        path: issue.path.map(String).join('.') || '(root)',
        message: issue.message,
      })),
    };
  }
  return { ok: true, definition: result.definition };
}

// ---------------------------------------------------------------------------------------------
// Participant projection
// ---------------------------------------------------------------------------------------------

const filled = (values: readonly string[]) => values.map((v) => v.trim()).filter(Boolean);

/**
 * What a participant would see: general details, the character's public profile, their own
 * role and briefing, objectives and criterion labels. Hidden persona fields, private
 * information, behaviour and evaluator settings are never included.
 */
export function toParticipantView(id: string, definition: SimulationDefinition): PublicSimulation {
  const { general, character, scenario, evaluation, advanced } = definition;
  return {
    id,
    category: general.category,
    locale: character.language,
    title: general.name.trim(),
    summary: general.description.trim(),
    estimatedMinutes: general.estimatedMinutes ?? 0,
    character: {
      name: character.name.trim(),
      role: character.roleTitle.trim(),
      openingLine: character.openingMessage.trim(),
      avatarTone: character.avatarTone,
    },
    learnerRole: general.participantRole.trim(),
    learnerBriefing: scenario.participantInfo.trim(),
    objectives: filled(general.objectives),
    maxTurns: advanced.maxTurns ?? BUILDER_LIMITS.turnsMin,
    criteria: evaluation.criteria
      .filter((criterion) => criterion.label.trim() !== '')
      .map((criterion) => ({ id: criterion.id, label: criterion.label.trim() })),
  };
}

/** A fresh identifier for an item inside a definition. */
export function newItemId(prefix: string, existing: readonly { id: string }[]): string {
  const taken = new Set(existing.map((item) => item.id));
  for (let n = existing.length + 1; ; n += 1) {
    const id = `${prefix}-${n}`;
    if (!taken.has(id)) return id;
  }
}
