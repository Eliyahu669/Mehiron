// המחירים של ספק חלקים כטבלה: שורה לכל דגם מרשימת התיקונים, עמודה לכל חלק (העמודות של החברה בהגדרות).
// משמש גם את קובץ "חלקי חילוף" וגם את טבלת הספק באפליקציה
import { partQuality } from './pricing.js';
import { partColumns, columnOf, columnTarget, manualPart, effectivePartType, groupId, FRAME, optionName, repairLabel } from './repairs.js';
import { modelOfRow, sortRows } from './rmodels.js';
import { sheetOf, SHEETS } from './devices.js';

const cellKey = (rowKey, ci) => `${rowKey}\u0001${ci}`;

/** באיזו עמודה נמצא פריט (או -1) */
export function partColumnIndex(it, row, supplierId, cfg) {
  const repair = effectivePartType(it, cfg);
  const q = partQuality({ ...it, partType: repair, supplierId }, cfg);
  return columnOf(partColumns(sheetOf(row.brand), cfg), repair, q.qid, q.frame);
}

/** המחירים בתאים: Map(דגם+עמודה → הפריטים, הזול קודם). orphan – מחירים לדגם שלא ברשימה, nocol – בלי עמודה מתאימה */
export function partCells(items, supplierId, rmRows, cfg) {
  const rowByKey = new Map(rmRows.map((r) => [r.key, r]));
  const cells = new Map();
  let orphan = 0, nocol = 0;
  const nocolItems = []; // מחיר לדגם שברשימה, בלי עמודה שמתאימה לאיכות שלו – מוצג מתחת לטבלה כדי שלא ייעלם
  for (const it of items || []) {
    if (it.kind !== 'part') continue;
    const r = rowByKey.get(it.mkey);
    if (!r) { orphan++; continue; }
    const ci = partColumnIndex(it, r, supplierId, cfg);
    if (ci < 0) { nocol++; nocolItems.push({ it, row: r }); continue; }
    const k = cellKey(r.key, ci);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(it);
  }
  for (const l of cells.values()) l.sort((a, b) => a.price - b.price);
  return { cells, orphan, nocol, nocolItems, get: (row, ci) => cells.get(cellKey(row.key, ci)) || [] };
}

/**
 * כותב מחיר בתא (price = null מוחק): מעדכן את הפריט הזול שבתא, או יוצר פריט חדש באיכות של העמודה.
 * מחזיר { items, changed } – items עותק חדש (או אותו מערך אם לא השתנה)
 */
export function setPartCell(items, supplierId, row, ci, price, cfg, now = Date.now(), raw = 'ידני') {
  const cur = (items || []).filter((it) => it.kind === 'part' && it.mkey === row.key && partColumnIndex(it, row, supplierId, cfg) === ci)
    .sort((a, b) => a.price - b.price);
  if (price == null) {
    if (!cur.length) return { items, changed: false };
    const drop = new Set(cur);
    return { items: items.filter((x) => !drop.has(x)), changed: true };
  }
  if (cur.length && Math.abs(cur[0].price - price) < 0.005) return { items, changed: false };
  const col = partColumns(sheetOf(row.brand), cfg)[ci];
  const t = columnTarget(col);
  const it = manualPart({ model: modelOfRow(row), repair: t.repair, qid: t.qid, frame: t.frame, price, cfg, now, prev: cur[0] || null, variant: cur[0]?.variant ?? null });
  if (raw !== 'ידני' && it.raw === 'ידני') it.raw = raw; // הטקסט מהספק נשמר גם כשהמחיר משתנה בטבלה / באקסל
  it.src = raw === 'אקסל' ? 'excel' : 'manual';
  if (cur.length) return { items: items.map((x) => (x === cur[0] ? { ...it, key: cur[0].key } : x)), changed: true };
  const taken = new Set(items.map((x) => x.key));
  let k = it.key, c = 1;
  while (taken.has(k)) k = `${it.key}#${++c}`;
  return { items: [...items, { ...it, key: k }], changed: true };
}

/**
 * מחיר זהה לחלוטין אצל אותו ספק – אותו דגם, סוג תיקון, איכות ומסגרת (גם אם נכתב אחרת): נשאר רק מה שעודכן אחרון.
 * בתיקו (אותה שמירה) – האחרון ברשימה
 */
export function dedupeParts(items, supplierId, cfg) {
  const last = new Map();
  (items || []).forEach((it, i) => {
    if (it.kind !== 'part') return;
    const repair = effectivePartType(it, cfg);
    const k = `${it.mkey}|${repair}|${groupId(partQuality({ ...it, partType: repair, supplierId }, cfg))}`;
    const j = last.get(k);
    if (j == null || (it.updatedAt || 0) >= (items[j].updatedAt || 0)) last.set(k, i);
  });
  const keep = new Set(last.values());
  const out = (items || []).filter((it, i) => it.kind !== 'part' || keep.has(i));
  return { items: out, removed: (items || []).length - out.length };
}

/**
 * רשימת הפריטים של ספק חלקים – באותו סדר ובאותם שמות כמו בטבלה: חברה → דגם → עמודה.
 * כל שורה היא תא בטבלה (שם הדגם מרשימת הדגמים + שם העמודה). פריט בלי תא (הדגם לא ברשימה / אין עמודה לאיכות) – בסוף, "לטיפול"
 */
export function partEntries(items, supplierId, rmRows, cfg) {
  const rowByKey = new Map((rmRows || []).map((r) => [r.key, r]));
  const order = new Map(sortRows(rmRows || []).map((r, i) => [r.key, i]));
  const sheetIdx = (sh) => SHEETS.findIndex((x) => x.id === sh);
  const out = [];
  for (const it of items || []) {
    if (it.kind !== 'part') continue;
    const row = rowByKey.get(it.mkey) || null;
    const repair = effectivePartType(it, cfg);
    const q = partQuality({ ...it, partType: repair, supplierId }, cfg);
    const cols = row ? partColumns(sheetOf(row.brand), cfg) : null;
    const ci = row ? columnOf(cols, repair, q.qid, q.frame) : -1;
    const col = ci >= 0 ? cols[ci] : null;
    // עמודה שמקבלת כל איכות / מסגרת ("שקע טעינה") – האיכות של הפריט נכתבת אחרי שם העמודה
    const extra = col ? [col.qid === '*' && q.label ? q.label : '', col.frame === '*' && q.frame ? FRAME[q.frame] : ''].filter(Boolean).join(' · ') : '';
    out.push({
      it, row, ci, col, repair, sheet: sheetOf(row?.brand || it.brand), todo: !col,
      title: col ? [row.model, col.label, extra].filter(Boolean).join(' · ') : [row?.model || it.model || it.name, repairLabel(repair, cfg), optionName(q)].join(' · '),
      why: !row ? 'הדגם לא ברשימת הדגמים' : !col ? 'אין עמודה בטבלה לאיכות הזו' : '',
    });
  }
  return out.sort((a, b) => (a.todo - b.todo) || sheetIdx(a.sheet) - sheetIdx(b.sheet)
    || (order.get(a.row?.key) ?? 1e9) - (order.get(b.row?.key) ?? 1e9) || a.ci - b.ci || a.title.localeCompare(b.title, 'he'));
}
