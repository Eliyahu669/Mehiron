// בדיקות לקליטת חשבוניות ספק מ-PDF. נתונים מומצאים בלבד (בלי חשבוניות אמיתיות)
import test from 'node:test';
import assert from 'node:assert/strict';
import { pageRuns, readInvoicePage, fixBidi, invoiceLines, invoiceItems, latestInvoicePrices, applyInvoicePrices } from '../src/lib/invoice.js';
import { mergeItems } from '../src/lib/parser.js';
import { identify } from '../src/lib/normalize.js';
import { resolveQuality } from '../src/lib/repairs.js';

// דף מדומה כמו ש-pdf.js מחזיר: אות עברית = פריט נפרד (מימין לשמאל, בסדר הקריאה), מספר / מילה באנגלית = פריט אחד,
// ורווח רחב בין תאים בטבלה
const W = 5;
function cell(text, right, y) {
  const out = [];
  let x = right;
  for (const word of text.split(' ')) {
    if (/[֐-׿]/.test(word)) {
      for (const ch of word) { x -= W; out.push({ str: ch, transform: [1, 0, 0, 1, x, y], width: W, height: 10 }); }
    } else {
      x -= word.length * W;
      out.push({ str: word, transform: [1, 0, 0, 1, x, y], width: word.length * W, height: 10 });
    }
    x -= 4; // רווח בין מילים
  }
  out.push({ str: ' ', transform: [1, 0, 0, 1, x, y], width: 60, height: 0 }); // סוף התא
  return out;
}
function page({ title, date, rows }) {
  const items = [
    ...cell(title, 400, 590),
    ...cell(`תאריך חשבונית: ${date}`, 190, 655),
    ...cell('מק"ט', 490, 533), ...cell('תאור מוצר', 423, 533), ...cell('כמות', 331, 533),
  ];
  let y = 503;
  for (const r of rows) {
    items.push(...cell(r.total, 157, y), ...cell(`${r.price} ש"ח`, 241, y), ...cell(`${r.net} ש"ח`, 297, y), ...cell(`${r.qty} יח'`, 337, y));
    r.desc.forEach((line, i) => items.push(...cell(line, 460, y + 6 - i * 11.5)));
    items.push(...cell(r.sku, 523, y));
    y -= 30;
  }
  return pageRuns(items);
}

test('חשבונית: תיאור (גם בשתי שורות), מחיר ליח\' כולל מע"מ, כמות ובדיקת מע"מ', () => {
  const runs = page({
    title: 'חשבונית מס IN264000001 - העתק', date: '05/10/26',
    rows: [
      { desc: ['מכלול תצוגה אייפון 13 אינסל', 'A2633'], qty: '1.00', net: '84.75', price: '100.00', total: '100.00', sku: 'MIP-1' },
      { desc: ['סוללה אייפון 11 - A2221'], qty: '2.00', net: '50.85', price: '60.00', total: '120.00', sku: 'BIP-2' },
      { desc: ['כפר יונה'], qty: '1.00', net: '0.00', price: '0.00', total: '0.00', sku: '5' },
    ],
  });
  const res = readInvoicePage(runs);
  assert.equal(res.no, 'IN264000001');
  assert.equal(res.type, 'invoice');
  assert.equal(new Date(res.date).getDate(), 5);
  assert.equal(new Date(res.date).getMonth(), 9);
  assert.deepEqual(res.lines.map((l) => [l.desc, l.price, l.qty, l.checked]), [
    ['מכלול תצוגה אייפון 13 אינסל A2633', 100, 1, true],
    ['סוללה אייפון 11 - A2221', 60, 2, true],
    ['כפר יונה', 0, 1, true],
  ]);
});

test('חשבונית: מחיר שלא מתאים למע"מ מסומן כלא נבדק', () => {
  const runs = page({ title: 'חשבונית מס IN264000002 - העתק', date: '06/10/26',
    rows: [{ desc: ['סוללה אייפון 12 מיני'], qty: '1.00', net: '50.00', price: '80.00', total: '80.00', sku: 'B-1' }] });
  assert.equal(readInvoicePage(runs).lines[0].checked, false);
});

test('חשבונית: דף בלי חשבונית לא נקרא', () => {
  assert.equal(readInvoicePage(pageRuns(cell('סתם מסמך', 400, 500))), null);
});

test('סימנים שהתהפכו בהדפסה מימין לשמאל', () => {
  assert.equal(fixBidi('מכלול תצוגה אייפון +16 אינסל A3290'), 'מכלול תצוגה אייפון 16+ אינסל A3290');
  assert.equal(fixBidi('מכלול תצוגה סמסונג גלקסי +S25 S936'), 'מכלול תצוגה סמסונג גלקסי S25+ S936');
  assert.equal(fixBidi('גב אייפון 16 פלוס כולל מג סייף +NFC'), 'גב אייפון 16 פלוס כולל מג סייף +NFC');
  assert.equal(fixBidi('סוללה שיאומי BM5R )REDMI 12/ POCO M6 PRO)'), 'סוללה שיאומי BM5R (REDMI 12/ POCO M6 PRO)');
  assert.equal(fixBidi('דבק (שקוף)'), 'דבק (שקוף)');
});

const day = (d, m) => new Date(2026, m - 1, d, 12).getTime();

test('שורות למחירון: בלי זיכוי ובלי שורות 0, ומאותו תיאור – החשבונית האחרונה', () => {
  const { lines, skipped } = invoiceLines({ invoices: [
    { no: 'IN1', type: 'invoice', date: day(3, 6), lines: [{ desc: 'סוללה אייפון 13', price: 90 }, { desc: 'כפר יונה', price: 0 }] },
    { no: 'IN2', type: 'invoice', date: day(1, 10), lines: [{ desc: 'סוללה אייפון 13', price: 95 }] },
    { no: 'IN3', type: 'invoice', date: day(1, 8), lines: [{ desc: 'סוללה אייפון 13', price: 80 }] },
    { no: 'IK1', type: 'credit', date: day(2, 10), lines: [{ desc: 'סוללה אייפון 13', price: 70 }] },
  ] });
  assert.equal(lines.length, 1);
  assert.equal(lines[0].price, 95);
  assert.equal(lines[0].invoice, 'IN2');
  assert.equal(lines[0].count, 3);
  assert.deepEqual(skipped, { credit: 1, zero: 1 });
});

test('פריטים מחשבוניות: חלק לתיקון נכנס, כלי עבודה ופלטים בלי סוג תיקון – לא', () => {
  const lines = [
    { desc: 'מכלול תצוגה אייפון 16+ אינסל A3290', price: 145, date: day(30, 8), invoice: 'IN1' },
    { desc: 'מכלול תצוגה אייפון 13 אולטרה A2633', price: 120, date: day(19, 7), invoice: 'IN2' },
    { desc: 'פלט סמסונג גלקסי A52 שקע טעינה A525', price: 65, date: day(8, 10), invoice: 'IN3' },
    { desc: 'פלט סמסונג גלקסי A52 מקשר ראשי A525/ A526', price: 35, date: day(9, 10), invoice: 'IN4' },
    { desc: 'דבק למסכים 110ml B-7000 (שקוף)', price: 35, date: day(2, 9), invoice: 'IN5' },
    { desc: 'פינצטה ארוכה דגם RT-14A', price: 30, date: day(2, 9), invoice: 'IN5' },
  ];
  const { items, other } = invoiceItems(lines, { cfg: {} });
  assert.deepEqual(items.map((i) => [i.model, i.partType]), [['iPhone 16 Plus', 'screen'], ['iPhone 13', 'screen'], ['Galaxy A52', 'port']]);
  assert.deepEqual(other.map((l) => l.price), [35, 35, 30]);
  assert.equal(items[0].priceDate, day(30, 8));
  assert.equal(resolveQuality('screen', items[0].variant, {}).qid, 'incell');
  assert.equal(resolveQuality('screen', items[1].variant, {}).note, 'אולטרה', 'אין אייפון Ultra – זו דרגת המסך');
  assert.equal(resolveQuality('port', items[2].variant, {}).note, '', '"פלט" לא נחשב איכות');
});

test('צבעים ו"מכלול תצוגה" לא נחשבים איכות', () => {
  assert.deepEqual(resolveQuality('back', 'גב זכוכית שחור', {}), { qid: '', label: '', frame: null, note: '' });
  const r = resolveQuality('screen', 'מכלול תצוגה מקורי תכלת', {});
  assert.equal(r.qid, 'original');
  assert.equal(r.note, '');
});

test('זיהוי דגמים מהחשבוניות: פוקופון, קוד סוללה לפני הדגם, שני דגמים בשורה', () => {
  assert.equal(identify('גב שיאומי פוקופון M6 פרו שחור').model, 'POCO M6 Pro');
  assert.equal(identify('סוללה שיאומי BP4D (XIAOMI 13 PRO)').model, 'Xiaomi 13 Pro');
  assert.equal(identify('מכלול תצוגה שיאומי רדמי נוט 7/ 7 פרו שחור').model, 'Redmi Note 7');
  assert.equal(identify('Redmi Note 13 Pro+ 256').model, 'Redmi Note 13 Pro Plus');
  assert.equal(identify('Xiaomi 14T Pro 512').model, 'Xiaomi 14T Pro');
});

// פריט קיים במחירון הספק (למשל מהודעת וואטסאפ)
const oldPart = (over) => ({ kind: 'part', partType: 'battery', mkey: 'apple|iphone 13', model: 'iPhone 13', variant: 'סוללה', price: 85, ok: true, ...over });
const newPart = (over) => ({ ...oldPart({}), raw: 'סוללה אייפון 13', ...over });

test('המחיר העדכני קובע: מחיר מוואטסאפ שחדש מהחשבונית נשאר', () => {
  const old = [oldPart({ key: 'k1', price: 85, updatedAt: day(1, 12) })];
  const res = latestInvoicePrices(old, [newPart({ key: 'k1', price: 90, priceDate: day(25, 11) })], {}, 's1');
  assert.equal(res.keep.length, 0);
  assert.equal(res.stale.length, 1);
  assert.equal(res.stale[0].newer.price, 85);
  const merged = applyInvoicePrices(old, [newPart({ key: 'k1', price: 90, priceDate: day(25, 11) })], {}, 's1', mergeItems);
  assert.deepEqual(merged.map((x) => x.price), [85]);
});

test('המחיר העדכני קובע: חשבונית חדשה מהמחיר הקיים מחליפה אותו (גם בכתיב אחר של אותה איכות)', () => {
  const old = [oldPart({ key: 'old', variant: 'סוללה', price: 85, updatedAt: day(1, 9), changedAt: day(1, 9) }), oldPart({ key: 'other', mkey: 'apple|iphone 14', model: 'iPhone 14', price: 100, updatedAt: day(1, 9) })];
  const fresh = [
    newPart({ key: 'a', variant: 'סוללה שחור', price: 90, priceDate: day(3, 6) }),
    newPart({ key: 'b', variant: 'סוללה', price: 95, priceDate: day(25, 11) }),
  ];
  const res = latestInvoicePrices(old, fresh, {}, 's1');
  assert.equal(res.superseded, 1, 'שתי שורות לאותה איכות – נשארת האחרונה');
  assert.deepEqual(res.keep.map((x) => x.item.price), [95]);
  const merged = applyInvoicePrices(old, fresh, {}, 's1', mergeItems);
  const i13 = merged.filter((x) => x.mkey === 'apple|iphone 13');
  assert.equal(i13.length, 1);
  assert.equal(i13[0].price, 95);
  assert.equal(i13[0].updatedAt, day(25, 11), 'תאריך העדכון = תאריך החשבונית');
  assert.equal(i13[0].prevPrice, 85);
  assert.equal(merged.find((x) => x.key === 'other').price, 100, 'שאר המחירים של הספק נשארים');
});

test('מיזוג: פריט עם תאריך מחיר מקבל את התאריך שלו', () => {
  const out = mergeItems([], [newPart({ key: 'x', price: 90, priceDate: day(3, 6) })], { replace: false, now: day(5, 12) });
  assert.equal(out[0].updatedAt, day(3, 6));
  assert.equal(out[0].priceDate, undefined);
});
