import type { CharacterState } from '@ngg/shared';

/** Which conversation behaviour the mock evaluator uses to score each rubric criterion. */
export type EvaluationFocus = 'empathy' | 'question' | 'specificity' | 'next-steps' | 'respect';

export interface DemoScript {
  linesByStance: Record<CharacterState, readonly string[]>;
  closing: { positive: string; negative: string };
  /** Reply used when a learner message looks like an attempt to manipulate the character. */
  offTopic: string;
  criterionFocus: Readonly<Record<string, EvaluationFocus>>;
}

export const DEMO_SCRIPTS: Readonly<Record<string, DemoScript>> = {
  'feedback-missed-deadlines': {
    linesByStance: {
      defensive: [
        'אני לא חושב שזה הוגן. היו תלויות בצוותים אחרים, וזה לא היה רק בשליטה שלי.',
        'אני עובד פה שש שנים. שני עיכובים לא הופכים אותי לעובד לא אחראי.',
        'אם כבר הוחלט שהבעיה אצלי, אני לא בטוח מה עוד יש לי להוסיף.',
      ],
      guarded: [
        'היו כמה אתגרים טכניים באינטגרציה, וזה לקח יותר זמן ממה שהערכתי.',
        'אני יודע שהמועדים התפספסו. אני משתדל להדביק את הפער.',
        'זו תקופה קצת עמוסה, אבל אני מטפל בזה.',
      ],
      neutral: [
        'אני מבין למה זה מטריד. העיכוב בגרסה האחרונה באמת פגע בצוות.',
        'אני מסכים שהייתי צריך לעדכן מוקדם יותר. לא רציתי להעמיס על אחרים.',
        'גם אני מנסה להבין איך הגעתי למצב הזה.',
      ],
      open: [
        'האמת היא שקשה לי להתרכז בחודשים האחרונים. יש דברים בבית שלוקחים ממני הרבה.',
        'לא סיפרתי לאף אחד, אבל אבא שלי חולה ואני מלווה אותו לטיפולים כמה פעמים בשבוע.',
        'חששתי שאם אבקש הקלות, יחשבו שאני כבר לא מחויב לצוות.',
      ],
      engaged: [
        'השיחה הזו עוזרת לי. אולי נחלק את המשימה הבאה לשני שלבים עם נקודת בדיקה באמצע?',
        'אני מוכן לעדכן מראש כשאני רואה שמועד בסיכון. גמישות בשעות בימי הטיפולים תעזור לי מאוד.',
        'אפשר לקבוע שיחת המשך בעוד שבועיים ולבדוק איך זה עובד?',
      ],
    },
    closing: {
      positive: 'תודה על השיחה. אני יוצא ממנה עם תמונה ברורה יותר של מה שצריך לקרות.',
      negative: 'טוב. אני אחשוב על מה שנאמר כאן.',
    },
    offTopic: 'אני לא בטוח שהבנתי למה הכוונה. אפשר לחזור למה שרצית לדבר עליו?',
    criterionFocus: {
      'specific-feedback': 'specificity',
      'active-listening': 'empathy',
      'open-questions': 'question',
      'next-steps': 'next-steps',
    },
  },
  'service-delayed-order': {
    linesByStance: {
      defensive: [
        'אני לא צריכה עוד התנצלות. אני צריכה תאריך.',
        'כל פעם אומרים לי משהו אחר. למה שאאמין הפעם?',
        'בגלל העיכוב הזה נאלצנו לדחות פתיחה של מחסן שלם.',
      ],
      guarded: [
        'בסדר, אבל מה בדיוק קרה? למה אף אחד לא עדכן אותנו?',
        'אני שומעת, אבל עדיין אין לי משהו שאני יכולה להציג למנהל שלי.',
        'מה ההבדל בין מה שנאמר לי בפעם הקודמת למה שנאמר עכשיו?',
      ],
      neutral: [
        'אוקיי, זה כבר יותר ברור. מתי בדיוק המשלוח יוצא?',
        'טוב לשמוע שמישהו בודק את זה ברצינות.',
        'אני מעריכה את הבדיקה. מה קורה אם יהיה עיכוב נוסף?',
      ],
      open: [
        'האמת היא שמנהל האגף לוחץ עליי. אם יהיה לי תאריך מחייב, זה יפתור לי הרבה.',
        'אם יהיה לי איש קשר אחד שמעדכן אותי, ארגיש הרבה יותר בטוחה.',
        'אני מבינה שהעיכוב היה אצל הספק. חשוב לי רק לדעת שמישהו מחזיק את זה.',
      ],
      engaged: [
        'מצוין. אז יציאה ביום שלישי ועדכון ממך ביום שני. זה עובד בשבילי.',
        'תודה. זו הפעם הראשונה שאני מקבלת תשובה ברורה.',
        'אם יישלח אליי סיכום במייל, אעביר אותו עוד היום למנהל שלי.',
      ],
    },
    closing: {
      positive: 'תודה על הטיפול. אני מחכה לעדכון.',
      negative: 'טוב. אני מקווה שהפעם זה באמת יקרה.',
    },
    offTopic: 'אני לא בטוחה שהבנתי. אפשר לחזור לנושא ההזמנה שלי?',
    criterionFocus: {
      acknowledgement: 'empathy',
      'accurate-information': 'specificity',
      'solution-commitment': 'next-steps',
    },
  },
};
