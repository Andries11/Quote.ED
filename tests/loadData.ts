import type BetterSqlite3 from 'better-sqlite3';

/** What a bulk load put in, worked out from the inputs while inserting (so tests never read expected values back from the code under test). */
export interface LoadedFacts { quotes: number; quoteItems: number; invoices: number; invoiceItems: number; customers: number; byQuoteStatus: Record<string, number>; byInvoiceStatus: Record<string, number>; salesCents: bigint }

/** @param c whole cents @returns "12.34" */
export const decimal = (c: bigint | number): string => { const b = BigInt(c); return `${b / 100n}.${String(b % 100n).padStart(2, '0')}`; };

const QSTAT = ['DRAFT', 'ISSUED', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'IN_PRODUCTION', 'COMPLETED'];
const ISTAT = ['DRAFT', 'ISSUED', 'PAID', 'PARTIALLY_PAID', 'OVERDUE', 'CANCELLED'];

/**
 * Fast bulk insert of valid rows into an up-to-date database (raw SQL: a test helper, not production code), in the same shape the app writes.
 * Every 5th line has a quantity and price chosen so line totals are whole cents; money is kept in cents here and written as decimal strings.
 * @param db the open connection of a fully migrated database
 * @param o how many customers and quotes; `invoiced` is one in N quotes; `lines` is lines per quote; `inProduction` forces that many extra IN_PRODUCTION quotes, all started long ago
 * @returns the facts of what was inserted
 */
export function bulkLoad(db: BetterSqlite3.Database, o: { customers: number; quotes: number; invoicedEvery?: number; lines?: number; inProduction?: number }): LoadedFacts {
  const lines = o.lines ?? 4, every = o.invoicedEvery ?? 2;
  const facts: LoadedFacts = { quotes: 0, quoteItems: 0, invoices: 0, invoiceItems: 0, customers: o.customers, byQuoteStatus: {}, byInvoiceStatus: {}, salesCents: 0n };
  const seller = JSON.stringify(db.prepare('SELECT * FROM seller_settings WHERE id = 1').get());
  db.transaction(() => {
    const ic = db.prepare('INSERT INTO customer (name, companyName, phone, email, createdDate, updatedDate) VALUES (?,?,?,?,?,?)');
    for (let i = 1; i <= o.customers; i++) ic.run(`Customer ${i}`, `Firm ${i % 97}`, `082 555 ${String(i % 10000).padStart(4, '0')}`, `c${i}@example.com`, '2025-01-01', '2025-01-01');
    const ip = db.prepare("INSERT INTO product (name, description, defaultUnitPrice, unitLabel) VALUES (?,?,?,'each')");
    for (let p = 1; p <= 50; p++) ip.run(`Product ${p}`, 'Hand made', decimal(1000 + p * 20));
    const iq = db.prepare(`INSERT INTO quote (quoteNumber, customerId, quoteDate, expiryDate, status, subject, productionValue, productionUnit, discountType, discountValue, discountAmount, subtotal, finalTotal,
      currencyCode, notes, terms, customerSnapshot, sellerSnapshot, createdAt, updatedAt, startedAt) VALUES (?,?,?,?,?,?,?,?,'NONE','0.00','0.00',?,?,'ZAR','','',?,?,?,?,?)`);
    const iqi = db.prepare('INSERT INTO quote_item (quoteId, position, productId, productNameSnapshot, quantity, unitPrice, lineTotal) VALUES (?,?,?,?,?,?,?)');
    const ii = db.prepare(`INSERT INTO invoice (invoiceNumber, sourceQuoteId, customerId, invoiceDate, dueDate, status, paymentTerms, subject, discountType, discountValue, discountAmount, subtotal, paymentMade, finalTotal, balanceDue,
      currencyCode, notes, terms, customerSnapshot, sellerSnapshot, createdAt, updatedAt) VALUES (?,?,?,?,?,?,'Due on receipt','','NONE','0.00','0.00',?,?,?,?,'ZAR','','',?,?,?,?)`);
    const iii = db.prepare('INSERT INTO invoice_item (invoiceId, position, productId, productNameSnapshot, quantity, unitPrice, lineTotal) VALUES (?,?,?,?,?,?,?)');
    const total = o.quotes + (o.inProduction ?? 0);
    let invNo = 0;
    for (let q = 1; q <= total; q++) {
      const forced = q > o.quotes;
      const cid = 1 + (q * 7919) % o.customers;
      const invoiced = !forced && q % every === 0;
      const status = forced ? 'IN_PRODUCTION' : invoiced ? 'INVOICED' : QSTAT[q % QSTAT.length];
      const day = forced ? '2025-01-10' : `2026-${String(1 + (q % 12)).padStart(2, '0')}-${String(1 + (q % 27)).padStart(2, '0')}`;
      const snap = JSON.stringify({ name: `Customer ${cid}`, companyName: `Firm ${cid % 97}`, phone: '', email: '', billingAddress: '', shippingAddress: '', deliveryMethod: 'COLLECTION' });
      let sub = 0n; const rows: [number, number, bigint, bigint][] = [];
      for (let l = 1; l <= lines; l++) { const pid = 1 + ((q + l) % 50), qty = BigInt(1 + ((q + l) % 9)), price = BigInt(1000 + pid * 20) * 1n; sub += qty * price; rows.push([l, pid, qty, price]); }
      const issued = status !== 'DRAFT';
      iq.run(`QT-${String(q).padStart(6, '0')}`, cid, day, day, status, `Order ${q}`, '3', 'days', decimal(sub), decimal(sub), issued ? snap : null, issued ? seller : null, `${day}T09:00:00.000Z`, `${day}T09:00:00.000Z`, status === 'IN_PRODUCTION' ? day : null);
      for (const [l, pid, qty, price] of rows) iqi.run(q, l, pid, `Product ${pid}`, String(qty), decimal(price), decimal(qty * price));
      facts.quotes++; facts.quoteItems += lines; facts.byQuoteStatus[status] = (facts.byQuoteStatus[status] ?? 0) + 1;
      if (invoiced) {
        const ist = ISTAT[(q / every) % ISTAT.length | 0], paid = ist === 'PAID' ? sub : ist === 'PARTIALLY_PAID' ? sub / 2n : 0n, bal = ist === 'CANCELLED' ? 0n : sub - paid;
        ii.run(`INV-${String(++invNo).padStart(6, '0')}`, q, cid, day, day, ist, decimal(sub), decimal(paid), decimal(sub), decimal(bal), snap, seller, `${day}T10:00:00.000Z`, `${day}T10:00:00.000Z`);
        for (const [l, pid, qty, price] of rows) iii.run(invNo, l, pid, `Product ${pid}`, String(qty), decimal(price), decimal(qty * price));
        facts.invoices++; facts.invoiceItems += lines; facts.byInvoiceStatus[ist] = (facts.byInvoiceStatus[ist] ?? 0) + 1;
        if (ist !== 'DRAFT' && ist !== 'CANCELLED') facts.salesCents += sub;
      }
    }
    db.prepare("UPDATE sequence SET value = ? WHERE name = 'quote'").run(total);
    db.prepare("UPDATE sequence SET value = ? WHERE name = 'invoice'").run(invNo);
  })();
  return facts;
}
