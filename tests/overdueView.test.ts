// Ticket #481 (owner): with more than 5 out-of-date quotes the list shows only 5 plus a "View more" button, which opens a table
// "Name | Out of date quotes | View quotes", and that button opens that person's out-of-date quotes. "The person it is quoted to" = the customer.
// Expected values are worked out by hand. Today = 2026-03-20; a job promised 2026-03-19 or earlier is overdue.
//   O1  Only OVERDUE jobs are counted (promised 19 Mar is overdue, due today 20 Mar and later are not)
//   O2  Overdue jobs are grouped per customer with the right count: Ann 3, Bob 2
//   O3  The biggest group comes first; equal counts go by name
//   O4  A job without a customer still gets a row, "No customer", id 0
//   O5  A customer's list is the most overdue job first
//   O6  The preview size is 5
import { describe, expect, it } from 'vitest';
import { OVERDUE_PREVIEW, NO_CUSTOMER, groupOverdue, overdueQuotes } from '../src/ui/js/core/OverdueGroups.js';

const TODAY = '2026-03-20';
const job = (id: number, customerId: number | null, name: string | null, promised: string) =>
  ({ id, quoteNumber: `QT-${id}`, status: 'IN_PRODUCTION', startedAt: '2026-01-01', promisedDate: promised, customerId, customerSnapshot: name ? { name } : null });

describe('overdue quotes by person (#481)', () => {
  const jobs = [job(1, 7, 'Ann', '2026-03-10'), job(2, 7, 'Ann', '2026-03-01'), job(3, 7, 'Ann', '2026-03-19'),
    job(4, 8, 'Bob', '2026-03-05'), job(5, 8, 'Bob', '2026-02-20'), job(6, 9, 'Cy', '2026-03-20'), job(7, 9, 'Cy', '2026-04-30')];
  it('O1: only overdue jobs count', () => { expect(overdueQuotes(jobs, TODAY).map(q => q.id).sort()).toEqual([1, 2, 3, 4, 5]); });
  it('O2: grouped per customer with counts (Ann 3, Bob 2)', () => {
    expect(groupOverdue(jobs, TODAY).map(g => [g.name, g.quotes.length])).toEqual([['Ann', 3], ['Bob', 2]]);
  });
  it('O3: biggest group first, ties by name', () => {
    const tie = [job(1, 2, 'Zed', '2026-03-01'), job(2, 1, 'Amy', '2026-03-01'), job(3, 3, 'Big', '2026-03-01'), job(4, 3, 'Big', '2026-03-02')];
    expect(groupOverdue(tie, TODAY).map(g => g.name)).toEqual(['Big', 'Amy', 'Zed']);
  });
  it('O4: no customer still gets a row', () => {
    const [g] = groupOverdue([job(1, null, null, '2026-03-01')], TODAY);
    expect([g.customerId, g.name, g.quotes.length]).toEqual([NO_CUSTOMER, 'No customer', 1]);
    expect(NO_CUSTOMER).toBe(0);
  });
  it('O5: a customer\'s list starts with the most overdue job', () => {
    expect(groupOverdue(jobs, TODAY)[0].quotes.map(q => q.id)).toEqual([2, 1, 3]);
  });
  it('O6: the preview shows 5', () => { expect(OVERDUE_PREVIEW).toBe(5); });
});
