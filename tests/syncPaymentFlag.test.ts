// Ticket #513, owner decision: sync stays "newest edit wins", but when it replaces a payment with a LOWER amount paid, the invoice is flagged
// for a manual check so the shrink is never silent. Replaces the held-back stressSyncBug_concurrentPayments test, whose assertion (paid >= R1,000.00
// on both PCs) contradicts that decision. Expected values by hand: invoice 10 x R450 = R4,500.00; A records R1,000.00 paid, B later R500.00.
import { describe, expect, it } from 'vitest';
import { seedQuote } from './helpers';
import { converge, pc, pull, sid, stamp, T, type Pc } from './stressSyncKit';

/** A and B hold the same issued invoice of R4,500.00 with nothing paid. */
async function twoPcs() {
  const a = pc('A'), b = pc('B');
  const { quote } = seedQuote(a.app);
  a.app.quoteService.issue(quote.id); a.app.quoteService.changeStatus(quote.id, 'ACCEPTED');
  const inv = a.app.invoiceService.convertFromQuote(quote.id); a.app.invoiceService.changeStatus(inv.id, 'ISSUED');
  await pull(b, a);
  return { a, b, id: inv.id, bid: b.app.invoiceService.search('')[0].id };
}
const paid = (p: Pc, id: number, amount: string, at: number) => { p.app.invoiceService.recordPayment(id, amount); stamp(p, 'invoice', sid(p, 'invoice', id), T(at)); };

describe('#513 a payment replaced by a lower one is flagged, never silent', () => {
  it('F1 A paid R1,000.00, B later R500.00: both PCs end with R500.00, A is flagged (kept 500.00, replaced 1000.00), B is not', async () => {
    const { a, b, id, bid } = await twoPcs();
    paid(a, id, '1000.00', 10); paid(b, bid, '500.00', 20);
    await converge([a, b]);
    expect(a.app.invoiceService.get(id).paymentMade).toBe('500.00');
    expect(b.app.invoiceService.get(bid).paymentMade).toBe('500.00');
    expect(a.app.invoiceService.get(id).syncCheck).toEqual({ keptPaid: '500.00', replacedPaid: '1000.00' });
    expect(b.app.invoiceService.get(bid).syncCheck).toBeNull();
  });
  it('F2 a payment that RAISES the amount (A pays more later, B pulls) is not flagged', async () => {
    const { a, b, id, bid } = await twoPcs();
    paid(b, bid, '500.00', 10); await pull(a, b);
    paid(a, id, '1000.00', 20); await converge([a, b]);
    expect(b.app.invoiceService.get(bid).paymentMade).toBe('1000.00');
    expect(a.app.invoiceService.get(id).syncCheck).toBeNull();
    expect(b.app.invoiceService.get(bid).syncCheck).toBeNull();
  });
  it('F3 recording a payment clears the flag', async () => {
    const { a, b, id, bid } = await twoPcs();
    paid(a, id, '1000.00', 10); paid(b, bid, '500.00', 20); await converge([a, b]);
    expect(a.app.invoiceService.recordPayment(id, '1000.00').syncCheck).toBeNull();
    expect(a.app.invoiceService.get(id).syncCheck).toBeNull();
  });
  it('F4 "I have checked" clears the flag and leaves the amounts alone; dismissing with no flag is harmless', async () => {
    const { a, b, id, bid } = await twoPcs();
    paid(a, id, '1000.00', 10); paid(b, bid, '500.00', 20); await converge([a, b]);
    const after = a.app.invoiceService.dismissSyncCheck(id);
    expect(after.syncCheck).toBeNull();
    expect(after.paymentMade).toBe('500.00');
    expect(a.app.invoiceService.dismissSyncCheck(id).syncCheck).toBeNull();
  });
  it('F5 a second lower replacement replaces the flag with the newest figures', async () => {
    const { a, b, id, bid } = await twoPcs();
    paid(a, id, '1000.00', 10); paid(b, bid, '500.00', 20); await converge([a, b]);
    paid(a, id, '800.00', 30); paid(b, bid, '200.00', 40); await converge([a, b]);
    expect(a.app.invoiceService.get(id).syncCheck).toEqual({ keptPaid: '200.00', replacedPaid: '800.00' });
  });
  it('F6 the flag stays on this PC: it is not sent to the other PC and does not change what the PCs hold', async () => {
    const { a, b, id, bid } = await twoPcs();
    paid(a, id, '1000.00', 10); paid(b, bid, '500.00', 20); await converge([a, b]);
    await converge([a, b]);
    expect(JSON.stringify(a.repo.digests())).toBe(JSON.stringify(b.repo.digests()));
    expect(b.app.invoiceService.get(bid).syncCheck).toBeNull();
  });
  it('F7 deleting nothing: the flag goes with its invoice (cascade) and search lists carry it too', async () => {
    const { a, b, id, bid } = await twoPcs();
    paid(a, id, '1000.00', 10); paid(b, bid, '500.00', 20); await converge([a, b]);
    expect(a.app.invoiceService.search('')[0].syncCheck).toEqual({ keptPaid: '500.00', replacedPaid: '1000.00' });
    a.app.database.raw.prepare('DELETE FROM invoice WHERE id = ?').run(id);
    expect(a.app.database.raw.prepare('SELECT COUNT(*) AS n FROM invoice_sync_check').get()).toEqual({ n: 0 });
  });
});
