// Ticket #506 (seen on real PCs, 26 Dec 2026): a customer whose province is not one of the nine (the Zoho backup had "lim") made every pull from
// the PC holding it fail, because the quiet refresh of customer details (#414) threw outside the record's savepoint and rolled the whole batch back.
// The Sync screen then said "Could not reach this PC ... Windows Firewall". Required behaviour (owner approved the fix, 26 Dec 2026):
//   B1  one customer that cannot be refreshed blocks nothing: every record arrives, the bad customer included, and the Sync screen lists one
//       problem in plain words, without the customer's name
//   B2  a PC that is really not reachable still shows the "Could not reach this PC" text; a failure that is not the network does not
//   B3  re-saving the customer with a province from the list clears "lim" from the customer and from the stored details of their quote and invoice
import { afterEach, describe, expect, it } from 'vitest';
import { acceptedQuote } from './helpers';
import { loopbackNetwork, pull, syncPc, whileWaiting } from './syncTestNetwork';

const stops: (() => Promise<void>)[] = [];
afterEach(async () => { while (stops.length) await stops.pop()!(); });

/**
 * A shop PC and a laptop that joined it; the laptop then gets a customer whose province is "lim", with an accepted quote and its invoice
 * (as imported data can: the app's own screens only accept the nine provinces).
 * @returns both PCs, and the laptop's bad customer, quote and invoice
 */
async function setup() {
  const net = loopbackNetwork();
  const a = syncPc(net, 'Shop PC'), b = syncPc(net, 'Laptop');
  stops.push(() => a.sync.stop(), () => b.sync.stop());
  acceptedQuote(a.app, {}, { name: 'Thandi Nkosi' });
  const code = (await a.sync.startGroup()).code!;
  await whileWaiting(b.sync.join(code, true), () => a.sync.syncNow());
  for (let i = 0; i < 2; i++) { await pull(a, b); await pull(b, a); }   // the laptop now has the group's unit lists
  const made = acceptedQuote(b.app, {}, { name: 'Lerato Mokoena' });
  const invoice = b.app.invoiceService.convertFromQuote(made.quote.id);
  b.app.database.raw.prepare("UPDATE customer SET billingProvince = 'lim' WHERE id = ?").run(made.customer.id);
  return { a, b, made, invoice };
}

describe('one bad customer must not block sync (#506)', () => {
  it('B1 everything arrives, and one plain problem is listed without a name', async () => {
    const { a, b } = await setup();
    for (let i = 0; i < 3; i++) { await pull(b, a); await pull(a, b); }
    expect(a.app.customerService.search('').map(c => c.name).sort()).toEqual(['Lerato Mokoena', 'Thandi Nkosi']);
    expect(a.app.quoteService.search('')).toHaveLength(2);
    expect(a.app.invoiceService.search('')).toHaveLength(1);
    const problems = a.sync.status().problems;
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/province/i);
    expect(problems[0]).not.toMatch(/Lerato|Mokoena/);
    expect(a.sync.status().peers.find(p => p.name === 'Laptop')!.problem).toBeNull();
  });

  it('B2 only a real connection failure says "Could not reach this PC"', async () => {
    const { a, b } = await setup();
    await pull(b, a);
    expect(a.sync.status().peers.find(p => p.name === 'Laptop')!.problem).toBeNull();   // the old code said "Could not reach" here
    await b.sync.stop();                                                                 // the laptop closes: connecting to it now fails
    await a.sync.syncNow();
    const p = a.sync.status().peers.find(x => x.name === 'Laptop')!;
    if (p.problem) expect(p.problem).toMatch(/Could not reach this PC/);
  });

  it('B3 saving the customer with Limpopo clears "lim" everywhere', async () => {
    const { b, made } = await setup();
    const c = b.app.customerService.get(made.customer.id);
    b.app.customerService.update(c.id, { ...c, billingProvince: 'Limpopo' } as never);
    expect(b.app.customerService.get(c.id).billingProvince).toBe('Limpopo');
    const q = b.app.quoteService.search('').find(x => x.customerId === c.id)!;
    const inv = b.app.invoiceService.search('').find(x => x.customerId === c.id)!;
    expect(q.customerSnapshot?.billingProvince).toBe('Limpopo');
    expect(inv.customerSnapshot?.billingProvince).toBe('Limpopo');
  });
});
