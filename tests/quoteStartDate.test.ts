// Job cards (ticket #199, owner decision): when a quote is moved to started (In production), THAT DAY is recorded as its start date.
// A quote still in "To do" (accepted, not started) has no start date. The date is the day of the move, not the quote date.
//   S1  Draft, issued and accepted (To do) quotes have no start date.
//   S2  Moving Accepted -> In production records today's date (2026-03-05), not the quote date (2026-03-01).
//   S3  Completing it later (2026-03-20) keeps the start date; it is never overwritten.
//   S4  A move the rules refuse (Accepted -> Completed, skipping a step) records nothing.
//   S5  Converting to an invoice keeps the start date.
import { describe, expect, it } from 'vitest';
import { FixedClock, acceptedQuote, memoryApp, seedQuote } from './helpers';

describe('start date of a job (#199)', () => {
  it('S1: no start date before it is started', () => {
    const app = memoryApp();
    const { quote } = seedQuote(app);
    expect(app.quoteService.get(quote.id).startedAt).toBeNull();            // draft
    app.quoteService.issue(quote.id);
    expect(app.quoteService.get(quote.id).startedAt).toBeNull();            // issued
    app.quoteService.changeStatus(quote.id, 'ACCEPTED');
    expect(app.quoteService.get(quote.id).startedAt).toBeNull();            // accepted = To do
  });

  it('S2: moving to In production records the day of the move, not the quote date', () => {
    const clock = new FixedClock('2026-03-05');
    const app = memoryApp(clock);
    const { quote } = acceptedQuote(app);                                   // quoteDate is 2026-03-01
    expect(app.quoteService.get(quote.id).quoteDate).toBe('2026-03-01');
    expect(app.quoteService.changeStatus(quote.id, 'IN_PRODUCTION').startedAt).toBe('2026-03-05');
  });

  it('S3: completing it later keeps the start date', () => {
    const clock = new FixedClock('2026-03-05');
    const app = memoryApp(clock);
    const { quote } = acceptedQuote(app);
    app.quoteService.changeStatus(quote.id, 'IN_PRODUCTION');
    clock.date = '2026-03-20';
    const done = app.quoteService.changeStatus(quote.id, 'COMPLETED');
    expect(done.status).toBe('COMPLETED');
    expect(done.startedAt).toBe('2026-03-05');
  });

  it('S4: a refused move records nothing', () => {
    const app = memoryApp(new FixedClock('2026-03-05'));
    const { quote } = acceptedQuote(app);
    expect(() => app.quoteService.changeStatus(quote.id, 'COMPLETED')).toThrow();
    const after = app.quoteService.get(quote.id);
    expect(after.status).toBe('ACCEPTED');
    expect(after.startedAt).toBeNull();
  });

  it('S5: converting to an invoice keeps the start date', () => {
    const app = memoryApp(new FixedClock('2026-03-05'));
    const { quote } = acceptedQuote(app);
    app.quoteService.changeStatus(quote.id, 'IN_PRODUCTION');
    app.invoiceService.convertFromQuote(quote.id);
    expect(app.quoteService.get(quote.id)).toMatchObject({ status: 'INVOICED', startedAt: '2026-03-05' });
  });
});
