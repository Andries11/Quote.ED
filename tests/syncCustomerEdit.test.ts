// Ticket #414 (data loss), owner decision in the chat (19 Dec 2026): refresh quietly. A customer edit no longer counts as an edit of their
// quotes and invoices. Each PC refreshes its own copies when the newer customer record arrives. Payments and other document changes are kept.
// Owner decision #376 still holds: every quote and invoice shows the customer's current details.
// The ticket's scenario: PC A has a 10 x R450 quote, accepted and invoiced (R4,500.00 due); PC B joins and copies it; B, away from the shop,
// records R1,000.00 paid; later, at the shop, A changes the customer's phone; then both PCs pull. Each PC uses the sync repository exactly as
// AppContainer wires it; only JSON travels between them.
//   E1  A pulls first, then B: on both PCs the invoice keeps R1,000.00 paid and R3,500.00 due (R4,500.00 - R1,000.00), Partially paid
//       (spec §12: the status follows the amount paid), and the customer's quote and invoice show the new phone. Afterwards neither PC has
//       anything new: the refresh itself is quiet
//   E2  the same when B pulls first
//   E3  a customer edit leaves the sync time of their quote and invoice as it was, while that PC's documents show the new phone at once (#376)
import { describe, expect, it } from 'vitest';
import { LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import { SYNC_KINDS } from '../src/repositories/SyncRepository';
import { SyncExchange } from '../src/services/SyncExchange';
import { acceptedQuote, memoryApp } from './helpers';

const NEW_PHONE = '082 555 0199';   // the customer starts with 082 555 0100 (tests/helpers.ts)
/** The database stamps times to the millisecond: wait so two edits never share one. */
const later = () => new Promise(r => setTimeout(r, 5));

/** One PC: its app, its sync repository as AppContainer wires it, and its side of the exchange. */
function pc() {
  const app = memoryApp();
  return { app, repo: app.repositories.sync, ex: new SyncExchange(app.repositories.sync, LATEST_SCHEMA_VERSION, '0.7.0') };
}
type Pc = ReturnType<typeof pc>;
/** Asks `to` as over the wire: only JSON travels. */
const via = (to: Pc) => async (q: object) => JSON.parse(JSON.stringify(to.ex.answer(q)));

/** The ticket's scenario, up to the moment both PCs pull. */
async function scenario() {
  const a = pc();
  const { quote, customer } = acceptedQuote(a.app);
  const issued = a.app.invoiceService.changeStatus(a.app.invoiceService.convertFromQuote(quote.id).id, 'ISSUED');
  expect(issued.balanceDue, '10 x R450 = R4,500.00 due').toBe('4500.00');
  const b = pc();
  b.repo.prepareForJoin();                                               // B joins: it takes the group's data (owner decision on #380)
  await b.ex.pullFrom(via(a));
  await later();
  const onB = b.app.invoiceService.search('').find(i => i.invoiceNumber === issued.invoiceNumber)!;
  b.app.invoiceService.recordPayment(onB.id, '1000.00');              // B is away from the shop
  await later();
  a.app.customerService.update(customer.id, { ...customer, phone: NEW_PHONE });   // later, at the shop
  return { a, b, number: issued.invoiceNumber };
}

/**
 * What every PC must show once both have pulled (E1, E2).
 * @param p the PC
 * @param number the invoice number
 */
function expectPaymentAndNewPhone(p: Pc, number: string) {
  const inv = p.app.invoiceService.search('').find(i => i.invoiceNumber === number)!;
  expect([inv.paymentMade, inv.balanceDue, inv.status], 'R4,500.00 - R1,000.00 paid = R3,500.00 due').toEqual(['1000.00', '3500.00', 'PARTIALLY_PAID']);
  const customer = p.app.customerService.search('Thandi Nkosi')[0];
  expect(customer.phone).toBe(NEW_PHONE);
  const { quotes, invoices } = p.app.customerService.history(customer.id);
  expect(quotes.length + invoices.length, 'one quote and its invoice').toBe(2);
  for (const d of [...quotes, ...invoices]) expect(d.customerSnapshot?.phone, 'the customer\'s current details (#376)').toBe(NEW_PHONE);
}

describe('a customer edit keeps the changes another PC made to their quotes and invoices (#414)', () => {
  it('E1 A pulls first, then B: the payment and the new phone are on both PCs', async () => {
    const { a, b, number } = await scenario();
    await a.ex.pullFrom(via(b));
    await b.ex.pullFrom(via(a));
    expectPaymentAndNewPhone(a, number);
    expectPaymentAndNewPhone(b, number);
    expect(b.repo.digests()).toEqual(a.repo.digests());
    expect((await a.ex.pullFrom(via(b))).applied + (await b.ex.pullFrom(via(a))).applied, 'nothing new after the refresh').toBe(0);
  });

  it('E2 B pulls first, then A: the payment and the new phone are on both PCs', async () => {
    const { a, b, number } = await scenario();
    await b.ex.pullFrom(via(a));
    await a.ex.pullFrom(via(b));
    expectPaymentAndNewPhone(a, number);
    expectPaymentAndNewPhone(b, number);
    expect(b.repo.digests()).toEqual(a.repo.digests());
    expect((await a.ex.pullFrom(via(b))).applied + (await b.ex.pullFrom(via(a))).applied, 'nothing new after the refresh').toBe(0);
  });

  it('E3 a customer edit leaves the sync time of their quote and invoice as it was', async () => {
    const a = pc();
    const { quote, customer } = acceptedQuote(a.app);
    const invoice = a.app.invoiceService.convertFromQuote(quote.id);
    const stamps = (name: string) => a.repo.versions(SYNC_KINDS.find(k => k.name === name)!).rows;
    const before = { quote: stamps('quote'), invoice: stamps('invoice'), customer: stamps('customer') };
    await later();
    a.app.customerService.update(customer.id, { ...customer, phone: NEW_PHONE });
    expect(stamps('quote')).toEqual(before.quote);
    expect(stamps('invoice')).toEqual(before.invoice);
    expect(stamps('customer')[0][1] > before.customer[0][1], 'the customer edit itself is newer, so it travels').toBe(true);
    expect(a.app.quoteService.get(quote.id).customerSnapshot?.phone).toBe(NEW_PHONE);
    expect(a.app.invoiceService.get(invoice.id).customerSnapshot.phone).toBe(NEW_PHONE);
  });
});
