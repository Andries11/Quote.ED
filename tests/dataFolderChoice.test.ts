// Ticket #183: after updating to v0.5.0 a tester saw an empty app. Cause (read from source, not yet confirmed on Windows): v0.4.0 and earlier kept their
// data in %APPDATA%\leather-quoting-system (Electron names the folder after the packaged package.json, which has only `name`), while v0.5.0 pinned
// %APPDATA%\Leather Quoting System, a folder no earlier version used. Requirements (ticket #183 and its comment):
//   F1 Only the older folder holds a database: the app uses it (an update from v0.4.0 or earlier finds its data).
//   F2 Only the current folder holds a database: the app uses it (v0.5.0 installs keep working).
//   F3 Neither: a new install uses the current folder and creates nothing in the older one.
//   F4 Both, and only the older one holds records (the empty database v0.5.0 created): the older one is used.
//   F5 Both, and only the current one holds records: the current one is used.
//   F6 Both hold records: never guess, never merge. The user is asked; the answer is used and remembered, so the question is asked once.
//   F7 The user closes the question: the app does not open either set and remembers nothing.
//   F8 An older file that cannot be read is left alone and the current folder is used.
//   F9 Choosing never writes to either database file, and nothing is deleted.
//   F10 main.ts picks the data folder this way before the log or the database is opened; --user-data-dir (the tests) still decides alone.
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { peekRecordCounts } from '../src/infra/peekRecordCounts';
import { DATABASE_FILE, PRE_V05_DATA_FOLDER, decideDataSet, lastChangedDay, resolveDataFolder, type DataFolderIo } from '../src/main/dataFolder';
import { twoDataSetsQuestion } from '../src/main/startupMessage';
import { tempDir } from './helpers';

/** The two folders as they sit under %APPDATA%, plus the file that remembers an answer. */
function layout() {
  const appData = tempDir();
  return {
    current: join(appData, 'Leather Quoting System', 'data'),
    older: join(appData, PRE_V05_DATA_FOLDER, 'data'),
    choiceFile: join(appData, 'Leather Quoting System', 'data-folder.json'),
  };
}

/** A database file in `folder`, laid out like the given schema version, with `customers` customer rows typed in. */
function database(folder: string, customers: number, version = MIGRATIONS.length): string {
  const file = join(folder, DATABASE_FILE);
  const db = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= version));
  db.open();
  for (let i = 0; i < customers; i++) db.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES (?, '2026-11-01', '2026-11-01')").run(`Customer ${i}`);
  db.close();
  return file;
}

const hash = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** The real file checks with a scripted answer to the question; records every time the question is asked. */
function io(answer: 'current' | 'older' | null = null) {
  const asked: unknown[] = [];
  const real: DataFolderIo = { count: peekRecordCounts, lastChanged: () => '2026-12-01', ask: summary => { asked.push(summary); return answer; } };
  return { real, asked };
}

describe('F1-F3 one folder or none (#183)', () => {
  it('F1: only the older folder (v0.4.0 and earlier) holds a database: it is used', () => {
    const p = layout();
    const file = database(p.older, 3, 1);                      // v0.4.0 had schema version 1
    const before = hash(file);
    const { real, asked } = io();
    expect(resolveDataFolder(p, real)).toMatchObject({ folder: p.older, use: 'older' });
    expect(asked).toEqual([]);
    expect(hash(file)).toBe(before);                           // F9
    expect(existsSync(join(p.current, DATABASE_FILE))).toBe(false);
  });

  it('F2: only the current folder holds a database: it is used', () => {
    const p = layout();
    database(p.current, 2);
    expect(resolveDataFolder(p, io().real)).toEqual({ folder: p.current, use: 'current', reason: 'only the current folder exists' });
  });

  it('F3: a new install uses the current folder and creates nothing in the older one', () => {
    const p = layout();
    expect(resolveDataFolder(p, io().real)).toEqual({ folder: p.current, use: 'current', reason: 'new install' });
    expect(existsSync(p.older)).toBe(false);
  });
});

describe('F4-F5 both folders, only one in use (#183)', () => {
  it('F4: the empty database v0.5.0 created does not hide the older data', () => {
    const p = layout();
    const current = database(p.current, 0);
    const older = database(p.older, 4, 1);
    const before = [hash(current), hash(older)];
    const { real, asked } = io();
    expect(resolveDataFolder(p, real)).toMatchObject({ folder: p.older, use: 'older' });
    expect(asked).toEqual([]);
    expect([hash(current), hash(older)]).toEqual(before);     // F9: neither file written, both still there
  });

  it('F5: an empty older database does not replace the data entered since v0.5.0', () => {
    const p = layout();
    database(p.current, 1);
    database(p.older, 0, 1);
    expect(resolveDataFolder(p, io().real)).toMatchObject({ folder: p.current, use: 'current' });
  });
});

describe('F6-F7 both folders hold records (#183)', () => {
  it('F6: the user is asked once, with what each set holds; the answer is used and remembered', () => {
    const p = layout();
    const current = database(p.current, 1);
    const older = database(p.older, 5, 1);
    const before = [hash(current), hash(older)];
    const first = io('older');
    expect(resolveDataFolder(p, first.real)).toMatchObject({ folder: p.older, use: 'older' });
    expect(first.asked).toEqual([{
      current: { customers: 1, products: 0, materials: 0, quotes: 0, invoices: 0, lastChanged: '2026-12-01' },
      older: { customers: 5, products: 0, materials: 0, quotes: 0, invoices: 0, lastChanged: '2026-12-01' },
    }]);
    const next = io('current');                               // a different answer would be given, but the question must not come again
    expect(resolveDataFolder(p, next.real)).toMatchObject({ folder: p.older, use: 'older' });
    expect(next.asked).toEqual([]);
    expect([hash(current), hash(older)]).toEqual(before);     // F9: nothing merged or written
  });

  it('F6: "the data since v0.5.0" is remembered the same way', () => {
    const p = layout();
    database(p.current, 2);
    database(p.older, 2, 1);
    expect(resolveDataFolder(p, io('current').real)).toMatchObject({ folder: p.current, use: 'current' });
    const next = io('older');
    expect(resolveDataFolder(p, next.real)).toMatchObject({ folder: p.current, use: 'current' });
    expect(next.asked).toEqual([]);
  });

  it('F7: closing the question opens neither set and remembers nothing', () => {
    const p = layout();
    database(p.current, 1);
    database(p.older, 1, 1);
    expect(resolveDataFolder(p, io(null).real)).toBeNull();
    expect(existsSync(p.choiceFile)).toBe(false);
    const later = io('older');
    expect(resolveDataFolder(p, later.real)).toMatchObject({ use: 'older' });
    expect(later.asked).toHaveLength(1);                      // asked again next time
  });

  it('F6: a damaged or hand-edited answer file is ignored and the user is asked again', () => {
    const p = layout();
    database(p.current, 1);
    database(p.older, 1, 1);
    mkdirSync(join(p.choiceFile, '..'), { recursive: true });
    writeFileSync(p.choiceFile, '{"use":"somewhere-else"}');
    const again = io('current');
    expect(resolveDataFolder(p, again.real)).toMatchObject({ use: 'current' });
    expect(again.asked).toHaveLength(1);
  });
});

describe('F6 the question (#183)', () => {
  const q = twoDataSetsQuestion({
    current: { customers: 1, products: 0, materials: 0, quotes: 2, invoices: 0, lastChanged: '2026-12-16' },
    older: { customers: 12, products: 3, materials: 1, quotes: 40, invoices: 9, lastChanged: '2026-11-28' },
  });
  it('says what each set holds, in counts and dates only', () => {
    expect(q.detail).toContain('Data from before version 0.5.0: 12 customers, 40 quotes, 9 invoices, 3 products, 1 material; last changed 2026-11-28.');
    expect(q.detail).toContain('Data entered since version 0.5.0: 1 customer, 2 quotes, 0 invoices, 0 products, 0 materials; last changed 2026-12-16.');
    expect(q.detail).not.toMatch(/[\\/]|APPDATA/i);                  // no folder path: it would carry the Windows user name
  });
  it('promises nothing is deleted or merged, and each button opens what it says', () => {
    expect(q.detail).toContain('Nothing is deleted or merged');
    expect(q.buttons).toEqual(['Open the data from before 0.5.0', 'Open the data since 0.5.0', 'Close Quote.ED']);
    expect(q.answers).toEqual(['older', 'current', null]);
  });
  it('the last-changed day is the later of the database file and its write-ahead log', () => {
    const dir = tempDir();
    const file = join(dir, DATABASE_FILE);
    writeFileSync(file, 'x');
    utimesSync(file, new Date('2026-11-28T10:00:00Z'), new Date('2026-11-28T10:00:00Z'));
    expect(lastChangedDay(file)).toBe('2026-11-28');
    writeFileSync(`${file}-wal`, 'y');
    utimesSync(`${file}-wal`, new Date('2026-12-02T10:00:00Z'), new Date('2026-12-02T10:00:00Z'));
    expect(lastChangedDay(file)).toBe('2026-12-02');
    expect(lastChangedDay(join(dir, 'missing.sqlite'))).toBe('unknown');
  });
});

describe('F8 unreadable older file (#183)', () => {
  it('F8: is left alone and the current folder is used', () => {
    const p = layout();
    mkdirSync(p.older, { recursive: true });
    const junk = join(p.older, DATABASE_FILE);
    writeFileSync(junk, 'not a database');
    database(p.current, 0);
    expect(resolveDataFolder(p, io().real)).toMatchObject({ folder: p.current, use: 'current' });
    expect(readFileSync(junk, 'utf8')).toBe('not a database');
  });
});

describe('decideDataSet rules (#183)', () => {
  const none = { exists: false, counts: null };
  const empty = { exists: true, counts: { customers: 0, products: 0, materials: 0, quotes: 0, invoices: 0 } };
  const used = { exists: true, counts: { customers: 0, products: 0, materials: 0, quotes: 1, invoices: 0 } };
  const unreadable = { exists: true, counts: null };
  it.each([
    ['new install', none, none, null, 'current'],
    ['v0.5.0 install', used, none, null, 'current'],
    ['v0.4.0 install', none, used, null, 'older'],
    ['empty current, older in use', empty, used, null, 'older'],
    ['current in use, older empty', used, empty, null, 'current'],
    ['both empty', empty, empty, null, 'current'],
    ['older unreadable', empty, unreadable, null, 'current'],
    ['current unreadable counts as in use', unreadable, used, null, 'ask'],
    ['both in use, nothing remembered', used, used, null, 'ask'],
    ['both in use, older remembered', used, used, 'older', 'older'],
    ['both in use, current remembered', used, used, 'current', 'current'],
    ['remembered answer is not used when only one set is in use', empty, used, 'current', 'older'],
  ] as const)('%s', (_name, current, older, remembered, expected) => {
    expect(decideDataSet(current, older, remembered).use).toBe(expected);
  });
});

describe('F10 main.ts wiring (#183)', () => {
  const main = readFileSync('src/main/main.ts', 'utf8');
  it('chooses the data folder before the log and the database are opened', () => {
    const boot = main.slice(main.indexOf('private boot(): void {'), main.indexOf('private dataFolder(): string | null {'));
    const chosen = boot.indexOf('this.dataFolder()');
    expect(chosen).toBeGreaterThan(-1);
    expect(chosen).toBeLessThan(boot.indexOf('new Logger('));
    expect(chosen).toBeLessThan(boot.indexOf('new Database('));
    expect(main).toContain('const picked = resolveDataFolder(');
  });
  it('leaves --user-data-dir (the tests) alone', () => {
    expect(main).toMatch(/hasSwitch\('user-data-dir'\)\)\s*return join\(app\.getPath\('userData'\), 'data'\)/);
  });
});
