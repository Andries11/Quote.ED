# Changelog

## v0.9.2 - 2026-12-26

**What's new for you**

- **Leaving a sync group is safer.** If the PC where sync was first started leaves the group, Quote.ED now warns you first, because no other PC could join after that.
- **Logos print correctly.** A document that came from another PC now prints with this PC's own logo when the other PC's logo file is missing.
- **Clearer messages.** Buttons that fail now say so, a locked PDF gives a plain message instead of a generic error, and the not-found and totals messages are easier to read. If something unexpected goes wrong, Quote.ED now tells you instead of carrying on silently.
- **Job cards show the same finish date** as the rest of the program.
- The user guide cover now shows the correct version number.
- After an update, wait a few seconds before opening the app again.

**Technical changes**

- Tell the user about an unexpected error instead of only logging it (#590)
- One finish-date source for the main program and the Job cards screen (#589)
- Print this PC's own logo when the frozen logo file is missing (#588)
- Warn on Leave when this PC started the sync group (#587)
- Raise the src size budget to 800 KB (#586)
- L3 speed check: judge the fastest of up to three runs (#582)
- Sync dev with master after v0.9.1 (#579)
- Make the log e-mail mask linear so a log flood is 16x cheaper (#583)
- Make the join-busy e2e step independent of the search time (#581)
- Dialog buttons report failures; plain not-found and totals messages (#580)
- Take the stale app version off the user guide cover (#577)
- Keep features titled Merge in the release notes (#576)

## v0.9.1 - 2026-12-26

**What's new for you**

- **PDFs open inside Quote.ED.** Preview PDF and the user guides now open in Quote.ED's own window, so you no longer need another PDF program installed. Download PDF works as before.
- **No more second copy after updating.** The installer now replaces an older copy that was installed for all users, so you should no longer get two icons, one of which would not open.
- **Dashboard shows the customer on draft quotes.** The Recent quotes list no longer shows a blank name for a draft.
- **The payment box shows the balance due**, not the invoice total, and number boxes no longer accept the letter e, + or -.
- **No more blue border** around the main area.
- After an update, wait a few seconds before opening the app again.

**Technical changes**

- Preview PDF and the user guides open in Quote.ED's own window (#570) (#571)
- Installer takes over an older all-users copy, so no second copy or dead icon (#568) (#569)
- Remove the focus ring from the main area (#567)
- Show draft customer names in the Dashboard's Recent quotes (#565)
- Payment box shows the balance due; number boxes refuse e, + and - (#562) (#563)
- Sync dev with master after v0.9.0 (#560)

## v0.9.0 - 2026-12-26

**What's new for you**

- **See who is editing a record.** If a customer, quote, invoice, material or product is already open for editing on another PC, you now get a "being edited on another PC, try again later" message and can open it view-only. The lock covers only that one record, never the whole screen. It is a polite warning, not a guarantee: a PC that is switched off or offline cannot be asked, and a lock lets go after 10 idle minutes.
- **Nothing is lost silently when two PCs clash.** If two PCs change the same record, the newest save still wins, but the older version is now kept in a "Replaced edits" list on the Sync screen, so you can re-apply it by hand.
- **Payment history on an invoice.** Each invoice now lists the payments made against it.
- **Invoices are more accurate.** A cancelled invoice prints CANCELLED and no balance due. A payment set back to 0 returns the invoice to Issued. A new invoice prints today's banking details. Expired and Overdue quotes are rechecked automatically.
- **Safer saving.** The app asks before saving changes to a customer who already has quotes or invoices.
- **Sync is steadier.** When two PCs make a change at exactly the same time, they now agree on one winner.
- Many small fixes found by a full test sweep, and a better Install now window when updating.
- After an update, wait a few seconds before opening the app again.

**Technical changes**

- Docs: guide and decisions for the record edit lock and replaced edits (part 2b) (#555)
- Sync: "Replaced edits" list keeps the version that lost a clash (#547) (#552)
- Docs: guide and decisions for #317 and #318 (part 2a) (#554)
- Record edit lock: a record being edited on one PC is read-only on the others (#546) (#550)
- Docs: user guide (EN/AF) and docs up to date with the changes since v0.8.0, part 1 (#553)
- Sync: equal-time edits converge on one winner (#536) (#549)
- Payment set back to 0 returns the invoice to Issued (#318) (#542)
- Cancelled invoice prints CANCELLED, no Balance Due (#317) (#541)
- Payment history on an invoice (#178) (#548)
- Stress test U4 follows the visible installer (#471) (#545)
- New invoice prints today's banking details (#319) (#543)
- Recheck Expired and Overdue automatically (#179) (#537)
- Fix bugs found by the pre-handover stress sweep, with 300+ new regression tests (#534)
- Release build read-only, small publish job (#150) (#538)
- Ask before saving a customer with quotes or invoices (#177) (#539)
- Fix smoke scenario S13 (#48 first run) (#540)
- Update button runs the installer with a progress window (#471) (#535)
- Sync dev with master after v0.8.2 (#512)

## v0.8.2 - 2026-12-26

**What's new for you**

- **Sync no longer gets stuck on one customer.** A customer saved with an unrecognised province used to stop syncing between PCs. It no longer blocks anything.
- After an update, wait a few seconds before opening the app again.

**Technical changes**

- Sync: a customer with an invalid province must not block sync (#507)
- Agent team: DevOps owns releases (#504)
- Agent team: new handoff order, BA closes on test evidence (#500)

## v0.8.1 - 2026-12-26

**What's new for you**

- **Install updates with one click.** When a new version has finished downloading, Settings > Updates shows an Install now and restart button. A progress bar shows while it installs, then the app opens again by itself on the new version.
- **Joining a sync group is safer.** When you join, the information already on this PC is kept and combined with the group's. Nothing is wiped. A backup is still made first.

**Technical changes**

- Update: Install button with progress bar restarts into a downloaded update (#496)
- Sync: joining a group merges the PC's own data instead of replacing it (#498)
- Sync dev with master after v0.8.0 (#493)
- Add agent team (orchestrator + 6 roles) workflow (#494)

## v0.8.0 - 2026-12-26

**What's new for you**

- **Overdue jobs are easier to read.** If more than 5 jobs are past the date you promised, the warning list shows only 5, with a View more button. It opens a table of your customers and how many overdue quotes each one has. View quotes shows that customer's overdue quotes, and you can click one to open it.
- **Merge duplicate customers.** The Find duplicates button on the Customers screen lists customers that share the same cell number and email, and lets you merge them into one.
- The Job cards screen loads faster when you have a lot of quotes, and the spell checker is turned off in text boxes.
- After an update, wait a few seconds before opening the app again.

**Technical changes**

- Merge duplicate customers that share the same cell and email (#484)
- Overdue quotes: show 5 then View more, grouped by customer (#482)
- Bump typescript from 7.0.2 to 7.1.2 (#480)
- Bump playwright-core from 1.66.0 to 1.66.1 (#479)
- Bump electron from 45.7.0 to 45.8.2 (#478)
- Bump softprops/action-gh-release from 3.0.6 to 3.1.0 (#477)
- Release script lists the tickets a release closes (#323) (#465)
- Sync copies the main PC logo file to the other PCs (#475) (#476)
- Business settings screen refreshes in place when settings change (#473) (#474)
- Job cards board loads only what it shows (#346) (#468)
- Turn the built-in spellchecker off (#332) (#466)
- Script for a review branch that shows only the next release (#324) (#467)
- Fix npm audit: override plist to 6.0.2 (#469) (#470)
- Sync dev with master after v0.7.1 (#463)

## v0.7.1 - 2026-12-21

**What's new for you**

- **Business settings save by themselves.** A moment after you stop typing, or when you leave the screen, your changes are saved. The Save settings button is still there.
- **One main PC for business settings.** The PC where sync was started decides the business settings (name, address, bank details, default wording). The other PCs show them but cannot change them; they get any change by themselves. The logo stays each PC's own.
- After an update, wait a few seconds before opening the app again.

**Technical changes**

- Sync: business settings follow the main PC; read-only on the other PCs (#459)
- Business settings: autosave edits (like the customer, product and material windows) (#455)
- Derive the IPC allowlist from the argument rules (no behaviour change) (#452)
- Split the sync polling loop out of SyncService (no behaviour change) (#449)
- Sync dev with master after v0.7.0 (#442)

## v0.7.0 - 2026-12-19

**What's new for you**

- **Sync between PCs.** PCs in the same shop network can share quotes, invoices, customers, products and settings. Turn it on in Settings > Sync and pair the PCs with a code. Newest edit wins.
- **A joining PC's own data is backed up first**, then replaced by the group's data.
- **Each PC has its own letter in quote and invoice numbers** (the first PC keeps its numbers, the others get a letter, for example QT-B000001). Only the first PC hands out letters.
- **Editing a customer no longer undoes payments** made on another PC.
- **Restoring a backup switches sync off** on that PC, with a notice.
- **A warning appears if two PCs' clocks differ** by more than 5 minutes.
- **The pairing code is hidden** until you press Show code.
- **Your own logo prints** on documents issued on another PC.
- **Clearer messages on the Sync screen.**
- After an update, wait a few seconds before opening the app again.

**Technical changes**

- Bump electron from 45.6.2 to 45.7.0 (#426)
- Bump playwright-core from 1.65.2 to 1.66.0 (#425)
- Bump @types/node from 26.6.11 to 26.6.12 (#424)
- Bump softprops/action-gh-release from 3.0.5 to 3.0.6 (#423)
- Regenerate user guide PDFs after sync review fixes (#438)
- Sync screen: Join/Start cannot run twice, "could not answer" told apart, waiting records shown (#420) (#436)
- Sync listener limits: 64 KB questions, 5 s question deadline, ignore resent announcements (#419) (#429)
- Customer edit no longer undoes payments made on another PC (migration 17) (#435)
- Sync: only the PC where sync was started hands out number letters (#434)
- Restoring a backup on a PC in a sync group switches sync off there, with a notice and a warning before switching on (#415) (#432)
- Sync: warn when two PCs' clocks differ by more than 5 minutes; refuse times in another format (#431)
- Sync: hide the group code until Show code is pressed (#430)
- A quote or invoice issued on another PC prints this PC's own logo (#418) (#427)
- Sync part 3: Settings > Sync screen, guide pages and e2e (#411)
- Sync part 4: a letter per PC in quote and invoice numbers (migration 16) (#410)
- Sync part 2: encrypted LAN sync engine and transport (migration 15) (#409)
- Stop line deletions filling sync_tombstone (migration 14) (#408)
- Sync dev with master after v0.6.2 (#406)
- Add LAN-only sync exception to CLAUDE.md network rule (#388)

## v0.6.2 - 2026-12-18

**What's new for you**

- **Click a customer's name** to see all their quotes and invoices in one window. You can preview or download each one.
- **Edit a quote that is in To do** (Accepted) or in production. Issued, rejected, expired, completed and invoiced quotes stay locked.
- **Edit and Deactivate** stay on each customer row.
- **Edits save by themselves** in customer, product and material windows. A new quote you started is kept as a Draft when you leave it.
- **Names get capital letters** automatically for materials, products and clients.
- **Changing a customer** updates their details on all their quotes and invoices.
- **Material units** (each, meter, pair) can be changed in Settings.
- **Draft quotes** use the current default notes and terms.
- After an update, wait a few seconds before opening the app again.

**Technical changes**

- feat: customer history dialog; To do quotes editable (#400, #402) (#401)
- Drafts show the current default notes and terms (#396) (#398)
- Sync dev with master after v0.6.1 (#399)
- Autosave edits in customer, product and material dialogs (#397)
- Save new quotes as drafts on leaving and silently while typing (#394)
- Auto-capitalise names of materials, products and clients (#392)
- Editing a customer updates their details on all quotes and invoices (#390)
- Add a Material units list (each, meter, pair) to Settings (#389)
- Sync part 1: unique ids and change tracking (migration 12) (#386)
- Allow editing a quote that is in production (#379)

## v0.6.1 - 2026-12-18

**What's new for you**

- **Editing a customer.** If you click a quote link in a customer's History, the Edit customer window now closes and the quote opens on its own.
- **Typing notes on a quote** no longer makes the screen jump up and down.
- **Name changes.** The guides, backup file names and diagnostics now say Quote.ED.
- After an update, wait a few seconds before opening the app again.

**Technical changes**

- Stop the quote screen jumping while typing in Notes (#374)
- Close dialogs when the screen changes (#372)
- Rename the visible "Leather Quoting" names to Quote.ED (#370)
- Sync dev with master after v0.6.0 (#358)

## v0.6.0 - 2026-12-18

**What's new for you**

- **Quotes now promise 14 days.** How long each item takes to make is private to you and is not shown to the customer.
- **Drafts.** A quote you started can be saved as a Draft. If the customer already has a draft, the app asks before making a second one.
- **Job cards tab.** A board of accepted quotes where you set start and finish dates. You can also set a promised completion date, and the app warns you when a job is getting close to it.
- **Sales & profit tab.** Record what each product costs you, and see price, cost and profit side by side.
- **Collection or courier.** Each quote and invoice can say whether the customer collects or you deliver. The collection address starts empty; type your own in Business settings.
- **Business details and bank details** are now entered in separate fields, and customer addresses too.
- **Production time** is a number, and its units (days, weeks and so on) come from one list in Settings.
- **Dark mode.** A button at the top right switches between System, Light and Dark.
- **Downloads are tidier.** Quotes, invoices and diagnostics files are saved in the Quote.ED folder under Exports, in a folder for each customer.
- **A cancelled invoice owes nothing.** Its balance is now 0.00, including invoices you cancelled before.
- **Your data after an update.** Data from version 0.4.0 and earlier is found again after an update, and the app asks you if it finds two sets.
- **Lists stay fast** as your data grows.
- **More careful with your privacy.** Customer names are kept out of the log files, and the app only uses a logo from its own logos folder.
- **Updates now come from the Quote.ED page on GitHub.**
- The user guides (English and Afrikaans) are brought up to date.
- After an update, wait a few seconds before opening the app again.

**Technical changes**

- Replace Leatherops references with Quote.ED (#353) (#354)
- Collection address starts blank (#268) (#352)
- Update source names the repo Quote.ED (#349)
- Database-file tests in their own pool with 30 s per test, as the owner approved (#311) (#334)
- Clicking a job in the start-up promise window closes the window (#343) (#345)
- Leaving a new quote that gets saved keeps the address of the next page (#341) (#344)
- Guides: private line time, the draft question and the promise warnings (#337) (#342)
- Save a draft that has an empty extra line, leaving that line out (#336) (#340)
- Add the seven shared agent skills to the repo (#188) (#339)
- User guides catch up with this release; one diagnostics wording in all five places (#296 #325 #187 #237 #240 #247) (#338)
- Bloat watch: drop unused job-card fields, merge duplicate CSS, print sizes in CI (#209) (#335)
- Code standards cleanup: product error field, onclick, column helper, parallel loads, one attempt helper (#208) (#333)
- Doc comments for this release; search() comments say the lists stop at 500; "No customer" (#321) (#331)
- Only use a logo from the app's own logos folder; never read a network path (#320) (#330)
- Folder names: also catch COM¹-³, LPT¹-³, CONIN$, CONOUT$ and "Con .Smith" (#322) (#329)
- A draft keeps a customer past the first 500; lists show its name (#316) (#328)
- Mask every customer in the log, not only the first 500 (#315) (#327)
- Find the data of v0.4.0 and earlier after an update; ask when two sets exist (#183) (#326)
- Start-up sweep: search the temp folder for old copies only until it has worked once (#314)
- Diagnostics bundle: list each warning and error once (#313)
- Doc comments for every class and method in src/services, now checked by the doc-comment test (#312)
- Quote lists read all items in one query (#309)
- IPC size cap: every value counts against the call total (#307)
- Move the doc-comment checker out of a test file so its suite runs once (#310)
- Log masking: rebuild the pattern only when the customer list changed (#308)
- Test the log-masking wiring through the real container (#306)
- Cancelled invoices owe nothing: balance 0.00, plus a database update for ones already cancelled (#305)
- Update check: survive a synchronous throw, end a manual check after a failed download (#295)
- Read finance sale lines in one query (#294)
- Compute sale total and profit once per row (#293)
- Fast name masking at the term cap (trie pattern) (#292)
- Mask diagnostics SYSTEM section, soften privacy wording (#291)
- QuoteService: doc comment back on prepare() (#281) (#290)
- Diagnostics: read logs once, survive a rotated file (#271) (#289)
- IPC arg rules: object keys count against the size cap (#288)
- Backup sweep: also remove old lq-check-/lq-restore- temp folders (#287)
- Log masking: count distinct customers when deciding a word is common (#286)
- IPC arg rules: search limit in the rule, drop ID_ARGS, overall size cap (#277)
- Keep a timed-out update check in flight until it settles (#276)
- Backup check copies go in a scratch folder swept at start-up (#263) (#275)
- Log masking: keep newest customers, skip common words (#264) (#274)
- PDF channel: shared id rule and validation error (#265) (#273)
- Windows device names as customer folder names (#261) (#272)
- Show the promised completion date and warn when a job nears it (#249)
- Save downloads in QuoteED/Exports/Quotes|Invoices/<customer> with dash-delimited names (#246)
- CLAUDE.md: what bloat means (#260)
- Finance tracker: product cost + profit = price, Sales & profit tab (#256)
- Size check counts CRLF as LF (#258)
- Save a started quote as a Draft; ask before a second draft for the same customer (#243)
- Quote promises 14 days; production time per item is private to the merchant (#245)
- Save diagnostics in Exports\Diagnostics and name the file QuoteED-diagnostics (#251)
- Fix the semver audit advisory so CI can pass (#252)
- Bump electron from 45.6.0 to 45.6.2 (#233)
- Production unit usage and rename ignore capitals and spaces (#210)
- Theme: a blocked localStorage no longer stops the app starting (#211)
- Bump electron from 45.5.0 to 45.6.0 (#196)
- Bump playwright-core from 1.65.1 to 1.65.2 (#195)
- Bump softprops/action-gh-release from 3.0.4 to 3.0.5 (#194)
- Bump actions/setup-node from 7.1.0 to 7.2.0 (#193)
- Dark mode: a top-right button to switch between System, Light and Dark (#198)
- Job cards tab: a Kanban board of accepted quotes with start and finish dates (#200)
- Production time is a number and the unit comes from one master list in Settings (#186)
- Add indexes so lists stay fast as data grows (#185)
- Database refuses unknown status and discount type values (#184)
- Fix npm audit: glob and minimatch advisories in build tooling (#204)
- Fix npm audit failures: cross-spawn 7.1.2 and tar 8.1.0 (build tooling) (#191)

## v0.5.0 - 2026-11-29

**What's new for you**

- The app is now called **Quote.ED**, with the new ED Leather Art icon.
- **Backup and restore now ask you inside the app first.** Restoring says plainly that ALL your current data will be replaced, and Windows still asks once more. Cancel is always the safe answer.
- **Restoring a backup is safer.** The app checks the backup, keeps and checks a safety copy of your current data, always tries to reopen your data if anything goes wrong, and refuses files that are not Quote.ED data.
- There is a new **Help** entry in the sidebar. It opens the user guides (English and Afrikaans) and shows which version you are using.
- **Settings > Diagnostics** keeps a small activity and error log on your computer (it holds no customer details), lets you save one file to send to your developer, and shows how much disk your data, logs and backups use, with a warning if something gets very large. If the app did not close properly last time, it tells you.
- The "Updated to version..." window now lists every version you missed, and it scrolls when the list is long.
- Switching automatic updates off now also discards an update that was being downloaded.
- Preview PDFs no longer pile up in the temporary folder, and customer names are kept out of the log files.
- The user guide has new pages for Help and Diagnostics, and a clearer Backup and restore page.
- After an update, wait a few seconds before opening the app again.

**Technical changes**

- Help screen in the sidebar with both user guides, shipped in the installer (#172)
- Bloat watch: size budgets in CI, disk use on the Diagnostics screen, log growth test (#169)
- Backup and restore: ask in the app first, keep the Windows dialogs as the second safeguard (#168)
- Add checkAuthors to the heavy test list so dev CI is green again (#167)
- Mask known customer names in all log text (#159)
- Run the heavy script tests in their own pool so they stop starving the fast tests (#164)
- Add scripts/dev/check-authors.sh: who created every issue, PR and comment (#163)
- Doc comments for src/main and src/infra, enforced by the test; tidy ipcArgs (#153)
- Docs: reviews are one-way; remove the reply round counter (#157)
- Clear preview PDFs from the temp folder at start and quit (#152)
- Release scripts: commit subjects are data, not a printf format (#151)
- Diagnostics log privacy audit: mask paths and banking values, base names only (#132)
- Reviewer guide for a new reviewer, and how the assistant answers (#144)
- Reviewer/assistant loop guard: round counter script and written rules (#146)
- Updates: fix progress without an accepted update, add state-transition tests (#133)
- What's new: tests for missed releases, and the list scrolls inside the window (#142)
- Restore: check the safety copy first, stage the put-back, always try to reopen (#131)
- Release gate: the latest tag must point at a commit on master (#134)
- IPC: refuse every non-allowlisted name on every service, tested generically (#135)
- IPC: an argument rule for every allowlisted method (#136)
- Tests for legacy database variants and the written rule for application_id (#137)
- Crash marker: hard-kill test with a real second process, false-positive window documented (#138)
- Document why the rollback script keeps master's bookkeeping files (#139)
- Updates: events after switch-off cannot change the status; event-level tests (#140)
- Stop tracking generated smoke-test results (#129)
- Correct the sync script's claims: squash-only merges cannot carry master's history into dev (#130)
- Sync dev with master so PR #113 stops conflicting (#115)
- Central argument checks before any service method runs (#104)
- Record the owner decisions on quote-to-invoice and the update shortcut (#109)
- Database identity mark (application_id) so foreign files are recognised (#108)
- Updates: warn on a damaged preferences file; switching off discards a pending download (#107)
- Release scripts: stop on a non-conflict revert failure, clean up on Ctrl-C (#106)
- Use the supplied ED Leather Art icon for the app and installer (#105)
- Rename the app to Quote.ED, keeping existing data where it is (#112)
- Manual workflow: smoke-test a published installer on a fresh Windows runner (#110)
- User guide: page on sending the diagnostics file (EN + AF) (#103)
- Split the release-script and PDF-layout tests by requirement (#102)
- Tell the user when the last run did not close properly (#101)
- Add npm run logs:summary to digest a diagnostics file (#100)
- Add script to sync dev with master after a release (#96)
- Local diagnostics log: redaction, rotation, breadcrumbs, viewer and export (#98)
- Sync dev with master after v0.4.0 (#94)
- Split the quote builder into small documented classes (#92)
- Dashboard: separate Accepted (not started) and In production tiles (#91)
- User guide in English and Afrikaans with numbered callouts on every page (#90)

## v0.4.0 - 2026-11-28

**What's new for you**

- When you add items to a quote you can now pick the unit (each, pair, hour and so on) from a list, and add your own with "Add unit...". The price column now says "Price per unit".
- The red dustbin button removes an item. It is hidden when there is only one item, so you cannot remove the last one by mistake.
- If you are in the middle of a quote and look at another screen, such as the product list, your quote is still there when you come back.
- A draft quote keeps its customer, even if that customer was made inactive later, and the Quotes list now shows the customer on drafts too.
- Before a quote can be issued you must fill in the customer, the expected production time and its unit. A quote also needs a customer before you can preview or save its PDF. The subject stays optional.
- Each backup is now a single file, and its name shows the date and time, for example LeatherQuoting-backup-2026-11-28_21-47.sqlite.
- Restoring a backup is now safer: the app first checks that it can open the backup, and if anything goes wrong it puts your previous information back.
- The app now refuses to open data that was saved by a newer version, instead of risking your information.
- If the internet is slow or stuck, the update check now gives up after a minute instead of waiting forever.
- The window title shows the version of the app.
- This "what's new" window is easier to read.

**Technical changes**

- Safe restore and UI security guard tests (builds on the PR #61 conflict fix) (#82)
- Fix the real findings from the PR #61 review (update-check timeout, extra tests) (#77)
- Friendlier what's-new text for people who use the app (#74)
- Keep a half-filled quote while visiting other screens (#67)
- Mandatory customer and production time to issue; PDF needs a customer (subject stays optional) (#66)
- Split the monolithic e2e file into one file per feature (#73)
- Release scripts read GitHub's tags, never the local clone (#72)
- Quotes list shows the customer for draft quotes (#65)
- Backups are one file with a descriptive local-time name (#68)
- Refuse a database saved by a newer app version (#69)
- Database change policy with migration test harness and guard tests (#70)
- Draft keeps its customer when the customer is inactive (#64)
- Dev helper scripts for repeated steps (#63)
- Smoke-test module: 14 Playwright scenarios with logs written to be read (#47)
- Quote line unit dropdown with "Add unit…", "Price per unit" (#54)
- Demo data: script that builds a sample database (#57)
- Show the app version in the window title bar (#60)
- Items: dustbin remove button and "Price" label (#50)
- Add verification rules: ask the source of truth, mark the untested, correct errors everywhere (#39)
- Cap CLAUDE.md at 200 lines with a failing test and an early warning (#44)

## v0.3.0 - 2026-11-28

- Auto-update from public GitHub Releases, with a what's-new notice (#32)
- Fix the Release workflow: create the tag through the Release API, not git push (#35)

## v0.2.0 - 2026-11-28

- Release flow without direct pushes to protected branches (#22)
- Split the PDF totals sweep into ranges so it stays under 5 s on Windows (#26)
- Record data-at-rest decision: no encryption by design (#20)
- Document claude/user ticket labels (#18)
- Validate IPC senders and allowlist service methods (#10)
- Test PDF layout against spec 6.3 (overlap, clipping, repeated header, totals together) (#12)
- Pin GitHub Actions to commit SHAs and use a read-only CI token (#11)
- docs: testing rules, tests must trace to requirements
- docs: tickets for every change; branches prefixed with issue number
- docs: one branch + PR per change into dev; assistants never merge
- chore: PR-based versioned releases, Node 26, zero known vulnerabilities
- chore: add master/dev branching workflow, promote and rollback scripts

