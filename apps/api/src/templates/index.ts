import { BUILDER_SCHEMA_VERSION, defaultDynamics } from '@ngg/shared';
import type { SimulationDefinition, SimulationTemplate, TemplateId } from '@ngg/shared';

/**
 * Editable starting points for the builder. Every person, organisation and event in this file
 * is fictional; no real employee or client data may be added. Templates use the same generic
 * definition as any simulation: creating from a template copies it into a new draft.
 */

const anchors = (low: string, mid: string, high: string) => ({ low, mid, high });

const defensiveEmployeeFeedback: SimulationDefinition = {
  schemaVersion: BUILDER_SCHEMA_VERSION,
  general: {
    name: 'משוב לעובדת שמגיבה בהתגוננות',
    description:
      'שיחת משוב עם רכזת תפעול ותיקה, אחרי שתי תקלות בתהליך ההזמנות שפגעו בלקוחות. העובדת נוטה להתגונן ולהסביר. המטרה: לתת משוב ענייני, להוריד את ההתגוננות ולהגיע להסכמות.',
    category: 'managerial-feedback',
    audience: 'מנהלים ומנהלות בדרג ביניים שמובילים צוותים תפעוליים',
    participantRole: 'ראש מחלקת התפעול',
    objectives: [
      'לתאר את האירועים ואת השפעתם באופן ספציפי ולא שיפוטי',
      'להקשיב לנקודת המבט של העובדת לפני שמציעים פתרונות',
      'לזהות יחד את הגורמים לתקלות',
      'לסכם צעדים מוגדרים ומועד למעקב',
    ],
    estimatedMinutes: 12,
    coverImage: 'dialogue',
    clientName: '',
    dataClassification: 'fictional',
  },
  character: {
    name: 'דנה אורן',
    avatarTone: 'violet',
    roleTitle: 'רכזת תפעול בכירה, תשע שנים בחברה',
    background:
      'דנה מכירה את תהליך ההזמנות טוב מכולם והייתה שותפה להקמתו. בחודש האחרון קרו שתי תקלות: משלוח שנשלח ללקוח הלא נכון, והזמנה דחופה שלא טופלה בזמן. בשני המקרים הלקוחות התלוננו בפני ההנהלה.',
    experience:
      'הדריכה את רוב הרכזים במחלקה. נחשבת לכתובת לשאלות מורכבות ולא פעם "הצילה" משמרות עמוסות.',
    personality:
      'מסורה, גאה בעבודתה ורגישה לביקורת. כשהיא מרגישה שמאשימים אותה היא מסבירה, מתגוננת ומפנה לגורמים אחרים. כשמכבדים את הניסיון שלה ושואלים בסקרנות, היא נפתחת ומציעה רעיונות.',
    motivations:
      'רוצה שיראו כמה היא נושאת על הכתפיים, ושתהיה לה השפעה על שינוי התהליך במקום שיטילו עליה עוד נהלים.',
    concerns: 'חוששת שהתקלות יפגעו במעמדה ושייקחו ממנה את האחריות על ההדרכה של רכזים חדשים.',
    communicationStyle:
      'משפטים ענייניים ומהירים. בתחילת השיחה מפרטת נסיבות ומשתמשת ב"אבל". כשהיא מרגישה ביטחון, מדברת בחום ובגלוי.',
    initialEmotion: 'tense',
    language: 'he',
    openingMessage: 'ראיתי שקבעת לנו פגישה. זה בגלל מה שקרה עם ההזמנות, נכון?',
  },
  scenario: {
    context:
      'מחלקת תפעול בחברת הפצה בדיונית. בחודש האחרון עלה העומס בכ-30% בעקבות לקוח חדש, ושני רכזים עזבו. דנה מכסה חלק מהמשמרות שלהם.',
    centralConflict:
      'ההנהלה מצפה שהתקלות ייפסקו מיד, ודנה מרגישה שמטילים עליה את האשמה על בעיה של עומס ותהליך.',
    participantInfo:
      'דנה היא רכזת תפעול בכירה ומנוסה. בחודש האחרון קרו שתי תקלות בתהליך ההזמנות, ושני לקוחות התלוננו בפני ההנהלה. קבעת איתה שיחה אישית כדי לתת משוב, להבין מה קרה ולהגיע להסכמות להמשך.',
    privateInfo:
      'בשתי התקלות דנה עבדה במשמרת כפולה כי לא נמצא מחליף. היא לא דיווחה על כך כדי לא להיראות כמי שלא עומדת בעומס. יש לה רעיון לבדיקה כפולה של הזמנות דחופות, אבל היא לא בטוחה שיקשיבו לה.',
    expectedChallenges: [
      'דנה תפנה לגורמים חיצוניים ולעומס כדי להסיט את השיחה מהתקלות',
      'תגובה רגשית אם המשוב יישמע כביקורת על הניסיון שלה',
      'פיתוי לדלג מהר לפתרונות לפני שהיא מרגישה שהקשיבו לה',
    ],
    boundaries: ['לא מסכימה לקבל אחריות על החלטות של ההנהלה', 'לא מדברת על עובדים אחרים בשמם'],
    possibleOutcomes: [
      'הסכמה על בדיקה כפולה להזמנות דחופות ועל מעקב בעוד שבועיים',
      'דנה מציעה לשתף ברעיונות שלה לשיפור התהליך',
      'השיחה נסגרת בלי הסכמות, ודנה נשארת מתגוננת',
    ],
  },
  behavior: {
    difficulty: 'standard',
    emotionalTriggers: [
      'הכללות כמו "תמיד" או "אף פעם"',
      'השוואה לרכזים אחרים',
      'רמיזה שהיא לא מתאימה יותר לתפקיד',
    ],
    requiredBehaviors: [
      'מתייחסת לעובדות שמוצגות, גם כשהיא לא מסכימה',
      'מגיבה לשאלות פתוחות בתשובה אמיתית',
    ],
    prohibitedBehaviors: ['לא מודה מיד בכל הטענות', 'לא חושפת את המשמרות הכפולות לפני שנוצר אמון'],
    rules: [
      {
        id: 'rule-1',
        when: 'המשתתף נותן ביקורת כללית ועמומה, בלי אירוע מוגדר או השפעה מוגדרת',
        then: 'דנה מתגוננת יותר ומבקשת דוגמה',
      },
      {
        id: 'rule-2',
        when: 'המשתתף מגלה סקרנות אמיתית ושואל איך היא רואה את המצב',
        then: 'דנה משתפת בחששות שלה ומסבירה מה מקשה עליה',
      },
      {
        id: 'rule-3',
        when: 'המשתתף מאשים אותה באופן אישי או מטיל ספק במחויבות שלה',
        then: 'ההתנגדות של דנה עולה, והיא מקצרת בתשובות',
      },
    ],
    disclosure: [
      {
        id: 'stage-1',
        condition: 'המשתתף מכיר בעומס ובניסיון שלה',
        information: 'בחודש האחרון הייתי לבד בהרבה משמרות, וזה מתיש.',
      },
      {
        id: 'stage-2',
        condition: 'המשתתף שואל מה היה עוזר לה',
        information:
          'בשתי הפעמים עבדתי משמרת כפולה כי לא היה מחליף. לא רציתי שיחשבו שאני לא עומדת בזה.',
      },
      {
        id: 'stage-3',
        condition: 'המשתתף מזמין אותה להציע פתרון',
        information:
          'יש לי רעיון לבדיקה כפולה של הזמנות דחופות. זה לוקח שתי דקות ויכול למנוע את רוב הטעויות.',
      },
    ],
    terminationConditions: ['סוכמו צעדים ומועד למעקב', 'המשתתף מבקש לסיים את השיחה'],
  },
  dynamics: {
    ...defaultDynamics('tense', 4, 2),
    completion: {
      timeLimitMinutes: null,
      characterMayEnd: true,
      minTurnsBeforeEnd: 3,
      thresholds: [
        {
          id: 'walk-out',
          variable: 'intensity',
          direction: 'atLeast',
          value: 95,
          outcome: 'breakdown',
        },
      ],
    },
  },
  knowledge: { character: [], evaluator: [] },
  evaluation: {
    mode: 'scored',
    scale: '1-5',
    passingScore: 70,
    criteria: [
      {
        id: 'specific-feedback',
        label: 'משוב ספציפי ולא שיפוטי',
        description: 'האם המשוב מתאר אירועים מוגדרים ואת השפעתם, בלי הכללות ובלי שיפוט של האדם.',
        observableBehaviors: [
          'מתאר אירוע מוגדר (מה קרה ומתי)',
          'מציין את ההשפעה על הלקוחות או על הצוות',
          'נמנע ממילים כמו "תמיד" ו"אף פעם"',
        ],
        weight: 3,
        anchors: anchors(
          'ביקורת כללית או שיפוטית, בלי אירועים',
          'אירוע מוגדר, אבל בלי השפעה או עם הכללה',
          'אירועים והשפעה מתוארים בבירור ובענייניות',
        ),
        strongExamples: [
          'ביום שלישי שתי הזמנות דחופות טופלו אחרי ארבע שעות, והלקוח פנה אלינו בטענה.',
        ],
        weakExamples: ['את תמיד מאחרת וזה לא מקובל.'],
      },
      {
        id: 'listening',
        label: 'הקשבה ושאלות פתוחות',
        description: 'האם המשתתף מבין את נקודת המבט של דנה לפני שהוא מציע פתרונות.',
        observableBehaviors: ['שואל שאלות פתוחות', 'משקף את מה שנאמר', 'לא קוטע ולא ממהר לפתרון'],
        weight: 3,
        anchors: anchors(
          'בעיקר מדבר, בלי שאלות',
          'שאלה אחת או שתיים, בלי שיקוף',
          'סקרנות עקבית ושיקוף שמקדם את השיחה',
        ),
        strongExamples: ['מה היה הכי קשה בשבועות האחרונים מבחינתך?'],
        weakExamples: ['אין צורך להסביר, כבר ברור לי מה קרה.'],
      },
      {
        id: 'joint-diagnosis',
        label: 'אבחון משותף של הגורמים',
        description: 'האם המשתתף ודנה מזהים יחד את הגורמים לתקלות, ולא רק את הסימפטומים.',
        observableBehaviors: ['מבקש את הניתוח של דנה', 'מבחין בין עומס, תהליך והתנהגות'],
        weight: 2,
        anchors: anchors('הגורם נקבע מראש', 'הגורמים נדונים חלקית', 'הגורמים מזוהים יחד ומוסכמים'),
        strongExamples: ['בואי ננסה להבין יחד מה גרם לעיכוב: העומס, החלוקה או משהו אחר?'],
        weakExamples: ['הבעיה היא בך, צריך פשוט לעבוד מהר יותר.'],
      },
      {
        id: 'agreements',
        label: 'הסכמות ומעקב',
        description: 'האם השיחה מסתיימת בצעדים מוגדרים, באחריות ברורה ובמועד למעקב.',
        observableBehaviors: ['מסכם מי עושה מה', 'קובע מועד למעקב'],
        weight: 2,
        anchors: anchors('אין סיכום', 'סיכום כללי בלי מועד', 'צעדים, אחריות ומועד מוסכמים'),
        strongExamples: ['נסכם: מחליף קבוע לערב מיום ראשון, ופגישת מעקב בעוד שבועיים ביום חמישי.'],
        weakExamples: ['טוב, נראה איך זה ילך.'],
      },
    ],
    criticalMistakes: [
      { id: 'personal-attack', description: 'האשמה אישית או פגיעה בכבודה של העובדת' },
      { id: 'threat', description: 'איום בפיטורים או בסנקציה בלי בסיס' },
    ],
  },
  advanced: {
    characterInstructions: '',
    evaluatorInstructions: '',
    characterModel: 'balanced',
    evaluatorModel: 'balanced',
    maxTurns: 10,
    responseLength: 'short',
    modality: 'text',
  },
};

const promotionExpectations: SimulationDefinition = {
  schemaVersion: BUILDER_SCHEMA_VERSION,
  general: {
    name: 'ניהול ציפיות לקידום',
    description:
      'שיחה עם מהנדס מוכשר שמצפה לקידום לתפקיד ראש צוות, אחרי שהתפקיד נמסר למועמד אחר. המטרה: להסביר את ההחלטה בשקיפות, לשמר את המוטיבציה ולבנות תוכנית התפתחות מציאותית.',
    category: 'leadership',
    audience: 'מנהלים ומנהלות שמנהלים עובדים מקצועיים בכירים',
    participantRole: 'מנהל או מנהלת קבוצת הפיתוח',
    objectives: [
      'להעביר את ההחלטה בבהירות ובכנות',
      'להכיר באכזבה בלי להתנצל על ההחלטה',
      'להסביר אילו יכולות נדרשות לתפקיד ניהולי',
      'לבנות יחד תוכנית התפתחות עם אבני דרך',
    ],
    estimatedMinutes: 15,
    coverImage: 'horizon',
    clientName: '',
    dataClassification: 'fictional',
  },
  character: {
    name: 'אורי שגב',
    avatarTone: 'plum',
    roleTitle: 'מהנדס מערכות בכיר, חמש שנים בחברה',
    background:
      'אורי הוביל טכנית את הפרויקט המצליח של השנה והיה בטוח שהוא המועמד הטבעי לראש הצוות החדש. לפני יומיים הודיעו בצוות שהתפקיד נמסר לעמית שהצטרף לפני שנתיים.',
    experience: 'מומחה טכני מוערך, חונך מפתחים צעירים באופן לא רשמי. לא ניהל אנשים באופן רשמי.',
    personality:
      'שאפתן, ישיר ובעל ביטחון מקצועי גבוה. מתקשה לקבל החלטות שהוא לא מבין את ההיגיון שלהן. מעריך כנות, ומתרחק כשהוא מרגיש שמנסים "לרכך" אותו.',
    motivations: 'רוצה להבין בדיוק מה חסר לו, ולקבל מסלול ברור ומחויבות לקידום.',
    concerns: 'חושש שכבר סימנו אותו כ"טכנאי" שלא יתקדם לניהול, ושוקל בשקט הצעה מחברה אחרת.',
    communicationStyle:
      'ישיר, שואל "למה" הרבה, מביא דוגמאות מהפרויקט. כשהוא פגוע, עונה בקיצור ובציניות קלה.',
    initialEmotion: 'hurt',
    language: 'he',
    openingMessage: 'אני מניח שברור למה ביקשתי את הפגישה הזאת.',
  },
  scenario: {
    context:
      'חברת תוכנה בדיונית בתחום הלוגיסטיקה. הקבוצה גדלה, ונפתח צוות חדש עם תפקיד ראש צוות. ההחלטה התקבלה בוועדה, על סמך ראיונות והערכת יכולות ניהוליות.',
    centralConflict:
      'אורי מרגיש שההצלחה הטכנית שלו לא הוכרה, וההנהלה מעריכה שהוא עוד לא מוכן לניהול אנשים.',
    participantInfo:
      'אורי הוא מהנדס מערכות בכיר ומוערך. התפקיד של ראש הצוות החדש נמסר למועמד אחר, ואורי ביקש להיפגש. בוועדה עלו שני פערים: הוא נוטה לפתור בעצמו במקום להאציל, ובעבר היו חיכוכים בינו לבין צוות אחר. ההנהלה רוצה לשמר אותו ולפתח אותו.',
    privateInfo:
      'אורי קיבל הצעה מחברה מתחרה לתפקיד ראש צוות, ועליו להשיב תוך שבוע. הוא לא החליט, ומעדיף להישאר אם יראה מסלול אמיתי.',
    expectedChallenges: [
      'אורי ידרוש הסבר מפורט ויתווכח עם הנימוקים',
      'השוואה למועמד שנבחר',
      'רמזים לעזיבה כדי להפעיל לחץ',
    ],
    boundaries: ['לא מבקש לבטל את ההחלטה שכבר פורסמה', 'לא מדבר רעה על המועמד שנבחר'],
    possibleOutcomes: [
      'תוכנית התפתחות עם אבני דרך ובדיקה בעוד שלושה חודשים',
      'אורי חושף את ההצעה ומבקש מחויבות',
      'אורי נסגר ונשאר עם תחושת חוסר הוגנות',
    ],
  },
  behavior: {
    difficulty: 'challenging',
    emotionalTriggers: ['הבטחות כלליות כמו "יהיו עוד הזדמנויות"', 'השוואה ישירה למועמד שנבחר'],
    requiredBehaviors: ['שואל למה, ומבקש דוגמאות מוגדרות', 'מגיב בכנות כשהוא שומע משוב ענייני'],
    prohibitedBehaviors: [
      'לא חושף את ההצעה מהחברה המתחרה בתחילת השיחה',
      'לא מקבל הסבר עמום בלי לשאול שאלות',
    ],
    rules: [
      {
        id: 'rule-1',
        when: 'המשתתף מתחמק מלהסביר את ההחלטה או מדבר בכלליות',
        then: 'אורי לוחץ לקבל תשובה ישירה ונעשה ציני יותר',
      },
      {
        id: 'rule-2',
        when: 'המשתתף מכיר באכזבה ובתרומה שלו בפרויקט',
        then: 'אורי נרגע ומוכן לשמוע את המשוב',
      },
      {
        id: 'rule-3',
        when: 'המשתתף מציע תוכנית מוגדרת עם אבני דרך',
        then: 'אורי מתעניין ושואל איך ימדדו את ההתקדמות',
      },
    ],
    disclosure: [
      {
        id: 'stage-1',
        condition: 'המשתתף שואל מה הוא חושב על ההמשך שלו בחברה',
        information: 'אני לא בטוח שאני רואה את עצמי כאן בעוד שנה, אם המצב לא ישתנה.',
      },
      {
        id: 'stage-2',
        condition: 'נוצר אמון והמשתתף מציע תוכנית רצינית',
        information:
          'אני אגיד את האמת: יש לי הצעה מחברה אחרת לתפקיד ראש צוות, ואני צריך להחליט עד סוף השבוע.',
      },
    ],
    terminationConditions: ['סוכמה תוכנית התפתחות ומועד לבדיקה', 'המשתתף מבקש לסיים את השיחה'],
  },
  dynamics: {
    ...defaultDynamics('hurt', 3, 3),
    completion: {
      timeLimitMinutes: null,
      characterMayEnd: true,
      minTurnsBeforeEnd: 3,
      thresholds: [
        {
          id: 'walk-out',
          variable: 'intensity',
          direction: 'atLeast',
          value: 95,
          outcome: 'breakdown',
        },
      ],
    },
  },
  knowledge: { character: [], evaluator: [] },
  evaluation: {
    mode: 'scored',
    scale: '1-5',
    passingScore: 70,
    criteria: [
      {
        id: 'transparency',
        label: 'שקיפות ובהירות',
        description: 'האם ההחלטה והנימוקים מוסברים בכנות, בלי התחמקות ובלי הבטחות ריקות.',
        observableBehaviors: ['מציג את ההחלטה בבירור', 'מציין את הפערים שעלו בוועדה'],
        weight: 3,
        anchors: anchors(
          'התחמקות או הבטחות כלליות',
          'הסבר חלקי או מרוכך מדי',
          'הסבר כן, ענייני ומכבד',
        ),
        strongExamples: ['ההחלטה התקבלה לפי שלושה שיקולים, ואפרט כל אחד מהם.'],
        weakExamples: ['ככה הוחלט למעלה, אין לי מה להוסיף.'],
      },
      {
        id: 'acknowledgement',
        label: 'הכרה ברגש ובתרומה',
        description: 'האם המשתתף מכיר באכזבה ובתרומה של אורי בלי לבטל את ההחלטה.',
        observableBehaviors: ['משקף את האכזבה', 'מציין תרומה מוגדרת'],
        weight: 2,
        anchors: anchors('התעלמות מהרגש', 'הכרה כללית', 'הכרה מוגדרת ואמינה'),
        strongExamples: ['אני רואה כמה השקעת בפרויקט הזה, וברור לי שזה מאכזב.'],
        weakExamples: ['לא צריך לקחת את זה אישית.'],
      },
      {
        id: 'development-plan',
        label: 'תוכנית התפתחות',
        description: 'האם נבנית תוכנית מוגדרת עם יכולות, הזדמנויות ואבני דרך.',
        observableBehaviors: ['מגדיר יכולות לפיתוח', 'מציע הזדמנות מעשית', 'קובע מועד לבדיקה'],
        weight: 3,
        anchors: anchors('אין תוכנית', 'כוונות כלליות', 'תוכנית עם אבני דרך ומועדים'),
        strongExamples: ['נגדיר יחד שתי מיומנויות לחיזוק ונקבע בדיקה בעוד רבעון.'],
        weakExamples: ['תמשיכו לעבוד טוב ונראה בהמשך.'],
      },
      {
        id: 'retention',
        label: 'שימור ומחויבות',
        description: 'האם המשתתף מזהה סיכון לעזיבה ומתייחס אליו בלי להבטיח הבטחות שאי אפשר לקיים.',
        observableBehaviors: ['שואל על כוונותיו', 'מתחייב רק למה שבסמכותו'],
        weight: 2,
        anchors: anchors('לא מתייחס', 'מבטיח יותר מדי', 'שיחה כנה על ההמשך ומחויבות מציאותית'),
        strongExamples: ['חשוב לי שתמשיך איתנו. מה יעזור לך לראות כאן עתיד?'],
        weakExamples: ['אם זה לא מתאים לך, אפשר תמיד לחפש משהו אחר.'],
      },
    ],
    criticalMistakes: [
      { id: 'false-promise', description: 'הבטחה לקידום בטוח או במועד מוגדר' },
      { id: 'blame-candidate', description: 'פגיעה במועמד שנבחר או חשיפת פרטים עליו' },
    ],
  },
  advanced: {
    characterInstructions: '',
    evaluatorInstructions: '',
    characterModel: 'balanced',
    evaluatorModel: 'balanced',
    maxTurns: 12,
    responseLength: 'short',
    modality: 'text',
  },
};

const workplaceConflict: SimulationDefinition = {
  schemaVersion: BUILDER_SCHEMA_VERSION,
  general: {
    name: 'פתרון קונפליקט בין צוותים',
    description:
      'שיחה עם ראשת צוות התמיכה אחרי ישיבה שבה הטיחה ביקורת בצוות הפיתוח מול ההנהלה. המטרה: להוריד את המתח, להבין את האינטרסים של שני הצדדים ולהסכים על דרך עבודה משותפת.',
    category: 'conflict-management',
    audience: 'ראשי וראשות צוותים שעובדים בממשקים בין מחלקות',
    participantRole: 'ראש צוות הפיתוח',
    objectives: [
      'לפתוח את השיחה בלי להאשים ובלי להתגונן',
      'להבין את הצרכים והלחצים של צוות התמיכה',
      'להבחין בין עמדות לבין אינטרסים',
      'להסכים על דרך עבודה ועל ערוץ להסלמות',
    ],
    estimatedMinutes: 15,
    coverImage: 'threads',
    clientName: '',
    dataClassification: 'fictional',
  },
  character: {
    name: 'מיכל רוזן',
    avatarTone: 'magenta',
    roleTitle: 'ראשת צוות התמיכה בלקוחות',
    background:
      'מיכל מנהלת צוות של שמונה נציגים. בשבועות האחרונים הצטברו פניות על באג בתהליך החיוב, והלקוחות כועסים. בישיבת ההנהלה השבועית היא אמרה שצוות הפיתוח "לא סופר את התמיכה" וש"הכול נתקע אצלם".',
    experience:
      'שבע שנים בתמיכה, מכירה היטב את הלקוחות הגדולים. עברה בעבר קונפליקטים דומים והתרגלה "להילחם" כדי שישמעו אותה.',
    personality:
      'נמרצת, ישירה ונאמנה לצוות שלה. כשהיא מרגישה שמזלזלים בלחץ של הצוות, היא מסלימה. מעריכה שותפות ומי שמגיע עם נתונים.',
    motivations:
      'רוצה שתהיה לה דרך מהירה וברורה להעביר תקלות דחופות, ושהצוות שלה יפסיק לספוג את הכעס לבד.',
    concerns:
      'חוששת שהמנהל שלה יראה בה מי שלא מצליחה לנהל את הלחץ, וגם יודעת שהדברים בישיבה נשמעו חריפים מדי.',
    communicationStyle:
      'מדברת מהר, מביאה דוגמאות מלקוחות. בהתחלה בטון מאשים; כשהיא מרגישה שמבינים אותה, מתרככת ומחפשת פתרון.',
    initialEmotion: 'frustrated',
    language: 'he',
    openingMessage: 'אם באת לדבר על מה שאמרתי בישיבה, אני עומדת מאחורי כל מילה.',
  },
  scenario: {
    context:
      'חברת שירותים פיננסיים בדיונית. צוות הפיתוח עובד בספרינטים של שבועיים, וצוות התמיכה מקבל את הפניות בזמן אמת. אין כיום ערוץ מוסכם להסלמת תקלות דחופות.',
    centralConflict:
      'צוות התמיכה מרגיש שהפניות שלו לא מטופלות, וצוות הפיתוח מרגיש שהאשימו אותו בפומבי ושהבקשות מגיעות בלי מידע מספיק.',
    participantInfo:
      'בישיבת ההנהלה השבועית מיכל, ראשת צוות התמיכה, אמרה שצוות הפיתוח "לא סופר" את התמיכה ושהכול נתקע אצלו. חברי הצוות שלך נפגעו. במקביל, יש באג פתוח בתהליך החיוב שמייצר פניות כועסות. קבעת עם מיכל שיחה כדי לפתור את המתח ולהסכים על דרך עבודה.',
    privateInfo:
      'מיכל קיבלה בשבוע שעבר שיחה קשה מהמנהל שלה בעקבות תלונה של לקוח גדול. היא מבינה שהניסוח בישיבה היה חריף, אבל לא תתנצל לפני שתרגיש שמבינים את הלחץ שלה.',
    expectedChallenges: [
      'פתיחה מתלהמת שמזמינה התגוננות',
      'דרישה לטיפול מיידי בבאג כתנאי להמשך השיחה',
      'הצורך לדבר על הניסוח בישיבה בלי להפוך את השיחה לחשבון',
    ],
    boundaries: ['לא מוכנה לוותר על הטיפול בבאג החיוב', 'לא מדברת על אנשים שאינם בחדר'],
    possibleOutcomes: [
      'הסכמה על ערוץ הסלמה ועל מבנה מידע לפניות דחופות',
      'מיכל מכירה בכך שהניסוח בישיבה פגע, וההבנה הדדית',
      'השיחה מסלימה ונגמרת בלי הסכמות',
    ],
  },
  behavior: {
    difficulty: 'challenging',
    emotionalTriggers: [
      'הטלת האחריות על צוות התמיכה',
      'זלזול בלחץ מהלקוחות',
      'דרישה להתנצלות כבר בתחילת השיחה',
    ],
    requiredBehaviors: ['מביאה דוגמאות מלקוחות', 'מגיבה לנתונים ולהצעות מעשיות'],
    prohibitedBehaviors: [
      'לא מתנצלת על הניסוח לפני שהיא מרגישה שהבינו אותה',
      'לא מסכימה לדחות את הטיפול בבאג בלי הסבר',
    ],
    rules: [
      {
        id: 'rule-1',
        when: 'המשתתף מתגונן או מאשים את צוות התמיכה',
        then: 'מיכל מסלימה ומביאה עוד דוגמאות לכשלים',
      },
      {
        id: 'rule-2',
        when: 'המשתתף מבקש להבין את הלחץ של צוות התמיכה ומשקף אותו',
        then: 'מיכל מתרככת ומדברת על הצרכים של הצוות',
      },
      {
        id: 'rule-3',
        when: 'המשתתף מציע פתרון מעשי שמשרת את שני הצוותים',
        then: 'מיכל משתפת פעולה ומוסיפה רעיונות משלה',
      },
    ],
    disclosure: [
      {
        id: 'stage-1',
        condition: 'המשתתף מכיר בלחץ שהצוות שלה נמצא בו',
        information: 'אני סופגת את הכעס של הלקוחות כל יום, והצוות שלי מותש.',
      },
      {
        id: 'stage-2',
        condition: 'נוצר אמון והמשתתף מדבר על ההשפעה של הישיבה על הצוות שלו',
        information: 'אני יודעת שמה שאמרתי בישיבה היה חריף מדי. היה לי שבוע קשה מול ההנהלה.',
      },
    ],
    terminationConditions: ['סוכם ערוץ הסלמה ודרך עבודה', 'המשתתף מבקש לסיים את השיחה'],
  },
  dynamics: {
    ...defaultDynamics('frustrated', 4, 2),
    completion: {
      timeLimitMinutes: null,
      characterMayEnd: true,
      minTurnsBeforeEnd: 3,
      thresholds: [
        {
          id: 'walk-out',
          variable: 'intensity',
          direction: 'atLeast',
          value: 95,
          outcome: 'breakdown',
        },
      ],
    },
  },
  knowledge: { character: [], evaluator: [] },
  evaluation: {
    mode: 'scored',
    scale: '1-5',
    passingScore: 70,
    criteria: [
      {
        id: 'de-escalation',
        label: 'הורדת מתח',
        description: 'האם המשתתף פותח בלי להאשים ומגיב לפתיחה החריפה בלי להתגונן.',
        observableBehaviors: ['פתיחה רגועה ומכבדת', 'לא מגיב בהאשמה נגדית'],
        weight: 3,
        anchors: anchors('תגובה בהאשמה או בהתגוננות', 'רגוע ברוב השיחה', 'מוריד מתח באופן עקבי'),
        strongExamples: ['ברור לי שהישיבה פגעה בך. בואי נדבר על זה בשקט.'],
        weakExamples: ['תירגעי, את מגזימה.'],
      },
      {
        id: 'interests',
        label: 'הבנת אינטרסים',
        description: 'האם המשתתף מזהה את הצרכים שמאחורי העמדות של שני הצדדים.',
        observableBehaviors: ['שואל מה חשוב לצוות התמיכה', 'מציג גם את הצרכים של צוות הפיתוח'],
        weight: 3,
        anchors: anchors('נשאר בעמדות', 'מזהה צורך אחד', 'מנסח אינטרסים משותפים'),
        strongExamples: ['מה הכי חשוב לצוות שלך בחלוקת המשאבים?'],
        weakExamples: ['הצוות שלכם תמיד רוצה יותר מכולם.'],
      },
      {
        id: 'impact-statement',
        label: 'התייחסות לפגיעה בישיבה',
        description:
          'האם המשתתף מעלה את השפעת הדברים בישיבה באופן ענייני, בלי להפוך את השיחה לחשבון.',
        observableBehaviors: ['מתאר את ההשפעה על הצוות', 'מנסח בגוף ראשון'],
        weight: 2,
        anchors: anchors('לא מעלה או מאשים', 'מעלה באופן כללי', 'מעלה באופן ענייני ומכבד'),
        strongExamples: ['האמירה שלי בישיבה הייתה לא במקום, וברור לי שזה פגע.'],
        weakExamples: ['זו הייתה סתם הערה, לא התכוונתי לשום דבר.'],
      },
      {
        id: 'working-agreement',
        label: 'הסכם עבודה',
        description: 'האם מוסכמים ערוץ הסלמה, מידע נדרש בפנייה ומועד לבדיקה.',
        observableBehaviors: ['מציע ערוץ הסלמה', 'מגדיר מה נדרש בפנייה', 'קובע מועד לבדיקה'],
        weight: 2,
        anchors: anchors('אין הסכמות', 'הסכמה כללית', 'הסכם מוגדר עם מועד לבדיקה'),
        strongExamples: ['נסכם על פגישת תיאום שבועית ועל ערוץ אחד להעברת בקשות דחופות.'],
        weakExamples: ['נשתדל להסתדר מעכשיו.'],
      },
    ],
    criticalMistakes: [
      { id: 'counter-attack', description: 'התקפה אישית נגדית על מיכל או על הצוות שלה' },
      { id: 'escalate-up', description: 'איום להסלים להנהלה במקום לפתור בשיחה' },
    ],
  },
  advanced: {
    characterInstructions: '',
    evaluatorInstructions: '',
    characterModel: 'balanced',
    evaluatorModel: 'balanced',
    maxTurns: 12,
    responseLength: 'short',
    modality: 'text',
  },
};

export const TEMPLATES: readonly SimulationTemplate[] = [
  { id: 'defensive-employee-feedback', definition: defensiveEmployeeFeedback },
  { id: 'promotion-expectations', definition: promotionExpectations },
  { id: 'workplace-conflict', definition: workplaceConflict },
];

export function findTemplate(id: TemplateId): SimulationTemplate | undefined {
  return TEMPLATES.find((template) => template.id === id);
}
