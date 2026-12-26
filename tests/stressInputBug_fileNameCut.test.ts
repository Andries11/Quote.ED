// Sweep #509 BUG: src/pdf/fileName.ts clean() cuts the name with .slice(0, 60), which counts UTF-16 units, so an emoji (or other astral character)
// straddling character 60 is split and a lone surrogate ends up in the folder and file name (F5 says "shortened to 60 characters"; F2 says it can never break the save).
// A lone surrogate is not valid Unicode: Electron/Node turn it into U+FFFD or fail the save.
import { describe, expect, it } from 'vitest';
import { customerFolder, invoiceFileName, quoteFileName } from '../src/pdf/fileName';

describe('the 60-character cut keeps names well-formed (F5)', () => {
  it.each([59, 58, 30])('%i letters then an emoji', (k) => {
    const n = 'a'.repeat(k) + '😀'.repeat(40);
    for (const part of [customerFolder(n), quoteFileName(n, 'QT-1'), invoiceFileName(n, 'INV-1')]) expect(!/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(part), JSON.stringify(part)).toBe(true);
  });
});
