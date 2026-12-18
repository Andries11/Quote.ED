// The user guides explain the parts of the app that ticket #337 found missing, in both languages. Requirements:
//   H1 (#337 item 1, feature #241) The private production time under each quote line is marked on the quote picture: it is never printed,
//      and the job card uses it for "Finish by". The Job cards tip about "Finish by" says the line times come first (the rule of #241).
//   H2 (#337 item 2, feature #242) The question asked when the chosen customer already has a draft is pictured, with both answers named
//      by their button words ("Carry on with ..." and "Start a new quote").
//   H3 (#337 item 3, feature #248) The promise line on a started job card is marked, with the app's own warning words, and the guides say
//      where else the warnings show: the box on the Dashboard and the window "Jobs nearing the promised date" when the app opens.
//   H4 (feature #242, found while doing #337) The quote page no longer promises that a half-finished quote is "still here" when you come
//      back: a new quote with an item and a price is saved as a draft when you leave. "Save draft" no longer says nothing needs filling in
//      (a draft needs at least one item with a price; the customer and the production time can wait until the quote is issued).
// Every new mark also needs text in both languages; tests/userGuide.test.ts (UG1 to UG4) checks that and the PDFs.
import { describe, it, expect } from 'vitest';

type Mark = { sel: string };
type Figure = { id: string; marks: Mark[] };
type Page = { summary: string; marks: string[]; notes?: { text: string }[] };
type Text = { figures: Record<string, Page> };
const load = async () => ({
  figures: (await import('../scripts/guide/figures.mjs')).FIGURES as Figure[],
  en: (await import('../scripts/guide/text.en.mjs')).default as Text,
  af: (await import('../scripts/guide/text.af.mjs')).default as Text,
});

/**
 * The guide text of the mark that points at an element, in both languages.
 * @param sel the element's selector, exactly as figures.mjs has it
 * @returns the figure id and the English and Afrikaans explanations; fails when no figure marks the element
 */
async function markText(sel: string): Promise<{ id: string; en: string; af: string }> {
  const { figures, en, af } = await load();
  const fig = figures.find(f => f.marks.some(m => m.sel === sel));
  expect(fig, `no guide picture marks ${sel}`).toBeDefined();
  const i = fig!.marks.findIndex(m => m.sel === sel);
  return { id: fig!.id, en: en.figures[fig!.id].marks[i], af: af.figures[fig!.id].marks[i] };
}

/**
 * Everything a guide says on one page: the summary, the mark explanations and the notes.
 * @param page the page's text in one language
 * @returns all of it as one text
 */
const all = (page: Page): string => [page.summary, ...page.marks, ...(page.notes ?? []).map(n => n.text)].join('\n');

describe('H1 the private production time of a quote line (#337, #241)', () => {
  it('is marked on the quote picture, says it is never printed, and that it sets "Finish by"', async () => {
    const t = await markText('.item-row .item-private');
    expect(t.id).toBe('quote-top');
    expect(t.en).toMatch(/never/); expect(t.af).toMatch(/nooit/);
    expect(t.en).toContain('Finish by'); expect(t.af).toContain('Finish by');
  });
  it('the Job cards tip says "Finish by" uses the private line times first', async () => {
    const { en, af } = await load();
    expect(all(en.figures.jobs)).toMatch(/Finish by is the day you started plus the longest of your private production times/);
    expect(all(af.figures.jobs)).toMatch(/"Finish by" is die dag waarop jy begin het plus die langste van jou private produksietye/);
  });
});

describe('H2 the draft question (#337, #242)', () => {
  it('the question and both answers are marked on one picture, with the button words', async () => {
    const question = await markText('.modal-body p');
    const carryOn = await markText('.modal button:has-text("Carry on with")');
    const fresh = await markText('.modal button:has-text("Start a new quote")');
    expect(new Set([question.id, carryOn.id, fresh.id]).size).toBe(1);
    for (const lang of ['en', 'af'] as const) { expect(carryOn[lang]).toContain('Carry on with'); expect(fresh[lang]).toContain('Start a new quote'); }
  });
});

describe('H3 the promise warnings (#337, #248)', () => {
  it('the promise line on a job card is marked, with the warning words the app shows', async () => {
    const t = await markText('.job-card .promise');
    expect(t.id).toBe('jobs');
    for (const words of ['Half the promised time has passed', 'Nearing the promised date', 'Due today', 'OVERDUE']) { expect(t.en).toContain(words); expect(t.af).toContain(words); }
  });
  it('the Job cards and Dashboard pages say where else the warnings show', async () => {
    const { en, af } = await load();
    for (const g of [en, af]) {
      expect(all(g.figures.jobs)).toContain('Jobs nearing the promised date');
      expect(all(g.figures.jobs)).toContain('Dashboard');
      expect(all(g.figures.dashboard)).toContain('Jobs nearing the promised date');
    }
  });
});

describe('H4 drafts are described as the app now works (#242)', () => {
  it('leaving a quote: saved as a draft, no "still here" promise', async () => {
    const { en, af } = await load();
    expect(all(en.figures['quote-top'])).not.toMatch(/still here/);
    expect(all(af.figures['quote-top'])).not.toMatch(/nog hier/);
    expect(all(en.figures['quote-top'])).toMatch(/saved as a Draft/);
    expect(all(af.figures['quote-top'])).toMatch(/as 'n konsep \("Draft"\) gestoor/);
  });
  it('Save draft says a draft needs one item with a price, not that nothing needs filling in', async () => {
    const t = await markText('.actions button:has-text("Save draft")');
    expect(t.en).not.toMatch(/Nothing needs to be filled in/); expect(t.af).not.toMatch(/Niks hoef ingevul te wees/);
    expect(t.en).toMatch(/one item with a price/); expect(t.af).toMatch(/een item met 'n prys/);
  });
});
