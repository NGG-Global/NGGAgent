import type {
  EvaluationResponse,
  HealthResponse,
  PublicSimulation,
  Simulation,
  SimulationDefinition,
  SimulationTemplate,
  StudioSimulationDetail,
  StudioSimulationRow,
  SimulationSummary,
  TurnResponse,
} from '@ngg/shared';
import { createBlankDefinition } from '@ngg/shared';

export const healthDemo: HealthResponse = {
  status: 'ok',
  service: 'ngg-simulation-studio-api',
  version: '0.3.0',
  mode: 'demo',
  environment: 'development',
  demoRoutesEnabled: true,
  auth: 'demo',
  database: 'not_configured',
  timestamp: '2026-11-26T10:00:00.000Z',
  providerOrder: ['mock'],
  providers: [
    {
      id: 'mock',
      kind: 'deterministic-mock',
      implemented: true,
      configured: true,
      enabled: true,
      approvedDataClasses: ['fictional', 'internal', 'personal'],
    },
    {
      id: 'gemini',
      kind: 'cloud-free-tier',
      implemented: false,
      configured: false,
      enabled: false,
      approvedDataClasses: ['fictional'],
    },
  ],
};

export const summary: SimulationSummary = {
  id: 'feedback-missed-deadlines',
  status: 'published',
  category: 'managerial-feedback',
  locale: 'he',
  title: 'שיחת משוב: עמידה בלוחות זמנים',
  summary: 'שיחת משוב עם מפתח בכיר.',
  estimatedMinutes: 10,
};

export const fullSimulation: Simulation = {
  ...summary,
  reference: 'SIM-001',
  version: 3,
  clientName: 'לקוח הדגמה א׳ (תעשייה)',
  updatedAt: '2026-11-24T09:30:00.000Z',
  dataClassification: 'fictional',
  persona: {
    name: 'יואב כהן',
    role: 'מפתח תוכנה בכיר',
    background: 'רקע לדוגמה.',
    personality: 'אישיות לדוגמה.',
    hiddenMotivation: 'מניע נסתר לדוגמה.',
    speakingStyle: 'סגנון לדוגמה.',
    openingLine: 'היי, ראיתי שנקבעה לנו פגישה. הכול בסדר?',
  },
  scenario: {
    learnerRole: 'ראש צוות הפיתוח',
    learnerBriefing: 'תדריך לדוגמה.',
    objectives: ['להקשיב ולברר את הסיבות'],
    maxTurns: 2,
  },
  rubric: {
    passingScore: 70,
    criteria: [
      { id: 'active-listening', label: 'הקשבה ואמפתיה', description: 'תיאור.', weight: 3 },
    ],
  },
};

export const studioRows: StudioSimulationRow[] = [
  {
    id: 'feedback-missed-deadlines',
    reference: 'SIM-001',
    title: 'שיחת משוב: עמידה בלוחות זמנים',
    category: 'managerial-feedback',
    status: 'published',
    clientName: 'לקוח הדגמה א׳ (תעשייה)',
    organizationId: null,
    organizationName: null,
    estimatedMinutes: 10,
    maxTurns: 2,
    criteriaCount: 1,
    revision: 3,
    updatedAt: '2026-11-24T09:30:00.000Z',
    source: 'example',
    canEdit: false,
  },
  {
    id: 'conflict-shared-resources',
    reference: 'SIM-003',
    title: 'ניהול קונפליקט: משאבי בדיקות משותפים',
    category: 'conflict-management',
    status: 'draft',
    clientName: 'לקוח הדגמה א׳ (תעשייה)',
    organizationId: null,
    organizationName: null,
    estimatedMinutes: 12,
    maxTurns: 8,
    criteriaCount: 3,
    revision: 1,
    updatedAt: '2026-11-25T16:40:00.000Z',
    source: 'example',
    canEdit: false,
  },
];

/** A complete, fictional builder definition. */
export function completeDefinition(): SimulationDefinition {
  const definition = createBlankDefinition('he');
  definition.general.name = 'שיחת משוב לדוגמה';
  definition.general.description = 'תיאור לדוגמה.';
  definition.general.participantRole = 'ראש הצוות';
  definition.general.objectives = ['להקשיב ולברר את הסיבות'];
  definition.character.name = 'דנה אורן';
  definition.character.roleTitle = 'רכזת תפעול';
  definition.character.background = 'רקע לדוגמה.';
  definition.character.personality = 'אישיות לדוגמה.';
  definition.character.openingMessage = 'ראיתי שקבעת לנו פגישה.';
  definition.scenario.context = 'הקשר לדוגמה.';
  definition.scenario.centralConflict = 'קונפליקט לדוגמה.';
  definition.scenario.participantInfo = 'תדריך לדוגמה.';
  definition.evaluation.criteria = [
    {
      id: 'listening',
      label: 'הקשבה',
      description: 'תיאור.',
      observableBehaviors: ['שואל שאלה פתוחה'],
      weight: 3,
      anchors: { low: '', mid: '', high: '' },
      strongExamples: [],
      weakExamples: [],
    },
  ];
  return definition;
}

export const exampleDetail: StudioSimulationDetail = {
  simulation: studioRows[0] as StudioSimulationRow,
  definition: completeDefinition(),
};

export const templates: SimulationTemplate[] = [
  { id: 'defensive-employee-feedback', definition: completeDefinition() },
];

export const publicSimulation: PublicSimulation = {
  id: 'feedback-missed-deadlines',
  category: 'managerial-feedback',
  locale: 'he',
  title: 'שיחת משוב: עמידה בלוחות זמנים',
  summary: 'שיחת משוב עם מפתח בכיר.',
  estimatedMinutes: 10,
  character: {
    name: 'יואב כהן',
    role: 'מפתח תוכנה בכיר',
    openingLine: 'היי, ראיתי שנקבעה לנו פגישה. הכול בסדר?',
  },
  learnerRole: 'ראש צוות הפיתוח',
  learnerBriefing: 'תדריך לדוגמה.',
  objectives: ['להקשיב ולברר את הסיבות'],
  maxTurns: 2,
  criteria: [{ id: 'active-listening', label: 'הקשבה ואמפתיה' }],
};

export const turn: TurnResponse = {
  reply: 'אני מבין למה זה מטריד.',
  characterState: 'neutral',
  turnIndex: 1,
  turnsRemaining: 1,
  generation: {
    mode: 'demo',
    provider: 'mock',
    model: 'ngg-mock-deterministic-v1',
    simulated: true,
  },
};

export const evaluation: EvaluationResponse = {
  schemaVersion: 2,
  evaluatorVersion: 'evaluator-2026.11-2',
  mode: 'scored',
  scale: { min: 1, max: 5 },
  overall: {
    status: 'assessed',
    score: 75,
    passingScore: 70,
    passed: true,
    assessedCriteria: 1,
    totalCriteria: 1,
  },
  criteria: [
    {
      criterionId: 'active-listening',
      label: 'הקשבה ואמפתיה',
      weight: 3,
      status: 'assessed',
      notAssessableReason: null,
      score: 4,
      explanation: 'המשתתף שיקף את מה שנשמע לפני שהציע פתרון.',
      excerpts: [{ n: 2, quote: 'אני מבין' }],
      reviewed: false,
    },
  ],
  criticalMistakes: [],
  strengths: ['הקשבה ואמפתיה: ניכרה עבודה טובה בתחום הזה.'],
  improvements: [],
  alternatives: [
    {
      n: 2,
      original: 'אני מבין',
      suggested: 'אני מבין שזה מתסכל. מה היה הכי קשה?',
      reason: 'שיקוף עם שאלה פתוחה מזמין לשתף.',
    },
  ],
  nextSteps: ['לשאול שאלה פתוחה אחת לפני כל הצעה לפתרון.'],
  limitations: ['השיחה הייתה קצרה.'],
  summary: 'בסיס סביר.',
  evidenceRemoved: false,
  review: null,
  generation: {
    mode: 'demo',
    provider: 'mock',
    model: 'ngg-mock-deterministic-v1',
    simulated: true,
  },
};
