// Ticket #242 (owner request): a quote you started is saved as a Draft when you leave it, and starting a NEW quote for a customer
// who already has a draft asks whether to continue the draft or start a brand new quote.
//   Q1  Only DRAFT quotes of the SAME customer count, newest first; an issued quote or another customer's draft never does
//   Q2  The draft being edited is not offered as "another" draft of itself
//   Q3  A form is worth saving when at least one line has an item name and a price; an empty or half-empty form is not
//   Q4  The question names the drafts so the owner can recognise them
import { describe, expect, it } from 'vitest';
import { draftsFor, draftQuestion, worthSaving } from '../src/ui/js/core/DraftCheck.js';

const q = (id: number, customerId: number | null, status = 'DRAFT', subject = '') => ({ id, quoteNumber: `QT-00000${id}`, customerId, status, subject, quoteDate: '2026-12-01' });

describe('drafts of a customer (#242)', () => {
  it('Q1: only drafts of that customer, newest first', () => {
    const all = [q(1, 5), q(2, 5, 'ISSUED'), q(3, 6), q(4, 5), q(5, null)];
    expect(draftsFor(all, 5).map(d => d.id)).toEqual([4, 1]);
    expect(draftsFor(all, null)).toEqual([]);
  });
  it('Q2: the quote being edited is left out', () => { expect(draftsFor([q(1, 5), q(4, 5)], 5, 4).map(d => d.id)).toEqual([1]); });
});

describe('is the form worth saving (#242)', () => {
  const line = (name: string, price: string) => ({ productId: null, name, description: '', unitLabel: 'each', quantity: '1', unitPrice: price });
  it('Q3: needs an item with a name and a price', () => {
    expect(worthSaving([line('Belt', '450')])).toBe(true);
    expect(worthSaving([line('', ''), line('Belt', '450')])).toBe(true);
    expect(worthSaving([line('Belt', '')])).toBe(false);
    expect(worthSaving([line('', '450')])).toBe(false);
    expect(worthSaving([])).toBe(false);
  });
});

describe('the question (#242)', () => {
  it('Q4: one draft is named with its subject', () => {
    expect(draftQuestion('Thandi Nkosi', [q(4, 5, 'DRAFT', 'Saddle bags')])).toBe('Thandi Nkosi already has a draft quote: QT-000004 (Saddle bags). Carry on with that draft, or start a brand new quote and leave the draft alone?');
  });
  it('Q4: several drafts are all named', () => {
    expect(draftQuestion('Thandi Nkosi', [q(4, 5), q(1, 5)])).toBe('Thandi Nkosi already has 2 draft quotes: QT-000004, QT-000001. Carry on with the latest (QT-000004), or start a brand new quote and leave the drafts alone?');
  });
});
