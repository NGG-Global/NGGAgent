import { createBlankDefinition, defaultDynamics } from '@ngg/shared';
import type { SimulationDefinition } from '@ngg/shared';

/**
 * Audience-separated projections of a definition, stored with each published version.
 *
 * Both are complete SimulationDefinition documents, so each engine runs unchanged, but every
 * field meant for the other audience is blank: the character projection has no criteria,
 * anchors, critical mistakes or evaluator instructions and knowledge; the evaluator projection
 * has no hidden persona, private information, behaviour, dynamics or character knowledge.
 * Creator-only fields (client name) are in neither.
 */

export function characterProjection(definition: SimulationDefinition): SimulationDefinition {
  const blank = createBlankDefinition(definition.character.language);
  return {
    ...structuredClone(definition),
    general: { ...structuredClone(definition.general), clientName: '' },
    knowledge: { character: [...definition.knowledge.character], evaluator: [] },
    evaluation: { ...blank.evaluation, mode: 'qualitative', passingScore: null, criteria: [] },
    advanced: {
      ...structuredClone(definition.advanced),
      evaluatorInstructions: '',
      evaluatorModel: blank.advanced.evaluatorModel,
    },
  };
}

export function evaluatorProjection(definition: SimulationDefinition): SimulationDefinition {
  const blank = createBlankDefinition(definition.character.language);
  const { character, scenario } = definition;
  return {
    ...blank,
    general: { ...structuredClone(definition.general), clientName: '' },
    character: {
      ...blank.character,
      // Public profile only: what a participant also sees.
      name: character.name,
      avatarTone: character.avatarTone,
      roleTitle: character.roleTitle,
      language: character.language,
      openingMessage: character.openingMessage,
    },
    scenario: { ...blank.scenario, participantInfo: scenario.participantInfo },
    dynamics: defaultDynamics(),
    knowledge: { character: [], evaluator: [...definition.knowledge.evaluator] },
    evaluation: structuredClone(definition.evaluation),
    advanced: {
      ...blank.advanced,
      evaluatorInstructions: definition.advanced.evaluatorInstructions,
      evaluatorModel: definition.advanced.evaluatorModel,
      maxTurns: definition.advanced.maxTurns,
      responseLength: definition.advanced.responseLength,
    },
  };
}
