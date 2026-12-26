# Database change policy

Several app versions can meet the same data: updates, rollbacks, restored old backups, different machines. These rules keep customer and invoice data safe. They come from ticket #30 and are enforced by `tests/migrationPolicy.test.ts`.

1. **Additive first.** A release adds columns or tables. It does not rename or delete existing ones, so an older app can usually ignore the additions and a one-version rollback stays mostly safe. (Test: no migration after the first may contain `DROP TABLE`, `DROP COLUMN` or `RENAME`.)
2. **Remove in two steps.** Stop using a column or table in one release; drop it in a later one. A destructive migration needs the owner's written approval in the PR and its version added to `OWNER_APPROVED_DESTRUCTIVE` in the policy test.
3. **Every migration ships with a data test.** Build a real database in the PREVIOUS layout with rows in every table (`databaseAtVersion` in `tests/migrationHarness.ts`), run the migration, and assert nothing was lost or changed with `lostData`. Expected values come from the data you put in, never from the migration's output.
4. **Never edit a released migration; only append.** `tests/fixtures/released-migrations.json` holds each released migration's SHA-256. A new migration's checksum is added in the same PR.
5. **An older app refuses newer data** and leaves the file untouched (#29, `Database.open`).
6. **The pre-migration safety backup is made fresh before every upgrade** (`<db>.pre-migration-v<N>.bak`, written to a temp name, flushed, then renamed over any older copy, #520); the harness test checks it exists. All pending migrations run in one transaction, all or nothing (#521).
7. **Call out database changes in the changelog**, so a rollback decision is informed.

**PR checklist for any change to `src/infra/migrations.ts`:** new migration appended (not edited); its checksum added to the fixture; a data-preservation test using the harness; no drop/rename (or owner approval recorded); changelog line.

## Identity mark (`application_id`, tickets #81 and #126)
The database file carries SQLite's `application_id` 0x4C514453 ("LQDS"), set in the file header, so it is not a schema change and needs no migration. It is an **unconditional marker**: a non-zero id that is not ours is always refused ("not a Leather Quoting database"), and the file is left untouched. Files from before the mark have id 0 and our `seller_settings` table: they are accepted and stamped on first open. The check runs before the newer-version check, so a foreign file is not reported as "newer". Pinned by `tests/databaseIdentity.test.ts` and `tests/databaseIdentityLegacy.test.ts`.

## Migration 12: sync ids (ticket #381)
Adds `syncId` and `syncUpdatedAt` to nine tables, and a `sync_tombstone` table, all additive. Triggers fill them, so no repository code changes. Existing rows get the epoch time, so any real edit wins under "newest edit wins". Tested by `tests/migrationSyncIds.test.ts`.

## Migration 14: no deletion records for lines (ticket #407)
Drops the three delete triggers that migration 12 put on `quote_item`, `invoice_item` and `product_material`. Every save replaces all lines, so they filled `sync_tombstone` without limit. Lines move together with their quote, invoice or product during sync, so they need no deletion record. No table, column or row changes; line records already stored are removed by the app at start (`TombstoneRepository`). Tested by `tests/lineTombstones.test.ts`.

## Migration 15: material units and business settings sync; lines mark their parent (ticket #383)
Adds `syncId`/`syncUpdatedAt` and the usual triggers to `material_unit` (it arrived in 13, after 12), and `syncUpdatedAt` to `seller_settings`. A line insert or delete moves its quote's, invoice's or product's time, because sync sends lines inside their parent. The settings time moves only when a shared value changes (never for the logo, which is each PC's own file): a later migration that adds a settings column must re-create `seller_settings_sync_update` (`tests/migrationSyncParts.test.ts` M6 fails otherwise). Additive only. Design: `docs/SYNC.md`.

## Migration 16: the PCs of a sync group (ticket #385)
Adds the `sync_pc` table (letter, name, joined time; synced like the other lists), so every PC knows which number letters are taken, also while a PC is away. One letter per PC (`UNIQUE`). Additive only. Tested by `tests/migrationSyncPcs.test.ts`.

## Migration 17: new customer details on a document are not an edit of it (ticket #414)
Re-creates `quote_sync_update` and `invoice_sync_update`: a document's sync time moves only when a column other than the id, the sync columns and `customerSnapshot` really changes. A customer edit puts the new details on all their documents (#376); before 17 that made them "newest", and the next sync replaced a payment recorded on another PC. Owner decision on #414 (refresh quietly): each PC puts its own current customer details on its documents when a customer or document arrives (`SyncRepository.apply`, in the same transaction). A later migration that adds a quote or invoice column must re-create these triggers (`tests/migrationQuietRefresh.test.ts` Q3 fails otherwise). No table, column or row changes.

## Migration 18: flag an invoice whose amount paid sync lowered (ticket #513)
Adds one table, `invoice_sync_check` (invoice, the amount kept, the amount replaced, when flagged). It is local to each PC: no sync columns, no triggers, and it is not synced. When sync replaces an invoice with a version that has a LOWER amount paid, the invoice is flagged and its screen says so until the person presses "I have checked". Rows go when their invoice is deleted (`ON DELETE CASCADE`). Additive only; an older app ignores the table. Test: `tests/syncPaymentFlag.test.ts`.

## Migration 19: the payments of an invoice, one by one (ticket #178)
Adds one column, `invoice.payments` (JSON list of date, amount, method, note; default `[]`), and re-creates `invoice_sync_update` so a change to it moves the invoice's sync time. Additive only, so an older app ignores it. An invoice that already had an amount paid keeps it and shows `[]` until its list is first changed; then the old total becomes one "Earlier payments" entry (`InvoiceService.changePayments`). The list travels with its invoice in sync (newest invoice edit wins, like the amount paid). Tested by `tests/migrationPayments.test.ts` and `tests/invoicePayments.test.ts`. The printed PDF still shows only the total "Payment Made" (a payments table on the PDF is not part of #178).

## Migration 20: replaced edits (ticket #547)
Adds three tables, all additive and kept on each PC only (no sync columns, no triggers): `sync_received` (the version time this PC last got from another PC per record, seeded from today's `syncUpdatedAt` of customers, products, materials, quotes and invoices so an update makes no false clash), `replaced_edit` (the version that lost a clash, capped by the app at the newest 100 and 90 days) and `replaced_edit_note` (one row counting entries the cap dropped). Rollback: an older app ignores the tables; its sync then simply does not send `base`. Tested by `tests/migrationReplacedEdits.test.ts`.
