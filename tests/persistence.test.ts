import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { MIGRATIONS, LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import { acceptedQuote, customerInput, fileApp, memoryApp, seedQuote, tempDir } from './helpers';

describe('numbering (spec §7)', () => {
  it('quotes and invoices count independently and sequentially', () => {
    const app = memoryApp();
    const a = seedQuote(app).quote, b = seedQuote(app).quote;
    expect([a.quoteNumber, b.quoteNumber]).toEqual(['QT-000001', 'QT-000002']);
    app.quoteService.issue(a.id); app.quoteService.changeStatus(a.id, 'ACCEPTED');
    expect(app.invoiceService.convertFromQuote(a.id).invoiceNumber).toBe('INV-000001');
  });
  it('produces no duplicates over many rapid calls', () => {
    const app = memoryApp();
    const nums = Array.from({ length: 50 }, () => seedQuote(app).quote.quoteNumber);
    expect(new Set(nums).size).toBe(50);
  });
  it('continues after a restart', () => {
    const file = join(tempDir(), 'db.sqlite');
    const first = fileApp(file);
    seedQuote(first); seedQuote(first);
    first.database.close();
    const second = fileApp(file);
    expect(seedQuote(second).quote.quoteNumber).toBe('QT-000003');
    second.database.close();
  });
});

describe('persistence', () => {
  it('saved data survives restart', () => {
    const file = join(tempDir(), 'db.sqlite');
    const a = fileApp(file);
    const { quote } = acceptedQuote(a);
    const inv = a.invoiceService.convertFromQuote(quote.id);
    a.settingsService.update({ ...a.settingsService.load(), businessName: 'Persisted Leather' });
    a.database.close();
    const b = fileApp(file);
    expect(b.settingsService.load().businessName).toBe('Persisted Leather');
    expect(b.customerService.search('Thandi')).toHaveLength(1);
    expect(b.invoiceService.get(inv.id).finalTotal).toBe('4500.00');
    expect(b.quoteService.get(quote.id).status).toBe('INVOICED');
    b.database.close();
  });

  it('migrates an older database forward safely, keeping data and a pre-migration backup', () => {
    const dir = tempDir();
    const file = join(dir, 'db.sqlite');
    const v1 = new Database(file, undefined, MIGRATIONS);
    v1.open();
    v1.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('Old Customer', 'x', 'x')").run();
    v1.close();

    const v2 = new Database(file, undefined, [...MIGRATIONS, { version: LATEST_SCHEMA_VERSION + 1, name: 'add nickname', sql: "ALTER TABLE customer ADD COLUMN nickname TEXT NOT NULL DEFAULT '';" }]);
    v2.open();
    expect(v2.schemaVersion).toBe(LATEST_SCHEMA_VERSION + 1);
    expect(v2.raw.prepare('SELECT name, nickname FROM customer').get()).toEqual({ name: 'Old Customer', nickname: '' });
    expect(readdirSync(dir).some(f => f.includes(`pre-migration-v${LATEST_SCHEMA_VERSION}`))).toBe(true);
    v2.close();
  });

  it('a failing migration rolls back and leaves the schema version unchanged', () => {
    const file = join(tempDir(), 'db.sqlite');
    const ok = new Database(file); ok.open(); ok.close();
    const bad = new Database(file, undefined, [...MIGRATIONS, { version: LATEST_SCHEMA_VERSION + 1, name: 'broken', sql: 'CREATE TABLE half_done (id INTEGER); THIS IS NOT SQL;' }]);
    expect(() => bad.open()).toThrow();
    bad.close();
    const check = new Database(file); check.open();
    expect(check.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
    expect(check.raw.prepare("SELECT name FROM sqlite_master WHERE name='half_done'").get()).toBeUndefined();
    check.close();
  });
});

describe('backup and restore (spec §8)', () => {
  it('restore reproduces the saved data', async () => {
    const dir = tempDir();
    const app = fileApp(join(dir, 'live.sqlite'));
    const { quote } = acceptedQuote(app);
    const inv = app.invoiceService.convertFromQuote(quote.id);
    const backup = join(dir, 'backup.sqlite');
    await app.backupService.createBackup(backup);

    app.customerService.create(customerInput({ name: 'Added Later' }));
    app.invoiceService.changeStatus(inv.id, 'ISSUED');
    expect(app.customerService.search('Added')).toHaveLength(1);

    await app.backupService.restoreBackup(backup);
    expect(app.customerService.search('Added')).toHaveLength(0);
    expect(app.customerService.search('Thandi')).toHaveLength(1);
    expect(app.invoiceService.get(inv.id)).toMatchObject({ status: 'DRAFT', finalTotal: '4500.00' });
    expect(app.quoteService.get(quote.id).status).toBe('INVOICED');
    expect(existsSync(join(dir, 'live.sqlite.before-restore.bak'))).toBe(true);
    app.database.close();
  });

  it('rejects an invalid backup and leaves live data untouched', async () => {
    const dir = tempDir();
    const app = fileApp(join(dir, 'live.sqlite'));
    seedQuote(app);
    const junk = join(dir, 'junk.sqlite');
    writeFileSync(junk, 'this is not a database');
    await expect(app.backupService.restoreBackup(junk)).rejects.toThrow(/valid backup|backup/i);
    await expect(app.backupService.restoreBackup(join(dir, 'missing.sqlite'))).rejects.toThrow(/not found/i);
    expect(app.quoteService.search()).toHaveLength(1);
    app.database.close();
  });

  it('rejects a foreign SQLite file', async () => {
    const dir = tempDir();
    const app = fileApp(join(dir, 'live.sqlite'));
    const other = new Database(join(dir, 'other.sqlite'), undefined, [{ version: 1, name: 'x', sql: 'CREATE TABLE unrelated (a INTEGER);' }]);
    other.open(); other.close();
    expect(() => app.backupService.validateBackup(join(dir, 'other.sqlite'))).toThrow(/not a Leather Quoting backup/);
    app.database.close();
  });
});
