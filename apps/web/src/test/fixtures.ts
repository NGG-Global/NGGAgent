import type {
  EvaluationResponse,
  HealthResponse,
  PublicSimulation,
  Simulation,
  StudioSimulationSummary,
  SimulationSummary,
  TurnResponse,
} from '@ngg/shared';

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

export const studioRows: StudioSimulationSummary[] = [
  {
    ...summary,
    reference: 'SIM-001',
    version: 3,
    clientName: 'לקוח הדגמה א׳ (תעשייה)',
    updatedAt: '2026-11-24T09:30:00.000Z',
    maxTurns: 2,
    criteriaCount: 1,
    dataClassification: 'fictional',
  },
  {
    id: 'conflict-shared-resources',
    status: 'draft',
    category: 'conflict-management',
    locale: 'he',
    title: 'ניהול קונפליקט: משאבי בדיקות משותפים',
    summary: 'טיוטה לדוגמה.',
    estimatedMinutes: 12,
    reference: 'SIM-003',
    version: 1,
    clientName: 'לקוח הדגמה א׳ (תעשייה)',
    updatedAt: '2026-11-25T16:40:00.000Z',
    maxTurns: 8,
    criteriaCount: 3,
    dataClassification: 'fictional',
  },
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
  criteria: [
    {
      criterionId: 'active-listening',
      score: 75,
      evidence: '"אני מבין"',
      evidenceRefs: [2],
      suggestion: 'כדאי לשקף רגשות.',
    },
  ],
  summary: 'בסיס סביר.',
  strengths: ['הקשבה ואמפתיה: ניכרה עבודה טובה בתחום הזה.'],
  improvements: [],
  overallScore: 75,
  passingScore: 70,
  passed: true,
  generation: {
    mode: 'demo',
    provider: 'mock',
    model: 'ngg-mock-deterministic-v1',
    simulated: true,
  },
};
