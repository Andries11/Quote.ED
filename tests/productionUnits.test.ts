// Ticket #174 (tester feedback + owner decision): production time and unit may not be free text.
// Owner decision: ONE master list of production units for the whole app, managed in Settings (add, remove, rename);
// quotes and products only pick from it. Production time is a number.
//   U1  a fresh database offers days, weeks and months
//   U2  add: trims; refuses empty, longer than 30 characters, and a name already in the list (any capital letters)
//   U3  rename: refuses a name already in the list; products and DRAFT quotes follow the new name; ISSUED quotes keep the text they were issued with
//   U4  remove: refused while a product or a draft quote uses the unit (message names what uses it); allowed when only issued quotes use it
//   U5  a quote or a product can only be saved with a unit from the list (capitals ignored, the list's spelling is stored); empty is allowed on a draft
//   U6  production time is a whole number from 1 to 999; empty is allowed on a draft; letters, 0, decimals, negatives and 1000 are refused
//   U7  the migration keeps every row and adds every unit already in use (so old data is never orphaned)
//   U8  the screen may call the unit service (allowlist and argument rules)
import { describe, it, expect } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { ARG_RULES } from '../src/main/ipcArgs';
import { IPC_ALLOWLIST } from '../src/main/ipcAllowlist';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';
import { memoryApp, seedQuote, productInput, customerInput } from './helpers';

const names = (app: ReturnType<typeof memoryApp>) => app.productionUnitService.list().map(u => u.name);

describe('U1 the starting list', () => {
  it('offers days, weeks and months', () => { expect(names(memoryApp())).toEqual(['days', 'weeks', 'months']); });
});

describe('U2 adding a unit', () => {
  it('trims the name and keeps it', () => { const app = memoryApp(); app.productionUnitService.add('  fortnights '); expect(names(app)).toContain('fortnights'); });
  it.each([['empty', '   ', /required/i], ['too long', 'x'.repeat(31), /30 characters/], ['already there', 'DAYS', /already/i]])('refuses %s', (_n, value, msg) => {
    const app = memoryApp(); expect(() => app.productionUnitService.add(value)).toThrow(msg);
  });
});

describe('U3 renaming a unit', () => {
  it('refuses a name that is already in the list', () => {
    const app = memoryApp(); const weeks = app.productionUnitService.list()[1];
    expect(() => app.productionUnitService.rename(weeks.id, 'Days')).toThrow(/already/i);
  });
  it('products and draft quotes follow; an issued quote keeps its text', () => {
    const app = memoryApp(); const days = app.productionUnitService.list()[0];
    const { product, quote: draft } = seedQuote(app);
    const issued = seedQuote(app).quote; app.quoteService.issue(issued.id);
    app.productionUnitService.rename(days.id, 'working days');
    expect(app.productService.get(product.id).defaultProductionUnit).toBe('working days');
    expect(app.quoteService.get(draft.id).productionUnit).toBe('working days');
    expect(app.quoteService.get(issued.id).productionUnit).toBe('days');
  });
});

describe('U4 removing a unit', () => {
  it('is refused while a product uses it', () => {
    const app = memoryApp(); app.productService.create(productInput());
    expect(() => app.productionUnitService.remove(app.productionUnitService.list()[0].id)).toThrow(/product/i);
    expect(names(app)).toContain('days');
  });
  it('is refused while a draft quote uses it', () => {
    const app = memoryApp(); const c = app.customerService.create(customerInput());
    const p = app.productService.create(productInput({ defaultProductionValue: '', defaultProductionUnit: '' }));
    app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: p.id, quantity: '1' }], productionValue: '3', productionUnit: 'weeks' });
    expect(() => app.productionUnitService.remove(app.productionUnitService.list()[1].id)).toThrow(/draft quote/i);
  });
  it('is allowed when only issued quotes use it, and the issued quote keeps its text', () => {
    const app = memoryApp(); const { product, quote } = seedQuote(app);
    app.productService.update(product.id, productInput({ defaultProductionUnit: 'weeks' }));
    app.quoteService.issue(quote.id);
    app.productionUnitService.remove(app.productionUnitService.list()[0].id);
    expect(names(app)).not.toContain('days');
    expect(app.quoteService.get(quote.id).productionUnit).toBe('days');
  });
  it('an unused unit is simply removed', () => {
    const app = memoryApp(); app.productionUnitService.remove(app.productionUnitService.list()[2].id);
    expect(names(app)).toEqual(['days', 'weeks']);
  });
});

describe('U5 only units from the list can be saved', () => {
  it('a product and a quote refuse a unit that is not in the list', () => {
    const app = memoryApp();
    expect(() => app.productService.create(productInput({ defaultProductionUnit: 'moons' }))).toThrow(/choose.*from the list/i);
    expect(() => seedQuote(app, { productionUnit: 'moons' })).toThrow(/choose.*from the list/i);
  });
  it('capitals are ignored and the list\'s own spelling is stored', () => {
    const app = memoryApp(); const { quote } = seedQuote(app, { productionUnit: 'WEEKS' });
    expect(quote.productionUnit).toBe('weeks');
  });
  it('a draft may be saved with no unit', () => { const app = memoryApp(); expect(() => seedQuote(app, { productionValue: '', productionUnit: '' })).not.toThrow(); });
});

describe('U6 production time is a whole number', () => {
  it.each(['1', '14', '999'])('accepts %s', v => { expect(() => seedQuote(memoryApp(), { productionValue: v })).not.toThrow(); });
  it.each(['abc', '0', '-3', '1.5', '1000', '3 days', '1e3'])('refuses %s', v => {
    expect(() => seedQuote(memoryApp(), { productionValue: v })).toThrow(/whole number/i);
    expect(() => memoryApp().productService.create(productInput({ defaultProductionValue: v }))).toThrow(/whole number/i);
  });
});

describe('U7 the migration', () => {
  it('keeps every row and adds the units already in use, even odd ones', () => {
    const { file } = databaseAtVersion(3);
    const old = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 3)); old.open();
    old.raw.prepare("INSERT INTO product (name, defaultProductionValue, defaultProductionUnit) VALUES ('Belt', '14', 'Days')").run();
    old.raw.prepare("INSERT INTO quote (quoteNumber, quoteDate, productionValue, productionUnit, createdAt, updatedAt) VALUES ('Q-1', '2026-03-01', '2', 'fortnights', 'd', 'd')").run();
    const before = dumpAll(old); old.close();
    const now = new Database(file); now.open();
    expect(lostData(before, dumpAll(now))).toEqual([]);
    const list = (now.raw.prepare('SELECT name FROM production_unit ORDER BY id').all() as { name: string }[]).map(r => r.name);
    expect(list).toEqual(['days', 'weeks', 'months', 'fortnights']);   // 'Days' is the same unit as 'days', so it is not added twice
    now.close();
  });
});

describe('U8 the screen may call the service', () => {
  it('lists the four methods with their argument rules', () => {
    expect(IPC_ALLOWLIST.ProductionUnitService).toEqual(['list', 'add', 'rename', 'remove']);
    expect(ARG_RULES['ProductionUnitService.list']).toEqual([]);
    expect(ARG_RULES['ProductionUnitService.add']).toEqual(['text']);
    expect(ARG_RULES['ProductionUnitService.rename']).toEqual(['id', 'text']);
    expect(ARG_RULES['ProductionUnitService.remove']).toEqual(['id']);
  });
});
