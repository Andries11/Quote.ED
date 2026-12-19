import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { AppContainer, PlatformServices } from '../src/main/AppContainer';
import { AppPreferences } from '../src/main/AppPreferences';
import type { Clock } from '../src/domain/Clock';
import type { QuoteInput } from '../src/domain/types';

export class FixedClock implements Clock {
  constructor(public date = '2026-03-01') {}
  today() { return this.date; }
}

/** Stand-in for electron-updater: never touches the network. */
const quietUpdater = { autoDownload: false, autoInstallOnAppQuit: false, allowPrerelease: false, allowDowngrade: false, async checkForUpdates() { return null; }, on() { return undefined; } };

/** The same wiring as production (including the update and what's-new services), with a fake updater and a temp preferences file. */
export function fakePlatform(over: Partial<PlatformServices> = {}): PlatformServices {
  const dir = mkdtempSync(join(tmpdir(), 'lq-prefs-'));
  return { updater: quietUpdater, preferences: new AppPreferences(join(dir, 'preferences.json')), appVersion: '0.2.0', isPackaged: false, readChangelog: () => null, isExistingInstall: false,
    sync: { file: join(dir, 'sync.json'), pcName: 'Test PC' }, ...over };   // sync stays off: no sync.json, so no network piece is ever opened
}

export function memoryApp(clock: Clock = new FixedClock()) {
  const db = new Database(':memory:');
  db.open();
  return new AppContainer(db, undefined, clock, fakePlatform());
}

export function tempDir(): string { return mkdtempSync(join(tmpdir(), 'lq-test-')); }

export function fileApp(path: string, clock: Clock = new FixedClock()) {
  const db = new Database(path);
  db.open();
  return new AppContainer(db, undefined, clock);
}

export const customerInput = (over = {}) => ({
  name: 'Thandi Nkosi', companyName: 'Nkosi Saddlery', phone: '082 555 0100', email: 'thandi@example.com',
  billingAddress: '12 Tannery Rd\nCape Town', shippingAddress: '', ...over,
});

export const productInput = (over = {}) => ({
  name: 'Leather Belt', description: 'Full-grain, hand stitched', defaultUnitPrice: '450.00', unitLabel: 'each',
  defaultProductionValue: '14', defaultProductionUnit: 'days', ...over,
});

/** Creates a customer + product and a 10 x R450 draft quote. */
export function seedQuote(app: AppContainer, over: Partial<QuoteInput> = {}, customerOver: Record<string, unknown> = {}) {
  const customer = app.customerService.create(customerInput(customerOver));
  const product = app.productService.create(productInput());
  const quote = app.quoteService.createDraft({
    customerId: customer.id, quoteDate: '2026-03-01', discountType: 'NONE',
    items: [{ productId: product.id, quantity: '10' }], productionValue: '14', productionUnit: 'days', ...over,
  });
  return { customer, product, quote };
}

/** Quote taken all the way to ACCEPTED, ready to convert. */
export function acceptedQuote(app: AppContainer, over: Partial<QuoteInput> = {}, customerOver: Record<string, unknown> = {}) {
  const seeded = seedQuote(app, over, customerOver);
  app.quoteService.issue(seeded.quote.id);
  app.quoteService.changeStatus(seeded.quote.id, 'ACCEPTED');
  return seeded;
}
