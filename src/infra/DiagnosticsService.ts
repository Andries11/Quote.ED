import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ValidationError } from '../domain/errors';
import { Logger } from './Logger';
import { redactText } from './LogRedactor';
import type { StorageSummary } from './StorageReport';

export type DiagEventType = 'nav' | 'action' | 'error';
/** One row for the log viewer. Already redacted. */
export interface LogRow { t: string; level: string; message: string; detail: string }
export interface LogSummary { files: number; bytes: number; errors: number; lastErrorAt: string | null }

const SLUG = /^[\w:.\-/# ]{1,80}$/;
const MAX_PER_SECOND = 20;
const VIEW_DEFAULT = 200;
const VIEW_MAX = 500;
const ERROR_LINES_IN_BUNDLE = 100;

/**
 * Diagnostics for the Settings screen and for support (ticket #97): takes usage events from the screen, shows recent log lines, builds
 * the single text bundle the owner can send. Everything stays on this PC; nothing here touches the network and nothing reads customer rows.
 */
export class DiagnosticsService {
  private windowStart = 0;
  private inWindow = 0;

  /**
   * @param logger the app logger whose files are read
   * @param systemInfo gives versions, disk and database facts for the bundle (no row contents)
   * @param now clock in milliseconds, replaceable in tests
   * @param measureStorage measures the database, log folder and Backups folder (ticket #165); omit in tests that need none
   */
  constructor(private readonly logger: Logger, private readonly systemInfo: () => object = () => ({}), private readonly now: () => number = Date.now,
    private readonly measureStorage: () => StorageSummary = () => ({ databaseBytes: 0, logsBytes: 0, backupsBytes: null, warnings: [] })) {}

  /**
   * How much disk the database, the logs and the Backups folder use, with warnings above the limits (ticket #165).
   * @returns sizes in bytes and plain-language warnings
   */
  storage(): StorageSummary { return this.measureStorage(); }

  /**
   * Records one thing the user did on screen. Called by the screen through the allowlisted IPC call.
   * @param event `{ type: 'nav'|'action'|'error', name: short slug, detail?: short text }`; anything else is refused
   * @returns nothing; flooding beyond 20 events a second is dropped silently
   */
  recordEvent(event: unknown): void {
    const e = event as { type?: unknown; name?: unknown; detail?: unknown } | null;
    if (!e || typeof e !== 'object' || (e.type !== 'nav' && e.type !== 'action' && e.type !== 'error')) throw new ValidationError('Bad event.');
    if (typeof e.name !== 'string' || !SLUG.test(e.name)) throw new ValidationError('Bad event.');
    if (e.detail !== undefined && (typeof e.detail !== 'string' || e.detail.length > 300)) throw new ValidationError('Bad event.');
    const detail = typeof e.detail === 'string' ? redactText(e.detail, 120) : undefined;   // text from the screen: masked and short (#121)
    const t = this.now();
    if (t - this.windowStart >= 1000) { this.windowStart = t; this.inWindow = 0; }
    if (++this.inWindow > MAX_PER_SECOND) return;
    const name = `${e.type}:${e.name}`;
    if (e.type === 'error') this.logger.warn(name, { source: 'screen', detail });
    else this.logger.event(name, detail ? { detail } : undefined);
  }

  /**
   * @param options level filter ('ERROR', 'WARN', 'INFO'), text to search for, and how many rows (most recent; default 200, at most 500)
   * @returns the newest matching log rows, oldest first
   */
  recent(options: { level?: string; search?: string; limit?: number } = {}): LogRow[] {
    const limit = Math.min(Math.max(1, Math.floor(Number(options.limit) || VIEW_DEFAULT)), VIEW_MAX);
    const search = typeof options.search === 'string' ? options.search.toLowerCase() : '';
    const level = typeof options.level === 'string' ? options.level : '';
    const rows = this.lines().map(toRow).filter((r): r is LogRow => !!r)
      .filter(r => (!level || r.level === level) && (!search || `${r.message} ${r.detail}`.toLowerCase().includes(search)));
    return rows.slice(-limit);
  }

  /**
   * @returns how many log files exist, their total size, the number of errors and when the last one happened
   */
  summary(): LogSummary {
    this.logger.flush();
    const read = this.readFiles();   // one read of every file; a file rotated away meanwhile is skipped (#271)
    const errors = read.flatMap(f => f.lines).map(toRow).filter((r): r is LogRow => !!r && r.level === 'ERROR');
    return { files: read.length, bytes: read.reduce((n, f) => n + f.bytes, 0), errors: errors.length, lastErrorAt: errors.length ? errors[errors.length - 1].t : null };
  }

  /** Deletes every log file after the user confirmed. */
  clear(): void {
    this.logger.flush();
    for (const f of this.logger.files()) rmSync(f, { force: true });
    this.logger.info('logs cleared by the user');
  }

  /**
   * Builds the support bundle: header, system facts, the last 100 error lines, then the full redacted log. Contains no database content.
   * @returns the bundle as plain text, ready to save
   */
  buildBundle(): string {
    const all = this.lines();
    const errorLines = all.filter(l => /"level":"(ERROR|WARN)"/.test(l)).slice(-ERROR_LINES_IN_BUNDLE);
    return [
      'LEATHER QUOTING SYSTEM - DIAGNOSTICS', 'This file holds no database. Personal details are masked as far as possible (names, e-mail addresses, numbers, folder paths), but please glance through it before you send it to your developer.',
      `Created: ${new Date(this.now()).toISOString()}`, '', '== SYSTEM ==', JSON.stringify(this.systemInfo(), (_k, v) => (typeof v === 'string' ? redactText(v) : v), 2), '',
      `== LAST ${ERROR_LINES_IN_BUNDLE} WARNINGS AND ERRORS ==`, ...errorLines, '', '== FULL LOG (oldest first) ==', ...all, '',
    ].join('\n');
  }

  /**
   * All log lines across the rotated files.
   * @returns the lines, oldest first
   */
  private lines(): string[] {
    this.logger.flush();
    return this.readFiles().flatMap(f => f.lines);
  }

  /**
   * Reads each log file once. A file that vanished or cannot be read (rotated at the wrong moment) is skipped.
   * @returns per file its non-empty lines and its size in bytes, oldest file first
   */
  private readFiles(): Array<{ lines: string[]; bytes: number }> {
    return this.logger.files().reverse().flatMap(f => {
      try { const buf = readFileSync(f); return [{ lines: buf.toString('utf8').split('\n').filter(Boolean), bytes: buf.length }]; } catch { return []; }
    });
  }
}

/** Turns one JSON log line into a viewer row; unreadable lines become null. */
function toRow(line: string): LogRow | null {
  try {
    const o = JSON.parse(line) as Record<string, unknown>;
    const err = o.error as { message?: unknown } | string | undefined;
    const detail = typeof o.detail === 'string' ? o.detail : typeof err === 'string' ? err : typeof err?.message === 'string' ? err.message : '';
    return { t: String(o.t), level: String(o.level), message: String(o.message), detail: redactText(detail) };
  } catch { return null; }
}

/**
 * @param date when the bundle is created (local time)
 * @returns the file name, for example QuoteED-diagnostics-2026-11-28_21-47.txt
 */
export function diagnosticsFileName(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `QuoteED-diagnostics-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}_${p(date.getHours())}-${p(date.getMinutes())}.txt`;
}

/**
 * The folder a diagnostics file is offered in: a Diagnostics folder inside Exports (ticket #250).
 * @param exportsRoot the Exports folder
 * @returns the Diagnostics folder path
 */
export function diagnosticsFolder(exportsRoot: string): string { return join(exportsRoot, 'Diagnostics'); }
