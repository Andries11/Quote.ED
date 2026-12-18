// Ticket #208 (code standards cleanup, no behaviour change): items 2, 3 and 5.
// Item 1 (the field a production error names) is in productionErrorField.test.ts.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { attempt, type ErrorNotice } from '../src/ui/js/core/attempt.js';
import { UiError } from '../src/ui/js/core/UiError.js';
import { columnFor } from '../src/ui/js/views/job-cards/jobCard.js';

const UI = join(__dirname, '..', 'src', 'ui', 'js');

/**
 * Every TypeScript file under a folder.
 * @param dir the folder
 * @returns the file paths
 */
function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? tsFiles(p) : p.endsWith('.ts') ? [p] : []; });
}

describe('#208 item 2: one spelling for click handlers', () => {
  // h() attributes are written "onclick" (as every screen but ThemeButton did). "onClick" stays only as the field of a Modal button,
  // which sits on a line with that button's "label:".
  it('h() attributes use "onclick"; "onClick" appears only on a Modal button', () => {
    const offenders = tsFiles(UI).flatMap(f => readFileSync(f, 'utf8').split('\n').map((line, i) => ({ at: `${f}:${i + 1}`, line })))
      .filter(x => /\bonClick\s*:/.test(x.line) && !/\blabel\s*:/.test(x.line)).map(x => x.at);
    expect(offenders).toEqual([]);
  });
});

describe('#208 item 3: one helper finds a job-card column', () => {
  // Titles and moves from ticket #199: To do -> In production -> Completed; In production can go back to To do (#199, owner request).
  it('finds each column by its status', () => {
    expect(columnFor('ACCEPTED')).toMatchObject({ title: 'To do', next: 'IN_PRODUCTION', back: null });
    expect(columnFor('IN_PRODUCTION')).toMatchObject({ title: 'In production', next: 'COMPLETED', back: 'ACCEPTED' });
    expect(columnFor('COMPLETED')).toMatchObject({ title: 'Completed', next: null, back: null });
  });
  it('the Job cards screen no longer repeats JOB_COLUMNS.find', () => {
    expect(readFileSync(join(UI, 'views', 'JobCardsView.ts'), 'utf8')).not.toMatch(/JOB_COLUMNS\.find/);
  });
});

describe('#208 item 5: one shared attempt() helper', () => {
  /**
   * A notifier that only remembers the error messages it was given.
   * @returns the notifier and the list it fills
   */
  function recorder(): { notify: ErrorNotice; errors: string[] } {
    const errors: string[] = [];
    return { notify: { error: (m: string) => { errors.push(m); } }, errors };
  }
  it('returns what the action returned and shows nothing', async () => {
    const { notify, errors } = recorder();
    expect(await attempt(notify, async () => 42)).toBe(42);
    expect(errors).toEqual([]);
  });
  it("shows a service's own message as it is and returns undefined", async () => {
    const { notify, errors } = recorder();
    expect(await attempt(notify, async () => { throw new UiError('This unit is still used by a product.'); })).toBeUndefined();
    expect(errors).toEqual(['This unit is still used by a product.']);
  });
  it('shows the calm general message for anything unexpected', async () => {
    const { notify, errors } = recorder();
    expect(await attempt(notify, async () => { throw new TypeError('x is undefined'); })).toBeUndefined();
    expect(errors).toEqual(['Something went wrong. Your data is safe.']);
  });
  it('the Production units and Diagnostics panels keep no copy of their own', () => {
    for (const f of ['ProductionUnitsPanel.ts', 'DiagnosticsPanel.ts']) {
      const src = readFileSync(join(UI, 'views', f), 'utf8');
      expect(src, f).not.toMatch(/catch \(e\)/);
      expect(src, f).toMatch(/attempt\(this\.ctx\.notify,/);
    }
  });
});
