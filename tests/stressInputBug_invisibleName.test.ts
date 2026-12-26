// Sweep #509 BUG: a customer name made only of invisible characters (zero-width space U+200B, Braille blank U+2800, e.g. pasted from WhatsApp) is accepted.
// Requirement: "Customer name is required." (Validators.name / mandatoryFields): a name nobody can see is not a name; it also yields "No customer" file names.
import { describe, expect, it } from 'vitest';
import { customerInput, memoryApp } from './helpers';

describe('a name with only invisible characters is treated as empty', () => {
  it.each(['\u200b', '\u200b\u200b', '\u2800', '\u200b \u2060', '\ufeff'])('refused: %j', (n) => {
    const app = memoryApp();
    expect(() => app.customerService.create(customerInput({ name: n }))).toThrow('Customer name is required.');
  });
});
