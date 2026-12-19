// Ticket #407: deleting quote, invoice or product lines must not fill sync_tombstone without limit (owner rule in CLAUDE.md: nothing may grow
// without limit on the user's computer). Quotes save while typing (#394) and every save replaces all lines. Sync moves a quote, invoice or
// product together with all its lines (owner decision on #380, 19 Dec 2026), so a line needs no deletion record of its own.
//   L1  saving a 2-line draft quote three times leaves no tombstone (before #407: 1 + 2 + 2 = 5 rows)
//   L2  replacing a product's 2 materials twice leaves no tombstone (before #407: 2 rows)
//   L3  line tombstones a v0.6.2 database already holds are removed at every start of the app; a production unit's tombstone (sync needs it) is kept
//   L4  migration 14 itself changes no data (docs/DATABASE-CHANGES.md rule 3) and keeps the safety copy (rule 6)
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { AppContainer } from '../src/main/AppContainer';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';
import { FixedClock, fileApp, memoryApp, productInput, seedQuote } from './helpers';

const LINE_TABLES = ['quote_item', 'invoice_item', 'product_material'];
const tombstones = (db: Database) => db.raw.prepare('SELECT tableName, syncId FROM sync_tombstone ORDER BY tableName').all() as { tableName: string; syncId: string }[];

/** A version-13 (v0.6.2) file holding a draft saved twice (its first line was deleted once), a product recipe replaced once, and one removed unit. */
function v062File() {
  const { file } = databaseAtVersion(13);
  const db = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 13)); db.open();
  const app = new AppContainer(db, undefined, new FixedClock());
  const { quote, product } = seedQuote(app);
  app.quoteService.updateDraft(quote.id, { customerId: quote.customerId, quoteDate: '2026-03-01', discountType: 'NONE', productionValue: '14', productionUnit: 'days', items: [{ productId: product.id, quantity: '2' }] });
  const m = app.materialService.create({ name: 'Thread', description: '', unitOfMeasure: 'each', currentUnitCost: '5.00' });
  app.productService.setMaterials(product.id, [{ materialId: m.id, quantityRequired: '1' }]);
  app.productService.setMaterials(product.id, [{ materialId: m.id, quantityRequired: '2' }]);
  const unit = app.productionUnitService.add('Hours');
  app.productionUnitService.remove(unit.id);
  const before = dumpAll(db); db.close();
  return { file, before };
}

describe('line deletions leave no tombstones (#407)', () => {
  it('L1 saving a 2-line draft three times leaves no tombstone', () => {
    const app = memoryApp();
    const { quote, product } = seedQuote(app);
    const input = { customerId: quote.customerId, quoteDate: '2026-03-01', discountType: 'NONE' as const, productionValue: '14', productionUnit: 'days',
      items: [{ productId: product.id, quantity: '2' }, { productId: product.id, quantity: '3' }] };
    for (let i = 0; i < 3; i++) app.quoteService.updateDraft(quote.id, input);
    expect(tombstones(app.database)).toEqual([]);
  });

  it('L2 replacing a product recipe twice leaves no tombstone', () => {
    const app = memoryApp();
    const p = app.productService.create(productInput());
    const a = app.materialService.create({ name: 'Thread', description: '', unitOfMeasure: 'each', currentUnitCost: '5.00' });
    const b = app.materialService.create({ name: 'Buckle', description: '', unitOfMeasure: 'each', currentUnitCost: '20.00' });
    const recipe = [{ materialId: a.id, quantityRequired: '1' }, { materialId: b.id, quantityRequired: '1' }];
    app.productService.setMaterials(p.id, recipe);
    app.productService.setMaterials(p.id, recipe);
    expect(tombstones(app.database)).toEqual([]);
  });

  it('L3 a v0.6.2 database loses its line tombstones at start, and keeps the removed unit\'s tombstone', () => {
    const { file, before } = v062File();
    const stored = before.sync_tombstone as { tableName: string; syncId: string }[];
    expect(stored.filter(t => LINE_TABLES.includes(t.tableName)).length, 'the old file must hold line tombstones for this test').toBeGreaterThan(0);
    const unitTombstone = stored.find(t => t.tableName === 'production_unit');
    expect(unitTombstone).toBeDefined();
    const app = fileApp(file);
    expect(app.repositories.tombstones.removeLineTombstones(), '1 quote line (one save) + 1 material (second recipe) = 2').toBe(2);
    const left = tombstones(app.database);
    expect(left.filter(t => LINE_TABLES.includes(t.tableName))).toEqual([]);
    expect(left).toContainEqual({ tableName: 'production_unit', syncId: unitTombstone?.syncId });
    app.database.close();
  });

  it('L3 the app runs that removal at every start (src/main/main.ts boot)', () => {
    const main = readFileSync('src/main/main.ts', 'utf8');
    const boot = main.slice(main.indexOf('private boot(): void {'), main.indexOf('private dataFolder()'));
    expect(boot).toContain('this.container.repositories.tombstones.removeLineTombstones();');
  });

  it('L4 migration 14 changes no data and keeps the safety copy', () => {
    const { file, before } = v062File();
    const db = new Database(file); db.open();
    expect(lostData(before, dumpAll(db))).toEqual([]);
    db.close();
    expect(existsSync(`${file}.pre-migration-v13.bak`)).toBe(true);
  });
});
