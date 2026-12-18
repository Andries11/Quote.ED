// Ticket #244 (owner decision: "move everything to QuoteED"): the old Documents\Leather Quoting folder (exports and backups)
// becomes Documents\QuoteED. Safety rules (CLAUDE.md: never lose customer data): one atomic folder rename, never a merge, never a delete.
//   D1  Old folder only: it is renamed, every file inside is intact, and the new path is used
//   D2  Neither exists (a first install): the new path is used and nothing is created or moved
//   D3  Both exist: nothing is touched, the new folder is used, and the old one is reported as left alone
//   D4  The rename is refused (a file is open, a sync tool holds it): nothing is lost and the OLD folder keeps being used
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LEGACY_DOCUMENTS_FOLDER, NEW_DOCUMENTS_FOLDER, moveLegacyDocumentsFolder } from '../src/main/documentsFolder';
import { tempDir } from './helpers';

const put = (dir: string, rel: string, text: string) => { mkdirSync(join(dir, rel, '..'), { recursive: true }); writeFileSync(join(dir, rel), text); };

describe('moving Leather Quoting to QuoteED (#244)', () => {
  it('D1: the old folder is renamed with everything inside', () => {
    const docs = tempDir();
    put(docs, `${LEGACY_DOCUMENTS_FOLDER}/Exports/old.pdf`, 'pdf'); put(docs, `${LEGACY_DOCUMENTS_FOLDER}/Backups/b.sqlite`, 'db');
    const r = moveLegacyDocumentsFolder(docs);
    expect(r).toEqual({ folder: join(docs, NEW_DOCUMENTS_FOLDER), outcome: 'moved' });
    expect(readFileSync(join(docs, NEW_DOCUMENTS_FOLDER, 'Exports', 'old.pdf'), 'utf8')).toBe('pdf');
    expect(readFileSync(join(docs, NEW_DOCUMENTS_FOLDER, 'Backups', 'b.sqlite'), 'utf8')).toBe('db');
    expect(existsSync(join(docs, LEGACY_DOCUMENTS_FOLDER))).toBe(false);
  });
  it('D2: a first install moves nothing', () => {
    const docs = tempDir();
    expect(moveLegacyDocumentsFolder(docs)).toEqual({ folder: join(docs, NEW_DOCUMENTS_FOLDER), outcome: 'none' });
    expect(existsSync(join(docs, NEW_DOCUMENTS_FOLDER))).toBe(false);
  });
  it('D3: with both folders nothing is merged or deleted', () => {
    const docs = tempDir();
    put(docs, `${LEGACY_DOCUMENTS_FOLDER}/Exports/old.pdf`, 'old'); put(docs, `${NEW_DOCUMENTS_FOLDER}/Exports/new.pdf`, 'new');
    expect(moveLegacyDocumentsFolder(docs)).toEqual({ folder: join(docs, NEW_DOCUMENTS_FOLDER), outcome: 'both-exist' });
    expect(readFileSync(join(docs, LEGACY_DOCUMENTS_FOLDER, 'Exports', 'old.pdf'), 'utf8')).toBe('old');
    expect(readFileSync(join(docs, NEW_DOCUMENTS_FOLDER, 'Exports', 'new.pdf'), 'utf8')).toBe('new');
  });
  it('D4: a refused rename keeps using the old folder and loses nothing', () => {
    const docs = tempDir(); put(docs, `${LEGACY_DOCUMENTS_FOLDER}/Exports/old.pdf`, 'old');
    const r = moveLegacyDocumentsFolder(docs, () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); });
    expect(r).toEqual({ folder: join(docs, LEGACY_DOCUMENTS_FOLDER), outcome: 'failed' });
    expect(readFileSync(join(docs, LEGACY_DOCUMENTS_FOLDER, 'Exports', 'old.pdf'), 'utf8')).toBe('old');
  });
});
