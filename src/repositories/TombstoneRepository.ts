import { BaseRepository } from './BaseRepository';

/** The tables whose rows move together with their quote, invoice or product during sync, so their deletions need no record (#407). */
export const LINE_TABLES = ['quote_item', 'invoice_item', 'product_material'] as const;

/** The deletion records (`sync_tombstone`) that sync uses to spread deletions between PCs (#381). */
export class TombstoneRepository extends BaseRepository {
  /**
   * Removes the deletion records of lines that v0.6.2 stored on every save (#407). Safe to run at every start.
   * @returns how many records were removed
   */
  removeLineTombstones(): number {
    return this.db.prepare(`DELETE FROM sync_tombstone WHERE tableName IN (${LINE_TABLES.map(() => '?').join(', ')})`).run(...LINE_TABLES).changes;
  }
}
