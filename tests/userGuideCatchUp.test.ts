// The user guides catch up with this release (tickets #296, #325, #187, #237, #240 and #247). Requirements, one per ticket:
//   G1 (#296 and the owner's comment on it) The diagnostics file is described the same way in all five places, without promising more than the
//      masking does: "Personal details are masked as far as possible; please glance through the file before you send it. The app never sends it
//      anywhere." (the bundle header, the Diagnostics panel, the Help screen, the English guide, and the same in Afrikaans). The old promises are gone.
//   G2 (#325) The guide explains the colour button at the top right and its three choices, Light, Dark and System.
//   G3 (#187) The guide shows Settings > Production units, and the quote's production unit says it comes from that list.
//   G4 (#237) The guide explains Delivery: Collection or Deliver by courier, on the quote and the customer, and the collection address in settings.
//   G5 (#240) The guide shows the structured business address (street, suburb, city, province, postal code) and the banking fields.
//   G6 (#247) The guide says where a downloaded quote or invoice goes: Documents\QuoteED\Exports\Quotes (or Invoices)\<customer>.
// Every new mark also needs text in both languages; tests/userGuide.test.ts (UG1 to UG4) checks that and the PDFs.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

type Mark = { sel: string };
type Figure = { id: string; marks: Mark[] };
type Text = { figures: Record<string, { summary: string; marks: string[]; notes?: { text: string }[] }> };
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

const SENTENCE_EN = 'Personal details are masked as far as possible; please glance through the file before you send it. The app never sends it anywhere.';
const SENTENCE_AF = 'Persoonlike besonderhede word so ver moontlik gemasker; kyk asseblief deur die lêer voordat jy dit stuur. Die program stuur dit nooit êrens heen nie.';

describe('G1 the diagnostics file is described the same way everywhere (#296)', () => {
  it('the bundle header, the Diagnostics panel and the Help screen use the sentence', () => {
    for (const f of ['src/infra/DiagnosticsService.ts', 'src/ui/js/views/DiagnosticsPanel.ts', 'src/ui/js/views/HelpView.ts']) expect(readFileSync(f, 'utf8'), f).toContain(SENTENCE_EN);
  });
  it('the English and the Afrikaans guide use it on the diagnostics page', async () => {
    const { en, af } = await load();
    expect(en.figures.diagnostics.summary).toContain(SENTENCE_EN);
    expect(af.figures.diagnostics.summary).toContain(SENTENCE_AF);
  });
  it('the old, stronger promises are gone from all five places', () => {
    const old = /holds no customer details|masked of personal details|Personal details are masked in it|no customer names, phone numbers|geen kliëntbesonderhede|geen kliëntname/;
    for (const f of ['src/infra/DiagnosticsService.ts', 'src/ui/js/views/DiagnosticsPanel.ts', 'src/ui/js/views/HelpView.ts', 'scripts/guide/text.en.mjs', 'scripts/guide/text.af.mjs']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(old);
    }
  });
});

describe('G2 the colour button (#325)', () => {
  it('is marked and explained with its three choices in both languages', async () => {
    const t = await markText('#theme-toggle');
    for (const word of ['Light', 'Dark', 'System']) { expect(t.en).toContain(word); expect(t.af).toContain(word); }
    expect(t.af).toMatch(/donker/i);
  });
});

describe('G3 production units (#187)', () => {
  it('Settings > Production units is pictured: the list, adding a unit, renaming and removing one', async () => {
    for (const sel of ['#unit-list', '#unit-new', '#unit-add', '#unit-list button:has-text("Rename")', '#unit-list button:has-text("Remove")']) await markText(sel);
  });
  it("the quote's production unit says it comes from that list", async () => {
    const t = await markText('#qb-productionUnit');
    expect(t.en).toContain('Production units'); expect(t.af).toContain('Production units');
  });
});

describe('G4 delivery (#237)', () => {
  it('the quote, the customer and the collection address are marked and explained', async () => {
    for (const sel of ['#qb-deliveryMethod', '.modal select[name=deliveryMethod]']) {
      const t = await markText(sel);
      expect(t.en).toMatch(/Collection/); expect(t.en).toMatch(/courier/i);
      expect(t.af).toMatch(/Collection/); expect(t.af).toMatch(/koerier/i);
    }
    const c = await markText('textarea[name=collectionAddress]');
    expect(c.en).toMatch(/Collection/); expect(c.af).toMatch(/Collection/);
  });
});

describe('G5 business address and banking fields (#240)', () => {
  it('every structured address field and every banking field is marked', async () => {
    const sels = ['addressStreet', 'addressSuburb', 'addressCity', 'addressProvince', 'addressPostalCode', 'bankAccountOwner', 'bankName', 'bankAccountNumber', 'bankAccountType', 'bankBranchCode']
      .map(n => `[name=${n}]`);
    for (const sel of sels) await markText(sel);
  });
  it('the old free-text boxes say they print only while the fields above them are empty', async () => {
    for (const sel of ['textarea[name=address]', 'textarea[name=bankingDetails]']) {
      const t = await markText(sel);
      expect(t.en).toMatch(/only while/); expect(t.af).toMatch(/net .*solank/);
    }
  });
});

/**
 * Every piece of text in a guide, wherever it sits.
 * @param o the guide text (or a part of it)
 * @returns all its strings
 */
const strings = (o: unknown): string[] => typeof o === 'string' ? [o] : o && typeof o === 'object' ? Object.values(o).flatMap(strings) : [];

describe('G6 where downloads go (#247)', () => {
  it('both guides name the Exports folders for quotes and invoices', async () => {
    const { en, af } = await load();
    for (const [lang, text] of [['en', en], ['af', af]] as const) {
      const all = strings(text).join('\n');
      expect(all, lang).toContain('Documents\\QuoteED\\Exports\\Quotes');
      expect(all, lang).toContain('Documents\\QuoteED\\Exports\\Invoices');
    }
  });
});
