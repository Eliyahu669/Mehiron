// ערכי ברירת מחדל – לפי "מחירון עבודה לטכנאי", עדכון נובמבר 2026. בכל טווח נלקח המקסימום (לפי הנחיית אליהו)

export const REPAIRS = [
  { id: 'screen', label: 'מסך', words: ['מסך', 'מסכים', 'screen', 'lcd', 'display'] },
  { id: 'battery', label: 'סוללה', words: ['סוללה', 'סוללות', 'battery', 'בטריה'] },
  { id: 'port', label: 'שקע טעינה', words: ['שקע', 'טעינה', 'port', 'charging'] },
  { id: 'back', label: 'גב אחורי', words: ['גב', 'זכוכית', 'back'] },
  { id: 'camera', label: 'מצלמה', words: ['מצלמה', 'camera'] },
  { id: 'housing', label: 'החלפת גוף', words: ['גוף', 'housing', 'שלדה'] },
];

// סדרות בטבלת עלות העבודה. כל סדרה = רשימת "תחילת שם" (prefixes): דגם ששמו מתחיל כך שייך לסדרה.
// המנהל משנה שמות, דגמים, מוסיף ומוחק סדרות בהגדרות – הרשימה שלו נשמרת ב-config.laborGroups
export const DEFAULT_GROUP_PREFIXES = {
  'iphone:new': ['iPhone 14', 'iPhone 15', 'iPhone 16', 'iPhone 17', 'iPhone 18', 'iPhone Air', 'iPhone Duo'],
  'iphone:old': ['iPhone X', 'iPhone 11', 'iPhone 12', 'iPhone 13'],
  'galaxy:z': ['Galaxy Z'],
  'galaxy:s': ['Galaxy S'],
  'galaxy:a': ['Galaxy A'],
  'galaxy:note': ['Galaxy Note'],
  'galaxy:mje': ['Galaxy M', 'Galaxy J', 'Galaxy E'],
  xiaomi: ['Xiaomi', 'Mi', 'POCO F'],
  redmi: ['Redmi'],
};
const GROUP_LABELS = [
  ['iphone:new', 'iPhone 14–18'], ['iphone:old', 'iPhone X–13'], ['galaxy:z', 'Galaxy Z (מתקפלים)'], ['galaxy:s', 'Galaxy S (דגל)'],
  ['galaxy:a', 'Galaxy A (ביניים)'], ['galaxy:note', 'Galaxy Note'], ['galaxy:mje', 'Galaxy M / J / E'], ['xiaomi', 'Xiaomi / POCO F'], ['redmi', 'Redmi / Redmi Note'],
];
export const LABOR_GROUPS = GROUP_LABELS.map(([id, label]) => ({ id, label, prefixes: [...DEFAULT_GROUP_PREFIXES[id]] }));

// סדרות שנשמרו לפני המעבר (עם זיהוי אוטומטי family/tier): הזיהוי הופך לתחילות השם שלו, כדי שיופיעו ויהיה אפשר לערוך אותן
const migrated = new WeakMap();
/** הסדרות שבתוקף: של המנהל אם שמר, אחרת המקוריות */
export function laborGroupsOf(cfg) {
  const gs = Array.isArray(cfg?.laborGroups) && cfg.laborGroups.length ? cfg.laborGroups : LABOR_GROUPS;
  let m = migrated.get(gs);
  if (!m) {
    m = gs.map((g) => (g.family || g.families
      ? { id: g.id, label: g.label, prefixes: [...new Set([...(DEFAULT_GROUP_PREFIXES[g.id] || []), ...(g.prefixes || [])])] }
      : g));
    migrated.set(gs, m);
  }
  return m;
}

export const DEFAULT_CONFIG = {
  version: 1,
  laborUpdated: 'נובמבר 2026',
  laborGroups: null,
  labor: {
    'iphone:new': { screen: 250, battery: 150, port: 350, back: 200, housing: 400, camera: 300 },
    'iphone:old': { screen: 150, battery: 100, port: 250, back: 350, housing: 300, camera: 200 },
    'galaxy:z': { screen: 500, battery: 200, port: 250, back: 150, camera: 250 },
    'galaxy:s': { screen: 180, battery: 120, port: 150, back: 100, camera: 150 },
    'galaxy:a': { screen: 120, battery: 100, port: 120, back: 80, camera: 100 },
    'galaxy:note': { screen: 180, battery: 120, port: 150, back: 100, camera: 150 }, // כמו Galaxy S (דגל)
    'galaxy:mje': { screen: 120, battery: 100, port: 120, back: 80, camera: 100 }, // כמו Galaxy A (ביניים)
    'xiaomi': { screen: 150, battery: 120, port: 150, back: 100, camera: 200 },
    'redmi': { screen: 120, battery: 100, port: 100, back: 80, camera: 120 },
  },
  // חריגים: scope = 'model' (דגם מדויק) או 'series' (כל הדגמים שמתחילים בשם). group = שיוך לעמודה בטבלה, labor = סכומים ספציפיים
  laborRules: [
    { id: 'r-14pro', scope: 'series', match: 'iPhone 14 Pro', labor: { back: 350 }, note: 'גב בלייזר (14 Pro ומעלה בסדרה)' },
  ],
  addons: [
    { id: 'bms', label: 'צריבת/העברת BMS', amount: 100, repairs: ['battery'], families: ['iphone'] },
    { id: 'faceid', label: 'שמירת Face ID (מצלמה קדמית)', amount: 250, repairs: ['camera'], families: ['iphone'] },
    { id: 'complex', label: 'מכשיר מורכב (תיקון קודם, ברגים חרושים, דבק)', amount: 80, manager: true },
    { id: 'corrosion', label: 'ניקוי קורוזיה (ללא אחריות)', amount: 150, manager: true },
    { id: 'backup-s', label: 'גיבוי / העברת נתונים עד 30GB', amount: 100, manager: true },
    { id: 'backup-l', label: 'גיבוי / העברת נתונים מעל 30GB', amount: 150, manager: true },
  ],
  // אחוז רווח לפי סגמנט (רמות גימור) של רשימת המכשירים
  margins: { entry: 15, mid: 15, flagship: 8, premium: 8, tablet: 8, wearable: 25, accessory: 85 },
  // רווח מינימלי / מקסימלי בשקלים (כולל מע"מ) לכל סגמנט. ריק = בלי הגבלה. אחוז ריק + מינימום = סכום קבוע
  marginMin: {},
  marginMax: {},
  marginOverrides: {}, // row:<מזהה שורה> → אחוז רווח לשורה (מחליף את הכלל של הסגמנט)
  ignoredDevices: [], // פריטים מהודעות ספקים שבחרו "דלג תמיד": { key, label }
  // מחירון תיקונים: סוגי תיקון שהמנהל הוסיף, רמות איכות לכל סוג (null = ברירת המחדל ב-repairs.js),
  // מילים שאינן איכות (לא נשאלים עליהן), ושורות חלקים שבחרו "דלג תמיד"
  customRepairs: null,
  qualities: {},
  // שורה בלי שם איכות – לפי סוג החלק (אין "סוללה סטנדרטית": סוללה בלי שם היא תחליפית)
  noQualityDefault: { battery: 'copy' },
  qualityNoise: [],
  ignoredParts: [],
  partColumns: {}, // עמודות קובץ "חלקי חילוף" לכל חברה (ריק = ברירת המחדל ב-repairs.js)
  repairModelsRemoved: [], // דגמים שנמחקו מרשימת התיקונים – לא חוזרים אליה מרשימת המכשירים
  vat: 18, // לחישוב "רווח אחרי מע"מ" בפירוט הפנימי
  rounding: { step: 10, mode: 'ceil' },
  adminPhone: '0502272669', // לכאן נשלחות בקשות פירוט מהעובדים
  freshness: { green: 7, orange: 14 },
  priceOverrides: {}, // key → מחיר סופי ידני
  suppliers: [
    { id: 'rp', name: 'אר.פי מובייל', type: 'devices', phone: '' },
    { id: 'asi', name: 'אסי סלולר', type: 'devices', phone: '' },
    { id: 'parts1', name: 'ספק חלקים (מחירון סמסונג)', type: 'parts', phone: '' },
  ],
};

