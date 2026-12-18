// Ticket #396 (owner report): a draft quote must show the CURRENT default notes and terms from Business settings, not the text that was
// current the day the draft was first saved. Once a quote is issued its text is frozen. Text the user typed themselves is never replaced.
//   T1  Untouched draft: after the defaults change, the form data (QuoteService.get) and the PDF show the NEW defaults.
//   T2  Draft whose terms were edited by the user keeps the typed text after the defaults change.
//   T3  Issuing freezes the defaults of that day: later changes to the defaults do not touch the issued quote or its PDF.
//   T4  Re-saving an untouched draft (the builder sends back the text it showed) still follows later changes.
import { describe, expect, it } from 'vitest';
import { memoryApp, seedQuote } from './helpers';

type App = ReturnType<typeof memoryApp>;
const setDefaults = (app: App, defaultNotes: string, defaultTerms: string) => app.settingsService.update({ ...app.settingsService.load(), defaultNotes, defaultTerms });
const pdfText = (app: App, id: number) => app.pdfService.quoteModel(id).sections.map((s) => `${s.heading}: ${s.text}`).join('\n');

describe('draft shows current default notes and terms (#396)', () => {
  it('T1: an untouched draft follows a change of the default terms and notes', () => {
    const app = memoryApp();
    setDefaults(app, 'Old notes', 'Old terms');
    const { quote } = seedQuote(app);
    setDefaults(app, 'New notes', 'New terms');
    const q = app.quoteService.get(quote.id);
    expect([q.notes, q.terms]).toEqual(['New notes', 'New terms']);
    expect(pdfText(app, quote.id)).toContain('Terms & Conditions: New terms');
    expect(pdfText(app, quote.id)).toContain('Notes: New notes');
    expect(pdfText(app, quote.id)).not.toContain('Old terms');
  });

  it('T2: terms the user typed are kept', () => {
    const app = memoryApp();
    setDefaults(app, 'Old notes', 'Old terms');
    const { quote } = seedQuote(app, { terms: 'Pay in 3 days' });
    setDefaults(app, 'New notes', 'New terms');
    const q = app.quoteService.get(quote.id);
    expect(q.terms).toBe('Pay in 3 days');
    expect(q.notes).toBe('New notes');
    expect(pdfText(app, quote.id)).toContain('Terms & Conditions: Pay in 3 days');
  });

  it('T3: an issued quote keeps the text of the day it was issued', () => {
    const app = memoryApp();
    setDefaults(app, 'Old notes', 'Old terms');
    const { quote } = seedQuote(app);
    app.quoteService.issue(quote.id);
    setDefaults(app, 'New notes', 'New terms');
    const q = app.quoteService.get(quote.id);
    expect([q.notes, q.terms]).toEqual(['Old notes', 'Old terms']);
    expect(pdfText(app, quote.id)).toContain('Terms & Conditions: Old terms');
  });

  it('T4: saving the draft again with the text the form showed does not freeze it', () => {
    const app = memoryApp();
    setDefaults(app, 'Old notes', 'Old terms');
    const { quote } = seedQuote(app);
    const shown = app.quoteService.get(quote.id);
    app.quoteService.updateDraft(quote.id, {
      customerId: shown.customerId, quoteDate: shown.quoteDate, discountType: 'NONE', productionValue: '14', productionUnit: 'days',
      items: [{ productId: shown.items[0].productId, quantity: '10' }], notes: shown.notes, terms: shown.terms,
    });
    setDefaults(app, 'New notes', 'New terms');
    expect(app.quoteService.get(quote.id).terms).toBe('New terms');
  });
});
