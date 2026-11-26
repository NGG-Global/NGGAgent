import type { Simulation } from '@ngg/shared';

/**
 * Demo catalogue. Every name, organisation and event here is fictional, and no real
 * employee or client data may be added to this file.
 */
export const DEMO_SIMULATIONS = [
  {
    id: 'feedback-missed-deadlines',
    version: 1,
    status: 'published',
    category: 'managerial-feedback',
    locale: 'he',
    title: 'שיחת משוב: עמידה בלוחות זמנים',
    summary:
      'שיחת משוב עם מפתח בכיר שהחמיץ שני מועדי מסירה ברבעון האחרון. המטרה: לתת משוב ענייני, להבין את הסיבות ולהגיע להסכמות להמשך.',
    estimatedMinutes: 10,
    dataClassification: 'fictional',
    persona: {
      name: 'יואב כהן',
      role: 'מפתח תוכנה בכיר, שש שנים בחברה',
      background:
        'מפתח מוערך עם ידע רב במערכות הליבה. ברבעון האחרון החמיץ שני מועדי מסירה, ובפגישות הצוות הוא נראה מרוחק. בעבר היה מהראשונים להתנדב לעזור לאחרים.',
      personality:
        'מקצועי וגאה בעבודתו. נוטה להתגונן כשהוא מרגיש שמאשימים אותו, ונפתח כשמגלים כלפיו סקרנות אמיתית וכבוד.',
      hiddenMotivation:
        'בחודשים האחרונים הוא מלווה את אביו החולה לטיפולים ומתבייש לבקש הקלות. הוא חושש שאם יספר, יחשבו שהוא כבר לא מחויב לצוות.',
      speakingStyle:
        'משפטים קצרים וענייניים. בתחילת השיחה מתגונן ומסביר קשיים טכניים; ככל שהאמון גדל, מדבר בגלוי ובחום.',
      openingLine: 'היי, ראיתי שנקבעה לנו פגישה. הכול בסדר?',
    },
    scenario: {
      learnerRole: 'ראש צוות הפיתוח',
      learnerBriefing:
        'יואב הוא מפתח בכיר בצוות. ברבעון האחרון הוא החמיץ שני מועדי מסירה, ואחד מהם עיכב שחרור גרסה ללקוח. עד לאחרונה הוא נחשב לאחד האנשים האמינים בצוות. נקבעה איתו שיחה אישית כדי לתת משוב ולהבין מה קורה.',
      objectives: [
        'לתאר את ההתנהגות ואת השפעתה באופן ספציפי ולא שיפוטי',
        'להקשיב ולברר את הסיבות בעזרת שאלות פתוחות',
        'לשמור על כבוד ועל אמון לאורך השיחה',
        'להגיע להסכמה על צעדים מוגדרים להמשך',
      ],
      maxTurns: 8,
    },
    rubric: {
      passingScore: 70,
      criteria: [
        {
          id: 'specific-feedback',
          label: 'משוב ספציפי והתנהגותי',
          description:
            "האם המשוב מתאר אירועים, התנהגות והשפעה קונקרטיים, בלי הכללות כמו 'תמיד' או 'אף פעם' ובלי תיוג אישי?",
          weight: 3,
        },
        {
          id: 'active-listening',
          label: 'הקשבה ואמפתיה',
          description:
            'האם יש הכרה ברגשות ובנקודת המבט של העובד, ושיקוף והקשבה לפני מעבר לפתרונות?',
          weight: 3,
        },
        {
          id: 'open-questions',
          label: 'שאלות פתוחות',
          description: 'האם נשאלו שאלות פתוחות שאפשרו לעובד להסביר את הסיבות במילים שלו?',
          weight: 2,
        },
        {
          id: 'next-steps',
          label: 'הסכמות להמשך',
          description: 'האם השיחה הסתיימה בצעדים מוגדרים, במועדים ובתמיכה מוסכמת?',
          weight: 2,
        },
      ],
    },
  },
  {
    id: 'service-delayed-order',
    version: 1,
    status: 'published',
    category: 'customer-service',
    locale: 'he',
    title: 'שירות לקוחות: הזמנה שהתעכבה',
    summary:
      'מנהלת רכש של לקוח עסקי פונה בכעס אחרי שמשלוח ציוד קריטי התעכב בשבוע. המטרה: להכיר בתסכול, לקחת אחריות ולהציע פתרון מעשי עם מועד מחייב.',
    estimatedMinutes: 8,
    dataClassification: 'fictional',
    persona: {
      name: 'מיכל אברהם',
      role: 'מנהלת רכש בחברת לוגיסטיקה (לקוח עסקי)',
      background:
        'הזמינה עשרה מסופי סריקה לקראת פתיחת מחסן חדש. המשלוח התעכב בשבוע והפתיחה נדחתה. זו הפנייה השלישית שלה בנושא.',
      personality:
        'ישירה ועניינית, חסרת סבלנות להתנצלויות כלליות. מעריכה לקיחת אחריות ועמידה במועדים.',
      hiddenMotivation:
        'מנהל האגף שלה לוחץ עליה, והיא צריכה תשובה ברורה עם תאריך כדי להציג לו. היא תירגע אם תקבל מועד מחייב ואיש קשר קבוע.',
      speakingStyle: 'חדה וקצרה בהתחלה, ומתרככת כשהיא מקבלת התייחסות עניינית ומחויבות ברורה.',
      openingLine:
        'זו הפעם השלישית שאני פונה אליכם. אני רוצה לדעת מתי המסופים מגיעים, ואני רוצה תאריך אמיתי.',
    },
    scenario: {
      learnerRole: 'מוקד שירות הלקוחות העסקיים',
      learnerBriefing:
        'מיכל היא מנהלת רכש אצל לקוח עסקי. ההזמנה שלה התעכבה בשבוע בגלל עיכוב אצל הספק. לפי המערכת, המשלוח צפוי לצאת ביום שלישי הקרוב. זו הפנייה השלישית שלה בנושא.',
      objectives: [
        'להכיר בתסכול של הלקוחה בלי להתגונן',
        'לקחת אחריות ולמסור מידע מדויק',
        'להציע פתרון מעשי עם מועד מחייב',
        'לסכם את ההמשך ואת דרך הקשר',
      ],
      maxTurns: 6,
    },
    rubric: {
      passingScore: 70,
      criteria: [
        {
          id: 'acknowledgement',
          label: 'הכרה בתסכול',
          description: 'האם הייתה הכרה כנה בתסכול ובהשלכות העיכוב, בלי התגוננות ובלי הקטנה?',
          weight: 3,
        },
        {
          id: 'accurate-information',
          label: 'אחריות ומידע מדויק',
          description: 'האם נלקחה אחריות ונמסר מידע ספציפי ומדויק על מצב ההזמנה?',
          weight: 2,
        },
        {
          id: 'solution-commitment',
          label: 'פתרון ומחויבות',
          description: 'האם הוצע פתרון מעשי עם מועד מחייב, מעקב ואיש קשר?',
          weight: 3,
        },
      ],
    },
  },
] as const satisfies readonly Simulation[];

export function findDemoSimulation(id: string): Simulation | undefined {
  return DEMO_SIMULATIONS.find((simulation) => simulation.id === id);
}
