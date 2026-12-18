import { existsSync, statSync, statfsSync } from 'node:fs';
import { dirname } from 'node:path';
import { redactText } from './LogRedactor';
import { arch, platform, release } from 'node:os';

/** What the diagnostics bundle needs to know. */
export interface SystemFactsInput {
  version: string; isPackaged: boolean; dbFile: string; schemaVersion: number;
  /** Row counts per table; may throw, then it is left out. */
  tableCounts: () => Record<string, number>;
}

/**
 * Collects technical facts for support: versions, system, disk space, database size and row counts. Never any row contents (ticket #97).
 * @param input the version, database file and a way to count rows
 * @returns a plain object ready to be written as JSON
 */
export function systemFacts(input: SystemFactsInput): object {
  const safe = <T>(f: () => T): T | string => { try { return f(); } catch (e) { return `unavailable: ${e instanceof Error ? redactText(e.message) : 'error'}`; } };
  const real = input.dbFile !== ':memory:' && existsSync(input.dbFile);
  return {
    appVersion: input.version, isPackaged: input.isPackaged,
    electron: process.versions.electron ?? null, node: process.versions.node, chrome: process.versions.chrome ?? null,
    os: `${platform()} ${release()} ${arch()}`, locale: Intl.DateTimeFormat().resolvedOptions().locale,
    schemaVersion: input.schemaVersion,
    databaseBytes: real ? safe(() => statSync(input.dbFile).size) : null,
    diskFreeBytes: real ? safe(() => { const s = statfsSync(dirname(input.dbFile)); return Number(s.bavail) * Number(s.bsize); }) : null,
    rowCounts: safe(input.tableCounts),
  };
}
