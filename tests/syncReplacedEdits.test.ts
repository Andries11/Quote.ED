// Ticket #547: the "Replaced edits" list (owner request, 26 Dec 2026). Requirements are numbered as in the ticket.
//   E1  req 1: two PCs apart both edit John's phone; on reconnect the older edit is listed on the PC that lost, with the record, the winning PC, the fields
//   E2  req 2: A edits, B pulls and edits on top, A pulls: nothing is listed on either PC (taking turns is not a clash)
//   E3  req 2: a record changed on one PC only is copied and nothing is listed
//   E4  a record that differs only in the quiet customer snapshot is not a replaced edit (#414)
//   E5  two edits that leave the same values are not a replaced edit
//   E6  req 4: the 101st entry removes the oldest and the list says one was dropped; an entry older than 90 days is dropped too
//   E7  a snapshot over 64 KB is stored as a note
//   E8  req 3 and 6: newest first, can be marked as dealt with, and the list is not itself synced
//   E9  req 7: a lower amount paid keeps its own flag (#513) and is not listed again
//   E10 a quote's changed lines are listed, with the product named
//   E11 what sync remembers of a record that is gone is removed (sweepReceived)
import { describe, expect, it } from 'vitest';
import { LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import { SyncRepository, SYNC_KINDS } from '../src/repositories/SyncRepository';
import { MAX_REPLACED, MAX_SNAPSHOT_BYTES } from '../src/repositories/ReplacedEditRepository';
import { SyncExchange } from '../src/services/SyncExchange';
import { isClash } from '../src/domain/SyncRules';
import { acceptedQuote, memoryApp } from './helpers';

/** One PC: its app, its sync data and its side of the exchange. */
function pc() {
  const app = memoryApp();
  const repo = new SyncRepository(app.database);
  return { app, repo, ex: new SyncExchange(repo, LATEST_SCHEMA_VERSION, '0.7.0') };
}
type Pc = ReturnType<typeof pc>;
/** Asks `to` as over the wire: only JSON travels. */
const via = (to: Pc) => async (q: object) => JSON.parse(JSON.stringify(to.ex.answer(q)));
/** `a` pulls from `b`, which it knows by name. */
const pull = (a: Pc, b: Pc, name: string) => a.ex.pullFrom(via(b), name);
/** The database stamps times to the millisecond: wait so two edits never share one. */
const later = () => new Promise(r => setTimeout(r, 5));

/** PC A holds Thandi Nkosi (082 555 0300); PC B joined and has her too. Both are in step. */
async function inStep() {
  const a = pc();
  const customer = a.app.customerService.create({ name: 'Thandi Nkosi', companyName: '', phone: '082 555 0300', email: '', billingAddress: '1 Road', shippingAddress: '' });
  const b = pc(); b.repo.prepareForJoin();
  await pull(b, a, 'Shop PC');
  const onB = b.app.customerService.search('Thandi')[0];
  return { a, b, customer, onB };
}

describe('replaced edits (#547)', () => {
  it('E1 both PCs edited the phone: the older edit is listed on the PC that lost, nothing on the PC that won', async () => {
    const { a, b, customer, onB } = await inStep();
    a.app.customerService.update(customer.id, { ...customer, phone: '082 555 0001' });
    await later();
    b.app.customerService.update(onB.id, { ...onB, phone: '082 555 0002' });   // B edited last: B's version is newer and wins
    await pull(a, b, 'Back PC');
    await pull(b, a, 'Shop PC');
    expect(a.app.customerService.get(customer.id).phone).toBe('082 555 0002');
    const list = a.repo.replaced.list();
    expect(list.entries).toHaveLength(1);
    const e = list.entries[0];
    expect(e.label).toBe('Customer Thandi Nkosi');
    expect(e.byPc).toBe('Back PC');
    expect(e.dealtWith).toBe(false);
    expect(e.fields).toEqual([{ name: 'Phone', lost: '082 555 0001', kept: '082 555 0002' }]);
    expect(b.repo.replaced.list().entries, 'B kept its own edit, so it lost nothing').toEqual([]);
  });

  it('E2 A edits, B pulls and edits on top, A pulls: nothing is listed', async () => {
    const { a, b, customer, onB } = await inStep();
    a.app.customerService.update(customer.id, { ...customer, phone: '082 555 0001' });
    await later();
    await pull(b, a, 'Shop PC');
    await later();
    b.app.customerService.update(onB.id, { ...b.app.customerService.get(onB.id), phone: '082 555 0002' });
    await pull(a, b, 'Back PC');
    expect(a.app.customerService.get(customer.id).phone).toBe('082 555 0002');
    expect(a.repo.replaced.list().entries).toEqual([]);
    expect(b.repo.replaced.list().entries).toEqual([]);
  });

  it('E3 a record changed on one PC only is copied and nothing is listed', async () => {
    const { a, b, customer } = await inStep();
    await later();
    a.app.customerService.update(customer.id, { ...customer, phone: '082 555 0009' });
    await pull(b, a, 'Shop PC');
    expect(b.app.customerService.search('Thandi')[0].phone).toBe('082 555 0009');
    expect(b.repo.replaced.list().entries).toEqual([]);
  });

  it('E4 only the quiet customer snapshot differs: nothing is listed', async () => {
    const a = pc();
    const { quote } = acceptedQuote(a.app);
    const b = pc(); b.repo.prepareForJoin();
    await pull(b, a, 'Shop PC');
    // Both PCs "edit" the quote's time, and only the customer snapshot differs (#414 refreshes it quietly, so it is never an edit).
    const bump = (p: Pc, snap: string) => p.app.database.raw.prepare("UPDATE quote SET customerSnapshot = ?, syncUpdatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE quoteNumber = ?").run(snap, quote.quoteNumber);
    const snapOf = (p: Pc) => (p.app.database.raw.prepare('SELECT customerSnapshot AS s FROM quote WHERE quoteNumber = ?').get(quote.quoteNumber) as { s: string }).s;
    const old = JSON.parse(snapOf(a));
    bump(b, JSON.stringify({ ...old, phone: '011 000 0000' }));
    await later();
    bump(a, JSON.stringify({ ...old, phone: '022 000 0000' }));
    await pull(b, a, 'Shop PC');
    expect(b.repo.replaced.list().entries).toEqual([]);
  });

  it('E5 two edits that leave the same values are not listed', async () => {
    const { a, b, customer, onB } = await inStep();
    a.app.customerService.update(customer.id, { ...customer, phone: '082 555 0044' });
    await later();
    b.app.customerService.update(onB.id, { ...onB, phone: '082 555 0044' });
    await later();
    a.app.customerService.update(customer.id, { ...a.app.customerService.get(customer.id), phone: '082 555 0044', email: '' });   // a save that changes nothing
    await pull(a, b, 'Back PC');
    expect(a.repo.replaced.list().entries).toEqual([]);
  });

  it('E6 the 101st entry removes the oldest and the list says so; an entry older than 90 days is dropped', () => {
    const { repo } = pc();
    const add = (n: number, at?: string) => repo.replaced.add({ tableName: 'customer', syncId: `s${n}`, label: `Customer ${n}`, byPc: 'Shop PC', fields: [{ name: 'Phone', lost: 'a', kept: 'b' }] }, at);
    for (let n = 1; n <= MAX_REPLACED + 1; n++) add(n);
    const l = repo.replaced.list();
    expect(l.entries).toHaveLength(100);
    expect(l.entries[0].label, 'newest first').toBe('Customer 101');
    expect(l.entries[99].label, 'the oldest (Customer 1) is gone').toBe('Customer 2');
    expect(l.dropped).toBe(1);
    repo.replaced.clearDropped();
    expect(repo.replaced.list().dropped).toBe(0);
    // an entry stored 91 days before "now" is dropped by the age cap
    const now = new Date('2027-03-31T12:00:00.000Z');
    add(500, new Date(now.getTime() - 91 * 86_400_000).toISOString());
    add(501, new Date(now.getTime() - 89 * 86_400_000).toISOString());
    repo.replaced.prune(now.toISOString());
    const labels = repo.replaced.list().entries.map(e => e.label);
    expect(labels).not.toContain('Customer 500');
    expect(labels).toContain('Customer 501');
  });

  it('E7 a snapshot over 64 KB is stored as a note, not as values', () => {
    const { repo } = pc();
    repo.replaced.add({ tableName: 'quote', syncId: 'x', label: 'Quote QT-000001', byPc: 'Shop PC', fields: [{ name: 'Notes', lost: 'x'.repeat(MAX_SNAPSHOT_BYTES + 1), kept: '' }] });
    const e = repo.replaced.list().entries[0];
    expect(e.fields).toEqual([]);
    expect(e.note).toMatch(/too large/i);
  });

  it('E8 entries can be marked dealt with, and the list is not synced', async () => {
    const { a, b, customer, onB } = await inStep();
    a.app.customerService.update(customer.id, { ...customer, phone: '082 555 0001' });
    await later();
    b.app.customerService.update(onB.id, { ...onB, phone: '082 555 0002' });
    await pull(a, b, 'Back PC');
    const id = a.repo.replaced.list().entries[0].id;
    a.repo.replaced.markDealtWith(id, true);
    expect(a.repo.replaced.list().entries[0].dealtWith).toBe(true);
    a.repo.replaced.markDealtWith(id, false);
    expect(a.repo.replaced.list().entries[0].dealtWith).toBe(false);
    expect(SYNC_KINDS.map(k => k.name)).not.toContain('replaced_edit');
    await pull(b, a, 'Shop PC');
    expect(b.repo.replaced.list().entries, 'the list stayed on A').toEqual([]);
  });

  it('E9 a lower amount paid is flagged on the invoice as before and is not listed again', async () => {
    const a = pc();
    const { quote } = acceptedQuote(a.app);
    const inv = a.app.invoiceService.convertFromQuote(quote.id);
    a.app.invoiceService.changeStatus(inv.id, 'ISSUED');
    const b = pc(); b.repo.prepareForJoin();
    await pull(b, a, 'Shop PC');
    a.app.invoiceService.recordPayment(inv.id, '1000.00');
    await later();
    const onB = b.app.invoiceService.search('')[0];
    b.app.invoiceService.recordPayment(onB.id, '2000.00');
    await later();
    a.app.invoiceService.recordPayment(inv.id, '1500.00');   // A's newer version holds less (R1,500.00) than B's R2,000.00
    await pull(b, a, 'Shop PC');
    expect(b.repo.replaced.list().entries).toEqual([]);
    expect(b.app.invoiceService.get(onB.id).syncCheck, 'the existing payment flag still shows').toBeTruthy();
  });

  it('E10 changed quote lines are listed with the product named', async () => {
    const a = pc();
    const customer = a.app.customerService.create({ name: 'Sipho Dlamini', companyName: '', phone: '082 555 0300', email: '', billingAddress: '1 Road', shippingAddress: '' });
    const product = a.app.productService.create({ name: 'Wallet', description: '', defaultUnitPrice: '450.00', unitLabel: 'each', defaultProductionValue: '', defaultProductionUnit: '' });
    const draft = a.app.quoteService.createDraft({ customerId: customer.id, quoteDate: '2026-12-19', discountType: 'NONE', items: [{ productId: product.id, quantity: '10' }] });
    const b = pc(); b.repo.prepareForJoin();
    await pull(b, a, 'Shop PC');
    const edit = (p: Pc, id: number, qty: string) => p.app.quoteService.updateDraft(id, { customerId: p.app.customerService.search('Sipho')[0].id, quoteDate: '2026-12-19', discountType: 'NONE', items: [{ productId: p.app.productService.search('Wallet')[0].id, quantity: qty }] });
    edit(b, b.app.quoteService.search('')[0].id, '3');
    await later();
    edit(a, draft.id, '5');   // A is newer: it replaces B's 3
    await pull(b, a, 'Shop PC');
    const e = b.repo.replaced.list().entries[0];
    expect(e.label).toBe(`Quote ${draft.quoteNumber}`);
    const lines = e.fields.find(f => f.name === 'Lines')!;
    expect(lines.lost).toContain('Wallet');
    expect(lines.lost).toContain('3');
    expect(lines.kept).toContain('5');
  });

  it('E11 what sync remembers of a record that is gone is removed at start', async () => {
    const { b } = await inStep();
    const count = () => (b.app.database.raw.prepare('SELECT COUNT(*) AS n FROM sync_received').get() as { n: number }).n;
    expect(count()).toBeGreaterThan(0);
    b.app.database.raw.prepare("INSERT INTO sync_received (tableName, syncId, at) VALUES ('customer', 'gone', '2026-01-01T00:00:00.000Z')").run();
    const n = count();
    expect(b.repo.sweepReceived()).toBe(1);
    expect(count()).toBe(n - 1);
  });
});

describe('isClash (#547)', () => {
  it('C1 this PC changed it and the sender had not seen that: a clash', () => expect(isClash('T3', 'T0', 'T1')).toBe(true));
  it('C2 this PC has not changed it since it last got it: no clash', () => expect(isClash('T1', 'T1', '')).toBe(false));
  it('C3 the sender built on this PC\'s version: no clash', () => expect(isClash('T1', '', 'T1')).toBe(false));
});
