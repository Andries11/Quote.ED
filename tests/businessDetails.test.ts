// Ticket #238 (owner request): Business settings get separate address fields (street, suburb, city, province, postal code) and separate banking
// fields (account owner, account number, account type, bank name, branch code), printed correctly on quotes and invoices.
// Owner decisions: province is a drop-down of the nine South African provinces; postal code is 4 digits; old free text is kept and still prints
// until the new fields are filled in (nothing is guessed or split); documents already issued print exactly as before.
//   S1  the new fields start empty and can be saved (trimmed)
//   S2  bad values are refused: unknown province, postal code that is not 4 digits, unknown account type, account number with letters, branch code that is not 6 digits
//   S3  the seller block on quote and invoice prints street, suburb, city, then "Province Postal code"; old address text prints only while the new fields are empty
//   S4  the invoice's Banking Details print one labelled line per filled field; old banking text prints only while the new fields are empty
//   S5  a document issued before this feature (frozen copy without the new fields) prints exactly as before
import { describe, it, expect } from 'vitest';
import { DocumentModelBuilder } from '../src/pdf/DocumentModelBuilder';
import { memoryApp, acceptedQuote } from './helpers';

const NEW = {
  addressStreet: '207 Marshall Street', addressSuburb: 'Bendor', addressCity: 'Polokwane', addressProvince: 'Limpopo', addressPostalCode: '0699',
  bankName: 'Example Bank', bankAccountOwner: 'Mrs E Example', bankAccountNumber: '1234567890', bankAccountType: 'Savings', bankBranchCode: '123456',
};
const EMPTY = Object.fromEntries(Object.keys(NEW).map(k => [k, ''])) as typeof NEW;

describe('S1 saving', () => {
  it('starts empty and keeps what is saved, trimmed', () => {
    const app = memoryApp();
    expect(app.settingsService.load()).toMatchObject(EMPTY);
    app.settingsService.update({ ...app.settingsService.load(), ...NEW, addressCity: '  Polokwane ' });
    expect(app.settingsService.load()).toMatchObject(NEW);
  });
});

describe('S2 refusing bad values', () => {
  it.each([
    ['province', { addressProvince: 'Narnia' }, /province/i],
    ['postal code', { addressPostalCode: '06' }, /postal code/i],
    ['account type', { bankAccountType: 'Gold' }, /account type/i],
    ['account number', { bankAccountNumber: '12AB' }, /account number/i],
    ['branch code', { bankBranchCode: '12' }, /branch code/i],
  ])('refuses a bad %s', (_n, bad, msg) => {
    const app = memoryApp();
    expect(() => app.settingsService.update({ ...app.settingsService.load(), ...bad })).toThrow(msg);
  });
});

describe('S3 the seller address on the PDF', () => {
  const lines = (app: ReturnType<typeof memoryApp>, id: number) => new DocumentModelBuilder().forQuote(app.quoteService.get(id), app.settingsService.load(), null).sellerLines;
  it('prints street, suburb, city, then province and postal code', () => {
    const app = memoryApp(); app.settingsService.update({ ...app.settingsService.load(), businessName: 'ED Leather Art', ...NEW });
    const { quote } = acceptedQuote(app);
    expect(lines(app, quote.id)).toEqual(expect.arrayContaining(['207 Marshall Street', 'Bendor', 'Polokwane', 'Limpopo 0699']));
    const l = lines(app, quote.id); expect(l.indexOf('207 Marshall Street')).toBeLessThan(l.indexOf('Bendor')); expect(l.indexOf('Polokwane')).toBeLessThan(l.indexOf('Limpopo 0699'));
  });
  it('prints the old text only while the new fields are empty', () => {
    const app = memoryApp(); app.settingsService.update({ ...app.settingsService.load(), address: 'Old line 1\nOld line 2' });
    const { quote } = acceptedQuote(app);
    expect(lines(app, quote.id)).toEqual(expect.arrayContaining(['Old line 1', 'Old line 2']));
  });
  it('prefers the new fields when both exist', () => {
    const app = memoryApp(); app.settingsService.update({ ...app.settingsService.load(), address: 'Old line 1', ...NEW });
    const { quote } = acceptedQuote(app);
    expect(lines(app, quote.id)).not.toContain('Old line 1');
  });
});

describe('S4 the invoice banking details', () => {
  const banking = (app: ReturnType<typeof memoryApp>, quoteId: number) => new DocumentModelBuilder().forInvoice(app.invoiceService.convertFromQuote(quoteId)).sections.find(s => s.heading === 'Banking Details')?.text;
  it('prints one labelled line per filled field', () => {
    const app = memoryApp(); app.settingsService.update({ ...app.settingsService.load(), ...NEW });
    const { quote } = acceptedQuote(app);
    expect(banking(app, quote.id)).toBe('Bank: Example Bank\nAccount owner: Mrs E Example\nAccount number: 1234567890\nAccount type: Savings\nBranch code: 123456');
  });
  it('leaves out a field that is empty', () => {
    const app = memoryApp(); app.settingsService.update({ ...app.settingsService.load(), ...NEW, bankName: '', bankBranchCode: '' });
    const { quote } = acceptedQuote(app);
    expect(banking(app, quote.id)).toBe('Account owner: Mrs E Example\nAccount number: 1234567890\nAccount type: Savings');
  });
  it('prints the old text only while the new fields are empty', () => {
    const app = memoryApp(); app.settingsService.update({ ...app.settingsService.load(), bankingDetails: 'Old bank text' });
    const { quote } = acceptedQuote(app);
    expect(banking(app, quote.id)).toBe('Old bank text');
  });
});

describe('S5 documents issued before this feature', () => {
  it('print exactly as before (their frozen copy has only the old text)', () => {
    const app = memoryApp(); app.settingsService.update({ ...app.settingsService.load(), address: 'Old line 1\nOld line 2', bankingDetails: 'Old bank text' });
    const { quote } = acceptedQuote(app);
    const inv = app.invoiceService.convertFromQuote(quote.id);
    const frozen = { ...inv.sellerSnapshot } as Record<string, unknown>;
    for (const k of Object.keys(NEW)) delete frozen[k];
    const old = { ...inv, sellerSnapshot: frozen as unknown as typeof inv.sellerSnapshot };
    const m = new DocumentModelBuilder().forInvoice(old);
    expect(m.sellerLines).toEqual(expect.arrayContaining(['Old line 1', 'Old line 2']));
    expect(m.sections.find(s => s.heading === 'Banking Details')?.text).toBe('Old bank text');
  });
});
