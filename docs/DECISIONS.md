# Decisions, interpretations and known gaps

## Decisions
- **Electron, not Tauri or Firebase.** The spec requires a local app with no login and no cloud dependency. A
  Firebase-style backend needs authentication to be safe, which contradicts "no login", so it was not used. Electron
  lets the whole object-oriented service layer stay in TypeScript. Tauri would need Rust.
- **"Microservice" structure** means independent in-app service classes with constructor-injected dependencies and
  one contract each (spec §10). Network microservices would need servers, which does not fit a free, offline desktop app.
- **SQLite via `better-sqlite3` 13**, which ships N-API prebuilds (including `win32-x64`). The installer needs no compiler
  (`npmRebuild: false`).
- **Money and quantities are decimal strings** end to end.
- **Live sync between the PCs of one shop** (owner decisions on #380): same-network peers, no server; newest edit wins; a joining PC's own data is backed up and then kept and combined with the group's (#497, owner decision 26 Dec 2026, replacing "replaced"); a letter per PC in quote and invoice numbers. Encrypted with a key made from the group's pairing code. Design and limits: `docs/SYNC.md`.

## Spec interpretations (please confirm)
1. **Invoice conversion is allowed from ACCEPTED, IN_PRODUCTION and COMPLETED.** Spec §4.6 says "accepted quote", but the
   lifecycle (§4.5) moves accepted quotes into production and completion before INVOICED. All three mean the customer accepted.
2. **Quote numbers are assigned when the draft is created** (atomic sequence), not on issue. A number already in the data is never handed out again. With sync, each PC that joins a group puts its own letter in its numbers (QT-B000001, owner decision on #385); the first PC keeps QT-000124.
3. **Snapshots**: besides line items, the customer and seller details are copied when a quote is issued (needed for NFR-05). Prices, totals and seller details stay frozen; the customer details are the one exception: editing a customer refreshes them on all that customer's quotes and invoices, whatever the status (owner decision, #376).
   Drafts show live customer/seller data in the PDF preview.
4. **Default expiry**: new quotes get `quoteDate + defaultExpiryDays` (setting, default 30). Clearing the field means no expiry.
5. **Invoice due date** is parsed from payment terms: "Net 30" / "30 days" gives +30 days, anything else is due on the invoice date.
6. **Payments** set the status automatically (partial or paid). Overpayment is rejected.
7. Materials and costs are internal only; PDFs never include them (tested). The product cost, the cost frozen on each quote and invoice line, and the profit (ticket #255) are private too: they appear only on Products and on the Sales & profit tab.
   Price = cost + profit, typed as amounts, never percentages. A sale = an issued or paid invoice; profit = invoice total minus the frozen line costs; a sale with an unrecorded cost is in total sales but not in profit.
8. **A cancelled invoice owes nothing** (owner decision on #180): its balance is 0.00, an exception to spec §5 (balance = total minus payment).
   The total and any payment already made are kept, and the quote still shows the price. Migration 11 sets invoices cancelled by older versions to 0.00.

## Known gaps and not yet verified
- **Not yet run on Windows.** All tests and the Electron e2e ran on Linux. CI runs the same suite on `windows-latest`;
  the first CI run is the real check. The final NSIS installer step could only run on CI (it needs Wine on Linux).
- **Epic 18 smoke test** (fresh install and upgrade on a clean machine) needs a human with the installer.
- **Installer is unsigned**: Windows SmartScreen will warn until a code-signing certificate is added. It uses the default Electron icon.
- **PDF content tests** check the exact view model the renderer prints, plus validity, page size and page count. Visual layout was reviewed by eye
  (single page, multi-page, header repeat) but there is no pixel-diff test.
- **Post-MVP, deliberately not built**: PDF template editor, merchant/workshop copy, stock ledger, email, reporting.
- Preview opens the system PDF viewer (via a temp file), so a PDF viewer must be installed (Edge opens PDFs by default on Windows).

## Data at rest: decided, no encryption in the app (ticket #19, owner decision)
- The database, backups and exported PDFs are **plain files on purpose**. Staff must be able to find and use backups on the machine with no
  technical steps (default folder: `Documents\QuoteED\Backups` (was `Leather Quoting`, moved by #244), chosen in the Backup & restore screen).
- Protection of backups comes from the business's own **secured backup server**, where the backup files are copied, not from the app.
- Consequence to be aware of: anyone who can use the Windows account or copy these files can read customer and banking details. The spec has no login by design.
- Optional, not required and not part of the app: turning on Windows disk encryption (BitLocker / Device Encryption) on the workshop PC is free and does not change how backups work.
- Do not add database or backup encryption, passwords on backups, or key management without the owner asking for it.

## Quote to invoice: allowed from ACCEPTED, IN_PRODUCTION and COMPLETED (ticket #4, owner decision)
- The spec (4.6) says "only from an accepted quote", but accepted quotes move on to In production and Completed before they are invoiced. The owner confirmed:
  conversion stays allowed from **ACCEPTED, IN_PRODUCTION and COMPLETED**, because staff invoice once the work is done. The spec wording is loose, not the code.
- Pinned by `tests/invoiceConversionDecision.test.ts` (`INVOICEABLE_QUOTE_STATUSES` in `src/domain/StatusRules.ts`). Do not restrict it without the owner asking.

## After an update the shortcut is briefly missing (ticket #87, owner decision: accept)
- With install-on-quit the installer finishes AFTER the app closes, and the shortcut is briefly recreated, so reopening the app within a few seconds can fail
  (hypothesis from the first real update, not proven with a process monitor). Accepted as is. Every release's "What's new for you" notes carry the line
  "After an update, wait a few seconds before opening the app again" (see `docs/BRANCHING.md`); the user guide already says it.

## Switching updates off while a download is running (ticket #118, limit written down)
electron-updater can only cancel a download that was started with its own `CancellationToken`. The app uses `autoDownload` (proven in the real v0.3.0 to v0.4.0 update), where that token is not ours, so a running download **cannot be cancelled**. What the app does instead (owner decision on #81): at the moment updates are switched off it clears `autoInstallOnAppQuit`, drops its own download state, and ignores every later updater event, so nothing is installed on quit and the screen stays "switched off". The bytes may still finish downloading in the background; they are never installed. Pinned at event level by `tests/updateDecisions.test.ts` and `tests/updateCancel.test.ts`. Not yet confirmed on a real newer version (untested).

## Preview PDFs in the temp folder (ticket #149)
"Preview PDF" writes the quote or invoice to `<temp>/leather-quoting-preview` and opens it in the system PDF viewer. These files name customers and show addresses, so that folder is **cleared when the app starts and when it quits** (`src/main/PreviewFolder.ts`); only files inside the folder are ever deleted, and the class refuses any folder not named exactly `leather-quoting-preview`. **Files can remain until a later start:** if a deletion fails (a PDF viewer still has the file open on Windows) the other files are still deleted and the failed one is retried at the next start; and if the app does not quit normally (it is killed, the PC loses power, or a Windows shutdown skips the quit event) nothing is cleared at quit, only at the next start. If the folder itself is a link (symbolic link or junction) it is not cleared and no preview is written into it, so a link can never lead to deleting files elsewhere. Tests: `tests/previewFolder.test.ts`.

## Size budgets (ticket #165, owner request: no bloat after release)
`docs/bloat-budgets.json` holds the budgets: the installer (v0.4.0 was 125.6 MB; budget 140 MB), `src/` (baseline 278 KB; budget 500 KB, raised from 350 KB to 360 KB for ticket #241 and to 500 KB for ticket #255, both by the owner), and the list of production dependencies, each with a reason (4 today). `scripts/check-sizes.mjs` checks them: `tests/bloatBudget.test.ts` on every test run, and the CI `package` job checks the real installer on every pull request. **Adding a production dependency, or raising a budget, is an owner decision** and must be made in a PR that changes that file and says why. Runtime limits (log files at most 5 files of 1 MB, warnings for a large database, log folder or Backups folder) are in the same file and shown on Settings > Diagnostics.

## Dark mode (ticket #197, owner request)
A button in a top bar at the top right cycles System, Light, Dark. System follows the Windows setting; Light and Dark are fixed. The choice is kept in the window's own `localStorage` (`quoted-theme`), so there is no IPC channel, database change or network use; if storage is blocked the app starts on System. Every colour in `src/ui/css/app.css` is a variable with a light and a dark set; `tests/themeCss.test.ts` fails on any hard-coded colour or any text pair below 4.5:1 contrast. Quote and invoice PDFs stay light: they are documents for customers. Choice is per PC, not per business, so a restored backup does not change it.

## Production units are one master list (ticket #174, owner decision)
- Production time is a whole number from 1 to 999. The production unit is NEVER typed: quotes and products pick from one master list of units, managed in Settings > Production units (add, rename, remove). It starts with days, weeks and months, plus any unit already used by existing data (the migration copies them in so nothing is orphaned).
- Renaming a unit updates products and draft quotes. Quotes already issued keep the text they were issued with (like their customer details).
- A unit cannot be removed while a product or a draft quote uses it; the message says what uses it. Issued quotes do not block a removal.
- The unit on the quote ITEM lines (each, pair, hour...) is a separate thing and keeps its own "Add unit..." drop-down; it is not part of this list.

## Collection or courier (ticket #234, owner request)
- Every quote and invoice is either **Collection** or **Deliver by courier**. The choice is made **per quote** and starts from a default saved on the **customer** (new customers start on Collection). The invoice copies it from the quote.
- The **collection address** is a setting in Business settings, starting **blank** (issue #268: the app goes to other businesses, so no one's address is built in; each shop types its own).
- The PDF prints a **Collection** block with that address, or a **Ship To** block with the customer's shipping address. The delivery method is frozen per quote when issued; the customer details on it follow the customer record (#376).
- **Courier needs a shipping address to issue** (a draft may stay incomplete). This and "print on the PDFs" were my defaults for two questions the owner had not answered; the owner can overturn them.
- Documents issued before this feature have no method in their snapshot and print exactly as they did (Ship To when there is an address). Migration 6 starts customers who already have a shipping address on Courier.

## Structured business address and banking details (ticket #238, owner request)
- Business settings have separate fields: **street, suburb, city, province, postal code**, and **account owner, bank name, account number, account type, branch code**. Province is a drop-down of the nine South African provinces, postal code is 4 digits, branch code 6 digits, account number digits only, account type Savings / Cheque / Current / Transmission.
- Quotes and invoices print the address as street, suburb, city, then "Province Postal code"; the invoice prints one labelled banking line per filled field (Bank, Account owner, Account number, Account type, Branch code).
- The old free-text address and banking text are **kept** (migration 7 is additive) and still print **only while the new fields are all empty**. Nothing is split or guessed. Documents issued before this feature hold only the old text in their frozen copy and print exactly as before.

## Promise to the customer vs private production time (ticket #241, owner request)
- A new quote promises the customer **14 days (2 weeks)**; the owner can change it per quote. Picking a product never changes it.
- Each quote line has its own **private production time** (copied from the product, editable). It is for the merchant's tracking only: shown in the quote builder, on the quote screen and the Job card, and **never on any PDF** (quote or invoice). Reason: if the customer sees "4 days" and it takes longer, the merchant is flooded with queries.
- Job card "Finish by" = the longest line time; with none, the promised time. Migration 8 is additive; old lines start empty and issued documents are unchanged.

## Promised completion date and the "nearing" warning (ticket #248, merchant request via the owner)
- **Promised date** = the day production started + the time promised to the customer on the quote (never the private per-line time). It shows on the quote screen ("Promised completion", or "Set when production starts"), on the Job card, and on the quote PDF under the "Expected production time" banner ("Promised completion date: ...") once the job has started. A quote sent before production starts has no date to print.
- **Warnings** (owner: "half the time and then 3 days"): HALF once half of the promised time has passed, SOON from 3 days before (including the day itself), OVERDUE after the date. Shown as a coloured line on the quote screen and the Job card, a panel on the Dashboard, and a window when the app opens (not on top of the "what's new" window). Only jobs In production are warned about.
- The finish-date rule has ONE source, `src/domain/FinishDate.ts`; the UI build includes that file (`tsconfig.ui.json`, output under `dist/ui/`, #270), so the Job cards screen and the main program cannot disagree.

## Where downloads go and what they are called (ticket #244, owner request)
- `Documents\QuoteED\Exports\Quotes\<Customer name>\<Customer-name>-QT-000001.pdf`, and `...\Invoices\<Customer name>\<Customer-name>-INV-000001.pdf`. Windows-forbidden characters are removed, names are cut at 60 characters, no customer = folder `No customer` and file `Quote-<number>.pdf`. An issued document uses the customer name on its snapshot, which is refreshed whenever the customer is edited (#376).
- The old `Documents\Leather Quoting` folder (exports and backups) is moved to `Documents\QuoteED` when the app starts (owner: "move everything"). One folder rename, never a merge or delete; if both folders exist nothing is touched and QuoteED is used; if the rename is refused the old folder keeps being used. Old PDFs are not re-sorted into customer folders. The data folder under AppData is unchanged.

## Two data folders after the rename (ticket #183)
- v0.4.0 and earlier kept their data in `%APPDATA%\leather-quoting-system\data`; v0.5.0 and later use `%APPDATA%\Leather Quoting System\data`. At every start the app opens the folder that holds the data: the older one when the current one has no database or only an empty one (no customers, products, materials, quotes or invoices), otherwise the current one.
- When **both** hold records the app never guesses and never merges: it asks once ("Which one should it open?", with counts and the last-changed day of each) and remembers the answer in `%APPDATA%\Leather Quoting System\data-folder.json`. Deleting that file makes it ask again. Closing the question closes the app without opening either set.
- Nothing is ever moved, copied, merged or deleted between the two folders; the set not opened stays untouched. Started with `--user-data-dir` (the tests), the app uses that folder alone.

## Drafts are saved on leaving and silently while typing (ticket #393)
- A new quote with a **client and a subject** is always saved as a draft when the user leaves the screen, even with no item yet. Before, only a quote with a priced item was saved, so the rest was lost.
- A draft may have **no items**; **issuing** a quote still needs at least one item, a customer and a production time.
- While the user types, the quote builder saves quietly 1.5 s after the last change (no message, errors ignored). It pauses while the "carry on with a draft?" question is open and does not run in amend mode (#378).
- Only the quote builder does this. Dialog forms (customers, products, materials) keep their Save button.

## Edit dialogs save silently for existing records only (ticket #395)
Customer, product and material edit dialogs autosave 1.5 s after typing stops (same `AutoSave` as the quote builder). New-record dialogs never autosave, because a half-typed record would be a junk record. An invalid form (a required box emptied) is skipped silently; the Save button still explains. Cancel no longer undoes edits already autosaved.

## Release build is read-only; a small job publishes (ticket #150)
Owner decision, 26 Dec 2026: "We can test 150 with the coming release, go for it". `installer.yml` builds with `contents: read` and no stored token, uploads the installer files as an artifact, and a separate `publish` job (the only one with `contents: write`) downloads them with the `gh` tool (no extra action to trust) and attaches them to the Release without running any project code. `release.yml` is read-only except for the call to the installer. Untested until the next real release (see the PR for how to check).
## The installer takes over an older all-users copy (ticket #568)
Owner request, 26 Dec 2026: no more duplicate icons or second installs. Hypothesis (from the electron-builder template, not confirmed on a PC): since #535 the installer is one-click and per-user and only removes an older copy installed the same way, so a PC whose older copy was installed "for all users" kept it (Program Files, Public Desktop) beside the new one, with a dead icon. `build/installer.nsh` now runs that older copy's own uninstaller when the installer starts (Windows asks for administrator permission once), with the flags that keep user data (`/KEEP_APP_DATA`, `--updated`); if it is declined or fails the new install carries on. `package.json` pins `perMachine: false`, `deleteAppDataOnUninstall` stays off, and the appId must never change (a new appId would make every update a second copy); `tests/installerSingleCopy.test.ts` checks all of this statically. Untested on a real Windows PC with an older all-users install.

## Update now shows an installer progress window (ticket #471)
Owner decision, 26 Dec 2026: "button and progress bar". The Install now and restart button (#495) now runs the installer WITH its window (`quitAndInstall(false, true)`): a small progress-only window shows while the update installs, and the app starts again by itself when it is done, so there is no blank gap. For that the installer is a one-click NSIS installer (`oneClick: true`), so a first install no longer asks for an install folder (it installs for the current user). An update installed when the app is closed (no button) still runs quietly. Untested on a real Windows PC until a release with it has been installed and updated once.

## A new invoice prints today's banking details (ticket #319)
Owner decision, 26 Dec 2026: "use today's details from Settings". When a quote is converted, the invoice's frozen seller copy keeps the quote's details except the banking details (free text and the five structured fields), which are taken from Settings at that moment. After that the invoice is frozen like any issued document. The quote keeps the banking details it was issued with. Changes the wording of #238 ("documents issued before print exactly as before"): that still holds for existing invoices; only invoices created from now on take current banking details.

## Payment history on an invoice (ticket #178)
Owner decision, 26 Dec 2026: "add history". Each payment is kept with its date, amount, method (EFT, Cash, Card, Other or blank) and a note, and can be corrected or removed; the amount paid, balance and status always follow the list. Old invoices keep their total as an "Earlier payments" line. The PDF is unchanged (total only).

## Ask before saving a customer who has documents (ticket #177)
Owner decision, 26 Dec 2026: "Ask before saving". Since #376 a customer edit changes the customer details on ALL their quotes and invoices. Pressing Save on a customer who has any quote or invoice now asks "Change this customer everywhere?" (how many documents; prices and totals stay as issued), with Cancel and Save the change. A customer with no documents saves as before. The quiet autosave of #395 is switched off for customers who have documents, because it would change all documents without asking.

## Expired and Overdue are also set automatically (ticket #179)
Owner decision, 26 Dec 2026: yes. `StatusSweepService` marks ISSUED quotes whose expiry date is before today as EXPIRED, and ISSUED or PARTIALLY_PAID invoices whose due date is before today as OVERDUE, at start-up and then every hour while the app is open. The expiry or due day itself is still valid; drafts, accepted quotes and other invoices are left alone; amounts are untouched; the manual buttons still work.

## Data safety found by the pre-handover sweep (tickets #509, #513 to #533)
Owner request: probable and improbable scenarios (crashes, power cuts, bad input, two PCs) before the app goes to a non-technical customer. Decisions and rules that came out of it:
- A power cut must not lose saved work: `synchronous = FULL` (#518). A failed backup never destroys the old one and a backup cannot overwrite the live file (#514); a failed open closes its connection (#515).
- The safety copy before an upgrade is written to a temp name, flushed, then renamed over any older copy (#520); all pending migrations run in one transaction, all or nothing (#521). See `docs/DATABASE-CHANGES.md`.
- Windows device names (Con, Prn, Aux, Nul, ...) in a file name get an underscore after the device part: "Con.Smith" becomes "Con_.Smith" (#530). Emoji are not split in file names (#529). A PDF that is open in another program gives a plain message to close it and try again (#533).
- Input checks: payment terms are read only as "net N" or "N days" (#524); impossible dates, an unknown discount type and customer names that are only invisible characters are refused (#525, #526, #528); a payment corrected back to 0 reverts the status (#522); garbage payment text gives a friendly message (#523); empty search text is safe (#527); a double-click never creates two drafts or customers (#533).
- Logs: the redactor no longer freezes on huge text (#516) and diagnostics survive the clock going backwards (#517). The Overdue screens are no longer capped at 500 quotes (#519).
- Sync: see `docs/SYNC.md` (#513 amount-paid flag, #531, #532, #506).

## A cancelled invoice prints CANCELLED and no Balance Due (ticket #317)
Owner decision, 26 Dec 2026: "print CANCELLED, drop Balance Due". A cancelled invoice's PDF is headed "CANCELLED INVOICE" and has no Balance Due line (its stored balance is R0.00, which read as "settled"). The total and the payment made still print. Every other status prints as before. This replaces the printed zero balance that #180 required.

## Payment set back to 0 returns the invoice to Issued (ticket #318)
Owner decision, 26 Dec 2026: "Issued". Setting or correcting the amount paid back to R0 on a part-paid invoice returns it to Issued with the full balance due (it no longer stays Partially paid). An overdue invoice with nothing paid stays Overdue, and the automatic check from #179 marks an issued one Overdue again once its due date has passed.

## Record edit lock between PCs (ticket #546)
Owner request, 26 Dec 2026 (by voice): if a record is open for editing on one PC, another PC that opens the same record is told to try again later, so two people never edit the same record at once. One lock per record (never per screen or tab), covering customers, quotes, invoices (payments), products, materials and unit lists; the second PC gets exactly Try again and View only, with no "edit anyway". It is a polite warning, not a guarantee: a PC that cannot be reached (off, away, sync off, an older version) cannot be asked, so editing is allowed with a small note, and then "newest edit wins" still applies. A lock is released when the screen closes and after 10 idle minutes. Design and limits: `docs/SYNC.md`.

## Replaced edits list on the Sync screen (ticket #547)
Owner request, 26 Dec 2026 (by voice), as the safety net for the edit lock: when sync replaces a record that was also changed on another PC, "newest edit wins" still holds, but this PC keeps the version it lost (record name, which PC replaced it, when, old and kept values side by side) in a Replaced edits list, so nothing typed is silently lost. Nothing is re-applied automatically: the owner types the change in again by hand and marks the entry dealt with. The list is local to the PC (not synced), keeps the newest 100 entries for up to 90 days, and says when older ones were dropped. A lower amount paid keeps its own flag (#513) and is not listed twice. Details and migration 20: `docs/SYNC.md`, `docs/DATABASE-CHANGES.md`.


## The payment box shows the balance due and takes plain amounts only (ticket #562)
Owner decisions, 26 Dec 2026 ("Balance please"; "I can input e and no other letters"): the amount box of Record payment says "balance due R…" (when correcting a payment: the balance plus that payment); an amount that would take the payments over the invoice total is refused with "The payments would add up to …, which is more than the invoice total of …". Every number box in the app refuses the keys e, E, + and - and pasted text that is not a plain amount (`NumberKeys.ts`, installed in `main.ts`). The server already refused "1e3" (`Money.of`).

## Preview PDF and the user guides open in the app's own window (ticket #570)
Owner decision, 26 Dec 2026 (call): "Build in its own previewer for the next release". `PdfPreviewWindow` shows the quote, invoice or user guide in a window inside Quote.ED using the PDF viewer built into Electron (page thumbnails, zoom, fit, rotate, save, print), so no PDF program is needed on the PC. One preview window at a time (a new preview replaces the old one, and the old one is closed before the file is written again); Esc closes it. Locked down like the main window: sandbox, no Node, no preload, no new windows, no navigation, only a local file. No new dependency and no network. Download PDF is unchanged. Folders still open with the system's file explorer.
