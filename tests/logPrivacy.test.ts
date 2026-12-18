// Ticket #121 (PR #113 review): audit every source of log text for personal data. Requirements:
//   P1 Paths in log text never reveal folder names: Windows drive paths, network (UNC) paths, Unix paths and file URLs outside the app are masked
//      (a customer's name can be a folder name). Public web addresses stay readable.
//   P2 Banking values in free text are masked: IBAN-like codes and long number runs; banking-type KEYS are hidden (branch, swift, routing, card ...).
//   P3 Stack traces keep their code locations (file:line, needed to debug) but lose the user's home folder and any path in the message line.
//   P4 Backup and restore log only the file's base name, never the folder the user picked.
//   P5 An unexpected error that carries personal text in its message reaches the log masked (IpcRouter path).
//   P6 Text sent by the screen is cut to 120 characters and masked.
import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '../src/infra/Logger';
import { redactText, redactValue } from '../src/infra/LogRedactor';
import { BackupService } from '../src/infra/BackupService';
import { Database } from '../src/infra/Database';
import { DiagnosticsService } from '../src/infra/DiagnosticsService';
import { IpcRouter } from '../src/main/IpcRouter';

const logFile = () => join(mkdtempSync(join(tmpdir(), 'priv-')), 'app.log');
const read = (f: string) => readFileSync(f, 'utf8');

describe('P1 paths', () => {
  it.each([
    ['a Windows folder named after a customer', "ENOENT: no such file or directory, open 'D:\\Thandi Nkosi Quotes\\backup.sqlite'", 'Thandi'],
    ['a network share', 'cannot open \\\\fileserver\\Customers\\Sipho Dlamini\\a.sqlite', 'Sipho'],
    ['a Unix folder', 'EACCES: permission denied, open /srv/clients/Emma Jacobs/data.sqlite', 'Emma'],
    ['a home folder', 'failed in C:\\Users\\Andries\\Documents\\x.pdf', 'Andries'],
  ])('%s', (_n, text, secret) => { expect(redactText(text)).not.toContain(secret); });
  it('keeps public web addresses and ordinary text readable', () => {
    expect(redactText('update from https://github.com/Andries11/Quote.ED/releases failed')).toContain('https://github.com/Andries11/Quote.ED/releases');
    expect(redactText('disk full')).toBe('disk full');
  });
});

describe('P2 banking values', () => {
  it('masks IBAN-like codes and account numbers in free text', () => {
    const t = redactText('pay to ZA9012345678901234567890 or account 62001234567 now');
    expect(t).not.toMatch(/ZA9012|62001234567/);
  });
  it.each(['branchCode', 'swiftCode', 'routingNumber', 'cardNumber'])('hides the value under key %s', key => {
    expect(redactValue({ [key]: 'SECRET-1' })).toEqual({ [key]: '[hidden]' });
  });
});

describe('P3 stack traces', () => {
  it('keeps code locations, drops the home folder and paths in the message line', () => {
    const f = logFile(); const log = new Logger(f);
    const e = new Error("open 'D:\\Thandi Nkosi Quotes\\a.sqlite' failed");
    e.stack = "Error: open 'D:\\Thandi Nkosi Quotes\\a.sqlite' failed\n    at save (C:\\Users\\Andries\\AppData\\Local\\Programs\\app\\dist\\main\\main.js:12:3)";
    log.error('x', e); log.flush();
    const text = read(f);
    expect(text).not.toMatch(/Thandi|Andries/);
    expect(text).toContain('main.js:12:3');
  });
});

describe('P4 backup and restore log only the file name', () => {
  it('never the folder the user picked', async () => {
    const f = logFile(); const log = new Logger(f);
    const dir = join(mkdtempSync(join(tmpdir(), 'priv-db-')), 'Thandi Nkosi Backups'); mkdirSync(dir);
    const db = new Database(join(dir, 'live.sqlite'), log); db.open();
    const svc = new BackupService(db, log);
    const dest = join(dir, 'LeatherQuoting-backup-2026-01-01_10-00.sqlite');
    await svc.createBackup(dest); await svc.restoreBackup(dest); log.flush(); db.close();
    const text = read(f);
    expect(text).not.toContain('Thandi');
    expect(text).toContain('LeatherQuoting-backup-');          // the base name is there (its date part may be masked as a number, which is harmless)
  });
});

describe('P5 unexpected errors reach the log masked', () => {
  it('an email and phone number in an error message are masked', async () => {
    const f = logFile(); const log = new Logger(f);
    class Boom { go(): void { throw new Error('failed for thandi@example.com on 0825551234'); } }
    const router = new IpcRouter({ Boom: new Boom() }, { Boom: ['go'] }, log);
    await router.dispatch('Boom', 'go', []); log.flush();
    expect(read(f)).not.toMatch(/thandi@example|0825551234/);
  });
});

describe('P6 text from the screen', () => {
  it('is cut to 120 characters and masked', () => {
    const f = logFile(); const log = new Logger(f);
    new DiagnosticsService(log).recordEvent({ type: 'error', name: 'window.onerror', detail: `mail me at thandi@example.com ${'x'.repeat(250)}` });
    log.flush();
    const line = JSON.parse(read(f).trim().split('\n').pop()!) as { detail: string };
    expect(line.detail).not.toContain('thandi@example.com');
    expect(line.detail.length).toBeLessThanOrEqual(135);       // 120 + the "cut" marker
  });
});
