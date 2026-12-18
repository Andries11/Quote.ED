// Ticket #207 (code review of dev 822e151): the production unit list ignores capitals (COLLATE NOCASE) and the migration trims
// spaces when it copies units in, so "still in use" and "rename" must see old rows the same way.
//   L1  remove is refused while a product still has the unit written with other capitals ("Days") or stray spaces (" days ")
//   L2  remove is refused while a DRAFT quote still has such a value; an issued quote still does not block it
//   L3  rename moves those legacy products and draft quotes too; an issued quote keeps its text
import { describe, it, expect } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { databaseAtVersion } from './migrationHarness';
import { fileApp } from './helpers';

/** Builds an app on a database that already holds rows written before the unit list existed (version 3 layout). */
function legacyApp(withProducts = true) {
  const { file } = databaseAtVersion(3);
  const old = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 3)); old.open();
  if (withProducts) {
    old.raw.prepare("INSERT INTO product (name, defaultProductionValue, defaultProductionUnit) VALUES ('Belt', '14', 'Days')").run();
    old.raw.prepare("INSERT INTO product (name, defaultProductionValue, defaultProductionUnit) VALUES ('Strap', '2', ' days ')").run();
  }
  old.raw.prepare("INSERT INTO quote (quoteNumber, quoteDate, status, productionValue, productionUnit, createdAt, updatedAt) VALUES ('Q-D', '2026-03-01', 'DRAFT', '3', 'DAYS', 'd', 'd')").run();
  old.raw.prepare("INSERT INTO quote (quoteNumber, quoteDate, status, productionValue, productionUnit, createdAt, updatedAt) VALUES ('Q-I', '2026-03-01', 'ISSUED', '3', 'Days', 'd', 'd')").run();
  old.close();
  return fileApp(file);
}

const daysId = (app: ReturnType<typeof legacyApp>) => app.productionUnitService.list().find(u => u.name === 'days')!.id;

describe('L1 legacy values on products', () => {
  it('count as using the unit, so it cannot be removed', () => {
    const app = legacyApp();
    expect(app.productionUnitService.list().map(u => u.name)).toContain('days');
    expect(() => app.productionUnitService.remove(daysId(app))).toThrow(/product/i);
  });
});

describe('L2 legacy values on quotes', () => {
  it('a draft quote written "DAYS" blocks the removal; the issued "Days" quote does not count', () => {
    const app = legacyApp(false);
    expect(() => app.productionUnitService.remove(daysId(app))).toThrow(/draft quote/i);
  });
});

describe('L3 renaming with legacy values', () => {
  it('moves the legacy products and the legacy draft; the issued quote keeps its text', () => {
    const app = legacyApp();
    app.productionUnitService.rename(daysId(app), 'working days');
    expect(app.productService.search().map(p => p.defaultProductionUnit)).toEqual(['working days', 'working days']);
    const quotes = app.quoteService.search();
    expect(quotes.find(q => q.quoteNumber === 'Q-D')!.productionUnit).toBe('working days');
    expect(quotes.find(q => q.quoteNumber === 'Q-I')!.productionUnit).toBe('Days');
  });
});
