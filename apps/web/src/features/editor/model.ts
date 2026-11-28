import { definitionIssues } from '@ngg/shared';
import type { BuilderSection, DefinitionIssue, SimulationDefinition } from '@ngg/shared';
import type { MessageKey } from '../../i18n/types';

export type EditorTab = BuilderSection | 'preview';

export const EDITOR_TABS: readonly EditorTab[] = [
  'general',
  'character',
  'scenario',
  'behavior',
  'knowledge',
  'evaluation',
  'advanced',
  'preview',
];

/** Stable DOM id for a definition path, used to move focus to a field. */
export const fieldId = (path: string) => `field-${path.replace(/\./g, '-')}`;

export function issuesByPath(definition: SimulationDefinition): Map<string, DefinitionIssue> {
  return new Map(definitionIssues(definition).map((issue) => [issue.path, issue]));
}

/** The item at an index of a list being edited; the index always comes from that list. */
export function at<T>(list: T[], index: number): T {
  const item = list[index];
  if (item === undefined) throw new Error(`No item at ${index}`);
  return item;
}

/** Returns a copy of the definition with one change applied. */
export function produce(
  definition: SimulationDefinition,
  mutate: (draft: SimulationDefinition) => void,
): SimulationDefinition {
  const next = structuredClone(definition);
  mutate(next);
  return next;
}

type Translate = (key: MessageKey, params?: Readonly<Record<string, string | number>>) => string;

const FIELD_LABELS: Readonly<Record<string, MessageKey>> = {
  'general.name': 'editor.general.name',
  'general.description': 'editor.general.description',
  'general.participantRole': 'editor.general.participantRole',
  'general.objectives': 'editor.general.objectives',
  'general.estimatedMinutes': 'editor.general.minutes',
  'general.dataClassification': 'editor.general.dataClass',
  'character.name': 'editor.character.name',
  'character.roleTitle': 'editor.character.roleTitle',
  'character.background': 'editor.character.background',
  'character.personality': 'editor.character.personality',
  'character.openingMessage': 'editor.character.opening',
  'scenario.context': 'editor.scenario.context',
  'scenario.centralConflict': 'editor.scenario.conflict',
  'scenario.participantInfo': 'editor.scenario.participantInfo',
  'evaluation.criteria': 'editor.evaluation.criteria',
  'evaluation.passingScore': 'editor.evaluation.passing',
  'advanced.maxTurns': 'editor.advanced.maxTurns',
  'advanced.modality': 'editor.advanced.modality',
};

const LIST_LABELS: Readonly<
  Record<string, { noun: MessageKey; part?: Record<string, MessageKey> }>
> = {
  'general.objectives': { noun: 'editor.general.objective' },
  'scenario.expectedChallenges': { noun: 'editor.scenario.challenge' },
  'scenario.boundaries': { noun: 'editor.scenario.boundary' },
  'scenario.possibleOutcomes': { noun: 'editor.scenario.outcome' },
  'behavior.emotionalTriggers': { noun: 'editor.behavior.trigger' },
  'behavior.requiredBehaviors': { noun: 'editor.behavior.behavior' },
  'behavior.prohibitedBehaviors': { noun: 'editor.behavior.behavior' },
  'behavior.terminationConditions': { noun: 'editor.behavior.conditionNoun' },
  'behavior.rules': {
    noun: 'editor.behavior.rule',
    part: { when: 'editor.behavior.when', then: 'editor.behavior.then' },
  },
  'behavior.disclosure': {
    noun: 'editor.behavior.stage',
    part: { condition: 'editor.behavior.condition', information: 'editor.behavior.information' },
  },
  'evaluation.criteria': {
    noun: 'editor.evaluation.criterion',
    part: {
      label: 'editor.evaluation.label',
      description: 'editor.evaluation.description',
      id: 'editor.evaluation.label',
      observableBehaviors: 'editor.evaluation.behaviors',
      anchors: 'editor.evaluation.anchors',
      strongExamples: 'editor.evaluation.strongExamples',
      weakExamples: 'editor.evaluation.weakExamples',
    },
  },
  'evaluation.criticalMistakes': {
    noun: 'editor.evaluation.mistake',
    part: { description: 'editor.evaluation.mistake' },
  },
};

/** A readable name for the field at a path, e.g. "Criterion 2: Criterion name". */
export function fieldLabel(path: string, t: Translate): string {
  const direct = FIELD_LABELS[path];
  if (direct) return t(direct);
  const match = /^([a-z]+\.[a-zA-Z]+)\.(\d+)(?:\.([a-zA-Z]+))?/.exec(path);
  if (match) {
    const [, list = '', index = '0', part] = match;
    const labels = LIST_LABELS[list];
    if (labels) {
      const item = t('editor.list.item', { noun: t(labels.noun), n: Number(index) + 1 });
      const partKey = part ? labels.part?.[part] : undefined;
      return partKey ? `${item}: ${t(partKey)}` : item;
    }
  }
  return path;
}
