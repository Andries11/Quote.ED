// Builds a LARGE, valid Quote.ED backup file (a single SQLite file, exactly what Backup & restore > Create backup writes) full of fictional data,
// for load-testing restore and list speed (ticket #215 / TEST 04).
// Usage: npm run build:main && node scripts/make-large-backup.mjs <new-file.sqlite> [--quotes 100000] [--customers 20000] [--products 5000] [--invoiced 0.6]
// It starts from a freshly migrated empty database made by the app's own Database class, then bulk-inserts rows with SQL, so it always matches the
// current schema. It refuses to overwrite an existing file and never touches a real database. Output is deterministic (fixed random seed).
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { Database } from '../dist/infra/Database.js';

/**
 * Reads a numeric command-line option.
 * @param {string} name option name without dashes
 * @param {number} fallback value when the option is absent
 * @returns {number} the option value
 */
function opt(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
}

const target = process.argv[2];
if (!target || target.startsWith('--')) { console.error('Usage: node scripts/make-large-backup.mjs <new-file.sqlite> [--quotes N] [--customers N] [--products N] [--invoiced 0..1]'); process.exit(2); }
const file = resolve(target);
if (existsSync(file)) { console.error(`Refusing: ${file} already exists.`); process.exit(1); }
const NQ = opt('quotes', 100000), NC = opt('customers', 20000), NP = opt('products', 5000), INV = opt('invoiced', 0.6);

let seed = 215;
/** @returns {number} next deterministic pseudo-random number in [0,1) (mulberry32) */
function rnd() { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
/** @param {number} n upper bound @returns {number} integer in [0,n) */
const int = n => Math.floor(rnd() * n);
/** @param {any[]} a @returns {any} a random element */
const pick = a => a[int(a.length)];
/** @param {number} cents @returns {string} cents as a decimal string, e.g. 450000 -> "4500.00" (money is never a float) */
const money = cents => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
/** @param {number} n @returns {string} random 32-hex-digit sync id */
const syncId = () => Array.from({ length: 4 }, () => Math.floor(rnd() * 0xffffffff).toString(16).padStart(8, '0')).join('');
/** @param {number} d days back from 2026-12-26 @returns {string} ISO date */
const day = d => new Date(Date.UTC(2026, 11, 26) - d * 86400000).toISOString().slice(0, 10);

const FIRST = ['Thandi', 'Pieter', 'Lerato', 'Johan', 'Aisha', 'Sipho', 'Emma', 'Naledi', 'Willem', 'Zanele', 'Kobus', 'Fatima', 'Themba', 'Annelie', 'Bongani', 'Chantel'];
const LAST = ['Nkosi', 'van Wyk', 'Mokoena', 'Botha', 'Patel', 'Dlamini', 'Jacobs', 'Naidoo', 'Pretorius', 'Khumalo', 'du Plessis', 'Mahlangu', 'Smit', 'Ndlovu', 'Venter', 'Moodley'];
const CITY = [['Cape Town', 'Western Cape', '8001'], ['Pretoria', 'Gauteng', '0002'], ['Durban', 'KwaZulu-Natal', '4001'], ['Stellenbosch', 'Western Cape', '7600'], ['Gqeberha', 'Eastern Cape', '6001'], ['Bloemfontein', 'Free State', '9301']];
const THINGS = ['Belt', 'Saddle Bag', 'Wallet', 'Dog Collar', 'Boot Resole', 'Satchel', 'Holster', 'Watch Strap', 'Journal Cover', 'Guitar Strap', 'Apron', 'Key Fob'];
const STYLES = ['Hand stitched', 'Full-grain', 'Waxed thread', 'Brass hardware', 'Vegetable tanned', 'Made to order', 'Embossed', 'Lined'];

// 1. A fresh, fully migrated, empty database made by the app itself.
const app = new Database(file);
app.open();
const settings = app.raw.prepare('SELECT * FROM seller_settings WHERE id = 1').get();
app.close();

const db = new BetterSqlite3(file);
db.pragma('journal_mode = OFF'); db.pragma('synchronous = OFF'); db.pragma('foreign_keys = ON'); db.pragma('cache_size = -400000');
db.prepare("UPDATE seller_settings SET businessName='Large Test Leatherworks (SAMPLE DATA)', contactName='Test Owner', phone='021 555 0000', email='test@example.com', address='1 Workshop Lane\nCape Town\n8001', salesPerson='Test Owner', bankingDetails='Test Bank\nAccount 000 000 000\nBranch 000000', defaultTerms='50% deposit, balance on collection.', defaultNotes='Thank you for your business.'").run();
const sellerSnapshot = JSON.stringify({ ...settings, ...db.prepare('SELECT * FROM seller_settings WHERE id = 1').get() });
const NOW = '2026-12-26T08:00:00.000Z', EPOCH = '1970-01-01T00:00:00.000Z';

/**
 * Runs bulk work in one transaction.
 * @param {() => void} fn the inserts
 */
const tx = fn => db.transaction(fn)();

const t0 = Date.now();
const log = m => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${m}`);

// 2. Master data
const customers = [];
tx(() => {
  const ins = db.prepare(`INSERT INTO customer (name, companyName, phone, email, billingAddress, shippingAddress, active, createdDate, updatedDate, deliveryMethod,
    billingStreet, billingSuburb, billingCity, billingProvince, billingPostalCode, shippingStreet, shippingSuburb, shippingCity, shippingProvince, shippingPostalCode, syncId, syncUpdatedAt)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (let i = 1; i <= NC; i++) {
    const [city, prov, code] = pick(CITY), name = `${pick(FIRST)} ${pick(LAST)} ${i}`, street = `${1 + int(300)} ${pick(LAST)} Rd`, courier = rnd() < 0.3;
    const company = rnd() < 0.5 ? `${pick(LAST)} ${pick(['Saddlery', 'Boots', 'Interiors', 'Outfitters', 'Bags & Co'])}` : '';
    const bill = `${street}\n${city}\n${code}`;
    ins.run(name, company, `08${int(10)} 555 ${String(i % 10000).padStart(4, '0')}`, `customer${i}@example.com`, bill, courier ? bill : '', rnd() < 0.97 ? 1 : 0, day(900 + int(900)), day(int(900)),
      courier ? 'COURIER' : 'COLLECTION', street, 'Central', city, prov, code, courier ? street : '', courier ? 'Central' : '', courier ? city : '', courier ? prov : '', courier ? code : '', syncId(), NOW);
    customers.push({ id: i, name, companyName: company, phone: '', email: `customer${i}@example.com`, billingAddress: bill, shippingAddress: courier ? bill : '', deliveryMethod: courier ? 'COURIER' : 'COLLECTION' });
  }
});
log(`${NC} customers`);
const products = [];
tx(() => {
  const ins = db.prepare('INSERT INTO product (name, description, defaultUnitPrice, unitLabel, defaultProductionValue, defaultProductionUnit, active, defaultUnitCost, syncId, syncUpdatedAt) VALUES (?,?,?,?,?,?,?,?,?,?)');
  for (let i = 1; i <= NP; i++) {
    const price = 5000 + int(300000), p = { id: i, name: `${pick(THINGS)} ${i}`, description: `${pick(STYLES)}, ${pick(STYLES).toLowerCase()}`, price, unit: pick(['each', 'pair', 'hour']) };
    ins.run(p.name, p.description, money(price), p.unit, String(1 + int(14)), pick(['days', 'weeks']), rnd() < 0.95 ? 1 : 0, money(Math.floor(price * 0.4)), syncId(), NOW);
    products.push(p);
  }
});
log(`${NP} products`);
tx(() => {
  const ins = db.prepare('INSERT INTO material (name, description, unitOfMeasure, currentUnitCost, active, syncId, syncUpdatedAt) VALUES (?,?,?,?,1,?,?)');
  for (let i = 1; i <= 500; i++) ins.run(`Material ${i}`, pick(STYLES), pick(['each', 'meter', 'pair', 'sq ft']), money(50 + int(9000)), syncId(), NOW);
  const link = db.prepare('INSERT OR IGNORE INTO product_material (productId, materialId, quantityRequired, syncId, syncUpdatedAt) VALUES (?,?,?,?,?)');
  for (let p = 1; p <= NP; p++) for (let k = 0; k < 3; k++) link.run(p, 1 + int(500), String(1 + int(5)), syncId(), NOW);
});
log('500 materials and product-material links');

// 3. Quotes (with 1-12 lines each; every 500th quote has ~150 lines) and invoices for the invoiced ones
const QSTAT = ['DRAFT', 'ISSUED', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'IN_PRODUCTION', 'COMPLETED'];
const ISTAT = ['DRAFT', 'ISSUED', 'PAID', 'PARTIALLY_PAID', 'OVERDUE', 'CANCELLED'];
const counts = { quotes: 0, quoteItems: 0, invoices: 0, invoiceItems: 0 };
const BATCH = 5000;
const insQ = db.prepare(`INSERT INTO quote (quoteNumber, customerId, quoteDate, expiryDate, status, subject, productionValue, productionUnit, discountType, discountValue, discountAmount, subtotal, finalTotal,
  currencyCode, notes, terms, customerSnapshot, sellerSnapshot, createdAt, updatedAt, startedAt, deliveryMethod, syncId, syncUpdatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'ZAR',?,?,?,?,?,?,?,?,?,?)`);
const insQI = db.prepare(`INSERT INTO quote_item (quoteId, position, productId, productNameSnapshot, descriptionSnapshot, unitLabelSnapshot, quantity, unitPrice, lineTotal, productionValue, productionUnit, unitCost, syncId, syncUpdatedAt)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
const insI = db.prepare(`INSERT INTO invoice (invoiceNumber, sourceQuoteId, customerId, invoiceDate, dueDate, status, paymentTerms, subject, discountType, discountValue, discountAmount, subtotal, paymentMade, finalTotal, balanceDue,
  currencyCode, notes, terms, customerSnapshot, sellerSnapshot, createdAt, updatedAt, syncId, syncUpdatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'ZAR',?,?,?,?,?,?,?,?)`);
const insII = db.prepare(`INSERT INTO invoice_item (invoiceId, position, productId, productNameSnapshot, descriptionSnapshot, unitLabelSnapshot, quantity, unitPrice, lineTotal, unitCost, syncId, syncUpdatedAt)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
let invId = 0;
for (let start = 1; start <= NQ; start += BATCH) {
  tx(() => {
    for (let q = start; q < start + BATCH && q <= NQ; q++) {
      // Customers are skewed: a few have very many quotes (a customer opened from the list must stay fast).
      const cid = rnd() < 0.2 ? 1 + int(Math.max(1, Math.floor(NC / 100))) : 1 + int(NC), cust = customers[cid - 1];
      const invoiced = rnd() < INV, status = invoiced ? 'INVOICED' : pick(QSTAT);
      const nLines = q % 500 === 0 ? 150 : 1 + int(12);
      const age = int(1000), qdate = day(age), lines = [];
      let sub = 0;
      for (let l = 1; l <= nLines; l++) {
        const pr = products[int(NP)], qty = 1 + int(20), total = qty * pr.price;
        sub += total; lines.push({ l, pr, qty, total });
      }
      const pct = rnd() < 0.25, dv = pct ? 5 + 5 * int(4) : 0, disc = pct ? Math.round(sub * dv / 100) : 0, fin = sub - disc;
      const num = `QT-${String(q).padStart(6, '0')}`, issued = status !== 'DRAFT';
      const csnap = JSON.stringify(cust);
      insQ.run(num, cid, qdate, day(age - 30), status, `Order for ${cust.name}`, String(1 + int(14)), pick(['days', 'weeks']), pct ? 'PERCENT' : 'NONE', pct ? `${dv}.00` : '0.00', money(disc), money(sub), money(fin),
        'Thank you for your business.', '50% deposit, balance on collection.', issued ? csnap : null, issued ? sellerSnapshot : null, `${qdate}T09:00:00.000Z`, `${qdate}T09:00:00.000Z`,
        status === 'IN_PRODUCTION' ? qdate : null, cust.deliveryMethod, syncId(), NOW);
      for (const { l, pr, qty, total } of lines) insQI.run(q, l, pr.id, pr.name, pr.description, pr.unit, String(qty), money(pr.price), money(total), '', '', money(Math.floor(pr.price * 0.4)), syncId(), NOW);
      counts.quotes++; counts.quoteItems += nLines;
      if (invoiced) {
        const ist = pick(ISTAT), paid = ist === 'PAID' ? fin : ist === 'PARTIALLY_PAID' ? Math.floor(fin / 2) : 0, bal = ist === 'CANCELLED' ? 0 : fin - paid;
        insI.run(`INV-${String(++invId).padStart(6, '0')}`, q, cid, qdate, day(age - 14), ist, 'Due on receipt', `Order for ${cust.name}`, pct ? 'PERCENT' : 'NONE', pct ? `${dv}.00` : '0.00', money(disc), money(sub),
          money(paid), money(fin), money(bal), 'Thank you for your business.', '50% deposit, balance on collection.', csnap, sellerSnapshot, `${qdate}T10:00:00.000Z`, `${qdate}T10:00:00.000Z`, syncId(), NOW);
        for (const { l, pr, qty, total } of lines) insII.run(invId, l, pr.id, pr.name, pr.description, pr.unit, String(qty), money(pr.price), money(total), money(Math.floor(pr.price * 0.4)), syncId(), NOW);
        counts.invoices++; counts.invoiceItems += nLines;
      }
    }
  });
  if ((start - 1) % 25000 === 0) log(`quotes ${Math.min(start + BATCH - 1, NQ)}/${NQ}`);
}
tx(() => { db.prepare("UPDATE sequence SET value = ? WHERE name = 'quote'").run(NQ); db.prepare("UPDATE sequence SET value = ? WHERE name = 'invoice'").run(invId); });
// Pre-existing rows are all stamped now by the inserts above; the parent-touch triggers may have moved some times, which is harmless.
log('checking and compacting');
const integrity = db.pragma('integrity_check', { simple: true });
if (integrity !== 'ok') throw new Error(`integrity_check: ${integrity}`);
const fk = db.pragma('foreign_key_check');
if (fk.length) throw new Error(`foreign_key_check found ${fk.length} problems`);
db.exec('VACUUM');
db.pragma('journal_mode = DELETE');
db.close();
const mb = (statSync(file).size / 1048576).toFixed(0);
console.log(JSON.stringify({ file, sizeMB: Number(mb), customers: NC, products: NP, ...counts }, null, 2));
