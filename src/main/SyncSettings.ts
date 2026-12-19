import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { normaliseCode } from '../infra/SyncCrypto';

/**
 * This PC's place in a sync group: the group's pairing code (the secret), this PC's own id, whether sync is switched on, the letter
 * this PC puts in its quote and invoice numbers ('' for none, #385), and whether sync was started on this PC: only that PC hands out letters (#416).
 * `restored`: a restored backup switched sync off here (#415).
 */
export interface SyncSetup { code: string; pcId: string; on: boolean; letter: string; starter: boolean; restored?: boolean }

/**
 * @param x a stored letter
 * @returns it when it is one capital letter, otherwise '' (no letter)
 */
const asLetter = (x: unknown): string => (typeof x === 'string' && /^[A-Z]$/.test(x) ? x : '');

/**
 * The sync settings of this PC, in sync.json next to the database (#383). They belong to the PC, not to the data, so a restored backup
 * or a copied database never carries them. Reading is forgiving: a missing or damaged file means "not in a sync group" (sync stays off).
 */
export class SyncSettings {
  /** @param file where sync.json lives */
  constructor(private readonly file: string) {}

  /**
   * A file saved before #416 has no `starter`: the PC in it with no letter started the group, as every PC that joined got a letter.
   * @returns the saved settings, or null when this PC is not in a sync group (or the file is missing or damaged)
   */
  get(): SyncSetup | null {
    try {
      const r = JSON.parse(readFileSync(this.file, 'utf8')) as Record<string, unknown>;
      const code = typeof r.code === 'string' ? normaliseCode(r.code) : null, letter = asLetter(r.letter);
      if (code && typeof r.pcId === 'string' && /^[0-9a-f]{16}$/.test(r.pcId) && typeof r.on === 'boolean') return { code, pcId: r.pcId, on: r.on, letter, starter: typeof r.starter === 'boolean' ? r.starter : !letter, restored: r.restored === true };
    } catch { /* missing or damaged: not in a group */ }
    return null;
  }

  /**
   * The letter this PC puts in its numbers. It stays after the PC leaves a group, so the numbers it gives out never repeat another PC's (#385).
   * @returns the letter, or '' for none
   */
  letter(): string {
    try { return asLetter((JSON.parse(readFileSync(this.file, 'utf8')) as Record<string, unknown>).letter); } catch { return ''; }
  }

  /**
   * Saves the settings atomically (temp file, then rename).
   * @param s the settings
   */
  save(s: SyncSetup): void { this.write(s); }

  /** Forgets the group (this PC leaves it) but keeps this PC's number letter. */
  forgetGroup(): void {
    const letter = this.letter();
    if (letter) this.write({ letter }); else rmSync(this.file, { force: true });
  }

  /**
   * Writes the file atomically (temp file, then rename).
   * @param value what to store
   */
  private write(value: object): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(`${this.file}.tmp`, JSON.stringify(value, null, 2));
    renameSync(`${this.file}.tmp`, this.file);
  }
}
