// Ticket #158, owner: "Please mask the names in the logs". Requirements:
//   N1 Every known customer name appears masked ("[name]") wherever it occurs in log text: the message, nested context, arrays, an error message and the message
//      line of a stack trace. Matching ignores letter case.
//   N2 The separate words of a person's name (4+ letters, when the name has two or more words) are masked too; short words are not.
//   N3 Company names, e-mails and phone numbers from the customer list are masked.
//   N4 Only whole words are matched, so identifiers are never damaged ("Update" the customer does not change "UpdateService"), and JSON keys are never touched:
//      every log line is still valid JSON, even for names with quotes and regex characters.
//   N5 The list follows the customer list while the app runs: a customer added later is masked once the list refreshes (30 s), and an unrelated word is not masked.
//   N6 End to end: with the real container, a customer created through the service is masked in the log file, in the viewer rows and in the export bundle.
import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '../src/infra/Logger';
import { SensitiveTerms } from '../src/infra/SensitiveTerms';
import { DiagnosticsService } from '../src/infra/DiagnosticsService';
import { AppContainer } from '../src/main/AppContainer';
import { Database } from '../src/infra/Database';
import { customerInput } from './helpers';

const logFile = () => join(mkdtempSync(join(tmpdir(), 'names-')), 'app.log');
const lines = (f: string) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l) as Record<string, unknown>);
const loggerWith = (terms: string[], f = logFile()) => { const l = new Logger(f); l.setTermMasker(new SensitiveTerms(() => terms).mask); return { l, f }; };

describe('N1 known names are masked everywhere in log text', () => {
  it('message, nested context, arrays, error message and stack message line', () => {
    const { l, f } = loggerWith(['Thandi Nkosi']);
    l.warn('quote for Thandi Nkosi failed', { detail: { who: 'by THANDI NKOSI', list: ['x', 'thandi nkosi'] } });
    const e = new Error('cannot save Thandi Nkosi');
    e.stack = 'Error: cannot save Thandi Nkosi\n    at save (C:\\Users\\a\\app\\main.js:1:1)';
    l.error('boom', e); l.flush();
    const text = readFileSync(f, 'utf8');
    expect(text).not.toMatch(/thandi|nkosi/i);
    expect(text).toContain('quote for [name] failed');
    expect(lines(f)).toHaveLength(2);                                         // both lines still valid JSON
  });
});

describe('N2 the words of a person name', () => {
  it('masks words of 4+ letters when the name has two or more words, and not short ones', () => {
    const { l, f } = loggerWith(['Thandi Nkosi', 'Li Wu']);
    l.warn('Thandi called, then Nkosi wrote; Li and Wu are short');
    const msg = String(lines(f)[0].message);
    expect(msg).not.toMatch(/thandi|nkosi/i);
    expect(msg).toContain('Li and Wu are short');                              // words under 4 letters stay (and "Li Wu" as a full name is not in this text)
  });
  it('a one-word name is masked as a whole word only', () => {
    const { l, f } = loggerWith(['Madonna']);
    l.warn('Madonna sent a quote'); expect(String(lines(f)[0].message)).toBe('[name] sent a quote');
  });
});

describe('N3 company, e-mail and phone from the customer list', () => {
  it('are masked', () => {
    const { l, f } = loggerWith(['Karoo Leather (Pty) Ltd', 'thandi@karoo.co.za', '082 555 1234']);
    l.warn('invoice for Karoo Leather (Pty) Ltd to thandi@karoo.co.za phone 082 555 1234');
    expect(String(lines(f)[0].message)).not.toMatch(/karoo|thandi|555/i);
  });
});

describe('N4 whole words only, JSON stays valid', () => {
  it('a customer called "Update" does not damage UpdateService, and keys are never masked', () => {
    const { l, f } = loggerWith(['Update', 'level', 'message']);
    l.warn('UpdateService reported level 3 for Update', { level: 'x', message: 'message from Update' });
    const o = lines(f)[0];
    expect(o.message).toBe('UpdateService reported [name] 3 for [name]');
    expect(o.level).toBe('WARN');                                              // the real key "level" is intact (the context key cannot overwrite it)
    expect(Object.keys(o)).toEqual(expect.arrayContaining(['t', 'level', 'session', 'seq', 'message']));
  });
  it('names with quotes and regex characters work', () => {
    const { l, f } = loggerWith(['O\'Neil "Big" (Pty) Ltd', 'A+B [x]', 'C:\\path\\name']);
    l.warn('hello O\'Neil "Big" (Pty) Ltd and A+B [x] and C:\\path\\name');
    expect(String(lines(f)[0].message)).toBe('hello [name] and [name] and [name]');
  });
});

describe('N5 the list follows the customers', () => {
  it('a customer added later is masked after the refresh, and other words are not', () => {
    let now = 1_000; const names: string[] = [];
    const terms = new SensitiveTerms(() => [...names], () => now, 30_000);
    expect(terms.mask('Sipho Dlamini arrived')).toBe('Sipho Dlamini arrived');
    names.push('Sipho Dlamini');
    expect(terms.mask('Sipho Dlamini arrived')).toBe('Sipho Dlamini arrived');       // within 30 s the old list is used
    now += 31_000;
    expect(terms.mask('Sipho Dlamini arrived and the quote too')).toBe('[name] arrived and the quote too');
  });
  it('a provider that throws never breaks logging', () => {
    const terms = new SensitiveTerms(() => { throw new Error('db closed'); });
    expect(terms.mask('anything')).toBe('anything');
  });
});

describe('N6 end to end with the real container', () => {
  it('a created customer is masked in the file, the viewer and the export', () => {
    const f = logFile(); const logger = new Logger(f);
    const db = new Database(':memory:'); db.open();
    const app = new AppContainer(db, logger);
    app.customerService.create(customerInput({ name: 'Zanele Diagnostics', companyName: 'Zanele Tannery CC', email: 'zanele@tannery.example', phone: '0825559876' }));
    logger.warn('quote for Zanele Diagnostics and Zanele Tannery CC could not be saved', { error: 'bad value for ZANELE' });
    logger.flush();
    const text = readFileSync(f, 'utf8');
    expect(text).not.toMatch(/zanele|tannery|diagnostics|0825559876/i);
    const svc = new DiagnosticsService(logger);
    expect(JSON.stringify(svc.recent())).not.toMatch(/zanele|tannery/i);
    expect(svc.buildBundle()).not.toMatch(/zanele|tannery/i);
  });
});

describe('N7 many customers (#264)', () => {
  it('the newest of more than 2,000 customers is still masked (issue #264)', () => {
    const names = Array.from({ length: 2500 }, (_, i) => `Customer${String(i).padStart(4, '0')}x Smith${i}y`);
    const terms = new SensitiveTerms(() => names);
    expect(terms.mask('call Customer2300x Smith2300y now')).toBe('call [name] now');
    expect(terms.mask('call Customer0001x Smith1y now')).toBe('call [name] now');
  });
  it('a word shared by three or more names is not masked on its own (issue #264)', () => {
    const terms = new SensitiveTerms(() => ['Leather Works', 'Leather Hub', 'Leather Depot', 'Sipho Dlamini']);
    expect(terms.mask('Leather goods for Sipho Dlamini')).toBe('Leather goods for [name]');
    expect(terms.mask('Leather Hub called')).toBe('[name] called');
    expect(terms.mask('Dlamini called')).toBe('[name] called');
  });
});

describe('N8 shared surname (issue #278)', () => {
  it('a surname shared by a person and their own company is still masked (issue #278)', () => {
    const terms = new SensitiveTerms(() => [['Anandi Richter', 'Richter Leather', 'x@y.co'], ['Pieter Richter']]);
    expect(terms.mask('Error for Richter on quote 5')).toBe('Error for [name] on quote 5');
  });
  it('a word in the terms of three or more different customers stays unmasked (issue #278)', () => {
    const terms = new SensitiveTerms(() => [['Ann Leather Works'], ['Bo Leather Hub'], ['Cy Leather Depot']]);
    expect(terms.mask('Leather goods')).toBe('Leather goods');
  });
});
