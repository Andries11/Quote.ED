import { BaseRepository } from './BaseRepository';
import type { Database } from '../infra/Database';

/** The two numbered documents: their counter, table, number column and printed prefix. */
const DOCUMENTS = { quote: { table: 'quote', column: 'quoteNumber', prefix: 'QT-' }, invoice: { table: 'invoice', column: 'invoiceNumber', prefix: 'INV-' } } as const;

/** Atomic document counters (spec §7). SQLite serialises writers, so UPDATE-then-SELECT cannot hand out a duplicate. */
export class SequenceRepository extends BaseRepository {
  /**
   * @param database the open database
   * @param letter the letter this PC puts in its numbers ('' for none: the first PC of a sync group, or a PC on its own) (#385)
   */
  constructor(database: Database, private readonly letter: () => string = () => '') { super(database); }

  /**
   * Hands out the next document number with this PC's letter: QT-000124 without a letter, QT-B000001 with one (#385). It never hands out
   * a number that is already in the data, so numbers another PC sent back, or numbers made before a backup was restored, are skipped.
   * Call inside the transaction that saves the document.
   * @param name which document
   * @returns the number, for example "QT-B000001"
   */
  nextNumber(name: 'quote' | 'invoice'): string {
    const d = DOCUMENTS[name];
    const prefix = `${d.prefix}${this.letter()}`;
    const from = prefix.length + 1;
    const used = (this.db.prepare(`SELECT MAX(CAST(substr(${d.column}, ?) AS INTEGER)) AS n FROM ${d.table} WHERE ${d.column} GLOB ? AND substr(${d.column}, ?) NOT GLOB '*[^0-9]*'`)
      .get(from, `${prefix}[0-9]*`, from) as { n: number | null }).n ?? 0;
    this.db.prepare('UPDATE sequence SET value = MAX(value, ?) + 1 WHERE name = ?').run(used, name);
    const value = (this.db.prepare('SELECT value FROM sequence WHERE name = ?').get(name) as { value: number }).value;
    return `${prefix}${String(value).padStart(6, '0')}`;
  }
}
