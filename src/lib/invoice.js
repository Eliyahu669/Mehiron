// חשבוניות ספק ב-PDF (הדפסה מ-Priority, כמו של א.ל. ליגא) → שורות: תיאור, מחיר ליח' כולל מע"מ, תאריך החשבונית.
// ב-PDF הזה כל אות עברית שמורה בנפרד, אבל בסדר הקריאה הנכון – לכן מחברים אותיות לפי הרווח ביניהן, ולא לפי מיקום על הדף.
import { srcOf } from './sources.js';
import { makeItem, detectPartType } from './parser.js';
import { partQuality } from './pricing.js';
import { groupId } from './repairs.js';

const NUM = /^-?\d{1,3}(?:,\d{3})*\.\d{2}$/;
const num = (s) => Number(String(s).replace(/,/g, ''));
const SHEKEL = /\s*ש["״]ח$/;

/** חיבור האותיות של דף לרצפים (מילים ותאים), לפי סדר הופעתן בקובץ */
export function pageRuns(items) {
  const runs = [];
  let cur = null;
  const flush = () => { if (cur) runs.push(cur); cur = null; };
  for (const it of items) {
    const str = it.str || '';
    // רווח רחב (או סוף שורה) מפריד בין תאים בטבלה
    if (!str.trim()) { if (it.hasEOL || (it.width || 0) > 12) flush(); continue; }
    const x = it.transform[4], y = it.transform[5], w = it.width || 0, h = it.height || 10;
    if (cur && Math.abs(cur.y - y) < 1) {
      const gap = Math.max(x - cur.r, cur.l - (x + w));
      if (gap < h * 1.5) {
        cur.s += (gap > h * 0.2 ? ' ' : '') + str;
        cur.l = Math.min(cur.l, x); cur.r = Math.max(cur.r, x + w);
        if (it.hasEOL) flush();
        continue;
      }
    }
    flush();
    cur = { s: str, l: x, r: x + w, y };
    if (it.hasEOL) flush();
  }
  flush();
  for (const r of runs) r.s = r.s.replace(/\s+/g, ' ').trim();
  return runs;
}

const TITLE = /חשבונית\s*(מס|זיכוי)?[^A-Z\d]*([A-Z]{2}\d{6,})/;
const DATE = /תאריך חשבונית:\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})/;
const QTY = /^(-?\d+(?:\.\d+)?)\s*יח'?$/;

/**
 * תיקון סימנים שהתהפכו בהדפסה מימין לשמאל: "+16" → "16+" (אייפון 16 פלוס), "+S25" → "S25+",
 * ")REDMI 12)" → "(REDMI 12)"
 */
export function fixBidi(s) {
  let t = String(s || '').replace(/(^|\s)\+([A-Za-z]{0,2}\d{1,2}[A-Za-z]?)(?=$|[\s/,])/g, '$1$2+');
  let out = '', open = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '(') open++;
    else if (c === ')') {
      if (open > 0) open--;
      else if (t.indexOf(')', i + 1) >= 0) { out += '('; open++; continue; }
    }
    out += c;
  }
  return out;
}

const toDate = (d, m, y) => {
  const yy = Number(y) < 100 ? 2000 + Number(y) : Number(y);
  return new Date(yy, Number(m) - 1, Number(d), 12).getTime();
};

/**
 * קריאת השורות מדף אחד. cols: מיקומי העמודות מדף קודם (לדף המשך בלי כותרת טבלה)
 * מחזיר { no, type, date, lines, cols } או null כשאין בדף חשבונית
 */
export function readInvoicePage(runs, prev = {}) {
  const all = runs.map((r) => r.s).join('\n');
  const t = all.match(TITLE);
  const d = all.match(DATE);
  if (!t && !prev.no) return null;
  const head = (re) => runs.find((r) => re.test(r.s));
  const desc = head(/^תאור מוצר$|^תיאור מוצר$/), sku = head(/^מק"ט$/), qtyH = head(/^כמות$/);
  const cols = desc && sku && qtyH ? { left: qtyH.r, right: sku.l } : prev.cols;
  const out = {
    no: t ? t[2] : prev.no,
    type: t ? (t[1] === 'זיכוי' ? 'credit' : 'invoice') : prev.type,
    date: d ? toDate(d[1], d[2], d[3]) : prev.date,
    lines: [], cols,
  };
  if (!cols) return out;
  runs.forEach((q, i) => {
    const m = q.s.match(QTY);
    if (!m || q.l > cols.left + 2) return; // "1.00 יח'" בעמודת הכמות
    const qty = num(m[1]);
    // המספרים בשורה משמאל לכמות: ליחידה לפני מע"מ, ליחידה כולל מע"מ, סה"כ
    const nums = runs.filter((r) => Math.abs(r.y - q.y) < 2 && r.r <= q.l + 1 && NUM.test(r.s.replace(SHEKEL, '')))
      .sort((a, b) => b.r - a.r).map((r) => num(r.s.replace(SHEKEL, '')));
    // התיאור: הרצפים שבאים אחרי הכמות בקובץ, בתוך עמודת התיאור וקרובים לגובה השורה
    const parts = [];
    for (let j = i + 1; j < runs.length; j++) {
      const r = runs[j];
      const inCol = r.l >= cols.left - 2 && r.r <= cols.right + 2;
      if (!inCol || Math.abs(r.y - q.y) > 40) break;
      parts.push(r);
    }
    const text = fixBidi(parts.sort((a, b) => b.y - a.y).map((r) => r.s).join(' ').replace(/\s+/g, ' ').trim());
    const [net, price, total] = nums;
    // בדיקה: כולל מע"מ = לפני מע"מ + 18%, וסה"כ = מחיר × כמות
    const vatOk = net != null && price != null && Math.abs(Math.round(net * 118) / 100 - price) <= 0.02;
    const totalOk = total == null || Math.abs(price * qty - total) <= 0.05 * Math.max(1, Math.abs(qty));
    out.lines.push({ desc: text, price: price ?? null, net: net ?? null, qty, total: total ?? null, checked: Boolean(vatOk && totalOk) });
  });
  return out;
}

/** כל החשבוניות בקובץ. מחזיר null אם הקובץ לא נראה כמו חשבוניות */
export async function readInvoices(pdfjs, data) {
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const byNo = new Map();
  let prev = {}, supplier = '';
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const runs = pageRuns(tc.items);
    if (p === 1) supplier = runs.find((r) => /בע"?מ$/.test(r.s) && r.y > 700)?.s || '';
    const res = readInvoicePage(runs, prev);
    if (!res) { if (p === 1) return null; continue; }
    prev = res;
    if (!byNo.has(res.no)) byNo.set(res.no, { no: res.no, type: res.type, date: res.date, lines: [] });
    byNo.get(res.no).lines.push(...res.lines);
  }
  const invoices = [...byNo.values()];
  if (!invoices.some((x) => x.lines.length)) return null;
  return { supplier, invoices };
}

/**
 * השורות שנכנסות למחירון: רק חשבוניות מס (לא זיכוי), רק שורות עם מחיר.
 * אותו תיאור בכמה חשבוניות – נשאר המחיר מהחשבונית האחרונה.
 */
export function invoiceLines({ invoices }) {
  const out = new Map();
  const skipped = { credit: 0, zero: 0 };
  for (const inv of invoices) {
    for (const l of inv.lines) {
      if (inv.type === 'credit') { skipped.credit++; continue; }
      if (!(l.price > 0)) { skipped.zero++; continue; }
      const key = l.desc.replace(/\s+/g, ' ').trim();
      const o = out.get(key);
      if (!o || inv.date > o.date || (inv.date === o.date && inv.no > o.invoice)) {
        out.set(key, { desc: key, price: l.price, date: inv.date, invoice: inv.no, checked: l.checked, count: (o?.count || 0) + 1 });
      } else o.count++;
    }
  }
  return { lines: [...out.values()], skipped };
}

/**
 * שורות חשבונית → פריטי חלקים (עם תאריך המחיר). שורה בלי סוג תיקון ("פלט מקשר ראשי", כלי עבודה)
 * או בלי יצרן ודגם (דבק, אלכוהול) – לא נכנסת למחירון, ומוחזרת ב-other
 */
export function invoiceItems(lines, opts = {}) {
  const items = [], other = [];
  for (const l of lines) {
    const partType = detectPartType(l.desc, opts.cfg);
    const it = partType ? makeItem(l.desc, '', l.price, null, l.desc, { ...opts, kind: 'parts', partType }) : null;
    if (!it || (!it.brand && !it.family)) { other.push(l); continue; }
    items.push({ ...it, priceDate: l.date, invoice: l.invoice, src: 'invoice' });
  }
  return { items, other };
}

/**
 * המחיר העדכני ביותר קובע – לכל דגם + סוג תיקון + איכות (+ מסגרת) אצל הספק:
 * - כמה שורות מהחשבוניות לאותה איכות – נשארת האחרונה
 * - יש כבר מחיר (מוואטסאפ / ידני) שעודכן אחרי תאריך החשבונית – המחיר מהחשבונית לא נכנס (stale)
 * - המחיר הקיים ישן יותר – מוחלף במחיר מהחשבונית (drop: המפתחות הישנים שיוצאים)
 */
export function latestInvoicePrices(oldItems, newItems, cfg, supplierId) {
  const gk = (it) => `${it.mkey}|${it.partType}|${groupId(partQuality({ ...it, supplierId }, cfg))}`;
  const best = new Map();
  for (const n of newItems) {
    const k = gk(n);
    const b = best.get(k);
    if (!b || (n.priceDate || 0) > (b.priceDate || 0)) best.set(k, n);
  }
  const oldBy = new Map();
  for (const o of oldItems || []) {
    if (o.kind !== 'part') continue;
    const k = gk(o);
    if (!oldBy.has(k)) oldBy.set(k, []);
    oldBy.get(k).push(o);
  }
  const keep = [], stale = [], drop = new Set();
  for (const [k, n] of best) {
    const olds = oldBy.get(k) || [];
    const newer = olds.filter((o) => (o.updatedAt || 0) > (n.priceDate || 0)).sort((a, b) => b.updatedAt - a.updatedAt);
    if (newer.length) { stale.push({ item: n, newer: newer[0] }); continue; }
    for (const o of olds) drop.add(o.key);
    const prev = olds.find((o) => o.key === n.key) || [...olds].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0] || null;
    keep.push({ item: n, prev });
  }
  return { keep, stale, drop, superseded: newItems.length - best.size };
}

/** שמירה: המחירון של הספק אחרי המחירים מהחשבוניות (עדכון חלקי – שאר המחירים נשארים) */
export function applyInvoicePrices(oldItems, newItems, cfg, supplierId, mergeItems) {
  const { keep, drop } = latestInvoicePrices(oldItems, newItems, cfg, supplierId);
  const base = (oldItems || []).filter((o) => !drop.has(o.key));
  const merged = mergeItems(base, keep.map((x) => x.item), { replace: false });
  // מחיר שהחליף פריט ישן בכתיב אחר (מפתח אחר) – "היה" לפי הפריט הישן
  const prevOf = new Map(keep.filter((x) => x.prev && x.prev.key !== x.item.key).map((x) => [x.item.key, x.prev]));
  return merged.map((r) => {
    const p = prevOf.get(r.key);
    if (!p) return r;
    const changed = p.price !== r.price;
    return { ...r, prevPrice: changed ? p.price : p.prevPrice ?? null, changedAt: changed ? r.updatedAt : p.changedAt ?? r.updatedAt,
      prevSrc: changed ? { src: srcOf(p), invoice: p.invoice || null, at: p.updatedAt || null } : p.prevSrc || null };
  });
}

export const fmtDate = (ts) => {
  if (!ts) return '';
  const d = new Date(ts);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(2)}`;
};
