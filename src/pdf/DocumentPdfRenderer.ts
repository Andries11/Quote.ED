import PDFDocument from 'pdfkit';
import { existsSync } from 'node:fs';
import type { DocumentViewModel } from './DocumentViewModel';

const M = 40;                 // page margin (pt)
const PAGE_W = 595.28;        // A4 portrait
const PAGE_H = 841.89;
const CONTENT_W = PAGE_W - 2 * M;
const COLS = { no: M, text: M + 28, qty: M + 290, rate: M + 370, amount: M + 440 };
const COL_W = { no: 24, text: 255, qty: 76, rate: 66, amount: CONTENT_W - 440 };

/**
 * Deterministic A4 renderer (spec §6). Subclasses only choose their accent colour and
 * can override hooks; layout, pagination and no-clipping rules live here once.
 */
export abstract class DocumentPdfRenderer {
  protected abstract readonly accent: string;
  protected readonly ink = '#222222';
  protected readonly muted = '#666666';

  render(model: DocumentViewModel): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margins: { top: M, bottom: M, left: M, right: M }, info: { Title: model.fileName.replace('.pdf', '') } });
      const chunks: Buffer[] = [];
      doc.on('data', c => chunks.push(c as Buffer));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      try {
        this.draw(doc, model);
        doc.end();
      } catch (e) { reject(e); }
    });
  }

  protected draw(doc: PDFKit.PDFDocument, m: DocumentViewModel): void {
    let y = this.header(doc, m);
    y = this.metaAndParties(doc, m, y);
    if (m.subject) { doc.font('Helvetica-Bold').fontSize(11).fillColor(this.ink).text(`Subject: ${m.subject}`, M, y, { width: CONTENT_W }); y = doc.y + 8; }
    if (m.highlight) y = this.highlight(doc, m.highlight, y);
    y = this.itemTable(doc, m, y);
    y = this.totals(doc, m, y);
    this.sections(doc, m, y);
  }

  private header(doc: PDFKit.PDFDocument, m: DocumentViewModel): number {
    let textX = M;
    if (m.logoPath && existsSync(m.logoPath)) {
      try { doc.image(m.logoPath, M, M, { fit: [80, 60] }); textX = M + 92; } catch { /* unreadable logo: skip, never crash */ }
    }
    doc.font('Helvetica-Bold').fontSize(12).fillColor(this.ink);
    let y = M;
    m.sellerLines.forEach((line, i) => {
      doc.font(i === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(i === 0 ? 12 : 9).fillColor(i === 0 ? this.ink : this.muted).text(line, textX, y, { width: 280 });
      y = doc.y + 1;
    });
    doc.font('Helvetica-Bold').fontSize(30).fillColor(this.accent).text(m.title, M, M, { width: CONTENT_W, align: 'right' });
    return Math.max(y, M + 64) + 18;
  }

  private metaAndParties(doc: PDFKit.PDFDocument, m: DocumentViewModel, y: number): number {
    // Bill To / Ship To on the left, document metadata on the right.
    let ly = y;
    const block = (label: string, ls: string[]) => {
      doc.font('Helvetica-Bold').fontSize(8).fillColor(this.muted).text(label.toUpperCase(), M, ly, { width: 240 });
      ly = doc.y + 2;
      ls.forEach((l, i) => { doc.font(i === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor(this.ink).text(l, M, ly, { width: 240 }); ly = doc.y + 1; });
      ly += 8;
    };
    block('Bill To', m.billTo.length ? m.billTo : ['—']);
    if (m.shipTo) block(m.shipLabel ?? 'Ship To', m.shipTo);

    let ry = y;
    for (const [label, value] of m.meta) {
      doc.font('Helvetica').fontSize(9).fillColor(this.muted).text(label, 330, ry, { width: 90 });
      doc.font('Helvetica-Bold').fontSize(9).fillColor(this.ink).text(value, 425, ry, { width: PAGE_W - M - 425, align: 'right' });
      ry = Math.max(doc.y, ry + 13) + 2;
    }
    return Math.max(ly, ry) + 6;
  }

  /**
   * Draws the highlighted band (on a quote: the expected production time, with the promised completion date under it once production started).
   * @param doc the PDF being drawn
   * @param h the band's label, its value and an optional second line
   * @param y where the band starts on the page
   * @returns where the next block starts
   */
  private highlight(doc: PDFKit.PDFDocument, h: { label: string; value: string; note?: string }, y: number): number {
    doc.roundedRect(M, y, CONTENT_W, h.note ? 42 : 26, 3).fill('#f4efe8');
    doc.font('Helvetica-Bold').fontSize(10).fillColor(this.accent).text(`${h.label}: `, M + 10, y + 8, { continued: true }).fillColor(this.ink).text(h.value);
    if (h.note) doc.font('Helvetica').fontSize(9).fillColor(this.ink).text(h.note, M + 10, y + 25);
    return y + (h.note ? 54 : 38);
  }

  private tableHeader(doc: PDFKit.PDFDocument, y: number): number {
    doc.rect(M, y, CONTENT_W, 20).fill(this.accent);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#ffffff');
    doc.text('#', COLS.no + 3, y + 6, { width: COL_W.no });
    doc.text('Item & Description', COLS.text, y + 6, { width: COL_W.text });
    doc.text('Qty', COLS.qty, y + 6, { width: COL_W.qty, align: 'right' });
    doc.text('Price', COLS.rate, y + 6, { width: COL_W.rate, align: 'right' });
    doc.text('Amount', COLS.amount, y + 6, { width: COL_W.amount - 4, align: 'right' });
    return y + 24;
  }

  private itemTable(doc: PDFKit.PDFDocument, m: DocumentViewModel, startY: number): number {
    let y = this.tableHeader(doc, this.ensureSpace(doc, startY, 60));
    for (const it of m.items) {
      doc.font('Helvetica-Bold').fontSize(10);
      const nameH = doc.heightOfString(it.text, { width: COL_W.text });
      doc.font('Helvetica').fontSize(9);
      const detailH = it.detail ? doc.heightOfString(it.detail, { width: COL_W.text }) : 0;
      const rowH = nameH + detailH + 10;
      if (y + rowH > PAGE_H - M - 30) {          // repeat the header on continuation pages (spec §6.3)
        doc.addPage();
        y = this.tableHeader(doc, M);
      }
      doc.font('Helvetica').fontSize(9).fillColor(this.ink).text(it.no, COLS.no + 3, y + 3, { width: COL_W.no });
      doc.font('Helvetica-Bold').fontSize(10).text(it.text, COLS.text, y + 3, { width: COL_W.text });
      if (it.detail) doc.font('Helvetica').fontSize(9).fillColor(this.muted).text(it.detail, COLS.text, y + 3 + nameH, { width: COL_W.text });
      doc.font('Helvetica').fontSize(9).fillColor(this.ink);
      doc.text(it.qty, COLS.qty, y + 3, { width: COL_W.qty, align: 'right' });
      doc.text(it.rate, COLS.rate, y + 3, { width: COL_W.rate, align: 'right' });
      doc.text(it.amount, COLS.amount, y + 3, { width: COL_W.amount - 4, align: 'right' });
      y += rowH;
      doc.moveTo(M, y).lineTo(M + CONTENT_W, y).lineWidth(0.5).strokeColor('#dddddd').stroke();
    }
    return y + 10;
  }

  private totals(doc: PDFKit.PDFDocument, m: DocumentViewModel, startY: number): number {
    const rowH = 18;
    let y = this.ensureSpace(doc, startY, m.totals.length * rowH + 10); // keep totals together
    const x = M + 270;
    for (const t of m.totals) {
      if (t.strong) doc.rect(x, y - 2, CONTENT_W - 270, rowH).fill('#f4efe8');
      doc.font(t.strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(t.strong ? 11 : 10).fillColor(this.ink);
      doc.text(t.label, x + 6, y + 2, { width: 110 });
      doc.text(t.value, x + 116, y + 2, { width: CONTENT_W - 270 - 122, align: 'right' });
      y += rowH;
    }
    return y + 14;
  }

  private sections(doc: PDFKit.PDFDocument, m: DocumentViewModel, startY: number): void {
    let y = startY;
    for (const s of m.sections) {
      doc.font('Helvetica').fontSize(9);
      const h = doc.heightOfString(s.text, { width: CONTENT_W }) + 20;
      y = this.ensureSpace(doc, y, Math.min(h, 120));
      doc.font('Helvetica-Bold').fontSize(9).fillColor(this.accent).text(s.heading, M, y, { width: CONTENT_W });
      doc.font('Helvetica').fontSize(9).fillColor(this.ink).text(s.text, M, doc.y + 2, { width: CONTENT_W });
      y = doc.y + 10;
    }
  }

  /** Starts a new page if `needed` points do not fit, so blocks never overlap or clip. */
  private ensureSpace(doc: PDFKit.PDFDocument, y: number, needed: number): number {
    if (y + needed > PAGE_H - M) { doc.addPage(); return M; }
    return y;
  }
}
