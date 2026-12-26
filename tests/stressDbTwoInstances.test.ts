import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { DiagnosticsService } from '../src/infra/DiagnosticsService';
import { Logger } from '../src/infra/Logger';
import { fileApp, seedQuote, tempDir } from './helpers';

// Umbrella #509. main.ts takes Electron's single-instance lock, so a second copy normally cannot start; this covers what happens if two connections reach
// the same file anyway (a restored/synced copy, an old crashed process still alive, a tool that reads the database).
describe('two connections to one database file (#509)', () => {
  it('quotes made through two connections in turn get different, consecutive numbers (hand-worked: QT-000001, QT-000002, QT-000003)', () => {
    const file = join(tempDir(), 'data.sqlite');
    const a = fileApp(file); const b = fileApp(file);
    const first = seedQuote(a);
    const input = (c: number, p: number) => ({ customerId: c, quoteDate: '2026-03-01', discountType: 'NONE' as const, items: [{ productId: p, quantity: '1' }], productionValue: '1', productionUnit: 'days' });
    const second = b.quoteService.createDraft(input(first.customer.id, first.product.id));
    const third = a.quoteService.createDraft(input(first.customer.id, first.product.id));
    expect([first.quote.quoteNumber, second.quoteNumber, third.quoteNumber]).toEqual(['QT-000001', 'QT-000002', 'QT-000003']);
  });

  it('a second connection sees data saved by the first, and a second open of the same file does not re-run migrations or fail', () => {
    const file = join(tempDir(), 'data.sqlite');
    const a = new Database(file); a.open();
    a.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('Shared', 'd', 'd')").run();
    const b = new Database(file); expect(() => b.open()).not.toThrow();
    expect((b.raw.prepare('SELECT name FROM customer').all() as { name: string }[]).map(r => r.name)).toEqual(['Shared']);
    a.close(); b.close();
  });
});

describe('the clock going backwards (#509)', () => {
  it('a quote dated in the past (the PC date was set back) saves without error', () => {
    const file = join(tempDir(), 'data.sqlite');
    const app = fileApp(file, { today: () => '2020-01-01' });
    expect(() => seedQuote(app, { quoteDate: '2020-01-01' })).not.toThrow();
  });
});

describe('diagnostics event limit and the clock (#509, DiagnosticsService: 20 events a second)', () => {
  it('after 20 events in one second, a 21st is dropped, and a new second allows events again', () => {
    let t = 1_000_000;
    const log = new Logger(null); let n = 0; log.event = (() => { n++; }) as Logger['event'];
    const d = new DiagnosticsService(log, undefined, () => t);
    for (let i = 0; i < 25; i++) d.recordEvent({ type: 'nav', name: 'quotes' });
    expect(n).toBe(20);
    t += 1000;
    d.recordEvent({ type: 'nav', name: 'quotes' });
    expect(n).toBe(21);
  });
});
