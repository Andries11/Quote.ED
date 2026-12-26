import BetterSqlite3 from 'better-sqlite3';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { Database } from './Database';
import { LATEST_SCHEMA_VERSION } from './migrations';
import { Logger } from './Logger';
import { ValidationError } from '../domain/errors';

const REQUIRED_TABLES = ['seller_settings', 'customer', 'product', 'material', 'quote', 'quote_item', 'invoice', 'invoice_item', 'sequence'];

/** The only folder name the backup scratch sweep will ever clear. */
export const BACKUP_SCRATCH_NAME = 'lq-backup-scratch';

/** Folder-name prefixes older versions used directly in the temp folder (ticket #280). Only these two exact prefixes are ever removed. */
const OLD_SCRATCH_PREFIXES = ['lq-check-', 'lq-restore-'];

/** Manual backup/restore of the whole local database (spec §8). PDFs are not included. */
export class BackupService {
  /**
   * @param db the live database
   * @param logger where backups and failures are logged
   * @param scratchRoot the folder for throwaway copies used to check a backup; its last part must be "lq-backup-scratch". It is emptied by sweepScratch()
   *   at start-up, so a copy of customer data left behind by a crash does not stay in the temp folder (ticket #263)
   * @param beforeReplace runs in every restore once all checks passed, just before the live data is replaced (AppContainer switches sync off
   *   there, #415); if it fails, the restore stops and nothing is changed
   * @throws Error when the scratch folder has any other name (nothing is touched)
   */
  constructor(private readonly db: Database, private readonly logger: Logger, private readonly scratchRoot: string = join(tmpdir(), BACKUP_SCRATCH_NAME), private readonly beforeReplace: () => Promise<void> | void = () => undefined) {
    if (basename(scratchRoot) !== BACKUP_SCRATCH_NAME) throw new Error(`The backup scratch folder must be named ${BACKUP_SCRATCH_NAME}.`);
  }

  /**
   * Empties the scratch folder and, when asked, removes the "lq-check-*" and "lq-restore-*" folders that versions before #263 left next to it in the
   * temp folder (ticket #280). Finding those means listing the whole temp folder, which is only needed until it has worked once (#303).
   * Call once at start-up, before any backup work, so crash leftovers do not stay in the temp folder. A locked leftover never stops the app.
   * @param oldFolders true to also search the temp folder for the folders older versions left behind
   * @returns true when no such folder is known to be left: the temp folder was listed and every one found was removed, or they were not searched for
   */
  sweepScratch(oldFolders = true): boolean {
    try { rmSync(this.scratchRoot, { recursive: true, force: true }); } catch { /* ignore: logging and start-up must not break */ }
    if (!oldFolders) return true;
    try {
      const parent = dirname(this.scratchRoot);
      let finished = true;
      for (const e of readdirSync(parent, { withFileTypes: true })) {
        if (!e.isDirectory() || !OLD_SCRATCH_PREFIXES.some(p => e.name.startsWith(p))) continue;
        try { rmSync(join(parent, e.name), { recursive: true, force: true }); } catch { finished = false; /* one locked folder must not stop the rest */ }
      }
      return finished;
    } catch { return false; /* start-up must not break; the next start tries again */ }
  }

  /** @returns a new empty folder for one throwaway copy, inside the swept scratch folder */
  private newScratch(): string {
    mkdirSync(this.scratchRoot, { recursive: true });
    return mkdtempSync(join(this.scratchRoot, 'job-'));
  }

  /**
   * Writes the whole database as ONE self-contained file.
   * @param destination where to write the backup (an existing file is replaced)
   */
  async createBackup(destination: string): Promise<void> {
    // Write to a temporary name and rename it over the old backup at the end, so a failure (USB stick pulled, disk full) never destroys the old one.
    const live = this.db.path;
    if (resolve(destination) === resolve(live)) throw new ValidationError('A backup cannot be saved over the live data. Choose another file.');
    const tmp = `${destination}.writing`;
    try {
      rmSync(tmp, { force: true });
      await this.db.raw.backup(tmp);
      this.finishCopy(tmp);
      renameSync(tmp, destination);
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    }
    this.logger.info('backup created', { file: basename(destination) });   // base name only: the folder may carry a customer's name (#121)
  }

  /**
   * Makes a freshly written backup copy self-contained.
   * @param destination the copy
   */
  private finishCopy(destination: string): void {
    // The live database runs in WAL mode and the copy keeps that setting, which makes SQLite create -shm and -wal files beside it
    // whenever it is opened (#58). Switch the copy to a plain single-file journal so a backup is ONE self-contained file.
    const copy = new BetterSqlite3(destination);
    try { copy.pragma('journal_mode = DELETE'); } finally { copy.close(); }
  }

  /**
   * Checks that a file is a usable backup of this application (exists, intact, our tables, not from a newer version).
   * @param file the backup file
   * @throws ValidationError with a friendly message when it is not usable
   */
  validateBackup(file: string): void {
    if (!existsSync(file)) throw new ValidationError('Backup file was not found.');
    let probe: BetterSqlite3.Database | null = null;
    // Check a temporary copy, never the user's file: opening a WAL-mode backup (older versions wrote those) creates helper files beside it (#58).
    const scratch = this.newScratch();
    try {
      const checked = join(scratch, 'check.sqlite');
      copyFileSync(file, checked);
      probe = new BetterSqlite3(checked, { readonly: true, fileMustExist: true });
      const integrity = probe.pragma('integrity_check', { simple: true });
      if (integrity !== 'ok') throw new ValidationError('The backup file is damaged.');
      const tables = new Set((probe.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(t => t.name));
      const missing = REQUIRED_TABLES.filter(t => !tables.has(t));
      if (missing.length) throw new ValidationError('This file is not a Quote.ED backup.');
      const version = probe.pragma('user_version', { simple: true }) as number;
      if (version > LATEST_SCHEMA_VERSION) throw new ValidationError('This backup was made by a newer version of the application.');
    } catch (e) {
      if (e instanceof ValidationError) throw e;
      throw new ValidationError('This file is not a valid backup.');
    } finally {
      probe?.close();
      rmSync(scratch, { recursive: true, force: true });
    }
  }

  /**
   * Restores a backup without ever leaving the live database replaced by something the app cannot open:
   * 1. the backup is checked and proven to open on a throwaway copy;
   * 2. a safety copy of the live data is taken and checked, then `beforeReplace` runs (sync is switched off, #415);
   * 3. the backup is swapped in with one rename; if opening it fails the safety copy is put back.
   * @param file the backup file to restore
   * @throws ValidationError with a friendly message. What it means for the data depends on how far the restore got:
   *   - the backup was refused by the checks (not found, damaged, not one of ours, from a newer version, not valid, or it cannot be opened by this version):
   *     the live data was never touched (some of these messages say "nothing was changed");
   *   - the safety copy of the current data was bad ("... could not make a safe copy ... so nothing was changed"): it stopped before touching the live data;
   *   - "The backup could not be restored. Your previous data was put back.": the restored file failed to open, the safety copy was put back and reopened;
   *   - "The backup could not be restored properly. The app reopened its data, but please check it ...": putting the safety copy back went wrong, so the app
   *     reopened whatever file is live (it may be the previous data or the restored backup, which is why it asks you to check) and names the safety copy file;
   *   - "... could not be reopened automatically ...": nothing could be reopened; the message names the safety copy file so nothing is lost.
   */
  async restoreBackup(file: string): Promise<void> {
    this.validateBackup(file);
    this.proveItOpens(file);
    const livePath = this.db.path;
    const safety = `${livePath}.before-restore.bak`;
    const incoming = `${livePath}.restoring`;
    await this.createBackup(safety);
    this.checkSafetyCopy(safety);                         // BEFORE anything live is touched: the way back must itself be good (#116)
    await this.beforeReplace();
    this.db.close();
    try {
      copyFileSync(file, incoming);                       // same folder = same volume, so the rename below is a single step
      for (const ext of ['-wal', '-shm']) rmSync(livePath + ext, { force: true });
      renameSync(incoming, livePath);
      this.db.open();                                     // reopens and migrates older backups forward
    } catch (e) {
      this.logger.error('restore failed, putting the safety copy back', e);
      rmSync(incoming, { force: true });
      this.putBack(safety, livePath);
      throw new ValidationError('The backup could not be restored. Your previous data was put back.');
    }
    this.logger.info('backup restored', { file: basename(file) });
  }

  /**
   * Opens a throwaway copy of a file with the application's own migrations and reads every required table. Nothing live is touched.
   * @param file the file to prove
   * @throws ValidationError when this version of the app cannot open it
   */
  private proveItOpens(file: string): void {
    const scratch = this.newScratch();
    try {
      const copy = join(scratch, 'check.sqlite');
      copyFileSync(file, copy);
      const probe = new Database(copy, this.logger);
      try {
        probe.open();
        for (const t of REQUIRED_TABLES) probe.raw.prepare(`SELECT count(*) FROM "${t}"`).get();
      } finally { probe.close(); }
    } catch (e) {
      this.logger.warn('backup refused: it cannot be opened by this version', { error: e instanceof Error ? e.message : String(e) });
      throw new ValidationError('This backup could not be opened by this version of the app, so nothing was changed.');
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }

  /**
   * Makes sure the safety copy taken before a restore is a good backup (intact, our tables, opens with our migrations) while the live database is still untouched.
   * @param safety path of the safety copy
   * @throws ValidationError "...nothing was changed" when it is not usable, so the restore stops before it starts
   */
  private checkSafetyCopy(safety: string): void {
    try { this.validateBackup(safety); this.proveItOpens(safety); }
    catch (e) {
      this.logger.error('restore stopped: the safety copy of the current data is not usable', e);
      throw new ValidationError('The app could not make a safe copy of your current data first, so nothing was changed.');
    }
  }

  /**
   * Puts the pre-restore safety copy back as the live database and reopens it. The copy is staged next to the live file and swapped in with one rename.
   * Whatever goes wrong, one last attempt is made to reopen the live database; if that fails too the error says where the safety copy is.
   * @param safety path of the safety copy
   * @param livePath path of the live database file
   * @throws ValidationError always when something went wrong here: "... reopened its data, but please check it" when the final reopen worked, or
   *   "... could not be reopened automatically" when it did not; both name the safety copy file. It returns normally only when the put-back itself worked.
   */
  private putBack(safety: string, livePath: string): void {
    const staged = `${livePath}.putback`;
    try {
      this.db.close();
      for (const ext of ['-wal', '-shm']) rmSync(livePath + ext, { force: true });
      copyFileSync(safety, staged);
      renameSync(staged, livePath);
      this.db.open();
    } catch (e) {
      this.logger.error('putting the safety copy back failed, trying once more to reopen', e);
      rmSync(staged, { force: true });
      try { this.db.close(); this.db.open(); }
      catch (again) {
        this.logger.error('the live database could not be reopened', again);
        throw new ValidationError(`The backup could not be restored and your data could not be reopened automatically. Your previous data is kept in the safety copy ${safety}. Please close the app and contact your developer.`);
      }
      throw new ValidationError(`The backup could not be restored properly. The app reopened its data, but please check it. A copy of your previous data is kept in ${safety}.`);
    }
  }
}
