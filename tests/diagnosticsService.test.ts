// Ticket #97. Requirements under test:
//   5 diag events: unknown types, oversize payloads and floods are refused/dropped; valid ones are logged.
//   7 The export bundle holds logs + system facts, and NOTHING from the database (no customer names, no .sqlite content).
//   8 The viewer filters by level and search; clear deletes the files.
//   9 No network: the diagnostics code imports no http/https/net/electron-updater.
import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '../src/infra/Logger';
import { DiagnosticsService, diagnosticsFileName, diagnosticsFolder } from '../src/infra/DiagnosticsService';
import { systemFacts } from '../src/infra/systemFacts';
import { DiagnosticsRepository } from '../src/repositories/DiagnosticsRepository';
import { IpcRouter } from '../src/main/IpcRouter';
import { IPC_ALLOWLIST } from '../src/main/ipcAllowlist';
import { customerInput, memoryApp } from './helpers';

const make = (now = () => 1_000_000) => {
  const d = mkdtempSync(join(tmpdir(), 'diagsvc-'));
  const logger = new Logger(join(d, 'app.log'), { version: '1.2.3' });
  return { d, logger, svc: new DiagnosticsService(logger, () => ({ appVersion: '1.2.3' }), now) };
};

describe('5 recordEvent', () => {
  it('logs valid nav/action/error events', () => {
    const { svc, logger } = make();
    svc.recordEvent({ type: 'nav', name: 'quotes' }); svc.recordEvent({ type: 'action', name: 'QuoteService.issue' }); svc.recordEvent({ type: 'error', name: 'window.onerror', detail: 'x is not defined' });
    expect(svc.recent().map(r => r.message)).toEqual(['nav:quotes', 'action:QuoteService.issue', 'error:window.onerror']);
    expect(logger.breadcrumbs().map(c => c.event)).toEqual(['nav:quotes', 'action:QuoteService.issue']);
  });
  it.each([null, 'x', {}, { type: 'hack', name: 'a' }, { type: 'nav', name: 'bad name <script>' }, { type: 'nav', name: 'a'.repeat(81) }, { type: 'nav', name: 'ok', detail: 'd'.repeat(301) }, { type: 'nav', name: 5 }])('refuses %j', bad => {
    expect(() => make().svc.recordEvent(bad)).toThrow();
  });
  it('drops events beyond 20 a second and accepts again in the next second', () => {
    let t = 5_000; const { svc } = make(() => t);
    for (let i = 0; i < 50; i++) svc.recordEvent({ type: 'action', name: 'spam' });
    expect(svc.recent({ limit: 500 })).toHaveLength(20);
    t += 1000; svc.recordEvent({ type: 'action', name: 'later' });
    expect(svc.recent({ limit: 500 })).toHaveLength(21);
  });
  it('is reachable through the allowlisted IPC router, and the other services are untouched', async () => {
    const app = memoryApp(); const router = new IpcRouter(app.ipcServices, IPC_ALLOWLIST, new Logger(null));
    expect(await router.dispatch('DiagnosticsService', 'recordEvent', [{ type: 'nav', name: 'quotes' }])).toMatchObject({ ok: true });
    expect(await router.dispatch('DiagnosticsService', 'buildBundle', [])).toMatchObject({ ok: false });   // export is a native dialog action, not a renderer call
  });
});

describe('8 viewer', () => {
  it('filters by level and search, and clear removes the files', () => {
    const { svc, logger, d } = make();
    logger.info('hello world'); logger.warn('careful'); logger.error('bad thing', new Error('disk full'));
    expect(svc.recent({ level: 'ERROR' }).map(r => r.message)).toEqual(['bad thing']);
    expect(svc.recent({ level: 'ERROR' })[0].detail).toBe('disk full');
    expect(svc.recent({ search: 'HELLO' }).map(r => r.message)).toEqual(['hello world']);
    expect(svc.summary()).toMatchObject({ files: 1, errors: 1 });
    svc.clear(); logger.flush();
    expect(readdirSync(d).filter(f => f.endsWith('.log')).length).toBe(1);                 // only the "cleared" note
    expect(svc.recent().map(r => r.message)).toEqual(['logs cleared by the user']);
  });
});

describe('7 export bundle', () => {
  it('contains logs and system facts but no customer data from the database', () => {
    const app = memoryApp(); app.customerService.create(customerInput());                   // "Thandi Nkosi" is now in the database
    const logger = new Logger(join(mkdtempSync(join(tmpdir(), 'bundle-')), 'app.log'));
    const counts = new DiagnosticsRepository(app.database);
    const svc = new DiagnosticsService(logger, () => systemFacts({ version: '1.2.3', isPackaged: false, dbFile: app.database.path, schemaVersion: app.database.schemaVersion, tableCounts: () => counts.tableCounts() }));
    logger.error('something broke', new Error('oops'));
    svc.recordEvent({ type: 'nav', name: 'customers' });
    const bundle = svc.buildBundle();
    expect(bundle).toContain('DIAGNOSTICS');
    expect(bundle).toContain('QUOTE.ED - DIAGNOSTICS');                                    // #369: the header uses the app name
    expect(bundle).not.toContain('LEATHER QUOTING');
    expect(bundle).toContain('"appVersion": "1.2.3"');
    expect(bundle).toContain('"customer": 1');                                             // counts only
    expect(bundle).toContain('something broke');
    expect(bundle).toContain('nav:customers');
    expect(bundle).not.toContain('Thandi');
    expect(bundle).not.toContain('SQLite format');
  });
  it('names the file with local date and time', () => {
    expect(diagnosticsFileName(new Date(2026, 10, 28, 9, 5))).toBe('QuoteED-diagnostics-2026-11-28_09-05.txt');   // ticket #250: was LeatherQuoting-diagnostics-...
  });
  it('is saved in a Diagnostics folder inside Exports (ticket #250)', () => {
    expect(diagnosticsFolder(join('C:', 'Docs', 'QuoteED', 'Exports'))).toBe(join('C:', 'Docs', 'QuoteED', 'Exports', 'Diagnostics'));
  });
});

describe('9 no network', () => {
  it.each(['src/infra/DiagnosticsService.ts', 'src/infra/Logger.ts', 'src/infra/LogRedactor.ts', 'src/infra/RunMarker.ts', 'src/infra/systemFacts.ts'])('%s imports nothing that can reach the internet', f => {
    expect(readFileSync(f, 'utf8')).not.toMatch(/from 'node:(https?|net|dgram|tls|dns)'|from '(https?|net)'|electron-updater|fetch\(|XMLHttpRequest/);
  });
});
