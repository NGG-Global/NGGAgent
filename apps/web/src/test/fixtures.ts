import type {
  EvaluationResponse,
  HealthResponse,
  PublicSimulation,
  SimulationSummary,
  TurnResponse,
} from '@ngg/shared';

export const healthDemo: HealthResponse = {
  status: 'ok',
  service: 'ngg-simulation-studio-api',
  version: '0.1.0',
  mode: 'demo',
  environment: 'development',
  demoRoutesEnabled: true,
  timestamp: '2026-11-26T10:00:00.000Z',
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
      evidence: 'ציטוט: "אני מבין"',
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
