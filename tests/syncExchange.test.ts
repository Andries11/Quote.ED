// Ticket #383 (sync part 2) with the owner decisions on #380 (19 Dec 2026): newest edit wins; a quote, invoice or product moves together
// with all its lines; a joining PC takes the group's data. Two PCs are two separate databases; the "network" is a JSON round trip.
//   X1  a joining PC receives everything: customer, product with its materials, units, the 10 x R450 quote (R4,500.00) with its line and
//       customer, the invoice of that quote, and the business settings; the logo stays the PC's own; afterwards neither PC has anything new
//   X2  the same customer edited on both PCs: after both pull, both keep the later edit
//   X3  a quote moves with its lines: changing 10 to 3 on one PC gives the other PC one line of 3 and R1,350.00 (3 x R450), not two lines
//   X4  a unit removed on one PC is removed on the other and does not come back
//   X5  the same new unit name added on both PCs ends as one unit on both
//   X6  an answer that does not repeat the question's tag is refused (no playing back old answers); another app version is refused
//   X7  a record that points at a customer this PC does not have yet waits; a record with odd values is refused without touching the data
import { describe, expect, it } from 'vitest';
import { LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import { SyncRepository, SYNC_KINDS } from '../src/repositories/SyncRepository';
import { SyncExchange, SyncVersionError } from '../src/services/SyncExchange';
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
/** Both PCs pull from each other. */
const both = async (a: Pc, b: Pc) => { await a.ex.pullFrom(via(b)); await b.ex.pullFrom(via(a)); };
/** The database stamps times to the millisecond: wait so two edits never share one. */
const later = () => new Promise(r => setTimeout(r, 5));

/** A shop PC with a customer, a product with a material recipe, an accepted 10 x R450 quote and its invoice, and business details. */
function shop() {
  const a = pc();
  const { quote, product, customer } = acceptedQuote(a.app);
  const thread = a.app.materialService.create({ name: 'Thread', description: '', unitOfMeasure: 'each', currentUnitCost: '5.00' });
  a.app.productService.setMaterials(product.id, [{ materialId: thread.id, quantityRequired: '2' }]);
  const invoice = a.app.invoiceService.convertFromQuote(quote.id);
  a.app.settingsService.update({ ...a.app.settingsService.load(), businessName: 'Nkosi Leather' });
  return { a, quote, product, customer, invoice };
}

/** A PC that joined: its own data cleared, as Join does (owner decision on #380). */
function joiner() { const b = pc(); b.repo.prepareForJoin(); return b; }

describe('sync exchange between two PCs (#383)', () => {
  it('X1 a joining PC receives everything, and then nothing is new on either side', async () => {
    const { a, quote, invoice } = shop();
    const b = joiner();
    b.app.database.raw.prepare("UPDATE seller_settings SET logoPath = 'b-logo.png' WHERE id = 1").run();
    const got = await b.ex.pullFrom(via(a));
    expect(got.problems).toEqual([]);
    expect(got.waiting).toBe(0);
    const q = b.app.quoteService.search('').find(x => x.quoteNumber === quote.quoteNumber)!;
    expect(q.finalTotal, '10 x R450 = R4,500.00').toBe('4500.00');
    expect(q.items.map(i => [i.quantity, i.unitPrice])).toEqual([['10', '450.00']]);
    expect(b.app.customerService.get(q.customerId!).name).toBe('Thandi Nkosi');
    const inv = b.app.invoiceService.search('').find(x => x.invoiceNumber === invoice.invoiceNumber)!;
    expect(inv.sourceQuoteId).toBe(q.id);
    expect(inv.finalTotal).toBe('4500.00');
    const product = b.app.productService.search('').find(p => p.name === 'Leather Belt')!;
    expect(b.app.productService.getMaterials(product.id).map(m => [m.materialName, m.quantityRequired])).toEqual([['Thread', '2']]);
    expect(b.app.productionUnitService.list().map(u => u.name)).toEqual(a.app.productionUnitService.list().map(u => u.name));
    expect(b.app.materialUnitService.list().map(u => u.name)).toEqual(a.app.materialUnitService.list().map(u => u.name));
    const s = b.app.settingsService.load();
    expect(s.businessName).toBe('Nkosi Leather');
    expect(s.logoPath, 'the logo is a file on each PC, so it is never copied').toBe('b-logo.png');
    expect(b.repo.digests()).toEqual(a.repo.digests());
    expect((await b.ex.pullFrom(via(a))).applied).toBe(0);
    expect((await a.ex.pullFrom(via(b))).applied).toBe(0);
  });

  it('X2 the later edit of the same customer wins on both PCs', async () => {
    const { a, customer } = shop();
    const b = joiner();
    await b.ex.pullFrom(via(a));
    const onB = b.app.customerService.search('Thandi')[0];
    a.app.customerService.update(customer.id, { ...customer, phone: '082 555 0001' });
    await later();
    b.app.customerService.update(onB.id, { ...onB, phone: '082 555 0002' });
    await both(a, b);
    expect(a.app.customerService.get(customer.id).phone).toBe('082 555 0002');
    expect(b.app.customerService.get(onB.id).phone).toBe('082 555 0002');
  });

  it('X3 a quote moves with its lines: 3 x R450 = R1,350.00 on the other PC, one line', async () => {
    const a = pc();
    const customer = a.app.customerService.create({ name: 'Sipho Dlamini', companyName: '', phone: '082 555 0300', email: '', billingAddress: '1 Road', shippingAddress: '' });
    const product = a.app.productService.create({ name: 'Wallet', description: '', defaultUnitPrice: '450.00', unitLabel: 'each', defaultProductionValue: '', defaultProductionUnit: '' });
    const draft = a.app.quoteService.createDraft({ customerId: customer.id, quoteDate: '2026-12-19', discountType: 'NONE', items: [{ productId: product.id, quantity: '10' }] });
    const b = joiner();
    await b.ex.pullFrom(via(a));
    a.app.quoteService.updateDraft(draft.id, { customerId: customer.id, quoteDate: '2026-12-19', discountType: 'NONE', items: [{ productId: product.id, quantity: '3' }] });
    await b.ex.pullFrom(via(a));
    const q = b.app.quoteService.search('').find(x => x.quoteNumber === draft.quoteNumber)!;
    expect(q.items.map(i => i.quantity)).toEqual(['3']);
    expect(q.finalTotal).toBe('1350.00');
  });

  it('X4 a removed unit is removed on the other PC and stays removed', async () => {
    const { a } = shop();
    const b = joiner();
    const hours = a.app.productionUnitService.add('Hours');
    await b.ex.pullFrom(via(a));
    expect(b.app.productionUnitService.list().map(u => u.name)).toContain('Hours');
    a.app.productionUnitService.remove(hours.id);
    await both(a, b);
    await both(a, b);
    expect(b.app.productionUnitService.list().map(u => u.name)).not.toContain('Hours');
    expect(a.app.productionUnitService.list().map(u => u.name)).not.toContain('Hours');
  });

  it('X5 the same new unit added on both PCs ends as one unit on both', async () => {
    const { a } = shop();
    const b = joiner();
    await b.ex.pullFrom(via(a));
    a.app.materialUnitService.add('Hide');
    b.app.materialUnitService.add('Hide');
    await both(a, b);
    await both(a, b);
    const names = (p: Pc) => p.app.materialUnitService.list().map(u => u.name).filter(n => n.toLowerCase() === 'hide');
    expect(names(a)).toEqual(['Hide']);
    expect(names(b)).toEqual(['Hide']);
    expect(b.repo.digests()).toEqual(a.repo.digests());
  });

  it('X6 refuses an answer that does not repeat the question\'s tag, and a PC on another version', async () => {
    const { a } = shop();
    const b = joiner();
    await expect(b.ex.pullFrom(async q => ({ ...(a.ex.answer(q) as object), c: 'an-old-tag' }))).rejects.toThrow(/does not match/);
    const older = new SyncExchange(new SyncRepository(pc().app.database), LATEST_SCHEMA_VERSION - 1, '0.6.2');
    await expect(b.ex.pullFrom(async q => older.answer(q))).rejects.toBeInstanceOf(SyncVersionError);
    expect(b.repo.counts().quotes).toBe(0);
  });

  it('X7 a quote whose customer is not here yet waits; odd values are refused and change nothing; unknown names are ignored', async () => {
    const { a, quote } = shop();
    const b = joiner();
    const kind = (name: string) => SYNC_KINDS.find(k => k.name === name)!;
    const all = (name: string) => a.repo.records(kind(name), a.repo.versions(kind(name)).rows.map(r => r[0]));
    const [record] = all('quote');
    expect(record.row.quoteNumber).toBe(quote.quoteNumber);
    expect(b.repo.apply(kind('quote'), [record])).toEqual({ applied: 0, waiting: 1, problems: [] });
    for (const name of ['customer', 'material', 'product']) b.repo.apply(kind(name), all(name));   // what the quote points at, in sync order
    const odd = { ...record, row: { ...record.row, subject: { nested: true } } };
    expect(b.repo.apply(kind('quote'), [odd]).problems).toEqual([`Quote ${quote.quoteNumber} could not be copied.`]);
    expect(b.repo.counts().quotes).toBe(0);
    expect(b.repo.apply(kind('quote'), [{ ...record, row: { ...record.row, 'subject = 1; --': 'x' } }]).applied, 'a column name this PC does not have is never used').toBe(1);
    expect(b.app.quoteService.search('')[0].subject).toBe(quote.subject);
  });
});
