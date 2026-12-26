// Sweep (Maeve): sync interrupted, repeated, reordered, with wrong clocks, from an old copy, against a newer version, during editing and at size.
// Requirements: docs/SYNC.md "Applying" (each record in its own savepoint, a record that points at something not here yet waits for the next round),
// "Limits" (clocks, PCs sync only on the same database version), #497 (no one may lose data to an automated sync) and the owner's ask (never lost).
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { SyncVersionError } from '../src/services/SyncExchange';
import { customerInput, seedQuote } from './helpers';
import { converge, documentsConsistent, pc, pull, quotes, sid, stamp, via, world, type Pc } from './stressSyncKit';

/** A PC with customers, a product with a material, issued quotes and an invoice: something in every kind. */
function richPc(name: string, tag: string) {
  const p = pc(name);
  const s = seedQuote(p.app, {}, { name: `Cust ${tag}` });
  const m = p.app.materialService.create({ name: `Thread ${tag}`, description: '', unitOfMeasure: 'each', currentUnitCost: '5.00' });
  p.app.productService.setMaterials(s.product.id, [{ materialId: m.id, quantityRequired: '2' }]);
  p.app.quoteService.issue(s.quote.id); p.app.quoteService.changeStatus(s.quote.id, 'ACCEPTED');
  p.app.invoiceService.convertFromQuote(s.quote.id);
  p.app.productionUnitService.add(`unit ${tag}`);
  return p;
}
const counts = (p: Pc) => p.repo.counts();

describe('sync interrupted at every step (docs/SYNC.md Applying: each record in its own savepoint)', () => {
  it('SR1 the link breaks after k questions, for every k: the PC is never left with half a document, nothing it had is lost, and one more full pull converges', async () => {
    const probe = pc('probe'); let questions = 0;
    await probe.ex.pullFrom(async q => { questions++; return via(richPc('A', 'a'))(q); });
    expect(questions).toBeGreaterThan(5);
    for (let k = 0; k <= questions; k++) {
      const a = richPc('A', 'a'), b = richPc('B', 'b');
      const own = counts(b);
      let n = 0;
      const res = await b.ex.pullFrom(async q => { if (n++ >= k) throw new Error('link down'); return via(a)(q); }).then(() => 'done', () => 'cut');
      expect(res === 'cut' || k >= questions).toBe(true);
      expect(documentsConsistent(b), `after cut at ${k}`).toEqual([]);
      for (const t of ['quote', 'invoice']) {   // never a document without its lines
        expect(b.app.database.raw.prepare(`SELECT count(*) c FROM ${t} x WHERE NOT EXISTS (SELECT 1 FROM ${t}_item i WHERE i.${t}Id = x.id)`).get(), `${t} without lines after cut at ${k}`).toEqual({ c: 0 });
      }
      const now = counts(b);
      for (const key of Object.keys(own) as (keyof typeof own)[]) expect(now[key], `${key} lost after cut at ${k}`).toBeGreaterThanOrEqual(own[key]);
      expect(await converge([a, b])).toBeGreaterThan(0);
      expect(counts(b).quotes).toBe(2); expect(counts(b).customers).toBe(2);
    }
  });

  it('SR2 a record that fails halfway (good header, a line pointing at nothing) leaves the OLD version of an existing quote intact', async () => {
    const a = pc('A'), b = pc('B');
    seedQuote(a.app); await pull(b, a);
    const q = a.repo.records(a.repo.kind('quote')!, a.repo.versions(a.repo.kind('quote')!).rows.map(r => r[0]))[0];
    const before = JSON.stringify(world(b));
    const r = b.repo.apply(b.repo.kind('quote')!, [{ ...q, at: '2999-01-01T00:00:00.000Z', row: { ...q.row, finalTotal: '1.00', subtotal: '1.00' }, lines: [{ ...q.lines![0], productId: 'nope' }] }]);
    expect(r.applied).toBe(0);
    expect(JSON.stringify(world(b))).toBe(before);
    expect(quotes(b)[0][1]).toBe('4500.00');
  });
});

describe('repeated and reordered sync (docs/SYNC.md: the same data on every PC)', () => {
  it('SR3 syncing the same pair three times in a row: the 2nd and 3rd pull apply nothing and the data is byte for byte unchanged', async () => {
    const a = richPc('A', 'a'), b = richPc('B', 'b');
    await converge([a, b]);
    const w = JSON.stringify(world(a));
    for (let i = 0; i < 3; i++) { expect((await pull(a, b)).applied).toBe(0); expect((await pull(b, a)).applied).toBe(0); }
    expect(JSON.stringify(world(a))).toBe(w);
    expect(JSON.stringify(world(b))).toBe(w);
  });

  it('SR4 order independence: A->B->C and C->B->A (and a different pairing order) end with the same union of data, nothing lost, on every PC', async () => {
    const make = () => ['a', 'b', 'c'].map(t => richPc(t.toUpperCase(), t));
    const orders: [number, number][][] = [[[1, 0], [2, 1], [0, 1], [1, 2]], [[1, 2], [0, 1], [2, 1], [1, 0]], [[0, 2], [2, 0], [1, 0], [0, 1], [1, 2], [2, 1]]];
    const results: string[] = [];
    for (const order of orders) {
      const pcs = make();
      for (const [x, y] of order) await pull(pcs[x], pcs[y]);
      expect(await converge(pcs, 10)).toBeGreaterThan(0);
      for (const p of pcs) { expect(counts(p).customers).toBe(3); expect(counts(p).quotes).toBe(3); expect(counts(p).invoices).toBe(3); expect(counts(p).materials).toBe(3); expect(documentsConsistent(p)).toEqual([]); }
      expect(world(pcs[0])).toEqual(world(pcs[1])); expect(world(pcs[1])).toEqual(world(pcs[2]));
      results.push(JSON.stringify(Object.fromEntries(Object.entries(counts(pcs[0])))));
    }
    expect(new Set(results).size).toBe(1);
  });
});

describe('PCs with wrong clocks (docs/SYNC.md Limits: newest uses each PC own clock, #417)', () => {
  it('SR5 a PC whose clock is in 1970 or 2099 still sends and receives: every record of both PCs exists on both afterwards, none is dropped', async () => {
    for (const year of ['1970-01-02', '2099-06-01']) {
      const a = richPc('A', 'a'), b = richPc('B', 'b');
      const at = `${year}T00:00:00.000Z`;
      for (const t of ['customer', 'quote', 'invoice', 'product', 'material']) b.app.database.raw.prepare(`UPDATE ${t} SET syncUpdatedAt = ?`).run(at);
      expect(await converge([a, b])).toBeGreaterThan(0);
      for (const p of [a, b]) { expect(counts(p)).toEqual({ customers: 2, products: 2, materials: 2, quotes: 2, invoices: 2 }); expect(documentsConsistent(p)).toEqual([]); }
    }
  });

  it('SR6 skew of +/-3 days on the same record: the later stamp wins on both PCs and the loser is whole, not mixed (known limit, recorded so a change is noticed)', async () => {
    for (const days of [3, -3]) {
      const a = pc('A'), b = pc('B');
      seedQuote(a.app); await pull(b, a);
      const aq = a.app.quoteService.search('')[0], bq = b.app.quoteService.search('')[0];
      a.app.quoteService.changeStatus(aq.id, 'ISSUED');
      stamp(a, 'quote', sid(a, 'quote', aq.id), new Date(Date.now() + days * 86400_000).toISOString());
      b.app.quoteService.changeStatus(bq.id, 'ISSUED'); b.app.quoteService.changeStatus(bq.id, 'REJECTED');   // B edited later in real time
      await converge([a, b]);
      expect(quotes(a)).toEqual(quotes(b)); expect(documentsConsistent(a)).toEqual([]);
      expect(quotes(a)[0][2]).toBe(days > 0 ? 'ISSUED' : 'REJECTED');
    }
  });
});

describe('a PC with an old copy of the data, a newer program, and tombstones (docs/SYNC.md; #415, #497)', () => {
  it('SR7 an old PC (never synced since the first copy) rejoins: newer edits and later quotes on the others are not wiped, and what it adds is kept', async () => {
    const a = pc('A'), old = pc('Old');
    const { customer, quote } = seedQuote(a.app, {}, { name: 'First' });
    await pull(old, a);   // old's copy is frozen here
    a.app.customerService.update(customer.id, customerInput({ name: 'First', phone: '011 000 0000' }));
    const extra = seedQuote(a.app, {}, { name: 'Second' });
    a.app.quoteService.updateDraft(quote.id, { customerId: customer.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: extra.product.id, quantity: '3' }] });
    const unit = a.app.productionUnitService.add('temp'); await pull(old, a); a.app.productionUnitService.remove(unit.id);   // old holds 'temp', A deleted it
    old.app.customerService.create(customerInput({ name: 'Only On Old' }));
    await converge([a, old]);
    for (const p of [a, old]) {
      expect(p.app.customerService.search('').map(c => c.name).sort()).toEqual(['First', 'Only On Old', 'Second']);
      expect(p.app.customerService.search('').find(c => c.name === 'First')!.phone, 'the newer edit survived').toBe('011 000 0000');
      expect(quotes(p).map(q => q[1]).sort()).toEqual(['1350.00', '4500.00']);
      expect(p.app.productionUnitService.list().map(u => u.name)).not.toContain('temp');
    }
  });

  it('SR8 a stale PC that issues a number already used elsewhere: both documents survive with different numbers', async () => {
    const a = pc('A'), old = pc('Old');
    seedQuote(a.app, {}, { name: 'One' }); await pull(old, a);
    seedQuote(a.app, {}, { name: 'Two' });          // A: QT-000002, never reaches old
    seedQuote(old.app, {}, { name: 'Three' });      // old: its own QT-000002
    await converge([a, old], 10);
    for (const p of [a, old]) { expect(p.app.quoteService.search('')).toHaveLength(3); expect(new Set(p.app.quoteService.search('').map(q => q.quoteNumber)).size).toBe(3); }
  });

  it('SR9 a PC on a newer database version is refused cleanly: the pull throws SyncVersionError and neither PC changes by one byte', async () => {
    const a = richPc('A', 'a'), b = richPc('B', 'b');
    const newer = { ...b, ex: new (b.ex.constructor as new (...x: unknown[]) => typeof b.ex)(b.repo, 9999, '9.9.9') } as Pc;
    const wa = JSON.stringify(world(a)), wb = JSON.stringify(world(b));
    await expect(pull(a, newer)).rejects.toBeInstanceOf(SyncVersionError);
    await expect(pull(newer, a)).rejects.toBeInstanceOf(SyncVersionError);
    expect(JSON.stringify(world(a))).toBe(wa); expect(JSON.stringify(world(b))).toBe(wb);
  });

  it('SR10 nothing in the program prunes remembered deletions during use (a pruned deletion would let an offline PC bring a deleted unit back); only line tombstones (#407) and joining clear them', () => {
    const hits: string[] = [];
    const walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.ts$/.test(e.name) && /DELETE FROM sync_tombstone/i.test(readFileSync(p, 'utf8'))) hits.push(e.name); } };
    walk('src');
    expect(hits.sort(), 'SyncRepository.ts clears them only in prepareForJoin, by a table-name template, not by this literal').toEqual(['TombstoneRepository.ts']);
  });

  it('SR11 tombstone lost on one PC anyway (manual repair, older program): an offline PC that still has the unit brings it back; data is kept and every PC agrees (no loss, a resurrection that is known)', async () => {
    const a = pc('A'), b = pc('B');
    const u = a.app.productionUnitService.add('relics'); await converge([a, b]);
    a.app.productionUnitService.remove(u.id);
    a.app.database.raw.prepare('DELETE FROM sync_tombstone').run();
    await converge([a, b]);
    const names = (p: Pc) => p.app.productionUnitService.list().map(x => x.name).sort();
    expect(names(a)).toEqual(names(b));
  });
});

describe('sync while the user is working (single database connection: a pull and a save interleave between statements)', () => {
  it('SR12 the user saves a newer version of a quote while the older version from the other PC is on the wire: the user edit is kept', async () => {
    const a = pc('A'), b = pc('B');
    const { quote, customer, product } = seedQuote(a.app); await pull(b, a);
    const bq = b.app.quoteService.search('')[0];
    a.app.quoteService.updateDraft(quote.id, { customerId: customer.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: product.id, quantity: '2' }] });
    await new Promise(r => setTimeout(r, 5));
    let edited = false;
    await b.ex.pullFrom(async q => {
      const ans = await via(a)(q);
      if ((q as { op: string }).op === 'versions' && !edited) {   // the user hits Save on B after B has seen A's version list
        edited = true; await new Promise(r => setTimeout(r, 5));
        b.app.quoteService.updateDraft(bq.id, { customerId: b.app.customerService.search('')[0].id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: b.app.productService.search('')[0].id, quantity: '9' }] });
      }
      return ans;
    });
    expect(edited).toBe(true);
    expect(quotes(b)[0][1], '9 x R450 = R4,050.00 is the later edit').toBe('4050.00');
    await converge([a, b]);
    expect(quotes(a)[0][1]).toBe('4050.00');
  });
});

describe('a big catch-up (docs/SYNC.md: 200 records per message)', () => {
  it('SR13 5,000 customers and 300 quotes reach a new PC complete, in messages of at most 200 records, and a second pull applies nothing', async () => {
    const a = pc('A'), b = pc('B');
    const db = a.app.database.raw;
    db.transaction(() => { const ins = db.prepare("INSERT INTO customer (name, companyName, phone, email, billingAddress, shippingAddress, active, createdDate, updatedDate) VALUES (?, '', '', '', '', '', 1, '2026-01-01', '2026-01-01')"); for (let i = 0; i < 5000; i++) ins.run(`Customer ${i}`); })();
    const c0 = a.app.customerService.search('')[0]; const prod = a.app.productService.create({ name: 'Belt', description: '', defaultUnitPrice: '450.00', unitLabel: 'each', defaultProductionValue: '1', defaultProductionUnit: 'days' });
    for (let i = 0; i < 300; i++) a.app.quoteService.createDraft({ customerId: c0.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: prod.id, quantity: '10' }] });
    let biggest = 0;
    const r = await b.ex.pullFrom(async q => { const ans = await via(a)(q) as { records?: unknown[] }; biggest = Math.max(biggest, ans.records?.length ?? 0); return ans; });
    expect(r.problems).toEqual([]); expect(r.waiting).toBe(0);
    expect(biggest).toBeLessThanOrEqual(200);
    expect(counts(b).customers).toBe(5000); expect(counts(b).quotes).toBe(300);
    expect(b.app.quoteService.search('').every(q => q.finalTotal === '4500.00')).toBe(true);
    expect((await pull(b, a)).applied).toBe(0);
    expect(await converge([a, b])).toBeGreaterThan(0);   // the default unit lists (different random syncIds on each PC) settle by the smaller-syncId rule
    expect(counts(a).customers).toBe(5000); expect(counts(a).quotes).toBe(300);
  }, 60000);
});
