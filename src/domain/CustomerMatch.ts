/**
 * How two customers are recognised as the same person (#483, owner rule): the same cell number AND the same email, compared after
 * ignoring case, spaces and formatting. Pure text rules, no database.
 */
export class CustomerMatch {
  /**
   * An email in the form used for comparing.
   * @param raw the email as typed
   * @returns trimmed and lower case, or '' when it is not an address (no @)
   */
  static email(raw: string): string {
    const v = (raw ?? '').trim().toLowerCase();
    return v.includes('@') ? v : '';
  }

  /**
   * A cell number in the form used for comparing: digits only, and the South African country code written as the leading 0
   * (+27 82 555 0100, 0027 82 555 0100, 27 82 555 0100 and +27 (0) 82 555 0100 are all 0825550100).
   * @param raw the number as typed
   * @returns the digits, or '' when fewer than 7 digits are left (too short to be a number)
   */
  static cell(raw: string): string {
    let d = (raw ?? '').replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('27')) {
      const rest = d.slice(2).replace(/^0/, '');
      if (rest.length === 9) d = '0' + rest;
    }
    return d.length >= 7 ? d : '';
  }

  /**
   * The key two customers share when they are the same person.
   * @param c anything with a phone and an email
   * @returns the key, or null when the cell or the email is missing (a blank never matches)
   */
  static key(c: { phone: string; email: string }): string | null {
    const cell = CustomerMatch.cell(c.phone), email = CustomerMatch.email(c.email);
    return cell && email ? `${cell}|${email}` : null;
  }
}
