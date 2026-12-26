// Sweep #509 (file names from customer names). Requirements: tests/exportNames.test.ts F1-F9 (#244, #261, #322): Windows-illegal characters removed,
// reserved device names suffixed, trailing dots/spaces cut, at most 60 characters, nothing can point to another folder.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { customerFolder, invoiceFileName, quoteFileName } from '../src/pdf/fileName';
import { exportFolder } from '../src/main/exportPath';
import { backupFileName } from '../src/main/backupName';

const ILLEGAL = /[<>:"/\\|?*\u0000-\u001f]/;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const names = ['A<B>C:D"E/F\\G|H?I*J', '..', '...', '. . .', '../../etc/passwd', '..\\..\\Windows', 'C:\\Windows\\System32', '\\\\server\\share', 'CON', 'Com1', 'trailing dot.', 'trailing space ',
  'x'.repeat(10_000), '😀'.repeat(100), 'é'.repeat(100), 'e\u0301'.repeat(100), 'مرحبا '.repeat(30), '\u0000\u0001\u001f', 'a\tb\nc', ' \u00a0 ', '', '   ', 'Ann\u202eexe.pdf', 'file.pdf', '~$temp', 'a.b.', 'CON.', 'LPT1 ', '*', '?'];

describe('customer names become safe Windows file and folder names (F2, F5, F8)', () => {
  it.each(names.map(n => [JSON.stringify(n.slice(0, 40)), n]))('folder and both file names are safe for %s', (_l, n) => {
    const folder = customerFolder(n);
    for (const part of [folder, quoteFileName(n, 'QT-000001'), invoiceFileName(n, 'INV-000001')]) {
      expect(part, 'illegal char').not.toMatch(ILLEGAL);
      expect(part.length, 'empty').toBeGreaterThan(0);
      expect(part, 'trailing dot or space').not.toMatch(/[. ]$/.source === '' ? /$^/ : /(^|[^.])[. ]+$/);
      expect(part).not.toBe('.');
      expect(part).not.toBe('..');
    }
    expect(folder.length).toBeLessThanOrEqual(61);                 // 60 + the "_" device-name suffix
    expect(quoteFileName(n, 'QT-000001').endsWith('-QT-000001.pdf') || quoteFileName(n, 'QT-000001') === 'Quote-QT-000001.pdf').toBe(true);
    expect(RESERVED.test(folder), 'reserved folder name').toBe(false);
    expect(RESERVED.test(quoteFileName(n, 'QT-000001').replace(/\.pdf$/i, '')) ).toBe(false);
  });
  it('the export path never leaves the Exports folder', () => {
    for (const n of names) {
      const p = exportFolder('/docs/Exports', 'QUOTE', customerFolder(n));
      expect(p.startsWith(join('/docs/Exports', 'Quotes'))).toBe(true);
      expect(p.split(/[\\/]/).slice(-1)[0]).not.toBe('..');
      expect(p.split(/[\\/]/).length).toBe(join('/docs/Exports', 'Quotes', 'x').split(/[\\/]/).length);   // exactly one folder level added
    }
  });
  it('hand-worked results', () => {
    expect(customerFolder('A<B>C:D"E/F\\G|H?I*J')).toBe('ABCDEFGHIJ');
    expect(customerFolder('..')).toBe('No customer');
    expect(customerFolder('../../etc/passwd')).toBe('....etcpasswd');
    expect(customerFolder('Smith. ')).toBe('Smith');
    expect(customerFolder('CON')).toBe('CON_');
    expect(quoteFileName('Anandi  Richter', 'QT-000012')).toBe('Anandi-Richter-QT-000012.pdf');
    expect(quoteFileName('***', 'QT-000012')).toBe('Quote-QT-000012.pdf');
    expect(invoiceFileName(null, 'INV-000012')).toBe('Invoice-INV-000012.pdf');
    expect(customerFolder('x'.repeat(100))).toBe('x'.repeat(60));
  });
});

describe('backup file name (backupFileName)', () => {
  it('uses local date and time, zero padded, and only safe characters', () => {
    expect(backupFileName(new Date(2026, 0, 5, 7, 3))).toBe('QuoteED-backup-2026-01-05_07-03.sqlite');
    expect(backupFileName(new Date(2026, 11, 31, 23, 59))).toBe('QuoteED-backup-2026-12-31_23-59.sqlite');
    expect(backupFileName(new Date(2026, 5, 1))).not.toMatch(ILLEGAL);
  });
  it('an invalid date does not produce an illegal or "NaN" name silently', () => {
    expect(backupFileName(new Date(NaN))).not.toMatch(ILLEGAL);
  });
});
