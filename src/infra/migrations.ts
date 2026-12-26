export interface Migration { version: number; name: string; sql: string }

/**
 * Append-only list of schema migrations. NEVER edit a released migration; add a new one.
 * SCHEMA RULE (spec §3.1): no vat/tax columns. tests/vatExclusion.test.ts enforces it.
 * Money and quantities are TEXT decimal strings to avoid binary float error.
 */
const SYNC_TABLES = ['customer', 'product', 'material', 'product_material', 'quote', 'quote_item', 'invoice', 'invoice_item', 'production_unit'];

/**
 * Builds the SQL of migration 12 (ticket #381): for each syncable table a syncId (random, globally unique) and syncUpdatedAt column,
 * old rows stamped with the epoch so they lose to any real edit, then triggers that keep both current and remember deletions.
 * @returns the migration SQL text.
 */
function syncSql(): string {
  return ['CREATE TABLE sync_tombstone (tableName TEXT NOT NULL, syncId TEXT NOT NULL, deletedAt TEXT NOT NULL, PRIMARY KEY (tableName, syncId));', ...SYNC_TABLES.map(syncSqlFor)].join('\n');
}

/** The business settings every PC of a sync group shares (all but the id, the logo file and the sync time). Fixed as of migration 15. */
const SHARED_SETTINGS = ['businessName', 'contactName', 'phone', 'email', 'address', 'salesPerson', 'bankingDetails', 'defaultTerms', 'defaultNotes', 'currencyCode',
  'defaultExpiryDays', 'defaultPaymentTerms', 'defaultDepositText', 'collectionAddress', 'addressStreet', 'addressSuburb', 'addressCity', 'addressProvince',
  'addressPostalCode', 'bankName', 'bankAccountOwner', 'bankAccountNumber', 'bankAccountType', 'bankBranchCode'];

/** The quote and invoice columns whose change is an edit (#414): all but the id, the sync columns and the customer details. Fixed as of migration 17. */
const DOCUMENT_EDITS = ['customerId', 'status', 'subject', 'discountType', 'discountValue', 'discountAmount', 'subtotal', 'finalTotal', 'currencyCode', 'notes', 'terms',
  'sellerSnapshot', 'createdAt', 'updatedAt'];
const EDITS: Record<string, string[]> = {
  quote: [...DOCUMENT_EDITS, 'quoteNumber', 'quoteDate', 'expiryDate', 'productionValue', 'productionUnit', 'startedAt', 'deliveryMethod'],
  invoice: [...DOCUMENT_EDITS, 'invoiceNumber', 'sourceQuoteId', 'invoiceDate', 'dueDate', 'paymentTerms', 'paymentMade', 'balanceDue'],
};

/** The current time in the format every sync time uses (ISO, milliseconds, UTC), as SQL. */
const SYNC_NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

/**
 * The sync columns and triggers for one table (used by migrations 12 and 15; its output for migration 12 must never change).
 * @param t the table
 * @returns the SQL lines, joined by newlines
 */
function syncSqlFor(t: string): string {
  const id = "lower(hex(randomblob(16)))";
  return [
    `ALTER TABLE ${t} ADD COLUMN syncId TEXT NOT NULL DEFAULT '';`,
    `ALTER TABLE ${t} ADD COLUMN syncUpdatedAt TEXT NOT NULL DEFAULT '';`,
    `UPDATE ${t} SET syncId = ${id}, syncUpdatedAt = '1970-01-01T00:00:00.000Z';`,
    `CREATE UNIQUE INDEX idx_${t}_syncId ON ${t}(syncId);`,
    `CREATE TRIGGER ${t}_sync_insert AFTER INSERT ON ${t} WHEN NEW.syncId = '' BEGIN UPDATE ${t} SET syncId = ${id}, syncUpdatedAt = ${SYNC_NOW} WHERE id = NEW.id; END;`,
    `CREATE TRIGGER ${t}_sync_update AFTER UPDATE ON ${t} WHEN NEW.syncUpdatedAt = OLD.syncUpdatedAt BEGIN UPDATE ${t} SET syncUpdatedAt = ${SYNC_NOW} WHERE id = NEW.id; END;`,
    `CREATE TRIGGER ${t}_sync_delete AFTER DELETE ON ${t} BEGIN INSERT OR REPLACE INTO sync_tombstone (tableName, syncId, deletedAt) VALUES ('${t}', OLD.syncId, ${SYNC_NOW}); END;`,
  ].join('\n');
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial schema',
    sql: `
CREATE TABLE seller_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  businessName TEXT NOT NULL DEFAULT '', contactName TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', logoPath TEXT NOT NULL DEFAULT '',
  salesPerson TEXT NOT NULL DEFAULT '', bankingDetails TEXT NOT NULL DEFAULT '',
  defaultTerms TEXT NOT NULL DEFAULT '', defaultNotes TEXT NOT NULL DEFAULT '',
  currencyCode TEXT NOT NULL DEFAULT 'ZAR', defaultExpiryDays INTEGER NOT NULL DEFAULT 30,
  defaultPaymentTerms TEXT NOT NULL DEFAULT 'Due on receipt', defaultDepositText TEXT NOT NULL DEFAULT ''
);
INSERT INTO seller_settings (id) VALUES (1);

CREATE TABLE customer (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, companyName TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
  billingAddress TEXT NOT NULL DEFAULT '', shippingAddress TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, createdDate TEXT NOT NULL, updatedDate TEXT NOT NULL
);
CREATE INDEX idx_customer_name ON customer(name);

CREATE TABLE product (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  defaultUnitPrice TEXT NOT NULL DEFAULT '0.00', unitLabel TEXT NOT NULL DEFAULT 'each',
  defaultProductionValue TEXT NOT NULL DEFAULT '', defaultProductionUnit TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_product_name ON product(name);

CREATE TABLE material (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  unitOfMeasure TEXT NOT NULL DEFAULT 'unit', currentUnitCost TEXT NOT NULL DEFAULT '0.00',
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE product_material (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  productId INTEGER NOT NULL REFERENCES product(id),
  materialId INTEGER NOT NULL REFERENCES material(id),
  quantityRequired TEXT NOT NULL DEFAULT '1',
  UNIQUE (productId, materialId)
);

CREATE TABLE sequence (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
INSERT INTO sequence (name, value) VALUES ('quote', 0), ('invoice', 0);

CREATE TABLE quote (
  id INTEGER PRIMARY KEY AUTOINCREMENT, quoteNumber TEXT NOT NULL UNIQUE,
  customerId INTEGER REFERENCES customer(id), quoteDate TEXT NOT NULL, expiryDate TEXT,
  status TEXT NOT NULL DEFAULT 'DRAFT', subject TEXT NOT NULL DEFAULT '',
  productionValue TEXT NOT NULL DEFAULT '', productionUnit TEXT NOT NULL DEFAULT '',
  discountType TEXT NOT NULL DEFAULT 'NONE', discountValue TEXT NOT NULL DEFAULT '0.00',
  discountAmount TEXT NOT NULL DEFAULT '0.00', subtotal TEXT NOT NULL DEFAULT '0.00', finalTotal TEXT NOT NULL DEFAULT '0.00',
  currencyCode TEXT NOT NULL DEFAULT 'ZAR', notes TEXT NOT NULL DEFAULT '', terms TEXT NOT NULL DEFAULT '',
  customerSnapshot TEXT, sellerSnapshot TEXT,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE INDEX idx_quote_status ON quote(status);

CREATE TABLE quote_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT, quoteId INTEGER NOT NULL REFERENCES quote(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, productId INTEGER REFERENCES product(id),
  productNameSnapshot TEXT NOT NULL, descriptionSnapshot TEXT NOT NULL DEFAULT '', unitLabelSnapshot TEXT NOT NULL DEFAULT '',
  quantity TEXT NOT NULL, unitPrice TEXT NOT NULL, lineTotal TEXT NOT NULL
);

CREATE TABLE invoice (
  id INTEGER PRIMARY KEY AUTOINCREMENT, invoiceNumber TEXT NOT NULL UNIQUE,
  sourceQuoteId INTEGER NOT NULL UNIQUE REFERENCES quote(id),
  customerId INTEGER REFERENCES customer(id), invoiceDate TEXT NOT NULL, dueDate TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT', paymentTerms TEXT NOT NULL DEFAULT '', subject TEXT NOT NULL DEFAULT '',
  discountType TEXT NOT NULL DEFAULT 'NONE', discountValue TEXT NOT NULL DEFAULT '0.00',
  discountAmount TEXT NOT NULL DEFAULT '0.00', subtotal TEXT NOT NULL DEFAULT '0.00',
  paymentMade TEXT NOT NULL DEFAULT '0.00', finalTotal TEXT NOT NULL DEFAULT '0.00', balanceDue TEXT NOT NULL DEFAULT '0.00',
  currencyCode TEXT NOT NULL DEFAULT 'ZAR', notes TEXT NOT NULL DEFAULT '', terms TEXT NOT NULL DEFAULT '',
  customerSnapshot TEXT NOT NULL, sellerSnapshot TEXT NOT NULL,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE INDEX idx_invoice_status ON invoice(status);

CREATE TABLE invoice_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT, invoiceId INTEGER NOT NULL REFERENCES invoice(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, productId INTEGER REFERENCES product(id),
  productNameSnapshot TEXT NOT NULL, descriptionSnapshot TEXT NOT NULL DEFAULT '', unitLabelSnapshot TEXT NOT NULL DEFAULT '',
  quantity TEXT NOT NULL, unitPrice TEXT NOT NULL, lineTotal TEXT NOT NULL
);
`,
  },
  {
    version: 2,
    name: 'database refuses unknown status and discount type values (ticket #175)',
    // Triggers, not CHECK constraints: SQLite cannot add a CHECK to an existing table without rebuilding it, and a rebuild risks customer data.
    // Triggers only look at NEW writes, so a row that already holds an odd value is kept as it is.
    // These lists must match QuoteStatus, InvoiceStatus and DiscountType in src/domain/types.ts (#208). Adding a value there needs a NEW
    // migration that drops and re-creates these triggers; this released one is never edited (docs/DATABASE-CHANGES.md).
    sql: `
CREATE TRIGGER quote_status_insert BEFORE INSERT ON quote
WHEN NEW.status NOT IN ('DRAFT','ISSUED','ACCEPTED','REJECTED','EXPIRED','IN_PRODUCTION','COMPLETED','INVOICED')
BEGIN SELECT RAISE(ABORT, 'Unknown quote status'); END;
CREATE TRIGGER quote_status_update BEFORE UPDATE OF status ON quote
WHEN NEW.status NOT IN ('DRAFT','ISSUED','ACCEPTED','REJECTED','EXPIRED','IN_PRODUCTION','COMPLETED','INVOICED')
BEGIN SELECT RAISE(ABORT, 'Unknown quote status'); END;
CREATE TRIGGER invoice_status_insert BEFORE INSERT ON invoice
WHEN NEW.status NOT IN ('DRAFT','ISSUED','PAID','PARTIALLY_PAID','OVERDUE','CANCELLED')
BEGIN SELECT RAISE(ABORT, 'Unknown invoice status'); END;
CREATE TRIGGER invoice_status_update BEFORE UPDATE OF status ON invoice
WHEN NEW.status NOT IN ('DRAFT','ISSUED','PAID','PARTIALLY_PAID','OVERDUE','CANCELLED')
BEGIN SELECT RAISE(ABORT, 'Unknown invoice status'); END;
CREATE TRIGGER quote_discount_insert BEFORE INSERT ON quote
WHEN NEW.discountType NOT IN ('NONE','FIXED','PERCENT')
BEGIN SELECT RAISE(ABORT, 'Unknown discount type'); END;
CREATE TRIGGER quote_discount_update BEFORE UPDATE OF discountType ON quote
WHEN NEW.discountType NOT IN ('NONE','FIXED','PERCENT')
BEGIN SELECT RAISE(ABORT, 'Unknown discount type'); END;
CREATE TRIGGER invoice_discount_insert BEFORE INSERT ON invoice
WHEN NEW.discountType NOT IN ('NONE','FIXED','PERCENT')
BEGIN SELECT RAISE(ABORT, 'Unknown discount type'); END;
CREATE TRIGGER invoice_discount_update BEFORE UPDATE OF discountType ON invoice
WHEN NEW.discountType NOT IN ('NONE','FIXED','PERCENT')
BEGIN SELECT RAISE(ABORT, 'Unknown discount type'); END;
`,
  },
  {
    version: 3,
    name: 'indexes for the lookups by customer, quote and invoice (ticket #176)',
    sql: `
CREATE INDEX idx_quote_customer ON quote(customerId);
CREATE INDEX idx_invoice_customer ON invoice(customerId);
CREATE INDEX idx_quote_item_quote ON quote_item(quoteId, position);
CREATE INDEX idx_invoice_item_invoice ON invoice_item(invoiceId, position);
`,
  },
  {
    version: 4,
    name: 'one master list of production units (ticket #174)',
    // Units already in use (including odd free-text ones) are copied into the list, so no old quote or product is left pointing at a unit that is not in it.
    sql: `
CREATE TABLE production_unit (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
INSERT INTO production_unit (name) VALUES ('days'), ('weeks'), ('months');
INSERT OR IGNORE INTO production_unit (name)
  SELECT TRIM(unit) FROM (SELECT defaultProductionUnit AS unit FROM product UNION SELECT productionUnit AS unit FROM quote) WHERE TRIM(unit) <> '';
`,
  },
  {
    version: 5,
    name: 'the day a job was moved to In production, for the Job cards board (ticket #199)',
    // One new nullable column. Quotes already In production get their last-update day as the start day (the best the old data knows; it can be a day
    // out, because updatedAt is in UTC). Accepted, completed and invoiced quotes stay empty: the app never recorded when they were started.
    sql: `
ALTER TABLE quote ADD COLUMN startedAt TEXT;
UPDATE quote SET startedAt = substr(updatedAt, 1, 10) WHERE status = 'IN_PRODUCTION';
`,
  },
  {
    version: 6,
    name: 'collection or courier on customers, quotes and the collection address setting (ticket #234)',
    // Additive only. Customers who already have a shipping address start on Courier, so what their documents print does not change.
    sql: `
ALTER TABLE seller_settings ADD COLUMN collectionAddress TEXT NOT NULL DEFAULT '';
ALTER TABLE customer ADD COLUMN deliveryMethod TEXT NOT NULL DEFAULT 'COLLECTION' CHECK (deliveryMethod IN ('COLLECTION','COURIER'));
ALTER TABLE quote ADD COLUMN deliveryMethod TEXT NOT NULL DEFAULT 'COLLECTION' CHECK (deliveryMethod IN ('COLLECTION','COURIER'));
UPDATE customer SET deliveryMethod = 'COURIER' WHERE TRIM(shippingAddress) <> '';
UPDATE quote SET deliveryMethod = 'COURIER' WHERE customerId IN (SELECT id FROM customer WHERE deliveryMethod = 'COURIER');
`,
  },
  {
    version: 7,
    name: 'structured business address and banking details (ticket #238)',
    // Additive only. The old free-text address and bankingDetails columns stay, and keep printing until the new fields are filled in.
    sql: `
ALTER TABLE seller_settings ADD COLUMN addressStreet TEXT NOT NULL DEFAULT '';
ALTER TABLE seller_settings ADD COLUMN addressSuburb TEXT NOT NULL DEFAULT '';
ALTER TABLE seller_settings ADD COLUMN addressCity TEXT NOT NULL DEFAULT '';
ALTER TABLE seller_settings ADD COLUMN addressProvince TEXT NOT NULL DEFAULT '';
ALTER TABLE seller_settings ADD COLUMN addressPostalCode TEXT NOT NULL DEFAULT '';
ALTER TABLE seller_settings ADD COLUMN bankName TEXT NOT NULL DEFAULT '';
ALTER TABLE seller_settings ADD COLUMN bankAccountOwner TEXT NOT NULL DEFAULT '';
ALTER TABLE seller_settings ADD COLUMN bankAccountNumber TEXT NOT NULL DEFAULT '';
ALTER TABLE seller_settings ADD COLUMN bankAccountType TEXT NOT NULL DEFAULT '';
ALTER TABLE seller_settings ADD COLUMN bankBranchCode TEXT NOT NULL DEFAULT '';
`,
  },
  {
    version: 8,
    name: 'private production time on quote lines (ticket #241)',
    // Additive only. The time of each line is for the merchant's own tracking and is never printed on a document.
    sql: `
ALTER TABLE quote_item ADD COLUMN productionValue TEXT NOT NULL DEFAULT '';
ALTER TABLE quote_item ADD COLUMN productionUnit TEXT NOT NULL DEFAULT '';
`,
  },
  {
    version: 9,
    name: 'structured customer billing and shipping address (ticket #253)',
    // Additive only. The old free-text billingAddress and shippingAddress columns stay, and keep printing until the new fields are filled in.
    sql: `
ALTER TABLE customer ADD COLUMN billingStreet TEXT NOT NULL DEFAULT '';
ALTER TABLE customer ADD COLUMN billingSuburb TEXT NOT NULL DEFAULT '';
ALTER TABLE customer ADD COLUMN billingCity TEXT NOT NULL DEFAULT '';
ALTER TABLE customer ADD COLUMN billingProvince TEXT NOT NULL DEFAULT '';
ALTER TABLE customer ADD COLUMN billingPostalCode TEXT NOT NULL DEFAULT '';
ALTER TABLE customer ADD COLUMN shippingStreet TEXT NOT NULL DEFAULT '';
ALTER TABLE customer ADD COLUMN shippingSuburb TEXT NOT NULL DEFAULT '';
ALTER TABLE customer ADD COLUMN shippingCity TEXT NOT NULL DEFAULT '';
ALTER TABLE customer ADD COLUMN shippingProvince TEXT NOT NULL DEFAULT '';
ALTER TABLE customer ADD COLUMN shippingPostalCode TEXT NOT NULL DEFAULT '';
`,
  },
  {
    version: 10,
    name: 'cost of a product and of each line, for the finance tracker (ticket #255)',
    // Additive only. An empty cost means "not set": old products and old lines stay as they are and are shown as "cost not recorded".
    sql: `
ALTER TABLE product ADD COLUMN defaultUnitCost TEXT NOT NULL DEFAULT '';
ALTER TABLE quote_item ADD COLUMN unitCost TEXT NOT NULL DEFAULT '';
ALTER TABLE invoice_item ADD COLUMN unitCost TEXT NOT NULL DEFAULT '';
`,
  },
  {
    version: 11,
    name: 'a cancelled invoice owes nothing (ticket #180)',
    // Data only, no schema change. Owner decision on #180: a cancelled invoice has a balance of 0.00. Older versions kept the balance when
    // cancelling. Nothing is lost: the total and the payment made stay, so the old balance (total minus payment) can always be worked out again.
    sql: `
UPDATE invoice SET balanceDue = '0.00' WHERE status = 'CANCELLED';
`,
  },
  {
    version: 12,
    name: 'unique ids and change tracking for live sync (ticket #381)',
    // Additive only: new columns, one new table, triggers. Nothing existing is changed. Rows of unknown age get the epoch as updatedAt,
    // so under "newest edit wins" (#380) they never beat a real edit made on another PC.
    sql: syncSql(),
  },
  {
    version: 13,
    name: 'one master list of material units: each, meter, pair (ticket #387)',
    // Additive only: one new table. Units materials already use (including odd free-text ones) are copied in, so no material points at a unit
    // that is not in the list; the materials themselves are not touched. Production units are a separate list and are not touched.
    sql: `
CREATE TABLE material_unit (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
INSERT INTO material_unit (name) VALUES ('each'), ('meter'), ('pair');
INSERT OR IGNORE INTO material_unit (name) SELECT DISTINCT TRIM(unitOfMeasure) FROM material WHERE TRIM(unitOfMeasure) <> '' ORDER BY TRIM(unitOfMeasure) COLLATE NOCASE;
`,
  },
  {
    version: 14,
    name: 'quote, invoice and product lines leave no deletion records (ticket #407)',
    // Drops three triggers only: no table, column or row changes. Every save replaces all lines, so these triggers filled sync_tombstone
    // without limit; sync moves lines together with their quote, invoice or product (#380), so line deletions need no record. Line records
    // already stored are removed by the app at start (TombstoneRepository), not here.
    sql: `
DROP TRIGGER IF EXISTS quote_item_sync_delete;
DROP TRIGGER IF EXISTS invoice_item_sync_delete;
DROP TRIGGER IF EXISTS product_material_sync_delete;
`,
  },
  {
    version: 15,
    name: 'material units and business settings sync; a changed line marks its quote, invoice or product changed (ticket #383)',
    // Additive only: two columns and triggers on material_unit (added in 13, after 12 gave the other lists theirs), one column on
    // seller_settings, and triggers. Sync sends a quote, invoice or product together with its lines, so a line change must move the
    // parent's change time; before this, a product's materials could change while the product's time stood still. The settings time
    // moves only when a shared value really changes: the logo is each PC's own file, so changing it must not make this PC's settings
    // "newest" and overwrite the business details on the other PCs. A later migration that adds a settings column re-creates this trigger.
    sql: syncSqlFor('material_unit') + `
ALTER TABLE seller_settings ADD COLUMN syncUpdatedAt TEXT NOT NULL DEFAULT '1970-01-01T00:00:00.000Z';
CREATE TRIGGER seller_settings_sync_update AFTER UPDATE ON seller_settings WHEN NEW.syncUpdatedAt = OLD.syncUpdatedAt AND (${SHARED_SETTINGS.map(c => `NEW.${c} IS NOT OLD.${c}`).join(' OR ')}) BEGIN UPDATE seller_settings SET syncUpdatedAt = ${SYNC_NOW} WHERE id = NEW.id; END;
${[['quote_item', 'quote', 'quoteId'], ['invoice_item', 'invoice', 'invoiceId'], ['product_material', 'product', 'productId']].map(([line, parent, fk]) => `
CREATE TRIGGER ${line}_sync_parent_insert AFTER INSERT ON ${line} BEGIN UPDATE ${parent} SET syncUpdatedAt = ${SYNC_NOW} WHERE id = NEW.${fk}; END;
CREATE TRIGGER ${line}_sync_parent_delete AFTER DELETE ON ${line} BEGIN UPDATE ${parent} SET syncUpdatedAt = ${SYNC_NOW} WHERE id = OLD.${fk}; END;`).join('')}
`,
  },
  {
    version: 16,
    name: 'the PCs of a sync group and the letter each puts in its numbers (ticket #385)',
    // Additive only: one new table, synced like the others, so every PC knows which letters are taken even while a PC is away.
    // Owner decision on #385: the first PC keeps QT-000124; each PC that joins gets its own letter (QT-B000001).
    sql: `CREATE TABLE sync_pc (id INTEGER PRIMARY KEY AUTOINCREMENT, letter TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', joinedAt TEXT NOT NULL);
${syncSqlFor('sync_pc')}
`,
  },
  {
    version: 17,
    name: 'new customer details on a quote or invoice are not an edit of it (ticket #414)',
    // Re-creates two triggers: no table, column or row changes. A customer edit puts the new details on all their quotes and invoices (#376).
    // That moved each document's sync time, so the next sync replaced the other PCs' copies and a payment recorded there was lost. Owner
    // decision on #414 (refresh quietly): the time now moves only when another column really changes, and each PC puts its own current
    // customer details on its documents when a customer or document arrives. A later migration that adds a quote or invoice column re-creates
    // these triggers (tests/migrationQuietRefresh.test.ts Q3 fails otherwise).
    sql: ['quote', 'invoice'].map(t => `DROP TRIGGER IF EXISTS ${t}_sync_update;
CREATE TRIGGER ${t}_sync_update AFTER UPDATE ON ${t} WHEN NEW.syncUpdatedAt = OLD.syncUpdatedAt AND (${EDITS[t].map(c => `NEW.${c} IS NOT OLD.${c}`).join(' OR ')}) BEGIN UPDATE ${t} SET syncUpdatedAt = ${SYNC_NOW} WHERE id = NEW.id; END;`).join('\n'),
  },
  {
    version: 18,
    name: 'flag an invoice whose amount paid sync replaced with a lower one (ticket #513)',
    // Additive only: one new table, kept on each PC and NOT synced (no sync columns, no triggers). Owner decision on #513: sync stays
    // "newest edit wins", but a lower amount paid replacing a higher one must never be silent, so the invoice is flagged for a manual check.
    sql: `CREATE TABLE invoice_sync_check (invoiceId INTEGER PRIMARY KEY REFERENCES invoice(id) ON DELETE CASCADE, keptPaid TEXT NOT NULL, replacedPaid TEXT NOT NULL, flaggedAt TEXT NOT NULL);`,
  },
  {
    version: 19,
    name: 'the payments of an invoice, one by one (ticket #178)',
    // Additive only: one new column holding the list of payments as JSON (date, amount, method, note), so it travels with its invoice in sync like
    // any other invoice column. An invoice that already has an amount paid keeps it; its first change turns the old total into one "Earlier payments"
    // line. The invoice's sync trigger is re-created so a payment change moves the invoice's sync time (a later column needs the same, see Q3 in
    // tests/migrationQuietRefresh.test.ts). Owner decision on #178 ("add history", 26 Dec 2026).
    sql: `ALTER TABLE invoice ADD COLUMN payments TEXT NOT NULL DEFAULT '[]';
DROP TRIGGER IF EXISTS invoice_sync_update;
CREATE TRIGGER invoice_sync_update AFTER UPDATE ON invoice WHEN NEW.syncUpdatedAt = OLD.syncUpdatedAt AND (${[...EDITS.invoice, 'payments'].map(c => `NEW.${c} IS NOT OLD.${c}`).join(' OR ')}) BEGIN UPDATE invoice SET syncUpdatedAt = ${SYNC_NOW} WHERE id = NEW.id; END;`,
  },
  {
    version: 20,
    name: 'replaced edits: keep the version that lost a clash between two PCs (ticket #547)',
    // Additive only: three new tables, kept on each PC and NOT synced (no sync columns, no triggers). `sync_received` holds the version time this PC
    // last got from another PC, per record; it is seeded from today's times so an update makes no false clash. `replaced_edit` holds what a clash
    // replaced (size-capped by the app: newest 100, none older than 90 days). `replaced_edit_note` counts the entries dropped by that cap.
    sql: `CREATE TABLE sync_received (tableName TEXT NOT NULL, syncId TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (tableName, syncId));
${['customer', 'product', 'material', 'quote', 'invoice'].map(t => `INSERT INTO sync_received (tableName, syncId, at) SELECT '${t}', syncId, syncUpdatedAt FROM ${t};`).join('\n')}
CREATE TABLE replaced_edit (id INTEGER PRIMARY KEY AUTOINCREMENT, tableName TEXT NOT NULL, syncId TEXT NOT NULL, label TEXT NOT NULL, replacedAt TEXT NOT NULL, byPc TEXT NOT NULL, snapshot TEXT NOT NULL, dealtWith INTEGER NOT NULL DEFAULT 0);
CREATE TABLE replaced_edit_note (id INTEGER PRIMARY KEY CHECK (id = 1), dropped INTEGER NOT NULL DEFAULT 0);
INSERT INTO replaced_edit_note (id, dropped) VALUES (1, 0);`,
  },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
