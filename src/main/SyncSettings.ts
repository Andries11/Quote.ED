import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { normaliseCode } from '../infra/SyncCrypto';

/** This PC's place in a sync group: the group's pairing code (the secret), this PC's own id, and whether sync is switched on. */
export interface SyncSetup { code: string; pcId: string; on: boolean }

/**
 * The sync settings of this PC, in sync.json next to the database (#383). They belong to the PC, not to the data, so a restored backup
 * or a copied database never carries them. Reading is forgiving: a missing or damaged file means "not in a sync group" (sync stays off).
 */
export class SyncSettings {
  /** @param file where sync.json lives */
  constructor(private readonly file: string) {}

  /**
   * @returns the saved settings, or null when this PC is not in a sync group (or the file is missing or damaged)
   */
  get(): SyncSetup | null {
    try {
      const r = JSON.parse(readFileSync(this.file, 'utf8')) as Record<string, unknown>;
      const code = typeof r.code === 'string' ? normaliseCode(r.code) : null;
      if (code && typeof r.pcId === 'string' && /^[0-9a-f]{16}$/.test(r.pcId) && typeof r.on === 'boolean') return { code, pcId: r.pcId, on: r.on };
    } catch { /* missing or damaged: not in a group */ }
    return null;
  }

  /**
   * Saves the settings atomically (temp file, then rename).
   * @param s the settings
   */
  save(s: SyncSetup): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(`${this.file}.tmp`, JSON.stringify(s, null, 2));
    renameSync(`${this.file}.tmp`, this.file);
  }

  /** Forgets the group: this PC leaves it. */
  clear(): void { rmSync(this.file, { force: true }); }
}
