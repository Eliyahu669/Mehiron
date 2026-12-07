// מקור המחיר: מאיפה הגיע המחיר הנוכחי של פריט ומתי, ומה היה לפניו.
// נקבע בשמירה (store) מול המחירון הקודם, כך שכל דרכי העדכון – הודעה, חשבונית, אקסל, טבלה, רשימה – מסומנות אותו דבר

export const SOURCE_LABEL = { invoice: 'חשבונית', message: 'הודעת ספק', excel: 'אקסל', manual: 'ידני' };

/** סוג המקור: כל כתיבה מסמנת src. פריטים שנשמרו לפני כן – לפי השדות: אקסל, ידני (טבלה / רשימה / עמוד הדגם), חשבונית, או הודעת ספק */
export function srcOf(it) {
  if (!it) return null;
  if (SOURCE_LABEL[it.src]) return it.src;
  if (it.raw === 'אקסל') return 'excel';
  if (it.manual) return 'manual';
  if (it.invoice) return 'invoice';
  return 'message';
}

const isPriced = (it) => it && it.price != null && (it.kind === 'part' || it.kind === 'device');

/**
 * לפני שמירה: לכל פריט שהמחיר שלו השתנה – מה היה לפניו ומאיפה (prevSrc). פריט שהמחיר שלו לא השתנה שומר את prevSrc שהיה לו.
 * פריט שעבר מפתח (כתיב אחר לאותו חלק) – לפי הפריט הישן שהוחלף, אם ידוע (replacedKey)
 */
export function stampSources(oldItems, newItems) {
  const old = new Map((oldItems || []).filter(isPriced).map((o) => [o.key, o]));
  return newItems.map((n) => {
    if (!isPriced(n)) return n;
    const o = old.get(n.key);
    if (!o) return n;
    if (o.price !== n.price && (n.updatedAt || 0) !== (o.updatedAt || 0)) {
      return { ...n, prevSrc: { src: srcOf(o), invoice: o.invoice || null, at: o.updatedAt || null } };
    }
    if (o.prevSrc && !n.prevSrc) return { ...n, prevSrc: o.prevSrc };
    return n;
  });
}

const date = (ts) => {
  if (!ts) return '';
  const d = new Date(ts);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(2)}`;
};

const describe = (src, invoice, at) => [src === 'invoice' && invoice ? `חשבונית ${invoice}` : SOURCE_LABEL[src] || '', date(at)].filter(Boolean).join(' · ');

/** שלוש שורות "מקור" לעריכה: עכשיו, לפני, הטקסט מהספק */
export function sourceLines(it, fmtPrice = (p) => `${p} ₪`) {
  if (!it) return null;
  const now = describe(srcOf(it), it.invoice, it.updatedAt);
  const before = it.prevPrice != null
    ? [fmtPrice(it.prevPrice), it.prevSrc ? describe(it.prevSrc.src, it.prevSrc.invoice, it.prevSrc.at) : ''].filter(Boolean).join(' · ')
    : '';
  const text = it.raw && it.raw !== 'ידני' && it.raw !== 'אקסל' ? it.raw : '';
  return { now, before, text };
}
