import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** `oldTempSwept`: the start-up sweep has once removed the temp folders that versions before #263 left behind, so it stops searching for them (#303). */
export interface Preferences { autoUpdate: boolean; lastSeenVersion: string | null; oldTempSwept: boolean }

const DEFAULTS: Preferences = { autoUpdate: true, lastSeenVersion: null, oldTempSwept: false };

/**
 * Small per-machine settings in a JSON file next to the database (NOT in the database, so storing them never needs a schema change).
 * Reading is forgiving: a missing, damaged or wrongly-typed file falls back to the defaults (updates stay ON, owner decision #81); a damaged
 * file is reported ONCE through `onProblem`, a missing one (new install) is not. Writing is atomic (temp file then rename).
 */
export class AppPreferences {
  private reported = false;

  /**
   * @param filePath where preferences.json lives
   * @param onProblem called once, with a short reason, when the file exists but cannot be used (so the log can say so)
   */
  constructor(private readonly filePath: string, private readonly onProblem: (reason: string) => void = () => undefined) {}

  /**
   * Tells the owner (once) that the file was unusable and falls back to the defaults.
   * @param reason a short reason for the log, for example "not valid JSON"
   * @returns the default preferences
   */
  private damaged(reason: string): Preferences {
    if (!this.reported) { this.reported = true; try { this.onProblem(reason); } catch { /* reporting must never break reading */ } }
    return { ...DEFAULTS };
  }

  /**
   * @returns the saved preferences, or the defaults when the file is missing or damaged
   */
  get(): Preferences {
    let text: string;
    try { text = readFileSync(this.filePath, 'utf8'); } catch { return { ...DEFAULTS }; }   // missing file = new install
    try {
      const raw: unknown = JSON.parse(text);
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return this.damaged('not an object');
      const r = raw as Record<string, unknown>;
      if ((r.autoUpdate !== undefined && typeof r.autoUpdate !== 'boolean') || (r.lastSeenVersion !== undefined && r.lastSeenVersion !== null && typeof r.lastSeenVersion !== 'string')
        || (r.oldTempSwept !== undefined && typeof r.oldTempSwept !== 'boolean')) this.damaged('wrong value types');
      return {
        autoUpdate: typeof r.autoUpdate === 'boolean' ? r.autoUpdate : DEFAULTS.autoUpdate,
        lastSeenVersion: typeof r.lastSeenVersion === 'string' && /^\d+\.\d+\.\d+$/.test(r.lastSeenVersion) ? r.lastSeenVersion : null,
        oldTempSwept: r.oldTempSwept === true,
      };
    } catch { return this.damaged('not valid JSON'); }
  }

  /**
   * Saves a change to the preferences, atomically (temp file, then rename).
   * @param patch only the fields to change; the others keep their saved value
   * @returns the preferences as they are now
   */
  update(patch: Partial<Preferences>): Preferences {
    const next: Preferences = { ...this.get(), ...patch };
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(next, null, 2));
    renameSync(tmp, this.filePath);
    return next;
  }
}
