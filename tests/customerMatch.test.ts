// Ticket #483 (owner request, 26 Dec 2026): customers with the same cell number AND the same email are the same person.
// The comparison ignores case, spaces and formatting. Requirements:
//   M1  email: capital letters and surrounding spaces do not matter ("Thandi@Example.COM " = "thandi@example.com")
//   M2  cell: spaces, dashes, dots and brackets do not matter ("082 555 0100" = "082-555-0100" = "(082) 555.0100")
//   M3  cell: the South African country code is the same number as the leading 0 ("+27 82 555 0100", "0027825550100", "27825550100",
//       "+27 (0) 82 555 0100" are all 082 555 0100)
//   M4  two different numbers or two different emails never match
//   M5  a customer with no cell, no email, or a cell too short to be a number (under 7 digits) has no match key: a blank never matches a blank
import { describe, expect, it } from 'vitest';
import { CustomerMatch } from '../src/domain/CustomerMatch';

const key = (phone: string, email: string) => CustomerMatch.key({ phone, email });

describe('M1 email', () => {
  it('ignores case and surrounding spaces', () => { expect(CustomerMatch.email('  Thandi@Example.COM ')).toBe('thandi@example.com'); });
  it('has no key without an @', () => { expect(CustomerMatch.email('thandi')).toBe(''); });
});

describe('M2 and M3 cell', () => {
  it.each(['082 555 0100', '082-555-0100', '(082) 555.0100', '0825550100', ' 082 555 0100 '])('"%s" is 0825550100', raw => {
    expect(CustomerMatch.cell(raw)).toBe('0825550100');
  });
  it.each(['+27 82 555 0100', '0027825550100', '27825550100', '+27 (0) 82 555 0100'])('"%s" is 0825550100', raw => {
    expect(CustomerMatch.cell(raw)).toBe('0825550100');
  });
});

describe('M4 different people do not match', () => {
  it('another number', () => { expect(key('082 555 0101', 'a@b.co')).not.toBe(key('082 555 0100', 'a@b.co')); });
  it('another email', () => { expect(key('082 555 0100', 'a@b.co')).not.toBe(key('082 555 0100', 'c@b.co')); });
  it('the same number and email in different formats match', () => { expect(key('+27 82 555 0100', 'A@B.co')).toBe(key('082-555-0100', ' a@b.co')); });
});

describe('M5 blanks never match', () => {
  it.each([['', 'a@b.co'], ['082 555 0100', ''], ['', ''], ['12345', 'a@b.co'], ['abc', 'a@b.co']])('cell "%s" email "%s" has no key', (p, e) => {
    expect(key(p, e)).toBeNull();
  });
});
