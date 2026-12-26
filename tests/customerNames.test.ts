// Ticket #316: a draft carries no frozen customer copy, so the screens show its live customer's name (#56). They took it from the customer
// list, which stops at 500, so a customer past the 500th showed no name. Requirement: the name comes from the customer itself, read by id.
//   N1 every quote without a frozen copy gets its customer's live name, however many customers exist.
//   N2 quotes with a frozen copy, and quotes with no customer, need no read; each customer is read once.
import { describe, expect, it } from 'vitest';
import { liveCustomerNames, quoteCustomerName } from '../src/ui/js/core/CustomerNames';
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

// Ticket #564: the Dashboard's Recent quotes showed "—" for a draft (no frozen copy), while the Quotes list showed the customer.
// Requirement: every list shows the frozen name if there is one, otherwise the customer's live name (#56), otherwise nothing.
//   N3 a draft shows its live customer's name; an issued quote shows its frozen name even if the customer was renamed; no customer gives ''.
describe('the name a quote row shows (#564)', () => {
  it('N3: frozen name first, then the live name, else empty', () => {
    const names = new Map([[5, 'Live Name']]);
    expect(quoteCustomerName({ customerId: 5, customerSnapshot: null }, names)).toBe('Live Name');
    expect(quoteCustomerName({ customerId: 5, customerSnapshot: { name: 'Frozen', companyName: '' } }, names)).toBe('Frozen');
    expect(quoteCustomerName({ customerId: null, customerSnapshot: null }, names)).toBe('');
  });
});
