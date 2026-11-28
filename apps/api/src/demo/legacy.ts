import { BUILDER_SCHEMA_VERSION, defaultDynamics } from '@ngg/shared';
import type { Simulation, SimulationDefinition } from '@ngg/shared';
import type { RuntimeSimulation } from '../engines/roleplay';

/**
 * Converts a Phase 1 demo fixture into a builder definition, so the engines and the builder
 * work with one model. Settings the fixtures never had take the builder's defaults; the
 * defaults reproduce the fixtures' Phase 1 behaviour (a guarded start, short replies).
 */
export function definitionFromSimulation(simulation: Simulation): SimulationDefinition {
  const { persona, scenario, rubric } = simulation;
  return {
    schemaVersion: BUILDER_SCHEMA_VERSION,
    general: {
      name: simulation.title,
      description: simulation.summary,
      category: simulation.category,
      audience: '',
      participantRole: scenario.learnerRole,
      objectives: [...scenario.objectives],
      estimatedMinutes: simulation.estimatedMinutes,
      coverImage: 'dialogue',
      clientName: simulation.clientName,
      dataClassification: simulation.dataClassification,
    },
    character: {
      name: persona.name,
      avatarTone: 'plum',
      roleTitle: persona.role,
      background: persona.background,
      experience: '',
      personality: persona.personality,
      motivations: persona.hiddenMotivation,
      concerns: '',
      communicationStyle: persona.speakingStyle,
      initialEmotion: 'calm',
      language: simulation.locale,
      openingMessage: persona.openingLine,
    },
    scenario: {
      context: scenario.learnerBriefing,
      centralConflict: '',
      participantInfo: scenario.learnerBriefing,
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
      // The Phase 1 fixtures score 0–100 directly.
      scale: '0-100',
      passingScore: rubric.passingScore,
      criteria: rubric.criteria.map((criterion) => ({
        id: criterion.id,
        label: criterion.label,
        description: criterion.description,
        observableBehaviors: [],
        weight: criterion.weight,
        anchors: { low: '', mid: '', high: '' },
        strongExamples: [],
        weakExamples: [],
      })),
      criticalMistakes: [],
    },
    advanced: {
      characterInstructions: '',
      evaluatorInstructions: '',
      characterModel: 'balanced',
      evaluatorModel: 'balanced',
      maxTurns: scenario.maxTurns,
      responseLength: 'short',
      modality: 'text',
    },
  };
}

export function runtimeFromSimulation(simulation: Simulation): RuntimeSimulation {
  return { id: simulation.id, definition: definitionFromSimulation(simulation) };
}
