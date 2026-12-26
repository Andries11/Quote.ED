// Sweep (Maeve): docs/SYNC.md Limits: "If two PCs invoice the same quote while apart, the second invoice is not copied and is listed on the Sync screen."
// Requirement for this sweep: that second invoice must still exist on the PC that made it (nothing deleted), with its amount, and the problem is listed.
import { describe, expect, it } from 'vitest';
import { seedQuote } from './helpers';
import { pc, pull } from './stressSyncKit';

describe('the same quote invoiced on two PCs while apart (docs/SYNC.md Limits)', () => {
  it('SI1 both invoices stay where they were made with R4,500.00 each, the clash is reported on the Sync screen, and a repeat pull changes nothing', async () => {
    const a = pc('A'), b = pc('B');
    const { quote } = seedQuote(a.app);
    a.app.quoteService.issue(quote.id); a.app.quoteService.changeStatus(quote.id, 'ACCEPTED');
    await pull(b, a);
    const bq = b.app.quoteService.search('')[0];
    const ia = a.app.invoiceService.convertFromQuote(quote.id);
    const ib = b.app.invoiceService.convertFromQuote(bq.id);
    const r1 = await pull(a, b); const r2 = await pull(b, a);
    expect(a.app.invoiceService.get(ia.id).finalTotal).toBe('4500.00');
    expect(b.app.invoiceService.get(ib.id).finalTotal).toBe('4500.00');
    expect(a.app.invoiceService.search('').length + b.app.invoiceService.search('').length, 'no invoice deleted anywhere').toBeGreaterThanOrEqual(2);
    expect([...r1.problems, ...r2.problems].length, 'the clash is listed').toBeGreaterThan(0);
    const again = await pull(a, b);
    expect(again.applied).toBe(0);
  });
});
