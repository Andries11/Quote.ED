// Job cards (ticket #199, owner request): a job in production may be moved BACK to To do.
// Then it shows no start or finish date (the card model hides them), the old start date is NOT deleted from the database,
// and when the job is started again the NEW day becomes its start date.
//   B1  In production -> Accepted (To do) is allowed, and the stored start date is still there afterwards.
//   B2  Starting again on a later day (2026-03-12) replaces the start date with that day.
//   B3  Only that one step back is allowed: Completed cannot go back, To do cannot jump to Completed, In production cannot go to Issued.
//   B4  A card in To do shows no start and no finish date even though a start date is stored (it says "Not started yet").
//   B5  The board knows the step back: only the In production column has one, and it leads to To do.
import { describe, expect, it } from 'vitest';
import { StatusRules } from '../src/domain/StatusRules';
import { FixedClock, acceptedQuote, memoryApp } from './helpers';
import { buildJobCard, JOB_COLUMNS, type JobQuote } from '../src/ui/js/views/job-cards/jobCard.js';

describe('moving a job back to To do (#199)', () => {
  it('B1: allowed, and the start date stays stored', () => {
    const app = memoryApp(new FixedClock('2026-03-05'));
    const { quote } = acceptedQuote(app);
    app.quoteService.changeStatus(quote.id, 'IN_PRODUCTION');
    const back = app.quoteService.changeStatus(quote.id, 'ACCEPTED');
    expect(back.status).toBe('ACCEPTED');
    expect(back.startedAt).toBe('2026-03-05');
  });

  it('B2: starting again later gives the new start date', () => {
    const clock = new FixedClock('2026-03-05');
    const app = memoryApp(clock);
    const { quote } = acceptedQuote(app);
    app.quoteService.changeStatus(quote.id, 'IN_PRODUCTION');
    app.quoteService.changeStatus(quote.id, 'ACCEPTED');
    clock.date = '2026-03-12';
    expect(app.quoteService.changeStatus(quote.id, 'IN_PRODUCTION').startedAt).toBe('2026-03-12');
  });

  it('B3: no other backward or skipping step is allowed', () => {
    expect(() => StatusRules.assertQuoteTransition('IN_PRODUCTION', 'ACCEPTED')).not.toThrow();
    for (const [from, to] of [['COMPLETED', 'IN_PRODUCTION'], ['COMPLETED', 'ACCEPTED'], ['ACCEPTED', 'COMPLETED'], ['IN_PRODUCTION', 'ISSUED'], ['IN_PRODUCTION', 'DRAFT']] as const) {
      expect(() => StatusRules.assertQuoteTransition(from, to), `${from} -> ${to}`).toThrow();
    }
  });

  it('B4: a To do card hides the stored start date and has no finish date', () => {
    const quote = { id: 1, quoteNumber: 'QT-000001', subject: 'S', status: 'ACCEPTED', quoteDate: '2026-03-01', startedAt: '2026-03-05', productionValue: '3', productionUnit: 'weeks',
      finalTotal: '10.00', currencyCode: 'ZAR', customerId: null, customerSnapshot: null, items: [] } as JobQuote;
    const card = buildJobCard(quote, undefined);
    expect(card.dates).toEqual([]);
    expect(card.note).toBe('Not started yet');
  });

  it('B5: only In production has a way back, and it leads to To do', () => {
    expect(JOB_COLUMNS.map(c => [c.status, c.back])).toEqual([['ACCEPTED', null], ['IN_PRODUCTION', 'ACCEPTED'], ['COMPLETED', null]]);
  });
});
