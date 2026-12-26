// Ticket #533 points 4 and 5 (the sweep #509): messages the user can see must be plain, and a dialog button that fails must say so.
//   P1 a "not found" message names the thing in plain words, has no database id, and says what to do (spec: messages for non-technical users)
//   P2 a quote whose stored totals no longer match its lines is refused with plain wording (no word "inconsistent")
//   P3 errorText: an app message (UiError) is shown as it is; anything else becomes the calm general text, never a stack or technical text
import { describe, expect, it } from 'vitest';
import { NotFoundError } from '../src/domain/errors';
import { memoryApp, seedQuote } from './helpers';
import { errorText } from '../src/ui/js/core/attempt';
import { UiError } from '../src/ui/js/core/UiError';

describe('plain messages (#533 point 5)', () => {
  it('P1: not-found text has no id and tells the user what to do', () => {
    const m = new NotFoundError('Production unit', 4711).message;
    expect(m).toBe('That production unit was not found. It may have been deleted, or changed on another PC. Go back to the list and try again.');
    expect(m).not.toMatch(/4711/);
  });
  it('P2: totals that do not match the lines give a plain message', () => {
    const app = memoryApp(); const { quote } = seedQuote(app);
    (app.repositories.quotes as unknown as { db: { prepare(s: string): { run(...a: unknown[]): void } } }).db.prepare('UPDATE quote SET finalTotal = ? WHERE id = ?').run('1.00', quote.id);
    let message = '';
    try { app.quoteService.issue(quote.id); } catch (e) { message = (e as Error).message; }
    expect(message).toBe("This quote's prices do not add up, so it was not issued. Open the draft, check the items and save it again.");
  });
});

describe('a failing dialog button (#533 point 4)', () => {
  it('P3: errorText keeps app messages and hides everything else', () => {
    expect(errorText(new UiError('Name is required.'))).toBe('Name is required.');
    expect(errorText(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe('Something went wrong. Your data is safe.');
  });
});
