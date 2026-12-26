// Ticket #475 (owner request, 23 Dec 2026): "all the machines get the same logo". The logo file is kept in each PC's own logos folder
// (#320) and was never copied by sync, so a PC that joined had no logo and old quotes printed without one there. Requirements:
//   G1 A PC that joined takes the main PC's logo on a pull: the file lands in ITS OWN logos folder under the same name, its settings point at
//      it, and the bytes are equal. Its own earlier logo is replaced.
//   G2 Pulling again with nothing changed moves no file (the PCs compare a fingerprint first).
//   G3 When the main PC changes its logo (another type, so another name) the other PC takes the new one and no stale logo file stays.
//   G4 The main PC never takes a logo from another PC.
//   G5 A main PC with no logo changes nothing on the other PCs (they keep their own).
//   G6 A received file is only written when it is a PNG or JPEG of at most 5 MB with a name "Choose logo" gives, and its bytes match the
//      fingerprint sent with it; anything else is refused and nothing is written (nothing outside the logos folder is ever touched, #320).
//   G8 A main PC on an older version that does not know the logo question does not make the pull fail.
//   G7 A quote issued on the main PC (with its logo) prints a logo on the other PC after the pull (the owner's case).
// Two real data folders, so this file runs in the database-file pool (tests/db-file-tests.json, #311).
import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import { DATABASE_FILE, logosFolderOf } from '../src/main/dataFolder';
import { SyncRepository } from '../src/repositories/SyncRepository';
import { SettingsRepository } from '../src/repositories/SettingsRepository';
import { SyncExchange } from '../src/services/SyncExchange';
import { LogoSharing } from '../src/services/LogoSharing';
import { acceptedQuote, fileApp, tempDir } from './helpers';

/** A real 1 x 1 pixel PNG. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
/** A different, valid-looking JPEG (the magic bytes are what matter for the check). */
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('JFIF second logo'), Buffer.from([0xff, 0xd9])]);
const drawsLogo = (pdf: Buffer): boolean => pdf.toString('latin1').includes('/Subtype /Image');

/**
 * One shop PC with its own data folder (so its own logos folder).
 * @param starter true for the main PC, where sync was started
 * @param logo the logo file name and bytes it already has, or null
 * @returns the app, its logos folder and its side of the exchange
 */
function pc(starter: boolean, logo: [string, Buffer] | null = null) {
  const app = fileApp(join(tempDir(), DATABASE_FILE));
  const logos = logosFolderOf(app.database.path);
  mkdirSync(logos, { recursive: true });
  if (logo) { writeFileSync(join(logos, logo[0]), logo[1]); app.settingsService.update({ ...app.settingsService.load(), logoPath: join(logos, logo[0]) }); }
  const repo = new SyncRepository(app.database);
  const sharing = new LogoSharing(new SettingsRepository(app.database), logos);
  return { app, logos, repo, ex: new SyncExchange(repo, LATEST_SCHEMA_VERSION, '0.7.1', Date.now, () => starter, sharing) };
}
type Pc = ReturnType<typeof pc>;
/** Asks `to` as over the wire: only JSON travels. */
const via = (to: Pc) => async (q: object) => JSON.parse(JSON.stringify(to.ex.answer(q)));
const logoOf = (p: Pc) => p.app.settingsService.load().logoPath;
const files = (p: Pc) => readdirSync(p.logos).sort();

describe('the logo file follows the main PC (#475)', () => {
  it('G1 a PC that joined takes the main PC\'s logo into its own logos folder, replacing its own', async () => {
    const main = pc(true, ['logo.png', PNG]), other = pc(false, ['logo.jpg', JPG]);
    await other.ex.pullFrom(via(main));
    expect(logoOf(other)).toBe(join(other.logos, 'logo.png'));
    expect(readFileSync(join(other.logos, 'logo.png')).equals(PNG)).toBe(true);
    expect(files(other)).toEqual(['logo.png']);                      // its own logo.jpg is gone
    expect(files(main)).toEqual(['logo.png']);                       // the main PC is untouched
  });

  it('G2 pulling again moves no file', async () => {
    const main = pc(true, ['logo.png', PNG]), other = pc(false);
    await other.ex.pullFrom(via(main));
    let asked = 0;
    await other.ex.pullFrom(async q => { const a = await via(main)(q); if ((q as { op?: string }).op === 'logo' && 'data' in (a as object)) asked++; return a; });
    expect(asked).toBe(0);
  });

  it('G3 a new logo of another type replaces the old one and no stale file stays', async () => {
    const main = pc(true, ['logo.png', PNG]), other = pc(false);
    await other.ex.pullFrom(via(main));
    writeFileSync(join(main.logos, 'logo.jpg'), JPG); main.app.settingsService.update({ ...main.app.settingsService.load(), logoPath: join(main.logos, 'logo.jpg') });
    await other.ex.pullFrom(via(main));
    expect(logoOf(other)).toBe(join(other.logos, 'logo.jpg'));
    expect(readFileSync(join(other.logos, 'logo.jpg')).equals(JPG)).toBe(true);
    expect(existsSync(join(other.logos, 'logo.png'))).toBe(false);
  });

  it('G4 the main PC never takes a logo from another PC', async () => {
    const main = pc(true, ['logo.png', PNG]), other = pc(false, ['logo.jpg', JPG]);
    await main.ex.pullFrom(via(other));
    expect(logoOf(main)).toBe(join(main.logos, 'logo.png'));
    expect(files(main)).toEqual(['logo.png']);
  });

  it('G5 a main PC with no logo changes nothing on the other PC', async () => {
    const main = pc(true), other = pc(false, ['logo.png', PNG]);
    await other.ex.pullFrom(via(main));
    expect(logoOf(other)).toBe(join(other.logos, 'logo.png'));
    expect(readFileSync(join(other.logos, 'logo.png')).equals(PNG)).toBe(true);
  });

  it('G6 a file that is not a small PNG or JPEG with a known name and matching fingerprint is refused, nothing written', async () => {
    const other = pc(false);
    const offer = (o: Record<string, unknown>) => async (q: object) => (q as { op?: string }).op === 'logo' ? { c: (q as { c: string }).c, ...o } : via(pc(true))(q);
    const good = { name: 'logo.png', hash: 'x', data: PNG.toString('base64') };
    await expect(other.ex.pullFrom(offer({ ...good, name: '..\\evil.png' }))).resolves.toBeDefined();
    await expect(other.ex.pullFrom(offer({ ...good, name: 'logo.exe' }))).resolves.toBeDefined();
    await expect(other.ex.pullFrom(offer({ ...good, data: Buffer.from('MZ not an image').toString('base64'), hash: 'y' }))).resolves.toBeDefined();
    await expect(other.ex.pullFrom(offer({ ...good, data: Buffer.alloc(5 * 1024 * 1024 + 1, 1).toString('base64') }))).resolves.toBeDefined();
    await expect(other.ex.pullFrom(offer({ ...good }))).resolves.toBeDefined();   // right image, but the fingerprint does not match it
    expect(files(other)).toEqual([]); expect(logoOf(other)).toBe('');
  });

  it('G7 an old quote issued on the main PC prints a logo on the other PC after the pull', async () => {
    const main = pc(true, ['logo.png', PNG]), other = pc(false);
    const { quote } = acceptedQuote(main.app);
    other.repo.prepareForJoin();
    await other.ex.pullFrom(via(main));
    const id = other.app.quoteService.search('').find(x => x.quoteNumber === quote.quoteNumber)!.id;
    expect(drawsLogo((await other.app.pdfService.renderQuote(id)).data)).toBe(true);
  });

  it('G8 a main PC that does not know the logo question (an older version) does not make the pull fail', async () => {
    const main = pc(true, ['logo.png', PNG]), other = pc(false);
    const older = async (q: object) => (q as { op?: string }).op === 'logo' ? { c: (q as { c: string }).c, error: 'bad question' } : via(main)(q);
    await expect(other.ex.pullFrom(older)).resolves.toMatchObject({ problems: [] });
    expect(files(other)).toEqual([]);
  });
});
