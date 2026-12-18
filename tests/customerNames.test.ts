// Ticket #316: a draft carries no frozen customer copy, so the screens show its live customer's name (#56). They took it from the customer
// list, which stops at 500, so a customer past the 500th showed no name. Requirement: the name comes from the customer itself, read by id.
//   N1 every quote without a frozen copy gets its customer's live name, however many customers exist.
//   N2 quotes with a frozen copy, and quotes with no customer, need no read; each customer is read once.
import { describe, expect, it } from 'vitest';
import { liveCustomerNames } from '../src/ui/js/core/CustomerNames';
import type { Customer } from '../src/ui/js/types';

const customer = (id: number, name: string) => ({ id, name } as Customer);

describe('live customer names for drafts (#316)', () => {
  it('N1: a draft for customer 501 gets its name, read by id', async () => {
    const reads: number[] = [];
    const names = await liveCustomerNames(async id => { reads.push(id); return customer(id, `Customer ${id}`); }, [{ customerId: 501, customerSnapshot: null }]);
    expect(names.get(501)).toBe('Customer 501');
    expect(reads).toEqual([501]);
  });

  it('N2: frozen copies and quotes without a customer need no read; each customer is read once', async () => {
    const reads: number[] = [];
    const names = await liveCustomerNames(async id => { reads.push(id); return customer(id, `Customer ${id}`); }, [
      { customerId: 7, customerSnapshot: { name: 'Frozen', companyName: '' } },
      { customerId: null, customerSnapshot: null },
      { customerId: 9, customerSnapshot: null },
      { customerId: 9, customerSnapshot: null },
    ]);
    expect(reads).toEqual([9]);
    expect([...names]).toEqual([[9, 'Customer 9']]);
  });
});
