// Umbrella #509 sweep: money maths extremes. Expected values are worked out by hand (spec §2.3 half-up to 2 decimals, §5 totals).
import { describe, expect, it } from 'vitest';
import { Money } from '../src/domain/Money';
import { QuoteCalculator } from '../src/domain/QuoteCalculator';
import { ValidationError } from '../src/domain/errors';

const calc = new QuoteCalculator();
const none = { type: 'NONE' as const, value: '0' };
const one = (quantity: string, unitPrice: string) => calc.calculate([{ quantity, unitPrice }], none);

describe('stress money: Money (spec §2.3)', () => {
  it.each([['0', '0.00'], ['0.005', '0.01'], ['0.004', '0.00'], ['0.015', '0.02'], ['1.005', '1.01'], ['2.675', '2.68'], ['-0.005', '-0.01'], ['-0', '0.00'], ['007', '7.00'], ['1,5', '1.50'], ['1 000', '1000.00'], ['  12  ', '12.00']])('S1 %s -> %s', (i, o) => {
    expect(Money.of(i).toString()).toBe(o);
  });
  it.each(['', ' ', 'abc', 'NaN', 'Infinity', '-Infinity', '1e21', '1e-7', '1.2.3', '--1', '1,000.50', '$5', '5%'])('S2 "%s" is rejected', bad => {
    expect(() => Money.of(bad)).toThrow();
  });
  it('S3 numbers that String() writes in exponent form are rejected, not misread', () => {
    expect(() => Money.of(1e21)).toThrow(); expect(() => Money.of(NaN)).toThrow(); expect(() => Money.of(Infinity)).toThrow();
  });
  it('S4 0.1 + 0.2 is exactly 0.30 (no binary floats)', () => { expect(Money.of('0.1').plus(Money.of('0.2')).toString()).toBe('0.30'); });
  it('S5 very large amounts stay exact: 999999999 x 999999999 = 999999998000000001', () => {
    expect(one('999999999', '999999999').finalTotal).toBe('999999998000000001.00');
  });
});

describe('stress money: QuoteCalculator lines (spec §5)', () => {
  it('C1 10 x R450 = R4,500.00', () => { expect(one('10', '450').finalTotal).toBe('4500.00'); });
  it('C2 a price of 0 is allowed: total 0.00', () => { expect(one('3', '0').finalTotal).toBe('0.00'); });
  it('C3 half-up each way: 1 x 0.005 = 0.01 and 1 x 0.004 = 0.00', () => { expect(one('1', '0.005').finalTotal).toBe('0.01'); expect(one('1', '0.004').finalTotal).toBe('0.00'); });
  it('C4 3 x 0.335 = 1.005 -> 1.01', () => { expect(one('3', '0.335').finalTotal).toBe('1.01'); });
  it('C5 each line is rounded before adding: three lines of 0.005 -> 0.03', () => {
    const t = calc.calculate([1, 2, 3].map(() => ({ quantity: '1', unitPrice: '0.005' })), none);
    expect(t.lineTotals).toEqual(['0.01', '0.01', '0.01']); expect(t.subtotal).toBe('0.03');
  });
  it('C6 fractional quantity 0.5 x 3 = 1.50; tiny 0.0001 x 100 = 0.01', () => { expect(one('0.5', '3').finalTotal).toBe('1.50'); expect(one('0.0001', '100').finalTotal).toBe('0.01'); });
  it('C7 comma decimals, spaces and leading zeros: "1,5" x 10 = 15.00, "1 000" x 2 = 2000.00, "007" x 1 = 7.00', () => {
    expect(one('1,5', '10').finalTotal).toBe('15.00'); expect(one('1 000', '2').finalTotal).toBe('2000.00'); expect(one('007', '1').finalTotal).toBe('7.00');
  });
  it.each(['0', '-1', '0.00', '', 'abc', 'NaN', 'Infinity', '1e21'])('C8 quantity "%s" is refused with a friendly error', q => {
    expect(() => one(q, '10')).toThrow(ValidationError);
  });
  it.each(['-1', '-0.01', '', 'abc', 'NaN', 'Infinity', '1e21'])('C9 unit price "%s" is refused with a friendly error', p => {
    expect(() => one('1', p)).toThrow(ValidationError);
  });
  it('C10 a thousand lines: 1000 x (1 x 0.01) = 10.00', () => {
    expect(calc.calculate(Array.from({ length: 1000 }, () => ({ quantity: '1', unitPrice: '0.01' })), none).finalTotal).toBe('10.00');
  });
  it('C11 no lines at all gives 0.00', () => { expect(calc.calculate([], none).finalTotal).toBe('0.00'); });
});

describe('stress money: discounts (spec §5)', () => {
  const lines = [{ quantity: '10', unitPrice: '450' }];
  const d = (type: 'PERCENT' | 'FIXED', value: string, l = lines) => calc.calculate(l, { type, value });
  it('D1 10% off 4500 = 450 -> 4050.00', () => { const t = d('PERCENT', '10'); expect([t.discountAmount, t.finalTotal]).toEqual(['450.00', '4050.00']); });
  it('D2 0% and R0 change nothing', () => { expect(d('PERCENT', '0').finalTotal).toBe('4500.00'); expect(d('FIXED', '0').finalTotal).toBe('4500.00'); });
  it('D3 100% gives 0.00 and is allowed', () => { expect(d('PERCENT', '100').finalTotal).toBe('0.00'); });
  it('D4 over 100% is refused', () => { expect(() => d('PERCENT', '100.01')).toThrow(ValidationError); expect(() => d('PERCENT', '101')).toThrow(ValidationError); });
  it('D5 a negative discount is refused', () => { expect(() => d('PERCENT', '-1')).toThrow(ValidationError); expect(() => d('FIXED', '-1')).toThrow(ValidationError); });
  it('D6 a fixed discount equal to the subtotal is allowed, above it is refused', () => { expect(d('FIXED', '4500').finalTotal).toBe('0.00'); expect(() => d('FIXED', '4500.01')).toThrow(ValidationError); });
  it('D7 percent rounding half-up: 10% of 0.05 = 0.005 -> 0.01, final 0.04', () => {
    const t = d('PERCENT', '10', [{ quantity: '1', unitPrice: '0.05' }]); expect([t.discountAmount, t.finalTotal]).toEqual(['0.01', '0.04']);
  });
  it('D8 33.33% of 100 = 33.33', () => { expect(d('PERCENT', '33.33', [{ quantity: '1', unitPrice: '100' }]).discountAmount).toBe('33.33'); });
  it('D9 garbage discount values are friendly errors', () => { for (const v of ['abc', 'NaN', 'Infinity', '1e5']) expect(() => d('FIXED', v)).toThrow(ValidationError); });
});

describe('stress money: balance (spec §5)', () => {
  it('B1 4500 - 1500 = 3000.00; paid in full = 0.00', () => { expect(calc.balanceDue('4500.00', '1500')).toBe('3000.00'); expect(calc.balanceDue('4500.00', '4500')).toBe('0.00'); });
  it('B2 over, negative and garbage payments are friendly errors', () => { for (const p of ['4500.01', '-1', 'abc']) expect(() => calc.balanceDue('4500.00', p)).toThrow(ValidationError); });
  it('B3 an empty payment means 0', () => { expect(calc.balanceDue('10.00', '')).toBe('10.00'); });
});
