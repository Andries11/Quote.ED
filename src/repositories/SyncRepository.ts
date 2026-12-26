import { createHash } from 'node:crypto';
import type BetterSqlite3 from 'better-sqlite3';
import { BaseRepository } from './BaseRepository';
import type { Database } from '../infra/Database';
import { Money } from '../domain/Money';
import { isClash, isNewer, isSyncTime, type Holdings, type Stamp } from '../domain/SyncRules';
import { ReplacedEditRepository, type LostField } from './ReplacedEditRepository';

/** A table of lines that travel inside their parent record (a quote's lines inside the quote). */
interface LineTable { table: string; parent: string; refs: Record<string, string> }
/** One kind of record that sync copies between PCs (#383). `refs` maps a column to the table it points at. */
export interface SyncKind { name: string; refs: Record<string, string>; lines?: LineTable; uniqueName?: boolean; deletable?: boolean; numbered?: NumberColumns }
/** The columns of a document that carries a unique number: the number itself and the date that says which of two documents is older (#497). */
interface NumberColumns { number: string; date: string }
/** A value as it travels: text, a number or nothing. */
export type SyncValue = string | number | null;
/** One record as it travels: its syncId, its last-changed time, its values (references as syncIds) and, for a quote, invoice or product, its lines. */
export interface SyncRecord { id: string; at: string; row: Record<string, SyncValue>; lines?: Record<string, SyncValue>[]; base?: string }
/** The kinds whose losing version is kept when two PCs changed the same record (#547): not the settings, the unit lists or the PC list. */
export const REPLACEABLE = ['customer', 'product', 'material', 'quote', 'invoice'] as const;
/** Columns that never count as an edit of a record in a clash: this PC's quiet refreshes and the date of the last save (#414, #547). */
const NOT_AN_EDIT = new Set(['customerSnapshot', 'sellerSnapshot', 'updatedDate']);
/** The words that start a replaced edit's name, and the column that holds the record's own name or number. */
const LABELS: Record<string, [string, string]> = { customer: ['Customer', 'name'], product: ['Product', 'name'], material: ['Material', 'name'], quote: ['Quote', 'quoteNumber'], invoice: ['Invoice', 'invoiceNumber'] };
/** The longest one value is kept in a replaced edit, in characters. */
const MAX_VALUE = 2000;
/** What applying a batch did: records changed here, records waiting for something they point at, and problems to show. */
export interface ApplyResult { applied: number; waiting: number; problems: string[] }

/** Every kind, in the order a PC applies them, so what a record points at (a quote's customer) is there first. Business settings are one record. */
export const SYNC_KINDS: SyncKind[] = [
  { name: 'seller_settings', refs: {} },
  { name: 'sync_pc', refs: {} },
  { name: 'production_unit', refs: {}, uniqueName: true, deletable: true },
  { name: 'material_unit', refs: {}, uniqueName: true, deletable: true },
  { name: 'customer', refs: {} },
  { name: 'material', refs: {} },
  { name: 'product', refs: {}, lines: { table: 'product_material', parent: 'productId', refs: { materialId: 'material' } } },
  { name: 'quote', refs: { customerId: 'customer' }, numbered: { number: 'quoteNumber', date: 'quoteDate' }, lines: { table: 'quote_item', parent: 'quoteId', refs: { productId: 'product' } } },
  { name: 'invoice', refs: { sourceQuoteId: 'quote', customerId: 'customer' }, numbered: { number: 'invoiceNumber', date: 'invoiceDate' }, lines: { table: 'invoice_item', parent: 'invoiceId', refs: { productId: 'product' } } },
];
/** The business settings are one record with this id on every PC. */
export const SETTINGS_ID = 'seller_settings';
/** Columns that stay on each PC: its own row numbers and sync stamps, and the logo, which is a file in that PC's own logos folder. */
const LOCAL_COLUMNS = new Set(['id', 'syncId', 'syncUpdatedAt', 'logoPath']);
/** The letters a PC that joins can get, in order (#385): B to Z without I, L and O, which read like 1 and 0 in a number. */
export const NUMBER_LETTERS = 'BCDEFGHJKMNPQRSTUVWXYZ';
/** Shown on the Sync screen when a customer's details could not be put on their quotes and invoices (#506); never names the customer. */
export const REFRESH_PROBLEM = "A customer's details could not be put on their quotes and invoices: check their province and postal code on the Customers screen, then save the customer again. Everything else was copied.";
/** Thrown inside one record's savepoint when it points at something this PC does not have yet; the record is tried again next round. */
class Waiting extends Error {}
/** Thrown for a record whose time is not in sync's one format (#417): it is not copied, and the Sync screen lists it. */
class BadTime extends Error {}

/** All SQL of live sync (#383): what this PC holds, the records to send, and applying what another PC sent (newest edit wins). */
export class SyncRepository extends BaseRepository {
  private readonly columnCache = new Map<string, string[]>();
  /** The replaced edits kept on this PC (#547). */
  readonly replaced: ReplacedEditRepository;
  private digestCache: { conn: BetterSqlite3.Database; changes: number; value: Record<string, string> } | null = null;

  /**
   * @param database the open database
   * @param refresh puts this PC's current customer details on all quotes and invoices of the customers given (#414); called inside the
   *   transaction that applied a customer or document of theirs, so the records and the details are saved together
   */
  constructor(database: Database, private readonly refresh: (customerIds: number[]) => void = () => undefined) { super(database); this.replaced = new ReplacedEditRepository(database); }

  /**
   * @param name a kind's name as another PC sent it
   * @returns that kind, or undefined when it is not one this version syncs
   */
  kind(name: unknown): SyncKind | undefined { return SYNC_KINDS.find(k => k.name === name); }

  /**
   * @param table a table
   * @returns its column names, read once from SQLite
   */
  private columns(table: string): string[] {
    let c = this.columnCache.get(table);
    if (!c) { c = (this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(x => x.name); this.columnCache.set(table, c); }
    return c;
  }

  /**
   * @param kind a kind
   * @returns its records as [syncId, last changed] in this PC's creation order, and its deletions as [syncId, deleted time]
   */
  versions(kind: SyncKind): { rows: Stamp[]; tombs: Stamp[] } {
    if (kind.name === SETTINGS_ID) return { rows: [[SETTINGS_ID, (this.db.prepare('SELECT syncUpdatedAt FROM seller_settings WHERE id = 1').get() as { syncUpdatedAt: string }).syncUpdatedAt]], tombs: [] };
    const rows = (this.db.prepare(`SELECT syncId, syncUpdatedAt FROM ${kind.name} ORDER BY id`).raw().all() as Stamp[]);
    const tombs = (this.db.prepare('SELECT syncId, deletedAt FROM sync_tombstone WHERE tableName = ? ORDER BY syncId').raw().all(kind.name) as Stamp[]);
    return { rows, tombs };
  }

  /**
   * @param kind a kind
   * @returns what this PC holds of it, by syncId
   */
  holdings(kind: SyncKind): Holdings {
    const v = this.versions(kind);
    return { rows: new Map(v.rows), tombs: new Map(v.tombs), hashes: this.contentHashes(kind) };
  }

  /**
   * A fingerprint per kind of everything this PC holds, so two PCs see at once which kinds differ. Re-read only after a change.
   * @returns kind name to a SHA-256 of its sorted records and deletions
   */
  digests(): Record<string, string> {
    const changes = (this.db.prepare('SELECT total_changes() AS n').get() as { n: number }).n;
    if (this.digestCache && this.digestCache.conn === this.db && this.digestCache.changes === changes) return this.digestCache.value;
    const value: Record<string, string> = {};
    const sorted = (s: Stamp[]) => [...s].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    for (const k of SYNC_KINDS) {
      const v = this.versions(k);
      const h = createHash('sha256');
      if (k.name === SETTINGS_ID) h.update(`${this.settingsContent()}\n`);   // the wording too, not only its time: equal times with different wording must show as different (#458)
      const hashes = this.contentHashes(k);
      for (const [id, at] of sorted(v.rows)) h.update(`${id} ${at} ${hashes.get(id) ?? ''}\n`);   // the content too: equal times with different content must show as different (#536)
      h.update('#\n');
      for (const [id, at] of sorted(v.tombs)) h.update(`${id} ${at}\n`);
      value[k.name] = h.digest('hex');
    }
    this.digestCache = { conn: this.db, changes, value };
    return value;
  }

  /**
   * @returns this PC's shared business settings as one text (all but the local columns), so two PCs can tell when their wording differs
   */
  private settingsContent(): string {
    const row = this.db.prepare('SELECT * FROM seller_settings WHERE id = 1').get() as Record<string, unknown>;
    return JSON.stringify(this.columns('seller_settings').filter(c => !LOCAL_COLUMNS.has(c)).sort().map(c => [c, row[c]]));
  }

  /**
   * @returns how many customers, products, materials, quotes and invoices this PC holds
   */
  counts(): { customers: number; products: number; materials: number; quotes: number; invoices: number } {
    return this.db.prepare(`SELECT (SELECT COUNT(*) FROM customer) AS customers, (SELECT COUNT(*) FROM product) AS products,
      (SELECT COUNT(*) FROM material) AS materials, (SELECT COUNT(*) FROM quote) AS quotes, (SELECT COUNT(*) FROM invoice) AS invoices`).get() as ReturnType<SyncRepository['counts']>;
  }

  /**
   * The records to send to another PC, with references as syncIds and lines inside their parent.
   * @param kind a kind
   * @param ids the syncIds asked for (unknown ones are left out)
   * @returns the records, in this PC's creation order
   */
  records(kind: SyncKind, ids: string[]): SyncRecord[] {
    if (kind.name === SETTINGS_ID) {
      const row = this.db.prepare('SELECT * FROM seller_settings WHERE id = 1').get() as Record<string, unknown>;
      return ids.includes(SETTINGS_ID) ? [{ id: SETTINGS_ID, at: String(row.syncUpdatedAt), row: this.exportRow(kind.name, {}, row) }] : [];
    }
    const pick = this.db.prepare(`SELECT * FROM ${kind.name} WHERE syncId = ?`);
    const found = ids.map(id => pick.get(id) as Record<string, unknown> | undefined).filter((r): r is Record<string, unknown> => !!r).sort((a, b) => Number(a.id) - Number(b.id));
    return found.map(r => {
      const rec = this.recordOf(kind, r);
      const base = this.receivedAt(kind.name, rec.id);
      if (base) rec.base = base;   // the version this PC last got for it: the other PC tells a clash from taking turns (#547)
      return rec;
    });
  }

  /**
   * @param kind the record's kind (not the business settings)
   * @param r the record's row as stored
   * @returns the record as it travels, with its lines
   */
  private recordOf(kind: SyncKind, r: Record<string, unknown>): SyncRecord {
    const rec: SyncRecord = { id: String(r.syncId), at: String(r.syncUpdatedAt), row: this.exportRow(kind.name, kind.refs, r) };
    const l = kind.lines;
    if (l) rec.lines = (this.db.prepare(`SELECT * FROM ${l.table} WHERE ${l.parent} = ? ORDER BY id`).all(r.id) as Record<string, unknown>[]).map(x => this.exportRow(l.table, l.refs, x, l.parent));
    return rec;
  }

  /**
   * @param rec a record as it travels
   * @returns the first 16 hex digits of a SHA-256 of its values and lines (not its time, and not the customer details copied onto a document), the same on every PC that holds the same content (#536)
   */
  private contentHash(rec: { row: Record<string, SyncValue>; lines?: Record<string, SyncValue>[] }): string {
    const { customerSnapshot: _derived, ...row } = rec.row;   // the customer's details are put on a document again by each PC (#414), possibly in another key order: not content
    return createHash('sha256').update(JSON.stringify([row, rec.lines ?? null])).digest('hex').slice(0, 16);   // 64 bits is plenty to pick a winner, and keeps the list of versions small
  }

  /**
   * @param kind a kind
   * @returns the content hash of each record this PC holds, by syncId; empty for the business settings, which have their own rule (#458)
   */
  contentHashes(kind: SyncKind): Map<string, string> {
    const out = new Map<string, string>();
    if (kind.name === SETTINGS_ID) return out;
    for (const r of this.db.prepare(`SELECT * FROM ${kind.name} ORDER BY id`).all() as Record<string, unknown>[]) out.set(String(r.syncId), this.contentHash(this.recordOf(kind, r)));
    return out;
  }

  /**
   * One row as it travels: local columns left out, references turned into the syncId of what they point at.
   * @param table the row's table
   * @param refs its reference columns
   * @param raw the row as stored
   * @param parent the parent column of a line, which is left out (the line travels inside its parent)
   * @returns the values to send
   */
  private exportRow(table: string, refs: Record<string, string>, raw: Record<string, unknown>, parent?: string): Record<string, SyncValue> {
    const out: Record<string, SyncValue> = {};
    for (const c of this.columns(table)) {
      if (LOCAL_COLUMNS.has(c) || c === parent) continue;
      const v = raw[c] as SyncValue;
      out[c] = c in refs && v !== null ? (this.db.prepare(`SELECT syncId FROM ${refs[c]} WHERE id = ?`).get(v) as { syncId: string }).syncId : v;
    }
    return out;
  }

  /**
   * Turns travelling values back into this PC's columns. Only this PC's own column names are ever used in SQL.
   * @param table the target table
   * @param refs its reference columns
   * @param src the values another PC sent
   * @param parent the parent column of a line, filled in by the caller
   * @returns the columns and values to write
   * @throws Waiting when a reference points at a record this PC does not have yet; Error when a value is missing or of the wrong type
   */
  private importRow(table: string, refs: Record<string, string>, src: unknown, parent?: string): { cols: string[]; vals: SyncValue[] } {
    if (typeof src !== 'object' || src === null || Array.isArray(src)) throw new Error('bad record');
    const cols = this.columns(table).filter(c => !LOCAL_COLUMNS.has(c) && c !== parent);
    const vals = cols.map(c => {
      const v = (src as Record<string, unknown>)[c];
      if (!(v === null || typeof v === 'string' || typeof v === 'number')) throw new Error('bad record');
      if (!(c in refs) || v === null) return v;
      const hit = this.db.prepare(`SELECT id FROM ${refs[c]} WHERE syncId = ?`).get(v) as { id: number } | undefined;
      if (!hit) throw new Waiting();
      return hit.id;
    });
    return { cols, vals };
  }

  /**
   * Applies records another PC sent, each in its own savepoint inside one transaction: newest edit wins, a later deletion here wins,
   * and a record that points at something not here yet waits for the next round. A record whose time is not in sync's one format is refused (#417).
   * Then, in the same transaction, the quotes and invoices of every customer that arrived, or whose quote or invoice arrived, get this PC's
   * current customer details (owner decision on #414).
   * @param kind their kind
   * @param records what the other PC sent
   * @param fromMain true when the records come from the main PC and are business settings: they replace this PC's copy whatever the times say (#458)
   * @param from the name of the PC the records come from, kept with a replaced edit (#547)
   * @returns what was applied, what waits, and problems in plain words (numbers only, never names)
   */
  apply(kind: SyncKind, records: unknown[], fromMain = false, from = 'another PC'): ApplyResult {
    const res: ApplyResult = { applied: 0, waiting: 0, problems: [] };
    const customers = new Set<number>();
    this.database.transaction(() => {
      for (const r of records) {
        try { if (this.database.transaction(() => this.applyOne(kind, r, customers, fromMain, from))) res.applied++; }
        catch (e) {
          if (e instanceof Waiting) res.waiting++;
          else res.problems.push(problemText(kind, r, e));
        }
      }
      // One customer whose details cannot be put on their documents (an imported province that is not in the list, #506) must not undo the
      // records just applied: each customer in its own savepoint, and one plain problem is listed.
      let skipped = false;
      for (const c of customers) { try { this.database.transaction(() => this.refresh([c])); } catch { skipped = true; } }
      if (skipped) res.problems.push(REFRESH_PROBLEM);
    });
    return res;
  }

  /**
   * Applies one record (see apply).
   * @param kind its kind
   * @param r the record as sent
   * @param customers collects the customer this record is or points at, once it is applied, for the refresh (#414)
   * @param fromMain true for the main PC's business settings: taken whatever the times say, unless they are already the same (#458)
   * @param from the name of the PC the record comes from (#547)
   * @returns true when this PC's data changed
   */
  private applyOne(kind: SyncKind, r: unknown, customers: Set<number>, fromMain = false, from = 'another PC'): boolean {
    const rec = r as SyncRecord;
    if (typeof rec !== 'object' || rec === null || typeof rec.id !== 'string' || rec.id.length > 64) throw new Error('bad record');
    if (!isSyncTime(rec.at)) throw new BadTime();
    if (kind.name === SETTINGS_ID) {
      const { cols, vals } = this.importRow(kind.name, {}, rec.row);
      if (fromMain) {
        const mine = this.db.prepare('SELECT * FROM seller_settings WHERE id = 1').get() as Record<string, unknown>;
        if (mine.syncUpdatedAt === rec.at && cols.every((c, i) => mine[c] === vals[i])) return false;   // already the same: nothing to do
        // The settings trigger re-stamps a change that leaves the time as it was (the 1970 tie, #453); moving the time first stops that, so the copy keeps the main PC's time.
        this.db.prepare("UPDATE seller_settings SET syncUpdatedAt = '' WHERE id = 1").run();
      } else if (!isNewer(this.versions(kind).rows[0][1], rec.at)) return false;
      this.db.prepare(`UPDATE seller_settings SET ${cols.map(c => `${c} = ?`).join(', ')}, syncUpdatedAt = ? WHERE id = 1`).run(...vals, rec.at);
      return true;
    }
    const t = kind.name;
    const tomb = this.db.prepare('SELECT deletedAt FROM sync_tombstone WHERE tableName = ? AND syncId = ?').get(t, rec.id) as { deletedAt: string } | undefined;
    const local = this.db.prepare(`SELECT id, syncUpdatedAt FROM ${t} WHERE syncId = ?`).get(rec.id) as { id: number; syncUpdatedAt: string } | undefined;
    if (!isNewer(tomb?.deletedAt, rec.at)) return false;
    let held: string | undefined, incoming: string | undefined;
    if (local && local.syncUpdatedAt === rec.at) {   // the same time on both PCs: the content decides, the same way on every PC (#536)
      held = this.contentHash(this.recordOf(kind, this.db.prepare(`SELECT * FROM ${t} WHERE id = ?`).get(local.id) as Record<string, unknown>));
      incoming = this.contentHash(rec);
    }
    if (!isNewer(local?.syncUpdatedAt, rec.at, held, incoming)) return false;
    const { cols, vals } = this.importRow(t, kind.refs, rec.row);
    const replacedPaid = t === 'invoice' && local ? this.paidBefore(local.id, vals[cols.indexOf('paymentMade')]) : null;
    const tracked = (REPLACEABLE as readonly string[]).includes(t);
    // A clash: this PC's own unseen edit is about to be replaced by a version its sender made without seeing it. A lower amount paid is flagged
    // on the invoice already (#513) and is not listed twice (#547 requirement 7).
    const lost = tracked && local && replacedPaid === null && isClash(local.syncUpdatedAt, this.receivedAt(t, rec.id), isSyncTime(rec.base) ? rec.base : '')
      ? this.lostFields(kind, rec) : [];
    const lostLabel = lost.length > 0 && local ? this.labelOf(t, local.id) : '';   // the name before the incoming version replaces it
    let at = rec.at;
    if (kind.numbered) at = this.settleNumber(t, kind.numbered, cols, vals, rec);
    if (kind.uniqueName) {
      // Two PCs added the same unit name: every PC keeps the one with the smaller syncId, so all end up with the same list.
      const clash = this.db.prepare(`SELECT id, syncId FROM ${t} WHERE name = ? AND syncId <> ?`).get(vals[cols.indexOf('name')], rec.id) as { id: number; syncId: string } | undefined;
      if (clash && rec.id > clash.syncId) return false;
      if (clash) this.db.prepare(`DELETE FROM ${t} WHERE id = ?`).run(clash.id);
    }
    let id: number;
    if (local) { this.db.prepare(`UPDATE ${t} SET ${cols.map(c => `${c} = ?`).join(', ')}, syncUpdatedAt = ? WHERE id = ?`).run(...vals, at, local.id); id = local.id; }
    else id = Number(this.db.prepare(`INSERT INTO ${t} (${cols.join(', ')}, syncId, syncUpdatedAt) VALUES (${cols.map(() => '?').join(', ')}, ?, ?)`).run(...vals, rec.id, at).lastInsertRowid);
    if (lost.length > 0) this.replaced.add({ tableName: t, syncId: rec.id, label: lostLabel, byPc: from, fields: lost });
    if (replacedPaid !== null) this.db.prepare('INSERT OR REPLACE INTO invoice_sync_check (invoiceId, keptPaid, replacedPaid, flaggedAt) VALUES (?, ?, ?, ?)')
      .run(id, String(vals[cols.indexOf('paymentMade')]), replacedPaid, new Date().toISOString());
    const l = kind.lines;
    if (l) {
      if (!Array.isArray(rec.lines)) throw new Error('bad record');
      this.db.prepare(`DELETE FROM ${l.table} WHERE ${l.parent} = ?`).run(id);
      for (const line of rec.lines) {
        const v = this.importRow(l.table, l.refs, line, l.parent);
        this.db.prepare(`INSERT INTO ${l.table} (${l.parent}, ${v.cols.join(', ')}) VALUES (?, ${v.cols.map(() => '?').join(', ')})`).run(id, ...v.vals);
      }
      // The line triggers moved the time to now: put the sender's time back. Only when it moved: setting the same time would fire the
      // update trigger, which then stamps "now" (it treats an unchanged time as an edit by the app).
      this.db.prepare(`UPDATE ${t} SET syncUpdatedAt = ? WHERE id = ? AND syncUpdatedAt <> ?`).run(at, id, at);
    }
    if (tracked) this.db.prepare('INSERT OR REPLACE INTO sync_received (tableName, syncId, at) VALUES (?, ?, ?)').run(t, rec.id, at);
    const customer = t === 'customer' ? id : kind.refs.customerId ? vals[cols.indexOf('customerId')] : null;
    if (typeof customer === 'number') customers.add(customer);
    return true;
  }

  /**
   * @param t a table
   * @param syncId a record's syncId
   * @returns the version time this PC last got from another PC for that record, or '' when it never did (#547)
   */
  private receivedAt(t: string, syncId: string): string {
    return (this.db.prepare('SELECT at FROM sync_received WHERE tableName = ? AND syncId = ?').get(t, syncId) as { at: string } | undefined)?.at ?? '';
  }

  /**
   * Removes what this PC remembers about versions of records it no longer has (#547). Safe to run at every start.
   * @returns how many rows were removed
   */
  sweepReceived(): number {
    let n = 0;
    for (const t of REPLACEABLE) n += this.db.prepare(`DELETE FROM sync_received WHERE tableName = ? AND syncId NOT IN (SELECT syncId FROM ${t})`).run(t).changes;
    return n + this.db.prepare(`DELETE FROM sync_received WHERE tableName NOT IN (${REPLACEABLE.map(() => '?').join(', ')})`).run(...REPLACEABLE).changes;
  }

  /**
   * @param t the table
   * @param id this PC's row id
   * @returns the record's name in words, such as "Customer Thandi Nkosi" or "Quote QT-000125"
   */
  private labelOf(t: string, id: number): string {
    const [word, column] = LABELS[t];
    const v = (this.db.prepare(`SELECT ${column} AS v FROM ${t} WHERE id = ?`).get(id) as { v: string } | undefined)?.v ?? '';
    return `${word} ${v}`.trim();
  }

  /**
   * What differs between the version held here and the one that arrives, in plain words (#547). Called before the incoming record is written.
   * References are shown as the name or number of what they point at; this PC's own quiet refreshes are not an edit.
   * @param kind the record's kind
   * @param rec the incoming record
   * @returns one entry per differing field (a quote's or invoice's lines count as one field); empty when the content is the same
   */
  private lostFields(kind: SyncKind, rec: SyncRecord): LostField[] {
    const mine = this.records(kind, [rec.id])[0];
    if (!mine) return [];
    const show = (refs: Record<string, string>, c: string, v: unknown): string => {
      if (v === null || v === undefined) return '';
      if (c in refs) return this.nameOfRef(refs[c], String(v));
      return String(v).slice(0, MAX_VALUE);
    };
    const out: LostField[] = [];
    for (const c of Object.keys(mine.row).sort()) {
      if (NOT_AN_EDIT.has(c)) continue;
      const lost = show(kind.refs, c, mine.row[c]), kept = show(kind.refs, c, rec.row?.[c]);
      if (lost !== kept) out.push({ name: plainName(c), lost, kept });
    }
    const l = kind.lines;
    if (l) {
      const text = (lines: Record<string, SyncValue>[] | undefined): string => (Array.isArray(lines) ? lines : []).map(x =>
        Object.keys(x).sort().map(c => show(l.refs, c, x[c])).filter(v => v !== '').join(' · ')).join('\n').slice(0, MAX_VALUE * 5);
      const lost = text(mine.lines), kept = text(rec.lines);
      if (lost !== kept) out.push({ name: 'Lines', lost, kept });
    }
    return out;
  }

  /**
   * @param table the table a reference points at
   * @param syncId the syncId it holds
   * @returns the name or number of that record, or an empty text when this PC does not have it
   */
  private nameOfRef(table: string, syncId: string): string {
    const column = LABELS[table]?.[1];
    if (!column) return '';
    return (this.db.prepare(`SELECT ${column} AS v FROM ${table} WHERE syncId = ?`).get(syncId) as { v: string } | undefined)?.v ?? '';
  }

  /**
   * Decides whether an incoming invoice replaces a higher amount paid (#513, owner decision: sync stays newest-wins, but never silently).
   * @param invoiceId this PC's invoice that is about to be overwritten
   * @param incoming the amount paid on the incoming record
   * @returns the amount paid this PC had, when the incoming amount is lower; otherwise null
   */
  private paidBefore(invoiceId: number, incoming: SyncValue | undefined): string | null {
    const mine = (this.db.prepare('SELECT paymentMade FROM invoice WHERE id = ?').get(invoiceId) as { paymentMade: string }).paymentMade;
    try { return Money.of(String(incoming)).lt(Money.of(mine)) ? mine : null; } catch { return null; }
  }

  /**
   * Two different documents with the same number (#497, owner decision 26 Dec 2026: nothing may be lost): the older one (by its date, then the
   * smaller syncId) keeps the number and the other gets the next free "<number>-2", "-3" and so on. Every PC takes the same decision, and the
   * change travels as a newer edit of the document that was renamed, so all PCs end with the same numbers.
   * @param t the table (quote or invoice)
   * @param n its number and date columns
   * @param cols the columns of the incoming record, as importRow gave them
   * @param vals the incoming values; the number is changed here when the incoming document is the one renamed
   * @param rec the incoming record
   * @returns the time to store the incoming record with: its own, or a newer one when it was renamed here so the new number travels back
   */
  private settleNumber(t: string, n: NumberColumns, cols: string[], vals: SyncValue[], rec: SyncRecord): string {
    const ni = cols.indexOf(n.number), di = cols.indexOf(n.date);
    const clash = this.db.prepare(`SELECT id, syncId, ${n.date} AS d FROM ${t} WHERE ${n.number} = ? AND syncId <> ?`).get(vals[ni], rec.id) as { id: number; syncId: string; d: string } | undefined;
    if (!clash) return rec.at;
    const theirs = String(vals[di]);
    const incomingIsOlder = theirs < clash.d || (theirs === clash.d && rec.id < clash.syncId);
    if (incomingIsOlder) {   // the document held here is renamed; its update trigger stamps it "now", so the new number travels
      this.db.prepare(`UPDATE ${t} SET ${n.number} = ? WHERE id = ?`).run(this.freeNumber(t, n.number, String(vals[ni])), clash.id);
      return rec.at;
    }
    vals[ni] = this.freeNumber(t, n.number, String(vals[ni]));
    return new Date(Math.max(Date.now(), Date.parse(rec.at) + 1)).toISOString();   // newer than the sender's copy, so the sender takes the new number
  }

  /**
   * @param t the table
   * @param column its number column
   * @param base a number that is taken
   * @returns "<base>-2", or the first "<base>-k" (k from 2) that no document of this PC has
   */
  private freeNumber(t: string, column: string, base: string): string {
    const taken = this.db.prepare(`SELECT 1 FROM ${t} WHERE ${column} = ?`);
    for (let k = 2; ; k++) if (!taken.get(`${base}-${k}`)) return `${base}-${k}`;
  }

  /**
   * Applies deletions another PC made, keeping their original time. Only kinds the app itself can delete (the unit lists) accept them.
   * @param kind their kind
   * @param deletions [syncId, deleted time] pairs already checked by deletionsToApply
   * @returns how many records were removed here
   */
  applyDeletions(kind: SyncKind, deletions: Stamp[]): number {
    if (!kind.deletable) return 0;
    let removed = 0;
    this.database.transaction(() => {
      for (const [id, at] of deletions) {
        if (typeof id !== 'string' || id.length > 64 || !isSyncTime(at)) continue;   // a deletion with a time in another format is ignored (#417)
        removed += this.db.prepare(`DELETE FROM ${kind.name} WHERE syncId = ?`).run(id).changes;
        this.db.prepare('INSERT OR REPLACE INTO sync_tombstone (tableName, syncId, deletedAt) VALUES (?, ?, ?)').run(kind.name, id, at);
      }
    });
    return removed;
  }

  /**
   * Gets this PC ready to join a group (#497, owner decision 26 Dec 2026: joining is additive). A PC with any customer, product, material, quote
   * or invoice of its own keeps all of it, and its unit lists too, and shares it with the group. A PC with none of those is empty but for its
   * default unit lists, so it starts clean and takes the group's lists as they are. Either way sync's own bookkeeping starts again: the list of
   * PCs and the remembered deletions of an earlier group. The business settings keep their values but lose their time, so the main PC's settings
   * replace them (#458; the backup made before joining holds the old ones). The number counters start again: the PC gets a new letter, and a
   * number already in use is skipped.
   */
  prepareForJoin(): void {
    this.database.transaction(() => {
      const c = this.counts();
      const empty = c.customers + c.products + c.materials + c.quotes + c.invoices === 0;
      for (const t of empty ? ['production_unit', 'material_unit', 'sync_pc', 'sync_tombstone'] : ['sync_pc', 'sync_tombstone']) this.db.prepare(`DELETE FROM ${t}`).run();
      this.db.prepare("UPDATE seller_settings SET syncUpdatedAt = '' WHERE id = 1").run();
      this.db.prepare('UPDATE sequence SET value = 0').run();
    });
  }

  /**
   * The sync id of one record, which is the same on every PC (the numeric id is not): what the record edit lock is keyed by (#546).
   * @param kind the kind of record
   * @param id this PC's id of the record
   * @returns its sync id, or null when there is no such record here
   */
  syncIdOf(kind: SyncKind, id: number): string | null {
    const row = this.db.prepare(`SELECT syncId FROM ${kind.name} WHERE id = ?`).get(id) as { syncId: string } | undefined;
    return row?.syncId ?? null;
  }

  /**
   * Lists this PC in the group (the PC that starts a group). A letter another PC already holds is left as it is.
   * @param pcId this PC's id
   * @param letter its number letter ('' for none)
   * @param name its name, shown on the other PCs
   */
  register(pcId: string, letter: string, name: string): void {
    this.db.prepare("INSERT OR IGNORE INTO sync_pc (syncId, letter, name, joinedAt) VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))").run(pcId, letter, name.slice(0, 64));
  }

  /**
   * Gives a PC that joins through this PC its number letter (#385): the first letter no PC of the group holds and no number in the data
   * uses, so a letter is never reused, even for a PC that is away. Asking again for the same PC gives the same letter.
   * @param pcId the joining PC's id
   * @param name its name
   * @returns the letter, or null when all letters are taken
   */
  letterFor(pcId: string, name: string): string | null {
    return this.database.transaction(() => {
      const known = this.db.prepare('SELECT letter FROM sync_pc WHERE syncId = ?').get(pcId) as { letter: string } | undefined;
      if (known) return known.letter;
      const used = new Set((this.db.prepare(`SELECT letter FROM sync_pc UNION SELECT substr(quoteNumber, 4, 1) FROM quote WHERE quoteNumber GLOB 'QT-[A-Z][0-9]*'
        UNION SELECT substr(invoiceNumber, 5, 1) FROM invoice WHERE invoiceNumber GLOB 'INV-[A-Z][0-9]*'`).raw().all() as [string][]).map(r => r[0]));
      const letter = [...NUMBER_LETTERS].find(l => !used.has(l));
      if (!letter) return null;
      this.register(pcId, letter, name);
      return letter;
    });
  }
}

/**
 * A problem in plain words for the Sync screen: the document number when there is one, never a customer's name.
 * @param kind the record's kind
 * @param r the record as sent
 * @param e what went wrong
 * @returns the message
 */
function problemText(kind: SyncKind, r: unknown, e: unknown): string {
  const row = (r as Partial<SyncRecord> | null)?.row ?? {};
  const what = kind.name === 'quote' ? `Quote ${String(row.quoteNumber ?? '')}` : kind.name === 'invoice' ? `Invoice ${String(row.invoiceNumber ?? '')}`
    : kind.name === 'sync_pc' ? `The PC with letter ${String(row.letter ?? '')}` : `A ${kind.name.replace('_', ' ')}`;
  if (e instanceof BadTime) return `${what} was not copied: its time of last change is not a valid date and time.`;
  return /UNIQUE/.test(String((e as Error)?.message)) ? `${what} was not copied: this PC already has a different one with the same number or name.` : `${what} could not be copied.`;
}

/**
 * @param column a column name such as "customerPhone"
 * @returns it in words, such as "Customer phone"
 */
function plainName(column: string): string {
  const words = column.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
