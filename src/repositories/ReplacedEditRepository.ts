import { BaseRepository } from './BaseRepository';

/** The most replaced edits kept (#547): the newest ones; older ones are dropped and counted. */
export const MAX_REPLACED = 100;
/** The longest a replaced edit is kept, in days (#547). */
export const MAX_REPLACED_DAYS = 90;
/** The most bytes of one stored snapshot; a bigger one is replaced by a note (#547). */
export const MAX_SNAPSHOT_BYTES = 64 * 1024;

/** One field that differed: its name in plain words, the value that was replaced and the value that replaced it. */
export interface LostField { name: string; lost: string; kept: string }
/** What a clash replaced, to be stored. `label` is the record's name in words, `byPc` the PC whose version replaced it. */
export interface NewReplacedEdit { tableName: string; syncId: string; label: string; byPc: string; fields: LostField[] }
/** One replaced edit as the Sync screen shows it. `fields` is empty when `note` says the snapshot was too large to keep. */
export interface ReplacedEdit { id: number; label: string; replacedAt: string; byPc: string; fields: LostField[]; note: string; dealtWith: boolean }
/** The list and how many older entries the size cap dropped. */
export interface ReplacedEditList { entries: ReplacedEdit[]; dropped: number }

/** The "too large" note stored in place of a snapshot over {@link MAX_SNAPSHOT_BYTES}. */
const TOO_LARGE = 'The replaced values were too large to keep.';

/**
 * The replaced edits (#547): the version that lost when two PCs changed the same record. Kept only on this PC (not synced), size-capped:
 * newest {@link MAX_REPLACED}, none older than {@link MAX_REPLACED_DAYS} days. A snapshot holds customer data and is never logged.
 */
export class ReplacedEditRepository extends BaseRepository {
  /**
   * Stores one replaced edit, then drops entries past the caps.
   * @param e what was replaced
   * @param at the time to store, as an ISO string (default now)
   */
  add(e: NewReplacedEdit, at: string = this.now()): void {
    let snapshot = JSON.stringify({ fields: e.fields });
    if (Buffer.byteLength(snapshot) > MAX_SNAPSHOT_BYTES) snapshot = JSON.stringify({ note: TOO_LARGE });
    this.db.prepare('INSERT INTO replaced_edit (tableName, syncId, label, replacedAt, byPc, snapshot) VALUES (?, ?, ?, ?, ?, ?)')
      .run(e.tableName, e.syncId, e.label.slice(0, 200), at, e.byPc.slice(0, 64), snapshot);
    this.prune(at);
  }

  /**
   * Drops entries older than the age cap and entries beyond the newest {@link MAX_REPLACED}, and counts them for the Sync screen.
   * @param at the time to count the age from, as an ISO string (default now)
   * @returns how many entries were dropped
   */
  prune(at: string = this.now()): number {
    const oldest = new Date(Date.parse(at) - MAX_REPLACED_DAYS * 86_400_000).toISOString();
    const byAge = this.db.prepare('DELETE FROM replaced_edit WHERE replacedAt < ?').run(oldest).changes;
    const bySize = this.db.prepare('DELETE FROM replaced_edit WHERE id NOT IN (SELECT id FROM replaced_edit ORDER BY id DESC LIMIT ?)').run(MAX_REPLACED).changes;
    const n = byAge + bySize;
    if (n > 0) this.db.prepare('UPDATE replaced_edit_note SET dropped = dropped + ? WHERE id = 1').run(n);
    return n;
  }

  /**
   * @returns the entries, newest first, and how many older ones were dropped by the caps since the notice was last cleared
   */
  list(): ReplacedEditList {
    const rows = this.db.prepare('SELECT id, label, replacedAt, byPc, snapshot, dealtWith FROM replaced_edit ORDER BY id DESC').all() as
      { id: number; label: string; replacedAt: string; byPc: string; snapshot: string; dealtWith: number }[];
    const dropped = (this.db.prepare('SELECT dropped FROM replaced_edit_note WHERE id = 1').get() as { dropped: number } | undefined)?.dropped ?? 0;
    return { dropped, entries: rows.map(r => {
      let s: { fields?: LostField[]; note?: string } = {};
      try { s = JSON.parse(r.snapshot); } catch { /* a snapshot that cannot be read is shown as an entry without values */ }
      return { id: r.id, label: r.label, replacedAt: r.replacedAt, byPc: r.byPc, fields: Array.isArray(s.fields) ? s.fields : [], note: typeof s.note === 'string' ? s.note : '', dealtWith: r.dealtWith === 1 };
    }) };
  }

  /**
   * @param id the entry
   * @param dealtWith true to mark it as dealt with, false to bring it back
   */
  markDealtWith(id: number, dealtWith: boolean): void {
    this.db.prepare('UPDATE replaced_edit SET dealtWith = ? WHERE id = ?').run(dealtWith ? 1 : 0, id);
  }

  /** Clears the "older entries were dropped" notice. */
  clearDropped(): void {
    this.db.prepare('UPDATE replaced_edit_note SET dropped = 0 WHERE id = 1').run();
  }
}
