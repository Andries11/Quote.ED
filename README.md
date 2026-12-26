# Quote.ED

Standalone Windows desktop app for a leather business: customers, products and materials, VAT-free quotes with
discounts and production time, quote-to-invoice conversion, professional A4 PDFs, and local backup/restore.
No login, no cloud account, no internet needed. Built from the *Technical Specification v0.2* and *Agent Action Plan v0.2*.

**Stack:** Node 26 LTS tooling, Electron + TypeScript, embedded SQLite (`better-sqlite3`), `decimal.js` for money, `pdfkit` for PDFs.
No UI framework: plain HTML, CSS and TypeScript classes, deliberately easy to read.

## Working on a low-spec machine (nothing needs to build locally)

| Job | Where it runs for free |
|---|---|
| Edit code | github.dev (press `.` on the repo), GitHub Codespaces, or this Claude Code cloud session |
| Type-check, test, build, e2e | **GitHub Actions** (`.github/workflows/ci.yml`) on a Windows runner |
| Build the installer | GitHub Actions: download `windows-installer` from the run's *Artifacts* |
| Publish a release | PR `dev` → `master`, *Squash and merge* → the Release workflow tags it and attaches the `.exe` to a GitHub Release (see docs/BRANCHING.md) |

Public repositories get unlimited Actions minutes; private ones get a monthly free allowance.

## Commands (if you do run it locally)

```bash
# needs Node 26 (see .nvmrc)
npm ci
npm test            # unit and integration tests (Vitest, in-memory SQLite; real database files for the migration and backup tests)
npm run typecheck
npm start           # build + launch the app
npm run test:e2e    # drives the real Electron app (use `xvfb-run -a` on Linux)
npm run dist        # Windows installer into release/ (run on Windows / CI)
```

## Architecture

```
src/
  domain/        Pure logic, no I/O: Money, QuoteCalculator, StatusRules, entity types, errors
  infra/         Database (+ migrations), BackupService, Logger
  repositories/  One class per entity. ALL SQL lives here
  services/      Use-case classes matching spec §10: Customer, Product, Material, Quote, Invoice,
                 Settings, Dashboard, Pdf. Dependencies are constructor-injected
  pdf/           DocumentModelBuilder -> DocumentViewModel -> Quote/InvoicePdfRenderer
  main/          Electron shell: AppContainer (composition root), IpcRouter, FileActions, preload
  shared/        IPC channel names
  ui/
    html/        index.html
    css/         app.css
    js/          core/ (Router, View, Modal, FormBuilder, ApiClient, Services) and views/ (one class per screen)
tests/           Vitest suites + e2e/e2e.mjs
```

Request flow: `View` → `Services` (typed facade) → preload bridge → `IpcRouter` (allow-list) → service → repository → SQLite.
The renderer is sandboxed (`contextIsolation`, no Node access); it can only call methods on the services listed in
`AppContainer.ipcServices`.

### Rules that are enforced by tests
- **No VAT/tax anywhere**: schema, DTO keys, PDF text and source files are scanned (`tests/vatExclusion.test.ts`).
- **Money is never a float**: decimal strings in SQLite and over IPC, half-up rounding to 2 dp.
- **Issued documents are frozen** (prices, totals, business details): copied onto the quote when issued; the invoice copies the quote's snapshot. The one exception is the customer's details, which update on all their quotes and invoices when the customer is edited (#376).
- **Conversion is atomic**: one transaction; any failure rolls back the invoice, the number and the quote status.
- **Totals are recalculated in the service** on every save and issue; the UI is never trusted.
- **Backups are validated** before the live database is replaced, and a safety copy is kept.

## Branches and versions
`master` = released snapshot, one tagged commit per version. `dev` = daily work. See [docs/BRANCHING.md](docs/BRANCHING.md).

## Where is my data?
`%APPDATA%\Leather Quoting System\data\` (database `leather-quoting.sqlite`, `logs\app.log`, `logos\`). Versions up to v0.4.0 used `%APPDATA%\leather-quoting-system\data\`; at start the app opens whichever folder holds the data and asks when both do (ticket #183, `src/main/dataFolder.ts`).
Default PDF/backup folders: `Documents\QuoteED\Exports` (in `Quotes\<customer>` and `Invoices\<customer>` folders) and `\Backups`. Use *Backup & restore* in the app.

See [docs/DECISIONS.md](docs/DECISIONS.md) for design decisions, spec interpretations and known gaps.
