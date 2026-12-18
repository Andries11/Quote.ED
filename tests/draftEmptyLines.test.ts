// Ticket #336: leaving a new quote that had one complete line and one empty extra line (the kind "+ Add item" makes) showed
// "Item 2 needs a name." and the draft was not saved. A completely empty line is not part of the quote, so it is left out when
// the quote form saves; a line that is half filled is kept, so the user still gets the clear message.
//   E1  A line with nothing typed in the boxes that start empty (item, description, price, private production time and its unit)
//       is left out. Quantity and unit start filled in (1, each), so they alone do not make a line "typed". Spaces count as nothing.
//   E2  A line with anything typed in one of those boxes is kept
//   E3  The kept lines stay in their order; a form of empty lines gives no lines
import { describe, expect, it } from 'vitest';
import { withoutEmptyLines } from '../src/ui/js/core/DraftCheck.js';

const line = (typed: Partial<Record<'name' | 'description' | 'unitLabel' | 'quantity' | 'unitPrice' | 'productionValue' | 'productionUnit', string>> = {}) =>
  ({ productId: null, name: '', description: '', unitLabel: 'each', quantity: '1', unitPrice: '', productionValue: '', productionUnit: '', ...typed });

describe('empty extra lines are left out when the quote form saves (#336)', () => {
  it('E1: a line nobody typed in is left out, whatever its quantity and unit', () => {
    const belt = line({ name: 'Belt', unitPrice: '450' });
    expect(withoutEmptyLines([belt, line()])).toEqual([belt]);
    expect(withoutEmptyLines([line({ quantity: '3', unitLabel: 'pair' })])).toEqual([]);
    expect(withoutEmptyLines([line({ name: '   ', description: ' ' })])).toEqual([]);
  });

  it('E2: a line with anything typed in a box that starts empty is kept', () => {
    for (const typed of [{ name: 'Belt' }, { description: 'Brown stitching' }, { unitPrice: '0' }, { productionValue: '4' }, { productionUnit: 'days' }]) {
      expect(withoutEmptyLines([line(typed)])).toEqual([line(typed)]);
    }
  });

  it('E3: the kept lines stay in their order; only empty lines give none', () => {
    const a = line({ name: 'Key fob', unitPrice: '80' }), b = line({ description: 'Brown stitching' });
    expect(withoutEmptyLines([line(), a, line(), b, line()])).toEqual([a, b]);
    expect(withoutEmptyLines([line(), line()])).toEqual([]);
  });
});
