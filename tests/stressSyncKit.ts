// Shared kit for the stressSync*.test.ts files (Maeve's sync data-loss sweep). Not a test. Several PCs are several separate in-memory
// databases; the "network" is a JSON round trip between SyncExchange objects. Times are set by hand where an order matters.
import { LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import { SyncRepository, SYNC_KINDS } from '../src/repositories/SyncRepository';
import { SyncExchange, type PullResult } from '../src/services/SyncExchange';
import { memoryApp } from './helpers';

/** One PC: its app, its sync data and its side of the exchange; `clock` is the time it tells the others. */
export function pc(name = 'PC', now: () => number = Date.now, starter = false) {
  const app = memoryApp();
  const repo = new SyncRepository(app.database, ids => app.customerService.refreshDocumentsOf(ids));
  return { name, app, repo, ex: new SyncExchange(repo, LATEST_SCHEMA_VERSION, '0.7.0', now, () => starter) };
}
export type Pc = ReturnType<typeof pc>;
/** Asks `to` as over the wire: only JSON travels. */
export const via = (to: Pc) => async (q: object) => JSON.parse(JSON.stringify(to.ex.answer(q)));
/** `a` pulls from `b`. */
export const pull = (a: Pc, b: Pc): Promise<PullResult> => a.ex.pullFrom(via(b));
/** Every PC pulls from every other, round after round, until all fingerprints agree. @returns the rounds it took */
export async function converge(pcs: Pc[], max = 8): Promise<number> {
  for (let r = 1; r <= max; r++) {
    for (const a of pcs) for (const b of pcs) if (a !== b) await pull(a, b);
    const d = pcs.map(p => JSON.stringify(p.repo.digests()));
    if (d.every(x => x === d[0])) return r;
  }
  return -1;
}
/** Times 1 ms apart are enough for "later", but explicit stamps keep a test exact. */
export const T = (n: number) => new Date(Date.UTC(2026, 11, 1, 8, 0, 0, 0) + n * 1000).toISOString();
/** Puts an explicit last-changed time on one row (the row's syncId), as another PC's clock would have. */
export function stamp(p: Pc, table: string, syncId: string, at: string) { p.app.database.raw.prepare(`UPDATE ${table} SET syncUpdatedAt = ? WHERE syncId = ?`).run(at, syncId); }
/** @returns the syncId of a row by local id */
export const sid = (p: Pc, table: string, id: number) => (p.app.database.raw.prepare(`SELECT syncId FROM ${table} WHERE id = ?`).get(id) as { syncId: string }).syncId;
/** @returns every row of a table with local ids replaced by syncIds, keyed by syncId: what a PC "holds", comparable across PCs */
export function world(p: Pc) {
  const out: Record<string, unknown> = {};
  for (const k of SYNC_KINDS) {
    if (k.name === 'seller_settings') continue;
    const v = p.repo.versions(k);
    out[k.name] = p.repo.records(k, v.rows.map(r => r[0])).map(r => {
      const row = { ...r.row }; if (typeof row.customerSnapshot === 'string') row.customerSnapshot = JSON.parse(row.customerSnapshot) as never;   // the snapshot is each PC's own refresh: compare its content, not its key order
      return JSON.stringify([r.id, r.at, row, r.lines], (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(x => [x, v[x]])) : v));
    }).sort();
  }
  return out;
}
/** @returns [quoteNumber, finalTotal, status, line count] of every quote of a PC, sorted */
export const quotes = (p: Pc) => p.app.quoteService.search('').map(q => [q.quoteNumber, q.finalTotal, q.status, q.items.length] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1));
/** Money is exact: a document's total must equal the sum of its lines less its discount; checks the stored figures agree with each other. */
export function documentsConsistent(p: Pc): string[] {
  const bad: string[] = [];
  const db = p.app.database.raw;
  for (const [t, i, parent] of [['quote', 'quote_item', 'quoteId'], ['invoice', 'invoice_item', 'invoiceId']] as const) {
    for (const d of db.prepare(`SELECT id, subtotal, discountAmount, finalTotal FROM ${t}`).all() as { id: number; subtotal: string; discountAmount: string; finalTotal: string }[]) {
      const lines = db.prepare(`SELECT lineTotal FROM ${i} WHERE ${parent} = ?`).all(d.id) as { lineTotal: string }[];
      const sum = lines.reduce((s, l) => s + Math.round(Number(l.lineTotal) * 100), 0);
      if (sum !== Math.round(Number(d.subtotal) * 100)) bad.push(`${t} ${d.id}: lines add to ${sum / 100}, subtotal ${d.subtotal}`);
      if (Math.round((Number(d.subtotal) - Number(d.discountAmount)) * 100) !== Math.round(Number(d.finalTotal) * 100)) bad.push(`${t} ${d.id}: total`);
    }
  }
  for (const r of db.prepare('PRAGMA foreign_key_check').all()) bad.push(`foreign key ${JSON.stringify(r)}`);
  return bad;
}
