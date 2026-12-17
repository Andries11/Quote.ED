import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { RecordCounts } from '../repositories/RecordCounts';

/** The database file inside a data folder. */
export const DATABASE_FILE = 'leather-quoting.sqlite';

/**
 * The folder that keeps the app's own copy of the logo: `logos` beside the database file (#320). main.ts and the services use this one rule.
 * @param databaseFile the database file
 * @returns the logos folder of that data folder
 */
export function logosFolderOf(databaseFile: string): string {
  return join(dirname(databaseFile), 'logos');
}

/**
 * The folder under AppData that v0.4.0 and earlier used. Electron names the data folder after the packaged package.json, and the packaged copy
 * keeps only `name` ("leather-quoting-system"): electron-builder drops the `build` block, so `build.productName` names the installer and the
 * program file, never the data folder. v0.5.0 pinned "Leather Quoting System" instead, which made those installs look empty (#183).
 */
export const PRE_V05_DATA_FOLDER = 'leather-quoting-system';

/** The two possible sets of data: the folder used since v0.5.0, or the one v0.4.0 and earlier used. */
export type DataSet = 'current' | 'older';

/** What one data folder holds: whether its database file exists, and its record counts (null when it cannot be read). */
export interface Candidate { exists: boolean; counts: RecordCounts | null }

/** Why a set was chosen; logged, so it never holds a path or a name. */
export type Reason = 'new install' | 'only the current folder exists' | 'only the older folder exists' | 'older file cannot be read' | 'older folder holds no records'
  | 'only the older folder holds records' | 'chosen by the user earlier' | 'chosen by the user now';

/** What the question shows about one set: its record counts and the day it last changed. */
export type Summary = RecordCounts & { lastChanged: string };

/** The file checks and the question, so the choice can be tested without Electron. */
export interface DataFolderIo {
  /**
   * Counts the records in a database file without changing it.
   * @param file the database file
   * @returns the record counts, or null when it cannot be read
   */
  count(file: string): RecordCounts | null;
  /**
   * Finds when a database file last changed.
   * @param file the database file
   * @returns the day as YYYY-MM-DD
   */
  lastChanged(file: string): string;
  /**
   * Asks the user which set to open.
   * @param sets what each set holds
   * @returns the answer, or null when the user closed the question
   */
  ask(sets: { current: Summary; older: Summary }): DataSet | null;
}

/**
 * Decides which set of data to open (#183). Never guesses between two sets that both hold records: that is asked, once.
 * @param current what the current folder (used since v0.5.0) holds
 * @param older what the folder of v0.4.0 and earlier holds
 * @param remembered the user's earlier answer, if any; only used when both sets hold records
 * @returns the set to open with the reason, or 'ask' when only the user can decide
 */
export function decideDataSet(current: Candidate, older: Candidate, remembered: DataSet | null): { use: DataSet; reason: Reason } | { use: 'ask' } {
  if (!older.exists) return { use: 'current', reason: current.exists ? 'only the current folder exists' : 'new install' };
  if (older.counts === null) return { use: 'current', reason: 'older file cannot be read' };
  if (!current.exists) return { use: 'older', reason: 'only the older folder exists' };
  if (total(older.counts) === 0) return { use: 'current', reason: 'older folder holds no records' };
  if (current.counts !== null && total(current.counts) === 0) return { use: 'older', reason: 'only the older folder holds records' };
  if (remembered) return { use: remembered, reason: 'chosen by the user earlier' };
  return { use: 'ask' };
}

/**
 * Finds the data folder to open at start-up: the one that already holds the user's data, so an update never makes an install look empty (#183).
 * Reads only; it never writes, moves, merges or deletes a database. The one file it writes is the user's answer to the question.
 * @param paths the current data folder, the older data folder, and the file that remembers the user's answer
 * @param io the file checks and the question
 * @returns the folder to open, which set it is and why, or null when the user closed the question without choosing
 */
export function resolveDataFolder(paths: { current: string; older: string; choiceFile: string }, io: DataFolderIo): { folder: string; use: DataSet; reason: Reason } | null {
  const look = (folder: string): Candidate => {
    const file = join(folder, DATABASE_FILE);
    return existsSync(file) ? { exists: true, counts: io.count(file) } : { exists: false, counts: null };
  };
  const current = look(paths.current);
  const older = look(paths.older);
  const decided = decideDataSet(current, older, readAnswer(paths.choiceFile));
  const folderOf = (set: DataSet) => (set === 'current' ? paths.current : paths.older);
  if (decided.use !== 'ask') return { folder: folderOf(decided.use), use: decided.use, reason: decided.reason };
  const summary = (folder: string, c: Candidate): Summary => ({ ...(c.counts ?? { customers: 0, products: 0, materials: 0, quotes: 0, invoices: 0 }), lastChanged: io.lastChanged(join(folder, DATABASE_FILE)) });
  const answer = io.ask({ current: summary(paths.current, current), older: summary(paths.older, older) });
  if (answer) saveAnswer(paths.choiceFile, answer);
  return answer ? { folder: folderOf(answer), use: answer, reason: 'chosen by the user now' } : null;
}

/**
 * The day a database file last changed. With SQLite's write-ahead log the newest changes can sit in the -wal file, so the later of the two counts.
 * @param file the database file
 * @returns the day as YYYY-MM-DD, or "unknown" when it cannot be read
 */
export function lastChangedDay(file: string): string {
  const times = [file, `${file}-wal`].map(f => { try { return statSync(f).mtimeMs; } catch { return 0; } });
  const newest = Math.max(...times);
  return newest > 0 ? new Date(newest).toISOString().slice(0, 10) : 'unknown';
}

/**
 * Adds up the records of one set.
 * @param c the record counts
 * @returns the number of records in all
 */
function total(c: RecordCounts): number {
  return c.customers + c.products + c.materials + c.quotes + c.invoices;
}

/**
 * Reads the user's earlier answer; anything missing, damaged or unexpected counts as no answer, so the user is asked again.
 * @param file the answer file
 * @returns the remembered set, or null
 */
function readAnswer(file: string): DataSet | null {
  try {
    const use = (JSON.parse(readFileSync(file, 'utf8')) as { use?: unknown }).use;
    return use === 'current' || use === 'older' ? use : null;
  } catch {
    return null;
  }
}

/**
 * Remembers the user's answer. If it cannot be written the app still opens the chosen set; the question simply comes again next time.
 * @param file the answer file
 * @param use the set the user chose
 */
function saveAnswer(file: string, use: DataSet): void {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ use }) + '\n');
  } catch { /* asked again next start */ }
}
