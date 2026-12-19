// Ticket #383, migration 15 (sync part 2). docs/DATABASE-CHANGES.md rules 3 and 6. Owner decisions on #380: a quote, invoice or product
// moves together with its lines, so a line change must mark its parent changed; business settings are shared, the logo is each PC's own.
//   M1  nothing existing is lost or changed
//   M2  every material unit gets its own syncId and the epoch time (so any real edit wins); the business settings get the epoch time
//   M3  changing only a product's materials moves the product's time forward (before 15 it stood still, so a recipe change never synced)
//   M4  adding or removing a quote line moves the quote's time forward
//   M5  changing a shared business detail moves the settings time; changing only the logo, or saving the same values, does not
//   M6  every settings column except the id, the logo and the sync time is watched (a later migration that adds one must re-create the trigger)
//   M7  the safety copy of the version-14 file is kept
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { AppContainer } from '../src/main/AppContainer';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';
import { FixedClock, acceptedQuote } from './helpers';

const EPOCH = '1970-01-01T00:00:00.000Z';
const later = () => new Promise(r => setTimeout(r, 5));

/** A version-14 file with a quote, a product with a recipe, an extra material unit and business details. */
function v14() {
  const { file } = databaseAtVersion(14);
  const db = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 14)); db.open();
  const app = new AppContainer(db, undefined, new FixedClock());
  const { product } = acceptedQuote(app);
  const m = app.materialService.create({ name: 'Thread', description: '', unitOfMeasure: 'each', currentUnitCost: '5.00' });
  app.productService.setMaterials(product.id, [{ materialId: m.id, quantityRequired: '1' }]);
  app.materialUnitService.add('Hide');
  app.settingsService.update({ ...app.settingsService.load(), businessName: 'Nkosi Leather' });
  const before = dumpAll(db); db.close();
  return { file, before, productId: product.id, materialId: m.id };
}
const open = (file: string) => { const d = new Database(file); d.open(); return d; };
const time = (db: Database, sql: string) => (db.raw.prepare(sql).get() as { t: string }).t;

describe('migration 15: material units and settings sync, lines mark their parent (#383)', () => {
  it('M1 nothing is lost or changed', () => {
    const { file, before } = v14();
    const db = open(file);
    expect(lostData(before, dumpAll(db))).toEqual([]);
    db.close();
  });
  it('M2 material units get their own ids and the epoch; settings get the epoch', () => {
    const { file, before } = v14();
    const db = open(file);
    const units = db.raw.prepare('SELECT syncId, syncUpdatedAt FROM material_unit').all() as { syncId: string; syncUpdatedAt: string }[];
    expect(units.length).toBe(before.material_unit.length);
    expect(new Set(units.map(u => u.syncId)).size).toBe(units.length);
    for (const u of units) { expect(u.syncId).toMatch(/^[0-9a-f]{32}$/); expect(u.syncUpdatedAt).toBe(EPOCH); }
    expect(time(db, 'SELECT syncUpdatedAt AS t FROM seller_settings WHERE id = 1')).toBe(EPOCH);
    db.close();
  });
  it('M3 a recipe change moves the product\'s time', async () => {
    const { file, productId, materialId } = v14();
    const db = open(file);
    const app = new AppContainer(db, undefined, new FixedClock());
    const t0 = time(db, `SELECT syncUpdatedAt AS t FROM product WHERE id = ${productId}`);
    await later();
    app.productService.setMaterials(productId, [{ materialId, quantityRequired: '2' }]);
    expect(time(db, `SELECT syncUpdatedAt AS t FROM product WHERE id = ${productId}`) > t0).toBe(true);
    db.close();
  });
  it('M4 adding or removing a line moves the quote\'s time', async () => {
    const { file } = v14();
    const db = open(file);
    const q = db.raw.prepare('SELECT id, syncUpdatedAt AS t FROM quote LIMIT 1').get() as { id: number; t: string };
    await later();
    db.raw.prepare("INSERT INTO quote_item (quoteId, position, productNameSnapshot, quantity, unitPrice, lineTotal) VALUES (?, 9, 'Strap', '1', '10.00', '10.00')").run(q.id);
    const t1 = time(db, `SELECT syncUpdatedAt AS t FROM quote WHERE id = ${q.id}`);
    expect(t1 > q.t).toBe(true);
    await later();
    db.raw.prepare('DELETE FROM quote_item WHERE quoteId = ? AND position = 9').run(q.id);
    expect(time(db, `SELECT syncUpdatedAt AS t FROM quote WHERE id = ${q.id}`) > t1).toBe(true);
    db.close();
  });
  it('M5 a shared detail moves the settings time; the logo alone or the same values do not', async () => {
    const { file } = v14();
    const db = open(file);
    const now = () => time(db, 'SELECT syncUpdatedAt AS t FROM seller_settings WHERE id = 1');
    db.raw.prepare("UPDATE seller_settings SET logoPath = 'logo.png' WHERE id = 1").run();
    expect(now()).toBe(EPOCH);
    db.raw.prepare('UPDATE seller_settings SET businessName = businessName, phone = phone WHERE id = 1').run();
    expect(now()).toBe(EPOCH);
    db.raw.prepare("UPDATE seller_settings SET phone = '021 555 0100' WHERE id = 1").run();
    expect(now() > EPOCH).toBe(true);
    db.close();
  });
  it('M6 the settings trigger watches every shared column', () => {
    const { file } = v14();
    const db = open(file);
    const sql = (db.raw.prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'seller_settings_sync_update'").get() as { sql: string }).sql;
    const columns = (db.raw.prepare('PRAGMA table_info(seller_settings)').all() as { name: string }[]).map(c => c.name).filter(c => !['id', 'logoPath', 'syncUpdatedAt'].includes(c));
    expect(columns.length).toBeGreaterThan(20);
    for (const c of columns) expect(sql, c).toContain(`NEW.${c} IS NOT OLD.${c}`);
    expect(sql).not.toContain('NEW.logoPath');
    db.close();
  });
  it('M7 the safety copy is kept', () => {
    const { file } = v14();
    open(file).close();
    expect(existsSync(`${file}.pre-migration-v14.bak`)).toBe(true);
  });
});
