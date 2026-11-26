/**
 * SAMPLE DATA. Fictional records that illustrate modules whose backend does not exist yet
 * (knowledge bases, workshops, analytics). Every screen that renders them shows a
 * "Sample data" tag. No real client, participant or employee data may be added here.
 */
export interface SampleKnowledgeBase {
  id: string;
  name: string;
  clientName: string;
  documents: number;
  linkedSimulations: number;
  sizeBytes: number;
  updatedAt: string;
  status: 'ready' | 'processing' | 'pending' | 'failed';
}

export const SAMPLE_KNOWLEDGE_BASES: readonly SampleKnowledgeBase[] = [
  {
    id: 'kb-feedback-policy',
    name: 'מדיניות משוב והערכת ביצועים',
    clientName: 'לקוח הדגמה א׳ (תעשייה)',
    documents: 6,
    linkedSimulations: 2,
    sizeBytes: 4_300_000,
    updatedAt: '2026-11-23T10:15:00.000Z',
    status: 'ready',
  },
  {
    id: 'kb-dev-roles',
    name: 'תיאורי תפקידים בצוותי פיתוח',
    clientName: 'לקוח הדגמה א׳ (תעשייה)',
    documents: 4,
    linkedSimulations: 1,
    sizeBytes: 1_250_000,
    updatedAt: '2026-11-21T08:40:00.000Z',
    status: 'ready',
  },
  {
    id: 'kb-b2b-service',
    name: 'נוהלי שירות ללקוחות עסקיים',
    clientName: 'לקוח הדגמה ב׳ (שירותים)',
    documents: 9,
    linkedSimulations: 1,
    sizeBytes: 7_900_000,
    updatedAt: '2026-11-25T13:05:00.000Z',
    status: 'processing',
  },
  {
    id: 'kb-logistics-terms',
    name: 'מילון מונחים: לוגיסטיקה ושרשרת אספקה',
    clientName: 'לקוח הדגמה ב׳ (שירותים)',
    documents: 2,
    linkedSimulations: 0,
    sizeBytes: 380_000,
    updatedAt: '2026-11-12T09:00:00.000Z',
    status: 'ready',
  },
  {
    id: 'kb-conflict-cases',
    name: 'מקרי בוחן בניהול קונפליקטים',
    clientName: 'לקוח הדגמה א׳ (תעשייה)',
    documents: 3,
    linkedSimulations: 0,
    sizeBytes: 2_100_000,
    updatedAt: '2026-11-25T17:20:00.000Z',
    status: 'failed',
  },
];

export interface SampleWorkshop {
  id: string;
  reference: string;
  name: string;
  clientName: string;
  simulationTitle: string;
  startsAt: string;
  enrolled: number;
  capacity: number;
  status: 'scheduled' | 'live' | 'completed';
}

export const SAMPLE_WORKSHOPS: readonly SampleWorkshop[] = [
  {
    id: 'ws-17',
    reference: 'WS-017',
    name: 'מנהלים חדשים, מחזור ד׳',
    clientName: 'לקוח הדגמה א׳ (תעשייה)',
    simulationTitle: 'שיחת משוב: עמידה בלוחות זמנים',
    startsAt: '2026-11-26T09:00:00.000Z',
    enrolled: 8,
    capacity: 8,
    status: 'live',
  },
  {
    id: 'ws-18',
    reference: 'WS-018',
    name: 'מוקד עסקי, צוות צפון',
    clientName: 'לקוח הדגמה ב׳ (שירותים)',
    simulationTitle: 'שירות לקוחות: הזמנה שהתעכבה',
    startsAt: '2026-11-30T07:30:00.000Z',
    enrolled: 6,
    capacity: 10,
    status: 'scheduled',
  },
  {
    id: 'ws-19',
    reference: 'WS-019',
    name: 'ראשי צוותים, הנדסה',
    clientName: 'לקוח הדגמה א׳ (תעשייה)',
    simulationTitle: 'שיחת משוב: עמידה בלוחות זמנים',
    startsAt: '2026-12-02T12:00:00.000Z',
    enrolled: 14,
    capacity: 16,
    status: 'scheduled',
  },
  {
    id: 'ws-20',
    reference: 'WS-020',
    name: 'מוקד עסקי, צוות מרכז',
    clientName: 'לקוח הדגמה ב׳ (שירותים)',
    simulationTitle: 'שירות לקוחות: הזמנה שהתעכבה',
    startsAt: '2026-12-08T08:00:00.000Z',
    enrolled: 3,
    capacity: 8,
    status: 'scheduled',
  },
  {
    id: 'ws-15',
    reference: 'WS-015',
    name: 'מנהלים חדשים, מחזור ג׳',
    clientName: 'לקוח הדגמה א׳ (תעשייה)',
    simulationTitle: 'שיחת משוב: עמידה בלוחות זמנים',
    startsAt: '2026-11-17T09:00:00.000Z',
    enrolled: 7,
    capacity: 8,
    status: 'completed',
  },
  {
    id: 'ws-16',
    reference: 'WS-016',
    name: 'מוקד עסקי, צוות דרום',
    clientName: 'לקוח הדגמה ב׳ (שירותים)',
    simulationTitle: 'שירות לקוחות: הזמנה שהתעכבה',
    startsAt: '2026-11-19T07:30:00.000Z',
    enrolled: 9,
    capacity: 10,
    status: 'completed',
  },
];

/** Recommended ceiling for simultaneous participants on free AI tiers (see ARCHITECTURE.md, capacity). */
export const FREE_TIER_CONCURRENCY_LIMIT = 8;

export interface SampleAnalytics {
  summary: { sessions: number; average: number; passRate: number; medianMinutes: number };
  previous: { sessions: number; average: number; passRate: number; medianMinutes: number };
  trend: { week: string; value: number }[];
  criteria: { id: string; label: string; value: number }[];
  distribution: { bucket: string; value: number }[];
  recent: { id: string; participant: string; date: string; score: number }[];
  target: number;
}

const CRITERIA: Record<string, { id: string; label: string }[]> = {
  'feedback-missed-deadlines': [
    { id: 'specific-feedback', label: 'משוב ספציפי והתנהגותי' },
    { id: 'active-listening', label: 'הקשבה ואמפתיה' },
    { id: 'open-questions', label: 'שאלות פתוחות' },
    { id: 'next-steps', label: 'הסכמות להמשך' },
  ],
  'service-delayed-order': [
    { id: 'acknowledgement', label: 'הכרה בתסכול' },
    { id: 'accurate-information', label: 'אחריות ומידע מדויק' },
    { id: 'solution-commitment', label: 'פתרון ומחויבות' },
  ],
};

export const ANALYTICS_SIMULATIONS = [
  { id: 'feedback-missed-deadlines', title: 'שיחת משוב: עמידה בלוחות זמנים' },
  { id: 'service-delayed-order', title: 'שירות לקוחות: הזמנה שהתעכבה' },
] as const;

export type AnalyticsPeriod = 'last30' | 'last90' | 'all';

/** Small deterministic PRNG so the same filters always show the same sample figures. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedOf(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 0;
}

export function sampleAnalytics(simulationId: string, period: AnalyticsPeriod): SampleAnalytics {
  const random = mulberry32(seedOf(`${simulationId}:${period}`));
  const weeks = period === 'last30' ? 5 : period === 'last90' ? 12 : 16;
  const scale = period === 'last30' ? 1 : period === 'last90' ? 2.6 : 3.4;
  const base = simulationId === 'service-delayed-order' ? 66 : 61;

  // Weeks start on Sunday, as in Israel; the most recent full week starts on 22 Nov 2026.
  const lastWeekStart = Date.UTC(2026, 10, 22);
  const trend = Array.from({ length: weeks }, (_, index) => ({
    week: new Date(lastWeekStart - (weeks - 1 - index) * 7 * 86_400_000).toISOString(),
    value: Math.round(Math.min(92, base + index * (14 / weeks) + (random() - 0.5) * 8)),
  }));
  const criteria = (CRITERIA[simulationId] ?? []).map((criterion, index) => ({
    ...criterion,
    value: Math.round(base + 4 + (index % 2 === 0 ? 8 : -6) + (random() - 0.5) * 10),
  }));
  const sessions = Math.round(46 * scale + random() * 10);
  const buckets = ['0-49', '50-59', '60-69', '70-79', '80-89', '90-100'];
  const weights = [0.06, 0.14, 0.27, 0.31, 0.17, 0.05];
  const distribution = buckets.map((bucket, index) => ({
    bucket,
    value: Math.max(0, Math.round(sessions * (weights[index] ?? 0) + (random() - 0.5) * 4)),
  }));
  const average = Math.round(trend.reduce((sum, point) => sum + point.value, 0) / trend.length);
  const recent = Array.from({ length: 6 }, (_, index) => ({
    id: `s-${index}`,
    participant: `P-${String(140 - index * 3).padStart(3, '0')}`,
    date: new Date(Date.UTC(2026, 10, 25 - index * 2, 9 + index)).toISOString(),
    score: Math.round(base + 6 + (random() - 0.5) * 34),
  }));

  return {
    summary: {
      sessions,
      average,
      passRate: 0.52 + random() * 0.12,
      medianMinutes: 9 + Math.round(random() * 3),
    },
    previous: {
      sessions: Math.round(sessions * 0.82),
      average: average - 3,
      passRate: 0.48,
      medianMinutes: 11,
    },
    trend,
    criteria,
    distribution,
    recent,
    target: 70,
  };
}
