import type { KnowledgeBaseOption } from '@ngg/shared';

/**
 * Fictional knowledge bases offered by the builder in demo mode. They match the labelled
 * sample data on the knowledge page; documents and retrieval arrive with the knowledge phase.
 */
export const DEMO_KNOWLEDGE_BASES: readonly KnowledgeBaseOption[] = [
  {
    id: 'kb-feedback-policy',
    name: 'מדיניות משוב והערכת ביצועים',
    description: 'נוהל המשוב השנתי ושיחות ההערכה (הדגמה)',
    documentCount: 6,
  },
  {
    id: 'kb-dev-roles',
    name: 'תיאורי תפקידים בצוותי פיתוח',
    description: 'תיאורי תפקידים ומסלולי קידום (הדגמה)',
    documentCount: 4,
  },
  {
    id: 'kb-b2b-service',
    name: 'נוהלי שירות ללקוחות עסקיים',
    description: 'נוהלי טיפול בפניות והסלמה (הדגמה)',
    documentCount: 9,
  },
];
