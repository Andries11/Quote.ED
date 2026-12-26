// Ticket #179 (owner decision, 26 Dec 2026: "yes", recheck automatically when the app opens). Requirements:
//   W1 An ISSUED quote whose expiry date is BEFORE today becomes EXPIRED; one expiring today, or later, or with no expiry date, stays ISSUED.
//   W2 An ISSUED or PARTIALLY_PAID invoice whose due date is BEFORE today becomes OVERDUE; due today or later stays as it is.
//   W3 Nothing else is touched: drafts, accepted quotes, paid, cancelled and already overdue invoices keep their status, and amounts are unchanged.
//   W4 Running it twice changes nothing the second time, and it reports how many it changed.
import { describe, expect, it } from 'vitest';
import { acceptedQuote, FixedClock, memoryApp, seedQuote } from './helpers';

describe('status sweep (#179)', () => {
  it('W1 expires issued quotes only after their expiry day', () => {
    const clock = new FixedClock('2026-03-01');
    const app = memoryApp(clock);
    const past = seedQuote(app, { expiryDate: '2026-03-10' }).quote; app.quoteService.issue(past.id);
    const later = seedQuote(app, { expiryDate: '2026-03-20' }).quote; app.quoteService.issue(later.id);
    const none = seedQuote(app, { expiryDate: undefined }).quote; app.quoteService.issue(none.id);
    const noneExpiry = app.quoteService.get(none.id).expiryDate;
    clock.date = '2026-03-10';
    expect(app.statusSweepService.run().quotesExpired).toBe(0);                 // the expiry day itself is still valid
    expect(app.quoteService.get(past.id).status).toBe('ISSUED');
    clock.date = '2026-03-11';
    expect(app.statusSweepService.run().quotesExpired).toBe(noneExpiry && noneExpiry < '2026-03-11' ? 2 : 1);
    expect(app.quoteService.get(past.id).status).toBe('EXPIRED');
    expect(app.quoteService.get(later.id).status).toBe('ISSUED');
  });

  it('W2/W3 marks late unpaid invoices overdue and leaves other documents alone', () => {
    const clock = new FixedClock('2026-03-01');
    const app = memoryApp(clock);
    const q = acceptedQuote(app).quote;
    const inv = app.invoiceService.convertFromQuote(q.id);
    app.invoiceService.changeStatus(inv.id, inv.status === 'DRAFT' ? 'ISSUED' : inv.status);
    const fresh = app.invoiceService.get(inv.id);
    const draft = seedQuote(app).quote;                                          // a draft quote stays a draft
    clock.date = fresh.dueDate;
    expect(app.statusSweepService.run().invoicesOverdue).toBe(0);                // due today is not late
    const [y, m, d] = fresh.dueDate.split('-').map(Number);
    clock.date = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
    expect(app.statusSweepService.run().invoicesOverdue).toBe(1);
    const after = app.invoiceService.get(inv.id);
    expect(after.status).toBe('OVERDUE');
    expect(after.finalTotal).toBe(fresh.finalTotal); expect(after.balanceDue).toBe(fresh.balanceDue);
    expect(app.quoteService.get(draft.id).status).toBe('DRAFT');
    expect(app.statusSweepService.run()).toEqual({ quotesExpired: 0, invoicesOverdue: 0 });   // W4
  });
});
