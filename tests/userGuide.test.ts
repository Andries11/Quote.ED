import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { readPdf } from './pdfLayoutHelpers';

// Ticket #89, owner request: "a user guide for each page ... show what each element does, marked like fridge or gadget manuals ...
// English and Afrikaans ... a PDF with pictures".
//   UG1  EVERY page (route) of the app has a guide page with numbered marks on a picture of that page.
//   UG2  EVERY numbered mark has an explanation in BOTH languages, none empty, and the numbers match the picture.
//   UG3  The Afrikaans text is a real translation, not a copy of the English.
//   UG4  Both PDFs exist, are real PDFs with pictures, have the same number of pages, and contain every page title in their own language.
type Mark = { sel: string };
type Figure = { id: string; covers: string[]; marks: Mark[] };
type Text = { title: string; subtitle: string; figures: Record<string, { title: string; summary: string; marks: string[]; notes?: { kind: string; text: string }[] }> };
const load = async () => {
  const figures = (await import('../scripts/guide/figures.mjs')).FIGURES as Figure[];
  const en = (await import('../scripts/guide/text.en.mjs')).default as Text;
  const af = (await import('../scripts/guide/text.af.mjs')).default as Text;
  return { figures, en, af };
};
const routesInApp = () => [...readFileSync('src/ui/js/main.ts', 'utf8').matchAll(/\.add\('([^']+)'/g)].map(m => m[1]);

describe('user guide content (#89)', () => {
  it('UG1: every route of the app is covered by a guide page', async () => {
    const { figures } = await load();
    const covered = new Set(figures.flatMap(f => f.covers));
    const missing = routesInApp().filter(r => !covered.has(r));
    expect(missing, `routes with no guide page: ${missing.join(', ')}`).toEqual([]);
  });
  it('UG2: each figure has a title, a summary and one non-empty explanation per mark, in both languages', async () => {
    const { figures, en, af } = await load();
    for (const [lang, text] of [['en', en], ['af', af]] as const) {
      for (const f of figures) {
        const t = text.figures[f.id];
        expect(t, `${lang}: no text for figure ${f.id}`).toBeDefined();
        expect(t.title.trim(), `${lang} ${f.id} title`).not.toBe('');
        expect(t.summary.trim(), `${lang} ${f.id} summary`).not.toBe('');
        expect(t.marks.length, `${lang} ${f.id}: marks in text vs picture`).toBe(f.marks.length);
        t.marks.forEach((m, i) => expect(m.trim(), `${lang} ${f.id} mark ${i + 1}`).not.toBe(''));
      }
    }
  });
  it('UG3: the Afrikaans is not a copy of the English', async () => {
    const { figures, en, af } = await load();
    expect(af.title).not.toBe(en.title);
    for (const f of figures) {
      expect(af.figures[f.id].title, `${f.id} title`).not.toBe(en.figures[f.id].title);
      expect(af.figures[f.id].summary, `${f.id} summary`).not.toBe(en.figures[f.id].summary);
      const same = af.figures[f.id].marks.filter((m, i) => m === en.figures[f.id].marks[i]);
      expect(same, `${f.id}: marks left untranslated`).toEqual([]);
    }
  });
});

describe('user guide PDFs (#89)', () => {
  const file = (l: string) => `docs/user-guide/QuoteED-UserGuide-${l}.pdf`;
  it('UG4: both PDFs exist and are real PDFs with pictures', () => {
    for (const l of ['EN', 'AF']) {
      expect(existsSync(file(l)), file(l)).toBe(true);
      const bytes = readFileSync(file(l));
      expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
      expect(bytes.toString('latin1')).toMatch(/\/Subtype\s*\/Image/);        // contains pictures
    }
  });
  it('UG4: same page count, and every page title appears in its own language', async () => {
    const { figures, en, af } = await load();
    const pages = async (l: string) => readPdf(readFileSync(file(l)));
    const [pe, pa] = [await pages('EN'), await pages('AF')];
    expect(pe.length).toBe(pa.length);
    expect(pe.length).toBeGreaterThanOrEqual(figures.length);
    const flat = (p: Awaited<ReturnType<typeof pages>>) => p.map(pg => pg.items.map(i => i.str).join(' ')).join(' ').replace(/\s+/g, ' ');
    const [te, ta] = [flat(pe), flat(pa)];
    expect(te).toContain(en.title); expect(ta).toContain(af.title);
    for (const f of figures) { expect(te, `EN pdf lacks "${en.figures[f.id].title}"`).toContain(en.figures[f.id].title); expect(ta, `AF pdf lacks "${af.figures[f.id].title}"`).toContain(af.figures[f.id].title); }
  });
});
