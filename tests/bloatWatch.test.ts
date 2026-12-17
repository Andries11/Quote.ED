// Ticket #209 (bloat watch from the PR #113 review): remove only what is confirmed unused, without changing what the screens do.
//   S1 (item 1) A job card carries no quote status (nothing reads it) and names its invoice by id only (the screen uses the id; the note names the number).
//   S4 (item 4) The job card's CSS is written once: one ".job-card" rule, and no ".job-card .btn" margin that the action rows then had to undo.
//   S6 (item 6) When every budget holds, the size check prints the sizes, so each CI log shows how much room is left.
import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildJobCard, type JobQuote } from '../src/ui/js/views/job-cards/jobCard.js';
import { sizeReport } from '../scripts/check-sizes.mjs';

const quote: JobQuote = {
  id: 7, quoteNumber: 'QT-000007', subject: 'Saddle repair', status: 'INVOICED', quoteDate: '2026-03-01', startedAt: '2026-03-05',
  productionValue: '3', productionUnit: 'weeks', finalTotal: '4500.00', currencyCode: 'ZAR', customerId: 2,
  customerSnapshot: { name: 'Thandi Nkosi' } as JobQuote['customerSnapshot'], items: [{ productNameSnapshot: 'Leather belt' }],
};

describe('#209 bloat watch', () => {
  it('S1 a card has no status field and keeps only the invoice id', () => {
    const card = buildJobCard(quote, undefined, { id: 4, invoiceNumber: 'INV-000004', status: 'PAID' });
    expect(card).not.toHaveProperty('status');
    expect(card.invoice).toEqual({ id: 4 });
    expect(card.note).toBe('Invoice INV-000004 · Paid');
  });

  it('S4 the job card CSS is written once', () => {
    const css = readFileSync('src/ui/css/app.css', 'utf8');
    expect(css.match(/^\.job-card \{/gm) ?? []).toHaveLength(1);
    expect(css).not.toMatch(/\.job-card \.btn\s*\{/);
    expect(css).not.toMatch(/\.job-(move|invoice)-actions \.btn \{ margin-top: 0; \}/);
  });

  it('S6 the size check reports the sizes against the budgets', () => {
    const root = mkdtempSync(join(tmpdir(), 'sizes-'));
    const src = join(root, 'src'), release = join(root, 'release');
    mkdirSync(src); mkdirSync(release);
    writeFileSync(join(src, 'a.ts'), 'x'.repeat(2048));                         // 2,048 bytes = 2 KB
    writeFileSync(join(release, 'Setup.exe'), Buffer.alloc(1_572_864));          // 1,572,864 bytes = 1.5 MB (1,048,576 bytes each)
    writeFileSync(join(release, 'Setup.exe.blockmap'), 'not an installer');
    const budgets = { srcKB: 500, installerMB: 140 };
    expect(sizeReport(src, release, budgets)).toBe(`${src}/ 2 of 500 KB; Setup.exe 1.5 of 140 MB`);
    expect(sizeReport(src, null, budgets)).toBe(`${src}/ 2 of 500 KB`);
  });
});
