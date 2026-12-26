// Ticket #346 (owner decision: option A, "only retrieve what is in the DB"): the Job cards board asks the service for what it SHOWS,
// not for 2,000 quotes and 500 invoices. Requirements, from the issue:
//   B1 Every ACCEPTED (To do) and IN_PRODUCTION job is returned.
//   B2 Of the COMPLETED and INVOICED jobs only the newest 10 are returned (highest quote id first), and the total number of them is
//      reported so the screen can say how many older ones are left out.
//   B3 Only the invoices of the returned jobs are returned (none for open jobs, none for older completed jobs left out).
//   B4 Quotes in any other status (draft, issued, declined...) are not returned.
//   B5 The number the screen keeps for the Completed column equals the number the service returns.
import { describe, expect, it } from 'vitest';
import { acceptedQuote, memoryApp, seedQuote } from './helpers';
import { JOB_BOARD_DONE_LIMIT } from '../src/services/DashboardService';
import { COMPLETED_LIMIT } from '../src/ui/js/views/job-cards/jobCard';

/** Makes `count` accepted quotes; returns their ids in creation order. */
function jobs(app: ReturnType<typeof memoryApp>, count: number): number[] {
  return Array.from({ length: count }, () => acceptedQuote(app).quote.id);
}

describe('job board query (#346)', () => {
  it('B1/B4 returns every To do and In production job, and nothing in other statuses', () => {
    const app = memoryApp();
    const [todo1, todo2, started] = jobs(app, 3);
    app.quoteService.changeStatus(started, 'IN_PRODUCTION');
    seedQuote(app);                                                      // a plain draft ...
    const issued = seedQuote(app).quote; app.quoteService.issue(issued.id);   // ... and an issued, not accepted quote stay off the board
    const board = app.dashboardService.jobBoard();
    expect(board.open.map(q => q.id).sort((a, b) => a - b)).toEqual([todo1, todo2, started]);
    expect(board.open.every(q => q.status === 'ACCEPTED' || q.status === 'IN_PRODUCTION')).toBe(true);
    expect(board.done).toEqual([]); expect(board.doneTotal).toBe(0);
  });

  it('B2/B3 returns the newest 10 of 13 completed and invoiced jobs, the total, and only their invoices', () => {
    const app = memoryApp();
    const ids = jobs(app, 13);                                           // 13 jobs, ids ascending
    for (const id of ids) { app.quoteService.changeStatus(id, 'IN_PRODUCTION'); app.quoteService.changeStatus(id, 'COMPLETED'); }
    const invoiced = [ids[0], ids[12]];                                   // the OLDEST (left out) and the NEWEST (shown)
    const made = invoiced.map(id => app.invoiceService.convertFromQuote(id));
    const [open] = jobs(app, 1);                                          // one open job, which has no invoice
    const board = app.dashboardService.jobBoard();

    const newest10 = [...ids].sort((a, b) => b - a).slice(0, 10);
    expect(board.done.map(q => q.id)).toEqual(newest10);                  // highest id first
    expect(board.doneTotal).toBe(13);
    expect(board.open.map(q => q.id)).toEqual([open]);
    expect(board.invoices.map(i => i.sourceQuoteId)).toEqual([ids[12]]);   // the invoice of the older job is not loaded
    expect(board.invoices[0].id).toBe(made[1].id);
    expect(board.done.find(q => q.id === ids[12])?.status).toBe('INVOICED');   // an invoiced job counts as done
  });

  it('B5 the screen and the service agree on how many completed jobs are shown', () => {
    expect(COMPLETED_LIMIT).toBe(JOB_BOARD_DONE_LIMIT);
  });
});
