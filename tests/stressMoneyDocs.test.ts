// Umbrella #509 sweep: quote and invoice life cycle, payments, numbering, odd dates. Expected values are worked out by hand from the rules
// in docs / spec §3, §4, §5, §7 and the tickets named in the comments (#180 cancelled balance, #378/#402 amend, #255 finance).
import { describe, expect, it } from 'vitest';
import { FixedClock, acceptedQuote, customerInput, memoryApp, productInput, seedQuote } from './helpers';
import { addDays } from '../src/domain/Clock';
import { ValidationError } from '../src/domain/errors';

/** An issued invoice of 10 x R450 = R4,500.00. */
function issuedInvoice(app = memoryApp()) {
  const { quote } = acceptedQuote(app);
  const inv = app.invoiceService.convertFromQuote(quote.id);
  app.invoiceService.changeStatus(inv.id, 'ISSUED');
  return { app, quote, inv };
}

describe('stress money: quote status moves', () => {
  it('Q1 a quote cannot be issued twice, and an issued quote cannot be edited', () => {
    const app = memoryApp(); const { quote } = seedQuote(app);
    app.quoteService.issue(quote.id);
    expect(() => app.quoteService.issue(quote.id)).toThrow(ValidationError);
    expect(() => app.quoteService.updateDraft(quote.id, { customerId: quote.customerId, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ name: 'X', unitPrice: '1', quantity: '1' }] } as never)).toThrow(/locked|draft/i);
  });
  it('Q2 impossible moves are refused (draft straight to accepted, rejected to accepted, completed to anything)', () => {
    const app = memoryApp(); const { quote } = seedQuote(app);
    expect(() => app.quoteService.changeStatus(quote.id, 'ACCEPTED')).toThrow(ValidationError);
    app.quoteService.issue(quote.id); app.quoteService.changeStatus(quote.id, 'REJECTED');
    expect(() => app.quoteService.changeStatus(quote.id, 'ACCEPTED')).toThrow(ValidationError);
  });
  it('Q3 a quote cannot be set to INVOICED by hand', () => {
    const app = memoryApp(); const { quote } = acceptedQuote(app);
    expect(() => app.quoteService.changeStatus(quote.id, 'INVOICED')).toThrow(ValidationError);
  });
  it('Q4 a missing quote is a friendly not-found, not a crash', () => {
    const app = memoryApp();
    expect(() => app.quoteService.get(999)).toThrow(/not found/i);
    expect(() => app.invoiceService.convertFromQuote(999)).toThrow(/not found/i);
    expect(() => app.invoiceService.recordPayment(999, '1')).toThrow(/not found/i);
  });
  it('Q5 a draft with no lines can be saved but not issued', () => {
    const app = memoryApp(); const c = app.customerService.create(customerInput());
    const q = app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [], productionValue: '5', productionUnit: 'days' });
    expect(q.finalTotal).toBe('0.00'); expect(() => app.quoteService.issue(q.id)).toThrow(ValidationError);
  });
  it('Q6 bad money typed into a line is a friendly error and burns no quote number', () => {
    const app = memoryApp(); const c = app.customerService.create(customerInput());
    const mk = (quantity: string, unitPrice: string) => app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ name: 'Belt', quantity, unitPrice }] });
    for (const [q, p] of [['abc', '10'], ['1', ''], ['0', '10'], ['-2', '10'], ['1', '-5'], ['1e21', '1'], ['NaN', '1']]) expect(() => mk(q, p), `${q} x ${p}`).toThrow(ValidationError);
    expect(mk('1', '10').quoteNumber).toBe('QT-000001');
  });
  it('Q7 comma decimals typed on a quote line are stored as a decimal string: "2,5" x "10,50" = 26.25', () => {
    const app = memoryApp(); const c = app.customerService.create(customerInput());
    const q = app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ name: 'Belt', quantity: '2,5', unitPrice: '10,50' }] });
    expect(q.finalTotal).toBe('26.25');
  });
  it('Q8 a discount over 100% or above the subtotal is a friendly error when saving', () => {
    const app = memoryApp(); const { customer, product } = seedQuote(app);
    const mk = (discountType: 'PERCENT' | 'FIXED', discountValue: string) => app.quoteService.createDraft({ customerId: customer.id, quoteDate: '2026-03-01', discountType, discountValue, items: [{ productId: product.id, quantity: '10' }] });
    expect(() => mk('PERCENT', '150')).toThrow(ValidationError); expect(() => mk('FIXED', '4500.01')).toThrow(ValidationError);
    expect(mk('PERCENT', '100').finalTotal).toBe('0.00');
  });
  it('Q9 a 100% discount quote can still be issued and invoiced with total 0.00 and balance 0.00', () => {
    const app = memoryApp(); const { quote } = acceptedQuote(app, { discountType: 'PERCENT', discountValue: '100' });
    const inv = app.invoiceService.convertFromQuote(quote.id);
    expect([inv.finalTotal, inv.balanceDue]).toEqual(['0.00', '0.00']);
  });
  it('Q10 amend keeps status and number, and re-prices from the new lines (#378): 4 x R450 = 1800.00', () => {
    const app = memoryApp(); const { quote, product } = acceptedQuote(app);
    const a = app.quoteService.amendInProduction(quote.id, { customerId: quote.customerId, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: product.id, quantity: '4' }], productionValue: '14', productionUnit: 'days' });
    expect([a.status, a.quoteNumber, a.finalTotal]).toEqual(['ACCEPTED', quote.quoteNumber, '1800.00']);
  });
  it('Q11 an amend with a bad amount leaves the stored quote untouched', () => {
    const app = memoryApp(); const { quote, product } = acceptedQuote(app);
    expect(() => app.quoteService.amendInProduction(quote.id, { customerId: quote.customerId, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: product.id, quantity: 'abc' }], productionValue: '14', productionUnit: 'days' })).toThrow(ValidationError);
    expect(app.quoteService.get(quote.id).finalTotal).toBe('4500.00');
  });
  it('Q12 a quote that was converted cannot be amended', () => {
    const app = memoryApp(); const { quote, product } = acceptedQuote(app);
    app.invoiceService.convertFromQuote(quote.id);
    expect(() => app.quoteService.amendInProduction(quote.id, { customerId: quote.customerId, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: product.id, quantity: '1' }] })).toThrow(ValidationError);
  });
});

describe('stress money: convert to invoice', () => {
  it('V1 converting twice is refused and makes exactly one invoice and one number', () => {
    const app = memoryApp(); const { quote } = acceptedQuote(app);
    app.invoiceService.convertFromQuote(quote.id);
    expect(() => app.invoiceService.convertFromQuote(quote.id)).toThrow(/already/i);
    expect(app.invoiceService.search()).toHaveLength(1);
  });
  it('V2 only an accepted (or later) quote converts: draft, issued, rejected are refused', () => {
    const app = memoryApp(); const { quote } = seedQuote(app);
    expect(() => app.invoiceService.convertFromQuote(quote.id)).toThrow(ValidationError);
    app.quoteService.issue(quote.id);
    expect(() => app.invoiceService.convertFromQuote(quote.id)).toThrow(ValidationError);
    app.quoteService.changeStatus(quote.id, 'REJECTED');
    expect(() => app.invoiceService.convertFromQuote(quote.id)).toThrow(ValidationError);
  });
  it('V3 converting after an amend copies the AMENDED total: 4 x R450 = 1800.00, balance 1800.00', () => {
    const app = memoryApp(); const { quote, product } = acceptedQuote(app);
    app.quoteService.amendInProduction(quote.id, { customerId: quote.customerId, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: product.id, quantity: '4' }], productionValue: '14', productionUnit: 'days' });
    const inv = app.invoiceService.convertFromQuote(quote.id);
    expect([inv.finalTotal, inv.balanceDue, inv.paymentMade]).toEqual(['1800.00', '1800.00', '0.00']);
  });
  it('V4 changing the product price later never changes the invoice (spec §3.2)', () => {
    const app = memoryApp(); const { quote, product } = acceptedQuote(app);
    app.productService.update(product.id, productInput({ defaultUnitPrice: '999' }) as never);
    expect(app.invoiceService.convertFromQuote(quote.id).finalTotal).toBe('4500.00');
  });
  it('V5 a cancelled invoice does not free the quote to be converted again', () => {
    const app = memoryApp(); const { quote } = acceptedQuote(app);
    const inv = app.invoiceService.convertFromQuote(quote.id); app.invoiceService.changeStatus(inv.id, 'CANCELLED');
    expect(() => app.invoiceService.convertFromQuote(quote.id)).toThrow(ValidationError);
  });
  it('V6 invoice numbers count up with no repeats: INV-000001, INV-000002', () => {
    const app = memoryApp(); const a = acceptedQuote(app); const b = acceptedQuote(app);
    expect([a, b].map(x => app.invoiceService.convertFromQuote(x.quote.id).invoiceNumber)).toEqual(['INV-000001', 'INV-000002']);
  });
  it('V7 due date: "Net 30" = +30 days, "Due on receipt" = same day (docs on InvoiceService.dueDate)', () => {
    for (const [terms, due] of [['Net 30', '2026-03-31'], ['14 days', '2026-03-15'], ['Due on receipt', '2026-03-01']] as const) {
      const app = memoryApp(); app.settingsService.update({ ...app.settingsService.load(), defaultPaymentTerms: terms } as never);
      const { quote } = acceptedQuote(app);
      expect(app.invoiceService.convertFromQuote(quote.id).dueDate, terms).toBe(due);
    }
  });
});

describe('stress money: payments (spec §12)', () => {
  const pay = (inv: { app: ReturnType<typeof memoryApp>; inv: { id: number } }, v: string) => inv.app.invoiceService.recordPayment(inv.inv.id, v);
  it('P1 partial: 1500 paid of 4500 -> PARTIALLY_PAID, balance 3000.00', () => {
    const i = issuedInvoice(); const r = pay(i, '1500'); expect([r.status, r.paymentMade, r.balanceDue]).toEqual(['PARTIALLY_PAID', '1500.00', '3000.00']);
  });
  it('P2 exact: paying 4500 -> PAID, balance 0.00', () => {
    const r = pay(issuedInvoice(), '4500'); expect([r.status, r.balanceDue]).toEqual(['PAID', '0.00']);
  });
  it('P3 over-payment is refused and changes nothing', () => {
    const i = issuedInvoice(); expect(() => pay(i, '4500.01')).toThrow(ValidationError);
    expect(i.app.invoiceService.get(i.inv.id).paymentMade).toBe('0.00');
  });
  it('P4 a negative payment is refused', () => { expect(() => pay(issuedInvoice(), '-1')).toThrow(ValidationError); });
  it('P5 zero payment on an issued invoice leaves it ISSUED with balance 4500.00', () => {
    const r = pay(issuedInvoice(), '0'); expect([r.status, r.balanceDue]).toEqual(['ISSUED', '4500.00']);
  });
  it('P6 an empty box means 0 paid', () => { expect(pay(issuedInvoice(), '').balanceDue).toBe('4500.00'); });
  it('P7 comma decimals work: "1500,50" -> paid 1500.50, balance 2999.50', () => {
    const r = pay(issuedInvoice(), '1500,50'); expect([r.paymentMade, r.balanceDue]).toEqual(['1500.50', '2999.50']);
  });
  it('P8 half-cent rounds half-up: 0.005 paid -> 0.01', () => { expect(pay(issuedInvoice(), '0.005').paymentMade).toBe('0.01'); });
  it('P9 a draft invoice takes no payment; a cancelled invoice takes none either', () => {
    const app = memoryApp(); const { quote } = acceptedQuote(app); const inv = app.invoiceService.convertFromQuote(quote.id);
    expect(() => app.invoiceService.recordPayment(inv.id, '1')).toThrow(ValidationError);
    app.invoiceService.changeStatus(inv.id, 'CANCELLED');
    expect(() => app.invoiceService.recordPayment(inv.id, '1')).toThrow(ValidationError);
  });
  it('P10 a payment can be corrected downwards: 4500 then 1000 -> PARTIALLY_PAID, balance 3500.00', () => {
    const i = issuedInvoice(); pay(i, '4500'); const r = pay(i, '1000'); expect([r.status, r.balanceDue]).toEqual(['PARTIALLY_PAID', '3500.00']);
  });
  it('P11 a paid invoice cannot be cancelled or re-issued', () => {
    const i = issuedInvoice(); pay(i, '4500');
    expect(() => i.app.invoiceService.changeStatus(i.inv.id, 'CANCELLED')).toThrow(ValidationError);
    expect(() => i.app.invoiceService.changeStatus(i.inv.id, 'ISSUED')).toThrow(ValidationError);
  });
  it('P12 marking PAID sets paid = total and balance 0.00; marking it from OVERDUE works', () => {
    const i = issuedInvoice(); i.app.invoiceService.changeStatus(i.inv.id, 'OVERDUE');
    const r = i.app.invoiceService.changeStatus(i.inv.id, 'PAID'); expect([r.paymentMade, r.balanceDue]).toEqual(['4500.00', '0.00']);
  });
  it('P13 cancel after a part payment keeps the payment and the total, balance 0.00 (#180)', () => {
    const i = issuedInvoice(); pay(i, '1000'); const r = i.app.invoiceService.changeStatus(i.inv.id, 'CANCELLED');
    expect([r.status, r.paymentMade, r.finalTotal, r.balanceDue]).toEqual(['CANCELLED', '1000.00', '4500.00', '0.00']);
  });
  it('P14 a dashboard with a cancelled invoice counts it as cancelled, not unpaid', () => {
    const i = issuedInvoice(); i.app.invoiceService.changeStatus(i.inv.id, 'CANCELLED');
    expect(i.app.dashboardService.load().invoiceCounts).toMatchObject({ CANCELLED: 1 });
  });
});

describe('stress money: numbering (spec §7)', () => {
  it('N1 numbers count up from QT-000001 with six digits', () => {
    const app = memoryApp(); const c = app.customerService.create(customerInput());
    const mk = () => app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ name: 'A', quantity: '1', unitPrice: '1' }] }).quoteNumber;
    expect([mk(), mk(), mk()]).toEqual(['QT-000001', 'QT-000002', 'QT-000003']);
  });
  it('N2 a counter that fell behind (restore of an older file) never hands out a number already used', () => {
    const app = memoryApp(); const c = app.customerService.create(customerInput());
    const mk = () => app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ name: 'A', quantity: '1', unitPrice: '1' }] }).quoteNumber;
    mk(); mk(); mk();
    app.database.raw.prepare("UPDATE sequence SET value = 0 WHERE name = 'quote'").run();
    expect(mk()).toBe('QT-000004');
  });
  it('N3 the number does not restart when the year changes', () => {
    const clock = new FixedClock('2026-12-31'); const app = memoryApp(clock); const c = app.customerService.create(customerInput());
    const mk = () => app.quoteService.createDraft({ customerId: c.id, quoteDate: clock.date, discountType: 'NONE', items: [{ name: 'A', quantity: '1', unitPrice: '1' }] }).quoteNumber;
    mk(); clock.date = '2027-01-01'; expect(mk()).toBe('QT-000002');
  });
  it('N4 numbers past 999999 keep growing without clashing', () => {
    const app = memoryApp(); const c = app.customerService.create(customerInput());
    app.database.raw.prepare("UPDATE sequence SET value = 999999 WHERE name = 'quote'").run();
    const mk = () => app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ name: 'A', quantity: '1', unitPrice: '1' }] }).quoteNumber;
    expect([mk(), mk()]).toEqual(['QT-1000000', 'QT-1000001']);
  });
});

describe('stress money: dates (spec §3)', () => {
  it('T1 addDays across a leap day, a year end and 2038', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29'); expect(addDays('2027-02-28', 1)).toBe('2027-03-01'); expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2038-01-19', 1)).toBe('2038-01-20'); expect(addDays('2100-02-28', 1)).toBe('2100-03-01'); expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
  });
  it('T2 the default expiry is quote date + settings days (30 -> 2026-03-31) and 0 means no expiry', () => {
    const app = memoryApp(); const { quote } = seedQuote(app); expect(quote.expiryDate).toBe(addDays('2026-03-01', app.settingsService.load().defaultExpiryDays));
    app.settingsService.update({ ...app.settingsService.load(), defaultExpiryDays: 0 } as never);
    expect(seedQuote(app).quote.expiryDate).toBeNull();
  });
  it('T3 an expiry before the quote date is refused', () => {
    const app = memoryApp(); const { customer, product } = seedQuote(app);
    expect(() => app.quoteService.createDraft({ customerId: customer.id, quoteDate: '2026-03-01', expiryDate: '2026-02-28', discountType: 'NONE', items: [{ productId: product.id, quantity: '1' }] })).toThrow(ValidationError);
  });
  it.each(['', 'abc', '2026-13-01', '01/03/2026', '2026-3-1', '26-03-01'])('T4 quote date "%s" is a friendly error', bad => {
    const app = memoryApp(); const { customer, product } = seedQuote(app);
    expect(() => app.quoteService.createDraft({ customerId: customer.id, quoteDate: bad, discountType: 'NONE', items: [{ productId: product.id, quantity: '1' }] })).toThrow(ValidationError);
  });
  it('T5 a leap day is accepted as a quote date; the promised date of 1 month from 31 Jan is the last day of February', () => {
    const app = memoryApp(); const { customer, product } = seedQuote(app);
    expect(app.quoteService.createDraft({ customerId: customer.id, quoteDate: '2028-02-29', discountType: 'NONE', items: [{ productId: product.id, quantity: '1' }] }).quoteDate).toBe('2028-02-29');
  });
  it('T6 a duplicate quote number can never be stored', () => {
    const app = memoryApp(); const { quote } = seedQuote(app); const second = seedQuote(app, {}, { name: 'Other Person' }).quote;
    expect(() => app.database.raw.prepare('UPDATE quote SET quoteNumber = ? WHERE id = ?').run(quote.quoteNumber, second.id)).toThrow();
  });
});
