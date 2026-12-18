// Ticket #298, owner decision (chat, 2026-12-17): "list each warning/error once". The bundle used to copy the last 100 warnings and errors above
// the full log, so each of them appeared twice. The full log stays complete, because the developer's `npm run logs:summary` reads only that part.
//   B1  every warning and every error appears exactly once in the bundle
//   B2  nothing is lost: the full log still holds every line (info, warning, error), oldest first
//   B3  bundles saved by older versions still have the copy at the top; logs:summary still counts each of their lines once
import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '../src/infra/Logger';
import { DiagnosticsService } from '../src/infra/DiagnosticsService';
import { summarize } from '../scripts/dev/log-summary.mjs';

/** A bundle from a log with 1 info line, 2 warnings and 2 errors, all with different messages. */
function bundle(): string {
  const log = new Logger(join(mkdtempSync(join(tmpdir(), 'once-')), 'app.log'), { version: '1.0.0' });
  const svc = new DiagnosticsService(log, () => ({ appVersion: '1.0.0', os: 'test', schemaVersion: 11, databaseBytes: 10, diskFreeBytes: 20 }));
  log.info('opened the quotes list');
  log.warn('first warning here');
  log.error('first error here', new Error('disk full'));
  log.warn('second warning here');
  log.error('second error here', new Error('locked'));
  return svc.buildBundle();
}
const count = (text: string, needle: string) => text.split(needle).length - 1;

describe('diagnostics bundle lists each warning and error once (#298)', () => {
  it('B1: every warning and every error appears exactly once', () => {
    const b = bundle();
    for (const m of ['first warning here', 'second warning here', 'first error here', 'second error here']) expect(count(b, m), m).toBe(1);
  });
  it('B2: the full log still holds every line, oldest first', () => {
    const b = bundle();
    const full = b.slice(b.indexOf('== FULL LOG'));
    const order = ['opened the quotes list', 'first warning here', 'first error here', 'second warning here', 'second error here'].map(m => full.indexOf(m));
    expect(order.every(i => i > 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
  });
  it('B3: logs:summary counts each line of an older bundle (with the copy at the top) once', () => {
    const b = bundle();
    const at = b.indexOf('== FULL LOG');
    const copies = b.slice(at).split('\n').filter(l => /"level":"(ERROR|WARN)"/.test(l));
    const older = `${b.slice(0, at)}== LAST 100 WARNINGS AND ERRORS ==\n${copies.join('\n')}\n\n${b.slice(at)}`;   // the layout up to v0.5.0
    expect(copies).toHaveLength(4);
    expect(summarize(older)).toMatch(/\b5 lines/);   // worked out by hand: 1 info + 2 warnings + 2 errors
  });
});
