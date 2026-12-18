// Ticket #395 (owner request on #393: silent autosave on all pages). Edit dialogs for an EXISTING customer/product/material save quietly
// after the user pauses typing; new-record dialogs never autosave (a half-typed record would be junk).
//   D1  one save runs 1.5 s after the last keystroke, not before, and only once for a burst of typing (spec: #393 "1.5 s after typing stops")
//   D2  nothing saves after the dialog is closed (stop)
//   D3  nothing saves while ready() says no, and a later touch saves again
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutoSave } from '../src/ui/js/views/quote-builder/AutoSave.js';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('edit-dialog autosave (#395)', () => {
  it('D1: one save, 1.5 s after the last keystroke', async () => {
    const save = vi.fn(async () => undefined);
    const a = new AutoSave(() => true, save);
    a.touch(); await vi.advanceTimersByTimeAsync(1000); a.touch(); await vi.advanceTimersByTimeAsync(1400);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(save).toHaveBeenCalledTimes(1);
  });
  it('D2: closing the dialog cancels a waiting save', async () => {
    const save = vi.fn(async () => undefined);
    const a = new AutoSave(() => true, save);
    a.touch(); a.stop(); await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();
  });
  it('D3: a refused moment skips the save, the next pause saves', async () => {
    const save = vi.fn(async () => undefined);
    let ok = false;
    const a = new AutoSave(() => ok, save);
    a.touch(); await vi.advanceTimersByTimeAsync(2000); expect(save).not.toHaveBeenCalled();
    ok = true; a.touch(); await vi.advanceTimersByTimeAsync(2000); expect(save).toHaveBeenCalledTimes(1);
  });
});
