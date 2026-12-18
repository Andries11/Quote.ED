// Builds the two user-guide PDFs (English and Afrikaans) from the pictures in docs/user-guide/img, figures.mjs and the text files.
// Run: node scripts/guide/capture.mjs && node scripts/guide/build-pdf.mjs      (or: npm run guide)
import { createRequire } from 'node:module';
import { createWriteStream, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { FIGURES } from './figures.mjs';
import en from './text.en.mjs';
import af from './text.af.mjs';

const require = createRequire(import.meta.url);
const PDFDocument = require('pdfkit');

/** The app version the screens in the guide belong to. Change it together with the pictures when the screens change. */
const GUIDE_APP_VERSION = '0.4.0';
const IMG = resolve('docs/user-guide/img');
const P = { w: 595.28, h: 841.89 }, M = 40, CW = P.w - 2 * M;
const C = { brown: '#7a4a1e', red: '#d32f2f', text: '#222222', grey: '#666666', light: '#f6f1ea', line: '#d8cbb8', tip: '#2e7d32', note: '#1565c0', warning: '#b71c1c' };
const R = 'Helvetica', B = 'Helvetica-Bold';

const pngSize = file => { const b = readFileSync(file); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };

function badge(doc, n, cx, cy, r = 9, color = C.red) {
  doc.circle(cx, cy, r).fill(color);
  doc.fillColor('#fff').font(B).fontSize(r > 10 ? 12 : 9).text(String(n), cx - r, cy - (r > 10 ? 6 : 4.5), { width: 2 * r, align: 'center', lineBreak: false });
}

// A WARNING box needs more room on the left for its (longer) label than a TIP or NOTE box.
const textOffset = kind => (kind === 'warning' ? 108 : 72);
function noteHeight(doc, text, w, kind = 'note') { doc.font(R).fontSize(9.5); return Math.max(30, doc.heightOfString(text, { width: w - textOffset(kind) - 6 }) + 14); }
function noteBox(doc, labels, kind, text, x, y, w) {
  const h = noteHeight(doc, text, w, kind);
  doc.roundedRect(x, y, w, h, 4).fill(C.light);
  doc.rect(x, y, 5, h).fill(C[kind]);
  if (kind === 'warning') { doc.polygon([x + 22, y + 7], [x + 33, y + 25], [x + 11, y + 25]).fill(C.warning); doc.fillColor('#fff').font(B).fontSize(10).text('!', x + 11, y + 12, { width: 22, align: 'center', lineBreak: false }); }
  else doc.fillColor(C[kind]).font(B).fontSize(9).text(labels[kind], x + 11, y + 9, { width: 60, lineBreak: false });
  if (kind === 'warning') doc.fillColor(C.warning).font(B).fontSize(7.5).text(labels.warning, x + 38, y + 4, { width: 60, lineBreak: false });
  doc.fillColor(C.text).font(R).fontSize(9.5).text(text, x + textOffset(kind), y + 7, { width: w - textOffset(kind) - 6 });
  return h;
}

function title(doc, text, summary) {
  doc.addPage();
  doc.rect(0, 0, P.w, 6).fill(C.brown);
  doc.fillColor(C.brown).font(B).fontSize(19).text(text, M, M, { width: CW });
  let y = doc.y + 4;
  if (summary) { doc.fillColor(C.text).font(R).fontSize(10.5).text(summary, M, y, { width: CW }); y = doc.y + 10; }
  return y;
}

function cover(doc, t) {
  doc.addPage();
  doc.rect(0, 0, P.w, 360).fill(C.brown);
  doc.fillColor('#fff').font(B).fontSize(34).text(t.title, M, 110, { width: CW });
  doc.font(R).fontSize(17).fillColor('#f1e3cf').text(t.subtitle, M, doc.y + 16, { width: CW });
  doc.fillColor(C.text).font(R).fontSize(12).text(`${t.versionLabel}: ${GUIDE_APP_VERSION}`, M, 400, { width: CW });
  doc.fillColor(C.grey).fontSize(10).text(t.sampleNote, M, doc.y + 8, { width: CW });
  badge(doc, 1, M + 12, 500, 12); badge(doc, 2, M + 40, 500, 12); badge(doc, 3, M + 68, 500, 12);
}

function howToRead(doc, t) {
  const h = t.howToRead;
  let y = title(doc, h.title, h.intro);
  y += 6;
  for (const item of h.legend) {
    if (item.kind === 'mark') { badge(doc, 3, M + 12, y + 14, 12); doc.fillColor(C.text).font(R).fontSize(11).text(item.text, M + 36, y + 4, { width: CW - 40 }); y = Math.max(doc.y, y + 30) + 12; }
    else { y += noteBox(doc, t.labels, item.kind, item.text, M, y, CW) + 12; }
  }
  doc.fillColor(C.text).font(R).fontSize(11).text(h.outro, M, y + 6, { width: CW });
}

function quickStart(doc, t) {
  let y = title(doc, t.quickStart.title);
  y += 8;
  t.quickStart.steps.forEach((s, i) => {
    doc.font(R).fontSize(11);
    const h = Math.max(30, doc.heightOfString(s, { width: CW - 44 }) + 8);
    badge(doc, i + 1, M + 13, y + 13, 13, C.brown);
    doc.fillColor(C.text).font(R).fontSize(11).text(s, M + 38, y + 4, { width: CW - 44 });
    y += h + 10;
  });
}

function flow(doc, labels, x, y, w) {
  const gap = 14, bw = (w - gap * (labels.length - 1)) / labels.length;
  labels.forEach((l, i) => {
    const bx = x + i * (bw + gap);
    doc.roundedRect(bx, y, bw, 34, 5).fillAndStroke(C.light, C.brown);
    doc.fillColor(C.brown).font(B).fontSize(9).text(l, bx + 2, y + 12, { width: bw - 4, align: 'center', lineBreak: false });
    if (i < labels.length - 1) doc.polygon([bx + bw + 3, y + 11], [bx + bw + gap - 3, y + 17], [bx + bw + 3, y + 23]).fill(C.brown);
  });
  return y + 34;
}
function statuses(doc, t) {
  const s = t.statuses;
  let y = title(doc, s.title);
  y += 10;
  doc.fillColor(C.text).font(B).fontSize(12).text(s.quoteTitle, M, y, { width: CW }); y = doc.y + 8;
  y = flow(doc, s.quoteMain, M, y, CW) + 8;
  doc.font(R).fontSize(10).fillColor(C.text).text(s.quoteSide, M, y, { width: CW }); y = doc.y + 4;
  doc.text(s.quoteNote, M, y, { width: CW }); y = doc.y + 18;
  doc.fillColor(C.text).font(B).fontSize(12).text(s.invoiceTitle, M, y, { width: CW }); y = doc.y + 8;
  y = flow(doc, s.invoiceMain, M, y, CW * 0.7) + 8;
  doc.font(R).fontSize(10).fillColor(C.text).text(s.invoiceSide, M, y, { width: CW }); y = doc.y + 18;
  for (const [term, meaning] of s.explain) {
    doc.font(B).fontSize(10.5).fillColor(C.brown).text(term, M, y, { width: 150, lineBreak: false });
    doc.font(R).fontSize(10.5).fillColor(C.text).text(meaning, M + 160, y, { width: CW - 160 });
    y = Math.max(doc.y, y + 16) + 6;
  }
}

function figurePage(doc, t, fig, text) {
  let y = title(doc, text.title, text.summary);
  const n = text.marks.length, cols = n > 6 ? 2 : 1, colW = cols === 2 ? (CW - 20) / 2 : CW, textW = colW - 30;
  doc.font(R).fontSize(9.5);
  const hs = text.marks.map(m => Math.max(20, doc.heightOfString(m, { width: textW }) + 7));
  const perCol = Math.ceil(n / cols);
  const listH = Math.max(...Array.from({ length: cols }, (_, c) => hs.slice(c * perCol, (c + 1) * perCol).reduce((a, b) => a + b, 0)));
  const notes = text.notes ?? [];
  const notesH = notes.reduce((a, nn) => a + noteHeight(doc, nn.text, CW, nn.kind) + 8, 0);
  const bottom = P.h - 48;
  const boxH = Math.min(350, Math.max(140, bottom - y - listH - notesH - 22));
  const img = join(IMG, `${fig.id}.png`);
  const sz = pngSize(img), scale = Math.min(CW / sz.w, boxH / sz.h), iw = sz.w * scale, ih = sz.h * scale, ix = M + (CW - iw) / 2;
  doc.image(img, ix, y, { width: iw, height: ih });
  doc.rect(ix, y, iw, ih).lineWidth(0.8).stroke(C.line);
  y += ih + 14;
  const top = y;
  for (let c = 0; c < cols; c++) {
    let cy = top;
    for (let i = c * perCol; i < Math.min(n, (c + 1) * perCol); i++) {
      const cx = M + c * (colW + 20);
      badge(doc, i + 1, cx + 9, cy + 9, 9);
      doc.fillColor(C.text).font(R).fontSize(9.5).text(text.marks[i], cx + 26, cy + 2, { width: textW });
      cy += hs[i];
    }
  }
  y = top + listH + 8;
  for (const nn of notes) y += noteBox(doc, t.labels, nn.kind, nn.text, M, y, CW) + 8;
  if (y > bottom + 20) console.warn(`  warning: ${t.lang} "${text.title}" is close to the page end (y=${Math.round(y)})`);
}

function build(t, outFile) {
  const doc = new PDFDocument({ size: 'A4', margin: M, bufferPages: true, autoFirstPage: false, info: { Title: t.title, Author: 'Quote.ED', Subject: t.subtitle } });
  doc.pipe(createWriteStream(outFile));
  cover(doc, t); howToRead(doc, t); quickStart(doc, t); statuses(doc, t);
  for (const fig of FIGURES) figurePage(doc, t, fig, t.figures[fig.id]);
  const range = doc.bufferedPageRange();
  for (let i = 1; i < range.count; i++) {            // page footers (not on the cover)
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.fillColor(C.grey).font(R).fontSize(8.5).text(`${t.title}   |   ${t.labels.page} ${i + 1} ${t.labels.of} ${range.count}`, M, P.h - 30, { width: CW, align: 'center', lineBreak: false });
  }
  doc.end();
  return range.count;
}

for (const f of FIGURES) if (!existsSync(join(IMG, `${f.id}.png`))) throw new Error(`picture missing: ${f.id}.png. Run scripts/guide/capture.mjs first.`);
for (const [t, code] of [[en, 'EN'], [af, 'AF']]) {
  const pages = build(t, resolve(`docs/user-guide/QuoteED-UserGuide-${code}.pdf`));
  console.log(`${code}: ${pages} pages`);
}
