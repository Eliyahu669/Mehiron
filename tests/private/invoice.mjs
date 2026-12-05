// קובץ חשבוניות אמיתי של ספק (לא נמצא בריפו): node tests/private/invoice.mjs <קובץ.pdf> [-v]
import fs from 'fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readInvoices, invoiceLines, invoiceItems, fmtDate } from '../../src/lib/invoice.js';

const file = process.argv.slice(2).find((a) => !a.startsWith('-'));
if (!file || !fs.existsSync(file)) { console.log('אין קובץ חשבוניות – מדלג'); process.exit(0); }
const res = await readInvoices(pdfjs, new Uint8Array(fs.readFileSync(file)));
if (!res) { console.log('✗ הקובץ לא זוהה כחשבוניות'); process.exit(1); }
const all = res.invoices.flatMap((i) => i.lines);
const bad = all.filter((l) => !l.checked || !l.desc);
const { lines, skipped } = invoiceLines(res);
const { items, other } = invoiceItems(lines, { cfg: {} });
const dates = res.invoices.map((i) => i.date).sort((a, b) => a - b);
console.log(`${res.supplier}: ${res.invoices.length} חשבוניות (${fmtDate(dates[0])}–${fmtDate(dates.at(-1))}), ${all.length} שורות, ${bad.length} לא עברו בדיקת מע"מ`);
console.log(`למחירון: ${lines.length} פריטים שונים → ${items.length} חלקים, ${other.length} לא חלק לתיקון · דילוג: ${JSON.stringify(skipped)}`);
for (const l of bad) console.log('  ✗', JSON.stringify(l));
if (process.argv.includes('-v')) for (const it of items) console.log(`  ${String(it.price).padStart(5)} | ${fmtDate(it.priceDate)} | ${it.model} | ${it.partType} | ${it.variant} || ${it.raw}`);
process.exit(bad.length ? 1 : 0);
