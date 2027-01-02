# Changelog (everything built so far)

Dates are 2026. Counts are as of the end of each step.

## 2 Jan 2027 — Individual Audit cannot be compiled before submit (migration `0424`)
- Fixed: compiling an unsubmitted Individual round counted every item as zero and left the person unable to submit or start another.
- The database now refuses it (also with "Compile anyway"); the screen shows who it is waiting for. Submit and Force Submit are unchanged.

## 26 Dec — AGICO claims redesign (branch `redesign/agico-claims`; web only, no database change)
- The first page lists what needs action and the money at each portal status, each line opening that list.
- Claim rows show one portal status; account, cheque and check time are inside the opened claim. The other filters and the correction form are folded.
- Review says why each claim is there. E-mail warns when no new e-mail has arrived for 3 days.
- Fixed: **Correct details** and **Mark all as reviewed** never showed, because the screens read the permissions from the wrong place.
- Removed from the first page: the "Recently imported" list.

## 25 Dec — AGICO: the portal status is the only status (branch `feat/agico-portal-only-status`; web only, no database change)
- One **Status** filter with the portal values. The approved/billed/paid/rejected filter, label and edit field are gone; Excel and PDF show the portal status.

## 25 Dec — AGICO portal status (branch `feat/agico-portal-status`; migrations `1803`–`1805`)
- Claims show portal status, account, cheque number and last checked time, with a filter and dashboard counts. REJECTED and Not found are highlighted.
- `1803` and `1804` record the checker tables and functions first applied to the live project under timestamp versions. `1805` adds read access for `agico.view`.
- Live database, 25 Dec: `1805` applied by hand; `1803` and `1804` registered in place of the two timestamp rows (backup `supabase_migrations.schema_migrations_backup_20261225`).

## 25 Dec — Fixes from the redesign review (branch `redesign/review-fixes`; web only, no database change)
- Phone: Add entry has a solid Save bar; Staff credit keeps **Net** on screen; Daily data shows the Diff column; the Invoice Desk total is one slim row; the current page tab scrolls into view; the "new messages" pop-up is not drawn (the bell shows the count).
- The "Workspace /" line, the "‹ Home" row and the second "‹ Closing" button are gone. Closing's start page groups its links.
- One name per page, in sentence case; the small labels above page titles are gone.
- Sales: no duplicate all-time card, the running month is marked in charts, targets show commas, Index, Daily data and Manage fields say so when empty.
- Home and Tasks no longer show six zeros; sign-in names the pharmacy and branch; E-Bill history no longer shows raw error text.
- Manager month arrows sit around the month; Audit says why tabs are grey; empty Health charts and the empty Invoice history pager are hidden.
- Second pass: a single rule under page titles (double rule for totals only); one underlined style for tabs and switches; one-line cards are flat.
- Emergency Billing on a phone: fewer boxes and a shorter status line, bill lines and history as blocks instead of sideways tables, ₨ on the amount to pay.
- Invoice Desk shows ₨ on screen. STR date filters and Gateway guide parts are folded. Clearer Workspace toolbar and titles; shorter empty messages in Counselling, Candela and Inventory.


## 24 Dec — Workspace list: folders and cards (branch `workspace/folder-groups`; web only, no database change)
- The list opens on **Not in a folder**. In every folder view, documents sit in two cards, **Notes** and **Sheets**, closed until opened.
- A search looks in all folders and opens the cards.

## 24 Dec — Workspace redesign (branch `redesign/workspace`; web only, no database change)
- A workbook opens full screen: the app's menus are hidden, the grid takes the rest of the page, and **Full screen** also hides the browser's bars where it can.
- Selecting two or more cells shows Sum, Average and Count.
- New layout for the document list, the note page and the pop-ups; on a phone the sheet toolbar is at the bottom.
- Not yet tried on a real phone.

## 23 Dec — Workspace Sheets formulas: dates (branch `workspace/formulas-g`; web only, no database change)
- **10 new functions:** `TODAY`, `NOW`, `DATE`, `YEAR`, `MONTH`, `DAY`, `EDATE`, `EOMONTH`, `DATEDIF`, `WEEKDAY`, in Pakistan time. `TEXT` now shows times (`hh:mm`, `h:mm AM/PM`).
- Date functions also read a typed date such as `31/12/2026`. A date result needs the cell's Date format to show as a date.
- A sheet using `TODAY` or `NOW` updates by itself when the minute changes, never while something typed is unsaved.

## 21 Dec — Workspace Sheets formulas: text (branch `workspace/formulas-e`; web only, no database change)
- **16 new functions:** `LEFT`, `RIGHT`, `MID`, `LEN`, `TRIM`, `UPPER`, `LOWER`, `PROPER` (`=PROPER("panadol extra")` gives Panadol Extra), `TEXT` (`=TEXT(1200.5,"#,##0.00")` gives 1,200.50; `=TEXT(A1,"dd/mm/yyyy")` shows a date number as a date), `VALUE` (`"1,234.50"` or `"12%"` as a number), `SUBSTITUTE`, `FIND`, `SEARCH` (ignores capitals, understands `*` and `?`), `CONCATENATE`, `TEXTJOIN` (`=TEXTJOIN(", ",TRUE,A1:A9)` joins a column and skips the empty cells), `REPT`.
- Urdu and emoji count as one character each. `TEXT` understands one format at a time (numbers, percent, thousands commas, quoted words, and date codes like `dd mmm yyyy`); anything else gives `#VALUE!`.
- Tests: about 380 new; mutation check 85 changes, every one explained. Not yet tried in a browser.

## 18–19 Dec — schedule sharing, PostgreSQL 17 in CI, RLS policy fixes, documentation sync
- **Counter counselling: send the monthly schedule to company reps (#281, migration `1605`, CCS-10):** per-company Open WhatsApp and "I sent it" on the Schedule screen, with Not sent, Sent and Changed since sent; `counselling_schedule_mark_shared` logs `schedule_shared`; unit tests and a database test.
- **CI runs the database tests on PostgreSQL 16 and 17 (#283):** the `database` job is now a matrix; the 16 job keeps the name `database` (branch protection requires it) and the 17 job is `database (PostgreSQL 17)`. KI-7 closed; the 17 job passed on #284.
- **Migration `1606` (#284):** the five RLS policies that re-evaluated `auth.<function>()` per row (`staff_self_read`, `profiles_self_read`, `user_permissions_read`, `prefs_own_read`, `closings_read`) and the duplicate permissive SELECT policy on `payment_methods` are fixed with the same rules; a database test was added, and test `1406` was made independent of the time of day (it failed between 00:00 and 00:40 PKT). KI-21 closed; unused indexes deliberately left.
- **Documentation sync (19 Dec 2026):** README, PROJECT_STATUS, KNOWN_ISSUES, ROADMAP, TEST_ACCEPTANCE_MATRIX, TESTING, ARCHITECTURE, SETUP, RUNBOOK section 2, USER_GUIDE and the docs index brought in line with `main` at `0e89b96`: counts re-measured (347 unit-test files, 6,895 tests), the Workspace scope, Emergency Billing grants, the open and closed known issues, CI on PostgreSQL 17, the `pages.yml` workflow and the 16th module.

## 18 Dec — counselling shifts, staff alert, cleanup, FK indexes, vitest 5
- **Counter counselling shifts (#277, migration `1603`):** shift-based counselling with a 9 AM reminder; `notify-push` redeployed as v38 so alerts carry the Morning/Evening label.
- **Staff 6 PM alert (#274)** and **Emergency Billing redesign (#276)** merged; the owner confirmed the phone checks and gave the `ebill.*` permissions to two staff.
- **Docs count fix (#275):** migration count corrected so the docs test passes.
- **`notify-ntfy` removed (#278):** source, its test and its CI check deleted; it was never deployed. Docs updated; KI-9 closed; KI-24 added (the `notify-drain` cron job in `0012_notifications.sql` still points at it).
- **vitest 2.1.9 to 5.1.2 (#279):** `npm audit` now reports 0 vulnerabilities; KI-8 closed. One test mock moved to the top level of its file.
- **Foreign-key indexes (#280, migration `1604`):** 158 missing indexes created (idempotent, with a test); verified live. KI-21 partly closed.
- **Live checks:** all 11 Edge Functions compared with the repository (identical, KI-10 closed); migration registry versions `1602` and `1603` renamed to match their files.
- **Owner decisions:** Dropbox normal and Gateway emergency-only (KI-19, KI-13 closed); leaked-password protection unavailable on the free plan (KI-20 closed).
- **Docs refresh:** README, PROJECT_STATUS, KNOWN_ISSUES, ADMIN_GUIDE brought up to date.

## 17 Dec — Emergency Billing: redrawn in the Dispensary Register (branch `redesign/ebill`; web only, no database change; look and layout only)
- **Billing screen:** one screen at 1366x768 and 1280x720, bill grid on the left (it scrolls inside itself, head and totals row stay in view), a totals column on the right that ends in a big **Net total**, Cash, Change, Still due and **Save invoice / New** (they used to sit under the bill and fall off the screen). On a phone, Net total and Save are pinned in a bar at the bottom. The "Workspace / Emergency POS" line is hidden on this screen only. The **U.Dist** column and the **Sale and Return** label were removed (owner approved; nothing else was removed: Receipt disc, VAT, Adjustment and the comment boxes feed the saved bill and slip).
- **Statuses are words with a mark, never colour alone:** Online, Offline, Pending, Failed, Ready for offline billing, Synced, Posted, Refunded, Active, Switched off, no stock. Every History row now has a Status word (an invoice still only on this device reads "Not posted yet"). History columns now start Invoice, Date / time, Customer, Net, Status. Refunded amounts show red in brackets. Held bills show Net total next to the customer.
- **Quiet and loud buttons:** one filled button per place. Refund and Correct are outlined; Remove PIN, Switch off and Remove logo are quiet red text; Print receipt is the filled button in an invoice.
- **Faults fixed on the way (found by measuring the old screen):** popup tops (Product Help search and Close, invoice detail, Refund, report) sat under the app header and could not be clicked; Cash/Change were cut off at 1366x768 and Net total at 1280x720; dark mode had white boxes and an unreadable totals row; the Refund popup hid its quantity boxes on a phone; the report warning's "!" sat on its own line; History and Settings buttons were under 44 px on a phone.
- **Unchanged (by test):** the printed slip at 58 and 80 mm, the Settings preview, CSV/Excel/PDF files (fenced and pinned by hash in `tests/unit/ebill-look.test.js`), every action and message, the PIN rules, F2/F5/Enter/Escape/Ctrl+S in normal and full screen (checked with real key presses in Chrome), `ebill/data/*`, `ebill/domain/*`, `supabase/`.
- **Tests:** `tests/unit/ebill-look.test.js` (new, about 100 checks; each written to fail first). One older test changed on purpose: the U.Dist assertion in `ebill-page.test.js` now checks the column is gone. A fresh whole-branch review found no Critical issue; its 3 Important ones (pale backdrop behind popups in dark mode, clipped focus rings, controls under 44 px on a phone) were fixed with a failing test first.
- **Still rough:** all screenshots are harness shots on stub data in desktop Chrome (sizes 1366x768, 1280x720, 1001, 900, 760, 390; light and dark), not a real phone or printer; no live invoice, PIN, device or setting was touched. A real browser window is shorter than the harness window, so check Save and Net total on the shop PC. The Held bills and Settings tables scroll sideways inside their own box on a phone.

## 16 Dec — Task Master: redrawn in the Dispensary Register (branch `redesign/tasks`; web only, no database, domain or permission change; look and layout only; merged)
- **All seven screens** share one vocabulary. A task is a ruled row in one sheet: a due column (`! Overdue by 2 days` in red with a 3 px rule; amber text when due within two days), the title, one state word taken from the domain's own tone, and one main action with a quiet Details beside it. Urgent is a plain-ink boxed word with a `!`, so it never competes with overdue. Closed work is quieter, in the same order. The database's order and grouping are untouched.
- **My Tasks:** counts moved into the group headings (Overdue and Returned carry `!`), `To do | Done` is the shared segmented control with counts, the first open task is marked "Do this first" (tinted, instructions previewed), and a task sent back shows why in its row (read from the task's own detail, at most five; if that read fails the row shows no reason). A quiet "At a glance" rail on a wide screen.
- **All Tasks:** "Needs you" (overdue, waiting to be checked, sent back, change requests) sums the team overview already loaded plus the existing `pendingRequests` read; Waiting and Change requests lead to their screens, Sent back filters the list (and the status filter now shows it). New task is a real button opening an inline form. The duplicate "Owner guide" link above the list is gone (the tab stays).
- **To Verify:** each row says who handed in, when, and what they wrote or ticked; the button is "Check this work", and opened, the decision comes first. The screen says Start checking is optional.
- **Requests:** Now and Asked for beside the reason, the decision beside them. **Schedules:** a register; the form shows only the fields of the chosen repeat. **Team:** the completion rate first with a thin bar, the five figures under it, no sideways scroll on a phone. **Owner guide:** real bullets, plain titles, the life of a task in the real status words.
- **Fixed on the way:** the Urgent label was 2.42:1 in Dark and a paused schedule 3.32:1 in Light (now 4.78:1 or better everywhere measured); "Cancel this task" is drawn as dangerous (`btn-danger` had no rule); the result of an action stays pinned in view (it used to appear up to 1,052 px above the screen); an opened task no longer repeats its next-step button in the row; the Owner guide has its first tests.
- **Home and the Inbox are untouched.** The old unscoped `tk-` rules stay in `css/tasks.css`, fenced and frozen by a test; all new rules sit under `.tk-app`. Home and the Inbox rendered pixel-identical to `main` in the browser check (the only difference was the header bell's pulse, which `main` also shows against itself).
- **Tests:** 147 Tasks tests in 7 files (were 48 in 3): the look guard (tokens only, frozen old rules, no dead classes, no inline style, decorative marks), shared parts, the row and the opened task, every page, and the Owner guide. Existing tests changed only where the markup changed on purpose (group heading class, the rail text, `.tk-card` to `.tk-item`, the request sentence, the team rate string); every behaviour assertion was kept. Full suite 6,660 tests in 343 files (on the branch rebased onto `main` at `5c8fbf8`), lint, format, secrets, vendor and service-worker checks pass.
- **Browser-checked on a stub backend with invented data** (never production) at 360, 390, 768, 1024 and 1280 px in Light and Dark, plus a 46-task set with an unbroken 118-character title: no sideways scroll, no console error, no tap target under 44 px, text contrast at least 4.5:1, 34 workflow checks (hand in, send back, approve, change request, schedule, cancel, refresh while typing, keyboard, empty, failed and not-set-up states). **Not verified:** a real phone or the Android app's browser engine; whether the Owner's login holds `tasks.view_own`; the messages and the 08:00 reminder on live data.
- **Known limits:** two parts use CSS `:has()` (the schedule form's fields; the pinned message); a browser without it keeps the old behaviour for those. D-81. Spec `docs/superpowers/specs/2026-12-16-tasks-redesign-design.md`, plan `docs/superpowers/plans/2026-12-16-tasks-redesign.md`.

## 16 Dec — Invoice Desk: redrawn in the Dispensary Register (branch `redesign/invoice-desk`; web only, no database change; look, layout and interaction only)
- **New Invoice:** the business is a three-way choice with a tick; changing it with typed items asks first (before, it cleared them silently). One register keeps Net payable, the amount in words and Save in view (pinned above the bottom bar on a phone, a right-hand rail from 1100 px), so the total is no longer below the fold. After saving, the slip appears and focus moves to it; Print invoice and New invoice sit in the register.
- **History:** a find form (Enter now searches), ruled rows that are each one button, a range and a pager at top and bottom, and the preview opens in place and keeps the search and page. Raw template ids are gone from the rows.
- **Products:** business choice first, ruled rows with Active or Inactive as a word and a mark, and a note that saving an inactive product makes it active again (KI-12).
- **Slip:** unchanged in light. In dark it was dark on screen and in print preview (a leak from the table stylesheet); it is now pinned to white on ink, so dark equals light.
- **Faults fixed on the way:** most targets were 36 px; errors showed far from the viewport with focus on the page; the history preview opened about 5,000 px from a row deep in a list; a Products save error stayed after a later save worked; Previous, Next and Remove dropped keyboard focus when they became unavailable; a double tap on Deactivate flipped the product back.
- **Unchanged:** every figure, rule, message and request; `domain/`, `data/api.js`, `manifest.js`, `renderers.js`, `print.js`, the shell, and the database. Whole rupees only; the invoice number is text and duplicates are valid.
- **Tests:** a look test freezes the paper and checks the page CSS (scoped, tokens only, 44 px, every class defined and used); new page tests for focus, double taps and the register. A separate read-only review found 4 Important issues and they were fixed with a test.
- **Still rough:** not tried on a real phone. All screenshots are stub-data harness shots in desktop Chrome at 390 and 1280 px, and no printer was used (print was compared in the browser only). No live invoice was saved, printed or changed. The pinned register with an open phone keyboard and the screen-reader reading of the live total were not tried on a device. The net figure now shows "Rs. —" with the reason beside it when paisa makes it unsavable. History has no "searching" state while a page loads. The preview sits above the list on a phone by style, so it follows the list in reading order. The pager guard is not isolated by its own test. Printer acceptance (Windows 80 mm) is still open.
## 16 Dec — One-click restore test: first green run
- After PR #257, tapping **Run restore test now** on the Tools tab ran the whole drill on GitHub and passed: 10 min 46 s, 153 PASS lines, `RESTORE VERIFIED`, result recorded (`recorded: true`), scratch project emptied afterwards. The Tools tab showed "The restore test passed" and a new Restore test record dated 16 Dec 2026 (4.7 MB, the newest backup). Evidence: the owner's screenshots of the run page and the app (not a CI test).
- The stored `OPS_REPORT_SECRET` in the GitHub `backup` environment is therefore correct (KI-22 narrowed); KI-23 updated. The monthly reminder on the 15th at 14:00 is in the owner's phone calendar, not in the repository.

## 16 Dec — Restore test: first live run, two fixes (branch `fix/restore-test-report`)
- **Found by the first real run (run 49709110856):** the run started from the button and ran to the end, but the last step, recording the result, was rejected by `notify-push` with 400 "invalid report". A success report must carry the day, the size and the **sha256** of the backup; the workflow sent only the first two. `drive-download.mjs` now computes the sha256 and the workflow sends it. A failure report needs none of them, so the 400 most likely means the restore passed; it was not recorded.
- **Also fixed:** the `restore-drill` function's cooldown looked up `activity_log.created_at`; the real column is `at`, so the check silently never blocked a second tap. Both fixes have tests that fail without them (the report is checked against the real `cleanBackupReport` rule; the test harness now records `gte` filters).
- **Timings:** a real run takes about 10 minutes. The page now says so and looks for the result for up to 20 minutes (it was 5 and 15).
- **Deployed:** the fixed `restore-drill` function was deployed to the live project the same day (it is now version 4; its code matches this branch).

## 16 Dec — One-click restore test (branch `feat/one-click-restore-test`; stacked on PR #253; not live until set up)
- **What:** Tools tab, Backups, Restore test: a **Run restore test now** button. It asks the new Edge Function `restore-drill` (owner with the second factor, `tools.view`) to start `.github/workflows/restore-drill.yml`, which downloads the newest Drive backup (`tools/backup/drive-download.mjs`), empties the scratch Supabase project (`tools/backup/scratch-reset.sh`, which refuses the live project and any database without a `dua_scratch` schema), restores with `restore-test.sh`, records `restore_drill` ok or failed through `notify-push`, and empties the scratch project again. The page looks for the result every 30 seconds for up to 15 minutes.
- **Why this shape:** a browser cannot run a Postgres restore, and typing the passphrase or a database string into the app would send them through the Supabase server that the encrypted backups are meant to protect against. The secrets stay in GitHub.
- **Needs (RUNBOOK §6):** a `dua_scratch` schema in the scratch project, the secret `RESTORE_TARGET_DB_URL` in the `backup` environment, the Edge secret `GITHUB_DISPATCH_TOKEN` (fine-grained, Actions read/write on this repository only), and the function deployed. Passphrase-locked backups only.
- **Tested:** unit tests for the Edge function (who may call it, the fixed workflow, cooldown, GitHub errors, no token leak), the Drive download, the result-watching rule and the button; the workflow's restore step was run locally with stand-in tools for success, a mismatch, a wrong passphrase, a crash, an unreachable project and a key-locked backup. **Not tested:** a real GitHub run, a real scratch project, the deployed function. The first live run is the real test (KI-23).
- **Also:** the 15 Dec real restore drill passed (see PR #253); D-10 in `docs/DECISIONS.md` now says so.

## 15 Dec — Users & Access: redrawn in the Dispensary Register (branch `redesign/access`; web only, no database change; look and layout only)
- **By person:** one ruled row per person with a summary line. The state is a word with a mark (Active, Locked, Disabled, Owner account); locked people come first with a red rule and a filled Unlock; Disable is quiet, last and never red (and still has no confirmation, as before). Permissions open inside the person's own row, and the panel's pinned bar is now one find row of about 64 px instead of 217. Set PIN is a proper dialog: a refusal appears inside it, both fields empty, and focus returns to the Set PIN button. By permission leads with who holds it (six names, then "and N more").
- **Faults fixed on the way:** the Set PIN form opened over 2,300 px below its button on a phone and its refusal showed at the top of the page; a disabled person looked like an active holder under a permission; a locked person's state was a grey fragment; most targets were under 44 px.
- Unchanged: every action, message, filter, the role change, the per-change logged save and its rollback, the PIN rules and server messages, all permissions. `data/api.js`, `permissionGroups.js`, `supabase/` and the login screen were not touched. The Audit team page uses the same panel and was checked.
- Tests: 8 new test files; every older Access, Audit-team and login test untouched. A whole-branch review found 3 Important issues and they were fixed with a failing test first (a pinned notice covering the panel's find row; a locked owner with no "Locked" word; leaving the PIN dialog while a save was in flight).
- Part of this reached `main` first (pull request #247); the rest is on the branch.
- **Still rough:** not tried on a real phone. All screenshots are harness shots on stub data in desktop Chrome at 390 and 1280 px, and no live account was touched. The panel's checkbox is 28 px (its whole row is the 44 px target). On the Audit team page its own buttons (Make Deputy Auditor and others) are still 36 px tall. A very short landscape phone can lose much of its height to a pinned notice. The By person | By permission tabs have no arrow-key handling (as before). A locked owner has no Unlock button (as before).

## 14 Dec — Candela Sales: redrawn in the Dispensary Register (branch `redesign/candela-sales`; web only, no database change; look and layout, plus the faults listed below)
- All seven pages and the guide: today and each range total ruled off as the register total, hairline tables that scroll inside their own box, a loss in brackets and red, states as a word with a mark (Online, Offline, Stale, Waiting, Read, Old, Failed, Corrected). "Not an outstanding balance" is now a note above the Credit results. The Gateway says when it was read.
- Faults fixed: an Ask Candela answer left on screen stayed green and "just now" (it now grows to "Old" by itself); Daily History could show an earlier date range after a later one was chosen; History, Reports and the guide pushed the whole phone page sideways; a customer could not be opened from the keyboard.
- Unchanged: figures, permissions, the requests sent, polling and time-out, error messages, the guide's wording, the status pill. The Reports and guide printouts compare identical to the old ones, page image by page image, on stub data.
- Some of this reached `main` first (pull request #239); the rest is on the branch.
- **Still rough:** not tried on a real phone. All screenshots are harness shots on stub data in desktop Chrome at 390 and 1280 px. The Gateway and Ask Candela were never run against the live shop computer. The Gateway's Online or Offline is as of its "Read at" time until you reload. On a phone, figures past the first one or two need a swipe. A long customer name in Reports corrections makes that column wide. A negative share reads "-100%" beside bracketed money. A screen reader is not told when an answer turns "Old".

## 12 Dec — Workspace Sheets formulas: logic and checks (branch `workspace/formulas-d`; web only, no database change)
- **9 new functions:** `IFERROR(value, if_error)` (a friendly word instead of an error, e.g. `=IFERROR(VLOOKUP(A1,D:E,2,FALSE),"not found")`), `IFS` (several conditions in a row), `SWITCH` (pick a result by value, with an optional default), `NOT`, `XOR`, and the checks `ISBLANK`, `ISNUMBER`, `ISTEXT`, `ISERROR`.
- Only the part of the formula that is needed is worked out (the other choices are never touched).
- Tests: about 150 new; mutation check 32 changes, every one explained. Not yet tried in a browser.

## 12 Dec — Workspace Sheets formulas: lookups (branch `workspace/formulas-f`; web only, no database change)
- **5 new functions:** `VLOOKUP`, `HLOOKUP`, `XLOOKUP`, `INDEX`, `MATCH`. For example `=VLOOKUP("6281003",A2:C6,2,FALSE)` gives the name for a barcode; `=XLOOKUP("6281003",A2:A6,C2:C6,"not found")` gives a price or your own message; `=VLOOKUP(750,E2:F5,2)` finds the discount tier for 750.
- A lookup that finds nothing shows the new error **`#N/A`** (you can also type it). `XLOOKUP` can show a message instead.
- A number does not find the same digits stored as text (as in Excel): `6281003` and `"6281003"` are different. Barcodes imported from a CSV file are text, so put quotes around the barcode you look for.
- Tests: about 150 new; mutation check 47 changes, every one explained. Not yet tried in a browser.

## 12 Dec — Workspace Sheets formulas: conditional sums and more maths (branch `workspace/formulas-c`; web only, no database change)
- **19 new functions** you can type in a cell: `SUMIF`, `SUMIFS`, `COUNTIF`, `COUNTIFS`, `AVERAGEIF` (add, count or average only the rows that match, e.g. `=SUMIF(B2:B8,"Tablet",C2:C8)` or `=COUNTIF(C2:C8,">5")`; text matching ignores capitals and understands `*` and `?`), `COUNTBLANK`, `SUMPRODUCT` (e.g. quantity times price), `PRODUCT`, `MEDIAN`, `LARGE`, `SMALL`, `MOD`, `INT`, `ROUNDUP`, `ROUNDDOWN`, `CEILING`, `FLOOR`, `POWER`, `SQRT`.
- Formulas using them update correctly when any cell they read changes.
- Tests: about 110 new; mutation check about 60 changes, every one explained. Not yet tried in a browser.

## 13 Dec — STR: redrawn in the Dispensary Register (branch `redesign/str`; web only, no database change; look and layout only)
- Transfers, Detail, Report and Zero Dispatch now look like the rest of Dua: hairline rows with a heavier rule under the heading, no vertical lines, no zebra, the stage as one full-width bar (All, Awaited, Dispatched, Received) with the chosen segment solid, quiet branch chips, ruled list rows, the Received-from-warehouse figures in the register way (a loss in brackets). The stage is the shared status word (a word and a mark, amber for dispatched, green for received).
- Phone: the date range stays inside its card; Detail's header fields sit three across so the table starts higher; the product keeps a readable minimum width. The tables scroll sideways inside their own box (nothing is pinned, as ruled), so Difference and the other figures need a swipe at 390 px.
- Nothing changed in behaviour: every figure, rule (R1 to R15), filter, search, per-person column and Hide-0-Dispatch choice, permission and cost rule is as before. The printed pages (Detail, Report, Zero Dispatch) are not restyled: their rules are fenced and pinned, and 16 print-media shots (4 pages, normal and stress data, with and without cost) are pixel-identical to main.
- Tests: 4 new STR test files (look and paper guard, parts, Received card look); every older STR test untouched. Keyboard check: Tab through all four pages, every stop has a ring and none is clipped.
- **Still rough:** not tried on a real phone. All screenshots are harness shots on stub data in desktop Chrome at 390 and 1280 px, not a phone. On a phone the Difference column is off-screen until you swipe. A long supplier name on a phone is read by swiping too. The calendar button inside a date field uses the browser's own focus look. The words on Difference are the old ones (see the question in the handoff: a shortfall at the branch shows green "extra").

## 13 Dec — Closing: redrawn in the Dispensary Register (branch `redesign/closing`; web only, no database change)
- Every Closing screen now looks like the rest of Dua: the serif page title with a double rule, hairline rows, the shared Net cash total with its double rule, status words (text and a mark, never colour alone), bracketed red money for a loss, one stylesheet. The guided ledger keeps its 14 sections; the title bar, the section tabs and the progress ticks stay pinned, Net cash and the variance stay pinned on Till to Deposit once Audit has been opened, and Back / Next stay in reach on a phone (they let go while you type). Shift marks (Night, Morning, Evening, Handover) have their own colours in dark and light and a shape each.
- No money rule, saved figure, permission, draft or sync behaviour changed. The 80 mm slip and the A4 Bill Number Sheet are not restyled (pinned by a test). Home, Manager and Sales read the same data as before.
- Tests: 6 new Closing test files; every older Closing test untouched. A whole-branch review found 3 Important issues, fixed with a failing test first.
- **Still rough:** not tried on a real phone. All screenshots are harness shots on stub data in desktop Chrome, not a phone. Very long figures (12 digits in the MEDIQ Extra column) can wrap mid-number at 390 px; the Credit stored Total's double rule shows as a solid bar; some dead CSS remains; the Back / Next bar relies on `:has()` to let go while typing.

## 12 Dec — Workspace Sheets: print and save as PDF (branch `workspace/print`; web only, no database change)
- **File ▾ → Print or save as PDF…**: print the whole sheet or only the selected cells, portrait or landscape (A4), made to fit the page width, with gridlines, row numbers and column letters if you want them, the frozen rows repeated on every page, and a title line with the date and time (Pakistan time). It looks like the grid: number formats, fonts, colours, borders, bold. Rows or columns you hid, and rows a filter hides, are not printed. For a PDF, choose "Save as PDF" in the print window.
- Very big sheets (over 100,000 cells) ask you to select part of the sheet.
- Tests: 43 new; mutation check 57 changes, every one explained. NOT yet checked on a real printer or phone.

## 12 Dec — Workspace Sheets: import and export Excel files (branch `workspace/xlsx`; web only, no database change)
- **File ▾ → Import a CSV or Excel file…** now also takes `.xlsx`: a file with several worksheets shows a list and one is imported as a NEW sheet. You get the values and dates as Excel shows them; a number stored as text (a barcode, `007`) stays text; a formula becomes its result (the message says how many). Colours, merged cells, notes and pictures are not imported.
- **File ▾ → Download this sheet as Excel** saves a real `.xlsx` with your values, dates, number formats (currency, percent, date), bold and other fonts, colours, borders, alignment, hidden rows and columns, sizes and frozen panes. Formulas are saved as their results. Rows a filter hides are left out.
- No third-party library: a small reader of our own with hard limits (a booby-trapped file is refused). Checked against files from Python (openpyxl) and LibreOffice. Not yet checked in Microsoft Excel itself.
- Tests: about 72 new; mutation check 85 changes, every one explained.

## 12 Dec — STR: the warehouse receipts card shows yesterday only (branch `str/received-yesterday`; web only, no database change)
- **Received from warehouse** now shows yesterday's receipts by warehouse with a total, instead of the last 3 days. The awaiting-receipt line is removed.

## 12 Dec — STR: warehouse receipts for the last 3 days (branch `str/received-last-3-days`; web only, no database change)
- The Transfers page starts with **Received from warehouse**: today and the two days before, by receive date, each split by warehouse, with STR count, retail value and a 3-day total, then what is dispatched to us and still awaiting receipt.
- Cost columns appear only for people who may see cost (`str_line_costs` decides).

## 11 Dec — Inventory Sync: Dropbox "Sync now" is back (branch `fix/dropbox-sync-button`; web only, no database change)
- While Dropbox is the source of the stock, Inventory → Sync says "Source: Dropbox" and offers **Sync now** and **Re-read the whole file**, with a short description. A file that would remove more than 20% of products still needs an explicit confirmation.
- The screen follows the newest successful run: when the Gateway writes the stock again, the Dropbox buttons disappear and the live Sync now returns.
- Notes updated: KI-14 and KI-18 closed, owner's phone/printer test statement, Emergency Billing sharing (see ROADMAP).

## 11 Dec — Send via Gmail: a separate saved list for each report (branch `fix/separate-mail-lists`; web only, no database change)
- Sale Report and Daily Check List each keep their own recipient list; before, they shared one.
- **Save list** in the send window stores the addresses without sending. Sending edited addresses applies once and leaves the saved list alone (the first send of a report with no list of its own saves it).
- Both reports start from the old shared list until their own is saved. Lists are per person, as before.

## 11 Dec — Workspace Sheets: filter (branch `workspace/filter`; web only, no database change)
- **Filter** button in the Sheets toolbar: show only the rows you want in a column: pick values from a list (with search), text (contains, begins, ends, equals), number (greater, at least, less, at most, equals, does not equal, between), empty or not empty. Several columns narrow together. The line "12 of 40 rows shown" has a Clear button. It is your own view: nothing in the workbook changes, other people do not see it, and it ends when the tab is closed.
- **While a filter is on,** a change that would write into a row you cannot see (paste, fill, delete, cut) is refused whole with a sentence; formatting still works; Copy takes only the rows you can see; Sort still works.
- Delete over a selection and Ctrl+B/I/U now say why when they are refused instead of doing nothing.
- Tests: 75 new; mutation check 55 of 56 caught, 1 equivalent.

## 11 Dec — Workspace Sheets: import and export CSV files (branch `workspace/csv`; web only, no database change)
- **File ▾** in the Sheets toolbar: **Import a CSV file…** makes a NEW sheet from the file (your other sheets are never touched); **Download this sheet as CSV** and **Download the selected cells as CSV** save a file that Excel opens correctly, Urdu included.
- Import keeps barcodes, phone numbers and numbers with a leading zero as text, never turns anything into a formula, understands commas, semicolons and tabs, quoted text with line breaks, and files saved by old Excel. You choose how dates are read (day/month/year is the default). Files over 5 MB, or over 10,000 rows or 100 columns, are refused with a sentence; nothing is cut off.
- Export writes what you see (a date as 05/03/2026, a price as PKR 1,200.00), the result of a formula, and a note that CSV keeps values only.
- Tests: 79 new; mutation check 60 changes, every one explained.

## 10 Dec — Gateway: live Sync now, four more reports, bill numbers fixed, Gateway guide in the app (PRs #198–#204; migrations 1506–1508)
- **Live "Sync now" (migration `1507`, off until switched on):** the Inventory Sync screen asks the shop computer for the same full read as the hourly cycle and shows "Done. N products: X added, Y changed, Z removed." (tested 10 Dec 11:17: 5,774 products, 6 changed, stock matched Candela). Shop-wide limit of one update per 5 minutes. The old Dropbox buttons are gone from that screen.
- **Four more reports (migration `1506`, off by default):** bill lines, top bills by value, top products by quantity and by value. Top bills, top products by value and bill lines reconciled with Candela on 10 Dec. A bill number in a list is now a button that opens that bill (PR #204).
- **Bill number fixed (PR #203):** Candela's printed "Receipt #" is `sale_id`, not `invoice_no`; Bill lines, Top bills, Returns by date and the ledger reference now use it. Older numbers the owner noted (for example invoice 2491396) were the old style and must be looked up again.
- **Migration registry drift fixed:** a cleanup job applied directly to production on 9 Dec (cron history older than 72 h deleted daily at 03:30) blocked `1506`/`1507`; the registry row was renamed to `1508` with the owner's approval and the file added (PRs #199, #200). See RUNBOOK, "Migrations and the live registry".
- **Gateway guide (this change):** Candela Sales, Gateway, "Setup and rollback guide" (owner, `gateway.manage`): numbered steps to go back to Dropbox and to bring the gateway back, with Print / Save as PDF; the same text in `docs/modules/gateway-guide.md` (a test keeps them equal).
- **Docs:** gateway design, RUNBOOK, gateway README, KNOWN_ISSUES (KI-16, KI-17), DECISIONS (D-76 to D-78) and the user guide brought up to date.

## 10 Dec — Inventory in the Dispensary Register look (branch `redesign/dispensary-register`; web only, no database change)
- **All 7 Inventory screens redrawn on the shared tokens:** Overview, Stock Ledger, Reorder, Excess Working, Health, Deactivated, Sync. Same screens, tabs, routes and exports; the small "Inventory" label above titles is gone.
- **Lists are one ruled sheet of rows:** name and code on the first line, separate fact phrases under it, the figure at the end (stock, rupees, or "Buy 25"). On a desktop the row spreads into name, facts and status columns.
- **Money and quantities, one way on screen:** `₨ 1,234`, a loss as `(₨ 1,234)` in red, a unit price with paisa only when there are some (`₨ 12.50`), stock with up to three decimals (`0.125`, `2.7`). A sum is a ledger total: Overview's stock worth, the Ledger value, Reorder's "To buy", Excess's "Excess (whole packs)", Health's "Stock value".
- **Status words:** Excess, Retained, Reorder, Dead stock, Healthy, Updated, Failed and the rest are one thin-boxed word (amber needs a look, green is fine or done, red is a failed or refused sync). The old badges are gone.
- **Overview:** only the search is pinned (it now clears the shell bars); while a search is typed the menu and the stock worth fold away so results get the room on a phone.
- **Health:** the doughnut is removed (the counts are in the class tabs); the two bar charts take the theme colour and show compact axis numbers with rupee tooltips. Fixed a console error, "Canvas is already in use", that appeared when two redraws overlapped.
- **Fixed:** Reorder's checkboxes were full width; the Excess filter numbers sat inside the checkbox sentence and wrapped badly; Health drew with literal hex colours and inline styles (both gone, now guarded).
- **Kept:** every figure, rule, permission, export and the printed page (pinned by a saved copy of the print CSS); Emergency Billing's `.note-info` look (the class moved to the shared stylesheet).
- **Review fixes (11 Dec, branch `redesign/inventory-review-fixes`):** Reorder's "Top N" box now really hides on the All tab (a grid `.field` was beating the hidden attribute); the keyboard focus ring on the Overview menu links is no longer clipped; Overview writes no "₨ 0" stock worth when there are no products; a loss in the note under a figure is red too; every Retain button names its product; Health's charts have an image role, and a failed chart load keeps the canvases so a later Refresh brings the charts back (it used to throw). Several tests that could not fail were tightened.
- **Still rough:** the Overview search hint is cut off at 390 px; Reorder's Sort menu cuts "Least cover first" on a phone; "days old" and "days of cover" wrap under their number box in the Excess filters at 390 px; "1 days of cover" keeps its old wording; chart axes use K, M, B where a reader may expect lakh and crore; printed paper, CSV and Excel still write a loss with a minus sign while the screen uses brackets; touch targets are below the app's 44 px (tabs 40, small buttons 36, "Other windows" 32; all pass the 24 px minimum); tab lists have no name and no arrow-key movement (as before); checked in a browser harness with stub data, not yet on a real phone or against live data.
- **Tests:** `inventory-look`, `inventory-fmt`, `inventory-parts` added; `shared-register-parts` added; overview, screens and deactivated tests extended. 5,132 passing.

## 9 Dec — Candela Gateway cut over; Ask Candela live (PRs #189, #192, #195, #196; migrations 1503–1505)
- **Cut-over done, step by step with the owner:** Dropbox pull (cron job 1) off, `GATEWAY_INGEST_MODE` = `live`, first live apply `HTTP 200`, hourly task at minute 57. Rollback stays available.
- **Phase 2 queue (`1503`, `1504`):** request queue, allow-list of reports, master and per-report switches, owner Gateway screen, Ask Candela. First reports: sales by date, returns by date, product ledger, all reconciled with Candela by the owner.
- **Timeout (`1505`):** `service_role` statement timeout 30 s (was 8 s); the earlier hourly runs that hit "statement timeout" are gone (12 of 12 ok since).
- **Gateway screen polish:** "last heard" turns red after 2 minutes (the poller checks in every minute), old disabled devices are hidden, a blank return reason shows a dash.

## 8 Dec — Audit in the Dispensary Register look (branch `redesign/dispensary-register`; web only, no database change; merged to main 9 Dec)
- **All 20 Audit pages redrawn on the shared tokens:** Overview, Tools, Engagements, Engagement, Round, Counting, Review, Corrections, Final, Reports, Individual audits (monthly overview, rounds and progress, review, reports, start), Templates, Expiry, Racks, Barcode, Team access. Same pages, tabs and routes; no navigation change.
- **Crimson retired** (owner decision AUD-12 reversed): Audit uses the app's teal like every other module. Red now only means money is wrong, green means confirmed, amber means attention.
- **Money and quantities, one way on screen:** `₨ 1,234,567.50`, a loss as `(₨ 301.50)`, a difference as `+1,234` or `(3)`; thousands separators on every count. A new helper, `domain/figures.js`, does this; a total is a ledger total (hairline above, double rule below) on counting, Review, Final and the individual result.
- **Counting:** figures not yet counted are muted, not red; a shortfall turns red only once it is counted; the running net is a ledger total.
- **Status words:** one thin-boxed word coloured by state (open, counting, compiled, final, verified, rejected, near expiry, sold, discarded, has all, has some). The old chips and the small "Audit" label above page titles are gone.
- **Tables:** Review, Final and Reports tables stack into labelled lines on a phone (they did not fit before). The printed pages, CSV, Excel and PDF are untouched and pinned by a saved copy of the print CSS.
- **Kept:** every figure, rule, permission and feature; the counting calculator, offline outbox and live popup.
- **Still rough:** printed and exported paper still writes a loss as `-Rs 567` while the screen writes `(₨ 567)`; the tab strip and the pipeline step bar scroll sideways on a phone (by design, but the last tab is partly hidden until you scroll); the Individual audit staff list has its status word centred between two text lines; the Team access `◐` glyph depends on the phone's font; several small buttons are under 44 px tall; not yet checked on a real phone.
- **Tests:** `audit-look`, `audit-figures` and `audit-team-access` added; count, compile, final, expiry and history tests extended. 4,730 passing.

## 7 Dec — Candela Gateway: client on SERVER16, Phase 1 Supabase pieces written (branch `gateway/phase1`; nothing applied or deployed; no change to the app)
- **Client (`candela-gateway/`, PowerShell):** runs the five approved read-only queries on SERVER16 as `fdpp` and writes `snapshot.json`. Queries are hash-locked and identical to the old Dropbox script; output matches the old file except rows that changed in between. Measured: four small queries about 2 s, product query 18 to 19 s, full run about 35 s. Not scheduled, nothing sent anywhere.
- **Supabase side, local only:** migrations `1500`–`1502` (`gw_devices`, `gw_status`, `gw_shadow_report`; token, status and shadow-comparison functions, service role only), Edge Function `ingest-candela-snapshot` (shadow or live by the server secret `GATEWAY_INGEST_MODE`, default shadow), shared `_shared/inventory-payload.ts` and `_shared/gateway.ts`. Dropbox sync untouched.
- **Decisions and issues:** D-74 (client on SERVER16 as `fdpp`), D-75 (mode is a server decision); KI-13 (over-powered account, owner-accepted), KI-14 (old Dropbox App Secret still to rotate).
- **Tests:** `gateway-queries` (26), `edge-ingest-candela-snapshot` (55, including a parity test against the Dropbox function), database test `1500_gw_test.sql` (90 checks).

## 7 Dec — Home in the Dispensary Register look (branch `redesign/dispensary-register`; web only, no database change)
- **Home restyled:** the money sections sit on one ruled sheet; the day's takings are a ledger total (hairline above, double rule below); changes read `+64,792` / `(24,977)` and `+58.6%` / `(7.8%)`, amounts `₨ 614,758` / `(₨ 48,210)`; no arrows, minus signs or coloured dots on money. Needs attention and the Action Centre are a ledger list; Business intelligence is three plain panels; messages, My work, My tasks and Staff and team are ruled rows and a grid that fits a phone.
- **Fixed:** an older stylesheet squeezed the takings into two cramped columns on a phone; the Staff and team table overflowed a 390 px phone; the shell's new-message notice sat in the wrong place.
- **Kept:** every figure, rule, permission, realtime channel and refresh; Tasks' own wording for the completion rate; no printed paper on Home.
- **Still rough:** the Home quick search was not seen in a screenshot (it is covered by the token guard and tests only); Recent activity and the payroll slip were moved onto the tokens (the slip now reads `₨ 36,900` and `(₨ 5,000)`) but not redesigned; the Business intelligence Transactions panel has no chart, so the three panels differ in height; the Staff and team table keeps a two-line person name at 390 px; several buttons and text links on Home are under 44 px tall; Task Master's urgent label and pills inside My tasks keep their old look; Home's `.ops-status` and `.home-empty` rules also reach Task Master and Inbox screens.
- **Also fixed after the final review:** the Action Centre showed `Rs 12,345` in a deposit-mismatch item (now `₨ 12,345`); stale Business intelligence or Recent activity now says so where it is shown, not only inside the closed Needs attention panel; the target bar has a visible track; the month total is no longer set smaller than the day's figure.
- **Tests:** `home-look`, `home-figures`, `home-sheet-page`, `shell-notice-position` added; `home-css-tokens` has no allow-list. 4,686 passing.

## 6 Dec — Sales in the Dispensary Register look (branch `redesign/dispensary-register`; web only, no database change)
- **All 12 Sales pages restyled:** Add Entry, Dashboard, Index, Daily Data, Diff Report, Cash to Deposit, Last Day, Sale Report, Sale Book, Targets, Manage Fields, Daily Check List. Differences are written `+64,792` or `(1,287)` (red for a loss), growth `+15.4%` or `(7.8%)`, with no arrows or minus signs. Sentence-case labels, no gradients, no hex colours in Sales CSS (a test guards both stylesheets).
- **Fixed:** the running total on Add Entry (and Manager's Petty total) was hidden behind the sticky page tabs; the shell now publishes the offset (`--stick-top`). The target bars on Index never drew; Dashboard no longer overflows a phone; Targets showed a clipped target box on a phone; Jazz Cash rows overlapped on a desktop after the owner-Edit change.
- **Kept:** every figure, chart, rule and permission. Dashboard keeps all numbers and charts; the all-time total is one flat banner.
- **Unchanged and pinned by tests:** the Sale Report card, Sale Book, thermal slip, the Check List report and every print rule.
- **Still rough:** the Dashboard year-on-year legend swatches are small; the Index "(89.7%) vs last year" for a month that has only just started compares part of a month with a whole one (existing behaviour); Check List section titles show as stored in the template; the Cash to Deposit breakdown receipt and printed paper use a minus sign where the page uses brackets; the desktop page tabs wrap to two rows; the tablet icon rail is not built; several modules still share one icon.
- **Tests:** `sales-lists`, `sales-settings`, `checklist-look`, `sales-entry-page`, `dashboard-page`, `stick-top`, `shell-stick-top` added or extended; `sales-css-tokens` now has no allow-list. 4,586 passing.

## 5 Dec — Manager in the Dispensary Register look (branch `redesign/dispensary-register`; web only, no database change)
- **All 12 Manager screens restyled:** Dashboard (each balance a ruled ledger card, a double-ruled total), Staff, Credit, Salary, Generic, Incentive, Petty, Ledgers, Balance Tally, Credit Inbox, Reports, Attendance. Money is written as ledger figures: `(1,200)` in red for a negative, never a minus sign on screen, `₨` only on grand totals. Sheets keep their grid on a phone (name column stays in view while you scroll across). Sentence case everywhere, no coloured gradients, no hex colours in Manager CSS (a test now guards this).
- **Unchanged:** every figure, rule and permission; payslip, incentive statement, petty voucher and report printouts (a test compares their print CSS to a saved copy and fails if it changes).
- **Still rough:** Salary on a phone shows only the first money columns without scrolling; the Attendance tab "Today (2)" wraps to two lines at 390 px; on a desktop the module's page tabs can wrap to two rows; several modules still share the same icon; the tablet icon rail is not built; the staff-code chip and Designation column are hidden on phone sheets; dialogs and printed figures use a minus sign while the page uses brackets.
- **Tests:** `manager-dashboard`, `manager-print-frozen` and `manager-css-tokens` added; format, tables, incentive, pages, petty, ledgers and inbox tests updated. 4,465 passing.

## 4 Dec — Workspace Sheets: fill and AutoSum (branch `workspace/fill-autosum`; web only, no database change)
- **Fill:** drag the small square at the corner of the selection (also by finger), double-click it to fill down to the end of the data beside it, Ctrl/Cmd+D and Ctrl+R, and Fill down / Fill right buttons. Formulas move along; numbers, `Item 1`, days, months and `yyyy-mm-dd` dates continue as a series; formats come along. Too big or past the sheet: refused whole, with a sentence.
- **AutoSum:** the Σ button or Alt+= adds up the numbers above or to the left; a block gets totals under each column.
- Undo covers both.

## 4 Dec — Workspace Sheets: undo of rows, columns and sheets (branch `workspace/undo-structure-main`; migration `1114` applied live 4 Dec)
- **Migration `1114_workspace_undo_structure.sql`** (tested on PostgreSQL 16, applied live 4 Dec): remembers deleted row and column ids, adds `restore_rows`, `restore_cols`, `restore_sheet`, and `only_if_blank` for deletes.
- **Undo and Redo** now also cover inserting and deleting rows and columns, and deleting a sheet. Undoing an insert never removes somebody's typing: it is refused if the new rows are no longer blank.
- The earlier Workspace PRs (#157, #158, #159, #163) are already on main.

## 4 Dec — Owner can edit ledger and staff credit entries (branch `owner-edit-entries`; migration `0114`, applied live 4 Dec)
- **Edit** button for the owner on Expenses, Jazz Cash, Misc Sections and Staff Credit. Old and new values are kept in the activity log (MGR-30).
- **Apply `0114` before deploying the web files**, or Save fails.

## 3 Dec — Workspace Sheets: undo and redo, part 1 (branch `workspace/undo-redo`; web only, no database change)
- **Undo / Redo** buttons and Ctrl/Cmd+Z, Ctrl+Y, Ctrl+Shift+Z for cell changes, formats, paste, cut, resize, freeze, sheet rename, add and move. Someone else's later edit is never overwritten: that cell is left as it is and you are told.
- **Not yet:** undo of inserting or deleting rows and columns, and of deleting a sheet (needs a migration); these end the undo history with a message.
- Built on top of `workspace/copy-paste` (PR #159).

## 3 Dec — Dispensary Register foundation (branch `redesign/dispensary-register`)
- **New look for every module at once:** paper-coloured page, white ruled cards, Caladea serif titles with a double rule under the page title, solid ink status strip and sidebar, ledger-style tables (hairline rows, no zebra), one teal for action. Colours were re-checked for contrast; the first teal was darkened because it failed on the page colour.
- **Light / Dark / System** switch in the menu footer. A device setting, kept across sign-out, applied before first paint so there is no flash. The browser colour and the installed app colour follow the header.
- **Unchanged:** every module's own layout and behaviour, printed paper, and the Emergency Billing slip. Closing keeps its own coloured header until its turn.
- Pinned theme tests were updated to the new palette. Design notes: `docs/modules/DESIGN_SYSTEM.md`.

## 3 Dec — Grouped menu you can arrange (branch `redesign/dispensary-register`; migration `0018`, applied live)
- **Side menu in groups, phone bottom bar:** Today, Sell, Stock, Money & People, Admin & Tools, with a More group so a module the layout forgets never disappears. On a phone (640 px and narrower) a bottom bar shows four modules and a More button that opens the full menu. A module's pages across the top can have labels too (Daily, Reports, Setup).
- **Tools → Menu layout (owner, `settings.manage`):** rename, add, delete and reorder groups; move modules between groups; group a module's pages; choose the four bottom-bar slots; preview; reset to the default layout. Saving asks for a reason (kept in the change history) and the open menu redraws at once. The layout only arranges: permissions are applied first, so it can never add a page or give access.
- **Database:** one new staff-visible setting `nav_layout` (migration `0018`) with a guard that refuses a value that is not an object or is over 20,000 characters. Copy kept on the device (`dua.navLayout`, kept across sign-out) so the menu draws at once and Emergency Billing still works offline.
- **Tests:** `nav-layout`, `nav-layout-store`, `shell-nav-groups`, `tools-menu-layout`, `tools-menu-layout-ui`, and `supabase/tests/0018_nav_layout_test.sql`. The `ebill-page` test no longer depends on a single timer tick.

## 3 Dec — Workspace Sheets: copy, cut and paste (branch `workspace/copy-paste`; web only, no database change)
- **Copy, cut, paste** with Ctrl/Cmd + C, X, V and toolbar buttons (Copy, Cut, Paste, Paste special: values only / formats only). Copied formulas have their references moved (copy `=A1+B1` one row down: `=A2+B2`); cut moves cells and every formula that pointed at them follows; paste from and to Excel, Google Sheets and plain text; large or too-wide pastes are refused whole with the reason. A frame marks the copied cells.
- **Not yet:** adding rows when a paste runs past the end, cut to another sheet, colours travelling to other apps.
- Built on top of `workspace/sheet-tab-menu` (PR #158): merge #157, then #158, then this one.

## 3 Dec — Workspace Sheets: rename and delete from the sheet tab (branch `workspace/sheet-tab-menu`; web only, no database change)
- **On the tab itself:** double-click or F2 renames in place; right-click, long-press, menu key or Shift+F10 opens a menu (Rename, Move left, Move right, Delete). The last sheet cannot be deleted and the menu says why; unsaved text on a sheet blocks its Delete and says why; the delete confirmation says how many cells are lost. The Sheets panel is unchanged.
- **Not built:** Undo delete (needs a migration), Duplicate (the database does not support it yet), tab colour.
- This branch is built on top of `workspace/point-mode` (PR #157): merge that one first.

## 3 Dec — Workspace Sheets: click a cell to build a formula (branch `workspace/point-mode`; web only, no database change)
- **Point mode:** while a formula is typed, a click or tap on a cell puts its reference in (A1, or a range with Shift or the extend button); arrows do it from the keyboard; F4 cycles `$` marks; references are coloured under the bar and bordered on the grid. Rule written in `workspace.formulas.md`. Works from the cell and from the formula bar, which share one draft.
- **Not yet:** other sheets (needs cross-sheet references), row and column headers (needs whole-row/column references), checked on a real phone.

## 2 Dec — Live project brought in line with `main` (migration `1113` applied; docs only in the repository)
- **Migration `1113` applied live** (owner approved): Workspace Sheets formatting and frozen panes (PR #152). It had been merged without being applied, so the live database would have refused the new toolbar's operations. Verified after applying: constraint, functions, `search_path`, privileges.
- **Registry:** `1411`, `0422` and `1113` were registered under timestamp versions; the version column of those three rows was set to the repo numbers. Registry and files now agree (153 and 153).
- **Docs:** `docs/PROJECT_STATUS.md` gains "Live re-check (2 Dec 2026)"; README counts updated; `docs/modules/workspace.progress.md` records the apply.
- **Not done:** function-body comparison (KI-10) and the restore drill (KI-5).

## 1 Dec — Remove two unused permissions (branch `chore/remove-unused-permissions`; migration `1411`)
- **Removed `reports.view` and `backup.run`:** seeded in `0001` but never checked by any page, function, policy or Edge Function, so they were switches that did nothing. No role or person had them set. The permission list on Users & Access is now 79.
- **Access module review:** no blockers; database rules checked live (`has_perm`, row-level security, owner-only functions).

## 29 Nov — Closing audit stock permission (branch `feature/closing-audit-stock-permission`; migration `0228`)
- **New permission `closing.view_audit_stock`:** lets a closer see the stock of the closing audit codes without `inventory.search` (which opens all inventory). Not given to any role by default. `closing_audit_preview()` accepts either key and reads only the active audit codes (name and quantity). Search, feed, prices, sales and the Inventory and Home screens are unchanged. See D-73.
- **Tests:** `supabase/tests/0228_closing_audit_stock_permission_test.sql`.

## 29 Nov — Architecture audit fixes (branch `audit/architecture-fixes`; web only, no database change)
- **Sign-out and Emergency Billing (EB-9):** signing out is blocked while the person has invoices that have not reached the server, with a message saying where to send them and no way to discard. The device id now survives sign-out (it was being erased, so each sign-out registered a new active device and a deactivated device came back).
- **Small fixes:** inventory export file names use the Pakistan day; the shell removes its Escape-key listener and no longer throws for a hub with no titled page.
- **Shared helpers:** one `one()`, `toast` (errors are announced to screen readers in every module), `addDays` and Edge Function caller instead of several copies.
- **Removed:** `access/domain/permissions.js` and `inventory/domain/metrics.js` (used only by tests); the "not sold" rules are now tested through `computeCover`, the code the Home number actually uses.
- **Leaving a page:** new shell contract (docs/MODULES.md rule 10): `mount()` may return a clean-up the shell runs when the person leaves. Closing ledger, Audit count and barcode, Emergency POS, Manager attendance and the Inventory pages now stop their timers and window/document listeners (before, they kept running, and Audit count stacked a new set on each re-entry).
- **Module boundaries (R4):** the cycles between Home, Sales, Tasks and Inbox are gone. `csv`, `xlsx`, `search`, `pdf`, Home's status helpers (`ops`), the Task Master screen controller (`screen`) and `friendlyError` moved to `js/shared/`; the lifetime-sales read now lives in Sales. A new test fails if a module imports another outside the two listed edges.
- **Tests:** new tests for each change.

## 29 Nov — Android: arrival push, quiet "Dua is active" service, no Sign out for staff in the app (branch `feature/android-keepalive-arrival-push`; migration `1408` applied live 29 Nov; new APK needed for the service)
- **Arrival push to the owner (migration `1408`, applied live by hand on 29 Nov, registered as `1408`):** an after-insert trigger on `mgmt_attendance` raises `attendance.checked_in` for every accepted check-in (automatic, manual, iPhone). "Dua: Name arrived 09:02", time in Asia/Karachi, dedupe key from the attendance id; it can never block or fail the check-in. `_shared/ntfy.ts` (text), `_shared/fcm.ts` + `notify-push` (a separate notification tag per arrival), `js/shared/alerts.js` (label). Owner approved names in alerts (D-72). `notify-push` must be redeployed (the integration does it on merge) for the new text and tag; until then an arrival alert uses the generic text.
- **Quiet foreground service (Android, new APK):** `AttendanceKeepAliveService` shows a silent minimised "Dua is active" notice (own channel `dua_attendance_keepalive`, IMPORTANCE_MIN, location type, START_STICKY, no wake lock, no location polling) while a phone is set up, recording is on and nothing is wrong. Started by `startAutoAttendance`, `BootReceiver` and the 15-minute check; stopped by `stopAutoAttendance`. Every start is wrapped; a refusal becomes a journal line and never a crash. New permissions `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_LOCATION`; `check-shell.mjs` updated on purpose. Decision logic in `AttendanceLogic` with tests.
- **Sign out hidden for phone check-in staff inside the app** (`signOutHidden`); the owner and the website keep it; forced sign-out screens unchanged.
- **Docs:** stay time and recording-switch rollout in `RUNBOOK.md`; architecture §4b/§4c/§10 (steps 13 to 16); D-72 proposed; progress rows and a proposal for an owner "remove Android phone" action (not built).
- **Not done / not verified:** the Java was not compiled here (GitHub Actions does that); nothing was seen on a phone; recording stays OFF.

## 29 Nov — Invoice Desk: whole rupees only, live total fixed, retired functions locked (migration `1005`, applied live on 29 Nov)
- **Whole rupees only (owner decision):** the net payable must be a whole number of rupees. The amount in words has no paisa clause; Save is disabled with "Net payable must be a whole number of rupees" otherwise; the database function `invoice_desk_amount_words` refuses paisa, so the guard trigger refuses such a save. Closes KI-2. Existing invoices are untouched.
- **KI-11 fixed:** the Create Invoice live total follows typing (the section had no id), and Save is kept in step with it. **KI-12 decided:** editing an inactive product and saving it makes it active again, as intended.
- **Tests:** unit tests for Invoice Desk updated (the paisa wording assertions in `1001`, `1002` and the domain tests were replaced by whole-rupee ones and refusals); new `supabase/tests/1005_invoice_desk_whole_rupee_words_test.sql`, mutation-checked against the old function. 144 migrations, 133 database test files.
- **Live project:** `1005` applied and registered as version `1005`; `claim-account` and `request-access` redeployed unchanged (410 stubs) with JWT verification on. They still need deleting in the dashboard (KI-9).

## 29 Nov — iPhone attendance, Phase 4: the setup page and the shortcut recipes (web only; the shortcuts themselves are NOT built yet)
- **Setup page `enrol.html`** (outside the app: the employee is not signed in on their phone). Opened from the owner's QR code. It reads the one-time code from the part of the address after `#` (never sent to any server), asks `attendance-enrol` whose phone it is for (first name only), and shows the four steps Apple does not let a web page do: add the three shortcuts, run **Dua Setup**, make the Arrive and Leave automations, confirm. Its own strict policy: no inline script or style, only this site and the project's functions, no referrer, not indexed. If the name check fails (offline), the steps still show; a refused code shows one plain message.
- **Gate:** `js/enrol/links.js` holds the three iCloud links, empty until the shortcuts exist. `enrolPageReady()` is true only when all three are real iCloud links, so the owner's **Make setup code** button stays off and no code can open a page with nothing to add.
- **Documents:** `docs/ios/SHORTCUTS_BUILD.md` (action-by-action recipe for Dua Setup, Dua Check-in, Dua Check-out; what may never go in a shared shortcut; pending-file and rolling-key order) and `docs/ios/EMPLOYEE_GUIDE.md` (the employee's ten minutes, and what Dua cannot see).
- **Still needs an Apple device:** the on-phone spike (`docs/IPHONE_SPIKE.md`), building and sharing the three shortcuts, filling in the links, and a real enrolment on one iPhone. No screenshots from a real phone yet.
- **Tests:** `enrol-page.test.js` (code reading, name check answers, what is shown, links, and the page's policy and file list).

## 28 Nov — Android app: Google's barcode scanner for audit counting (new APK needed)
- Inside the Dua app the audit scanner (counting and Barcode centre) now opens **Google's scanner** (ML Kit code scanner via `@capacitor-mlkit/barcode-scanning` 8.2.2). In a browser, or if Google's scanner cannot run, the web camera is used as before. No camera permission is added; Google Play services is asked for the scanner module at install (`barcode_ui`).
- A code from Google's scanner is cleaned and checked like a typed one; a scan still only finds an item and never adds a quantity. Closing Google's scanner leaves the dialog open with *Scan again*.
- **Web:** `js/core/googleScan.js` (new), `audit/ui/scanner.js`, `sw.js` list. **Shell:** `android-app/package.json` and lock, manifest meta-data, `scripts/check-shell.mjs` (plugin pinned, manifest module, no CAMERA permission, the plugin methods and formats the web code uses exist). **Tests:** `google-scan` (9) and 7 new in `audit-scanner`. Whole suite and `npm run verify` pass.
- **Not compiled or seen on a phone in this change:** the Android build runs in GitHub Actions. Phone test in `docs/ANDROID_ARCHITECTURE.md` section 6b.

## 28 Nov — iPhone attendance, Phase 2: the database and Edge Functions (migration `1406`, applied live on 28 Nov)
- Same system as Android: an iPhone (Apple Shortcuts, Arrive / Leave automations) sends its events to the same `attendance-event` function and the same decision function. `app_devices.platform` now allows `ios_shortcuts`; one active iPhone per person; enrolling an iPhone retires the person's Android attendance key, and the Android app cannot enrol while an iPhone is active.
- **Enrolment:** the owner makes a one-time, 15-minute code for ONE chosen employee (only its hash is stored; it is shown once). The setup shortcut shows the employee's first name (`peek`), then swaps the code for a device id and secret (`consume`, new Edge Function `attendance-enrol`). The employee is always found from the device; no request carries an employee id.
- **Credentials:** a rolling device secret. Every answer carries a fresh `next_secret`; a copied secret stops working once the real phone has used its next one, and a refused secret is counted and alerts the owner once a day. Detects a copy; cannot prevent one (Shortcuts has no Keychain).
- **iPhone distance rules** (owner can change them): arrival accepted up to the site radius + 100 m (plain radius if no accuracy), departure accepted at 50 m or more from the place; the mock flag is never used. A `test` (measured at the pharmacy) and a `confirm` are recorded on the device and never in attendance.
- **Owner functions** (all `attendance.manage`, owner with authenticator code): make / cancel a code, revoke a phone, set the two distances; lists of every person's iPhone setup status and each phone's journal. Setup status is split into what the server verified (tested, working) and what the employee only confirmed.
- **Android unchanged:** the 1403 and 1404 database tests pass unchanged; new tests also prove an iPhone row cannot be taken over by the Android functions. Two new alert kinds (`attendance.key_refused`, `attendance.ios_rejects`).
- **Live:** `1406` applied by hand to the live project and registered (143 registry rows = 143 files, no odd versions); `attendance-enrol` v1 and `attendance-event` v4 were deployed by the Supabase integration when PR #126 merged. No iPhone is enrolled yet: no codes, no iPhone devices. The 5 Android phones with a key are untouched.
- **Tests:** new `1406_app_ios_attendance_test.sql`; `0199` lists the six new owner functions; 9 new unit tests for the shortcut request reader and the enrolment reader. Edge Functions type-checked with Deno. Next: the 30-minute on-phone test (`docs/IPHONE_SPIKE.md`), then the owner's page and QR code (Phase 3).

## 28 Nov — Manager Balance Tally: the ledger figure has the opposite sign and always follows the latest ledger (migration `0113`)
- The **Jazz Cash ledger** row of the Balance Tally now adds the ledger balance **with the opposite sign** (a ledger at -28,260 adds 28,260), so **Total counted** = the counted accounts minus the ledger balance. The row is named "Jazz Cash ledger (latest)".
- The row always uses the **latest ledger for the date being viewed**, not the figure frozen when the count was saved. If a saved count used another figure, the screen says "The saved count used X; the ledger now gives Y. Save the count again to record it." Saving again then adds a revision and asks for a reason, even if no number was typed (before, that save was refused by the database with no prompt).
- Saved counts are not edited. The older counts in **Recent counts** are re-read with the same rule (worked out from the stored accounts, ledger balance and app total), so the history uses one convention. Owner's earlier rule ("counted as it is", MGR-22 and MGR-28) is replaced by MGR-29 in `docs/modules/manager.md`.
- **Database:** `0113_mgmt_tally_ledger_sign` replaces `mgmt_tally_get`, `mgmt_tally_list` and `mgmt_tally_save` only (grants unchanged). The `0107` database test now expects the new numbers (same checks, new figures); the whole database suite passes on PostgreSQL 16 with `0113` applied. **Web:** `manager/domain/ledger.js` (`tallyLedgerFigure`), `manager/ui/tally.js`. Tests: 3 new and 2 reworded in `manager-ledgers`.

## 28 Nov — Manager ledgers: verify ticks for checking entries against another record
- Every live entry in a ledger (Jazz Cash, Expenses, Misc Sections) has a round **✓** button, to tick it off as you match it against your own record (for example the Jazz Cash app). A ticked entry turns green and dims, so what is still unchecked stands out. Strike-through is not used, because in a ledger it already means "reversed". A reversed entry and its reversal line have no tick (they cancel out).
- A summary above the list reads "12 of 40 verified" with what the ticked entries add and reduce, to set against the other record's total. **Show unverified only** hides what is ticked (each entry leaves the list as it is ticked); **Clear ticks** removes the ticks on the entries shown, after asking.
- Ticks are a checking aid kept **on this device only** (browser storage, per ledger). Nothing is written to the database and no ledger entry, balance or report changes. Another phone or computer starts with no ticks.
- **Web:** `manager/domain/ledger.js` (`isTickable`, `tickSummary`), `manager/ui/ledgerPanel.js`, CSS in `css/manager.css`. Tests: 7 new in `manager-ledgers`. Not yet seen on the owner's screen.

## 28 Nov — Audit: Live progress popup shows the products, differences and Force Submit (migration `0420`)
- The **Live progress** popup on Monthly Overview and Rounds & Progress now lists every product of the round **A to Z**, with what was counted, the system quantity, the difference and its value. Filters: **All**, **Differences**, **Counted**, **Not counted** (each with its count). Totals at the top add the number and value of differences.
- **Force submit** is in the popup for each counter who has not submitted, for people with `audit.compile`: leave the rest uncounted, or mark them as matching the system (kept flagged as assumed), with a reason. The list behind it reloads afterwards.
- Fixed: the progress bars in the popup were drawn empty (the fill colour was only defined inside the page, not in the popup). A counter submitted for "as matching" is now counted correctly in the popup (the earlier read counted only live count events).
- **Database:** `0420_audit_round_live` adds `audit_round_live(p_round)` (read only; same gate as the compile overview, so a counter cannot see system quantities) and re-creates `audit_force_submit` with one addition: an Individual Audit compiles itself after a forced submit, like a normal submit (`0412`), so the round is not left open. Other rounds behave exactly as before. Test: `supabase/tests/0420_audit_round_live_test.sql` (27 checks).
- **Web:** `audit/domain/roundLive.js`, `audit/ui/roundProgress.js` (rewritten), `audit/data/api.js` (`roundLive`), CSS in `css/audit.css`. Tests: `audit-round-progress` (rewritten) and `audit-round-live`.

## 28 Nov — Audit 0 follow-up: handler tests for all 8 Edge Functions, more database tests, facts re-measured
- New handler tests for `attendance-health`, `notify-ntfy`, `sync-inventory-from-dropbox` (all 8 Edge Functions now covered against fake clients). New database tests `0004`, `0310`, `0212` (Closing book), `1000` (Invoice Desk save). Each was mutation-checked.
- Facts re-measured on `main` (141 migrations incl. the two below, 8 functions, 141 tables, 128 database test files); docs, runbook cron list and acceptance matrix updated. No application code or workflow changed; no existing test weakened.
- Handler tests for the ninth function `attendance-enrol` and the new iPhone paths of `attendance-event` (all 9 handlers covered). New DB tests `0215`, `0413`, `0419`; Invoice Desk page tests (Create, History, Products). Found KI-11 (live total not updating while typing) and KI-12 (editing an inactive product reactivates it). Live read-only checks: cron jobs (10, active) and Vault secret names match the repo.
- **KI-1 closed:** migrations `1004` (Invoice Desk) and `1405` (Android) revoke the built-in PUBLIC execute right from five functions. Applied to the live project on 28 Nov and registered; verified afterwards. `0999` is now strict. Live read-only verification recorded in `docs/AUDIT_0_BASELINE.md`; new findings KI-9 (retired Edge Functions still deployed) and KI-10 (live/main drift window).

## 27 Nov — Audit 0: code and documentation reconciliation, test baseline
- Documentation rewritten to match the code: `README.md`, `docs/PROJECT_STATUS.md` (replaced), `ARCHITECTURE`, `SECURITY_MODEL`, `DATABASE_DESIGN`, `TESTING`, `SETUP`, `RUNBOOK`, `ANDROID_ARCHITECTURE`, `ROADMAP` (header). New: `docs/KNOWN_ISSUES.md`, `docs/TEST_ACCEPTANCE_MATRIX.md`, `docs/AUDIT_0_BASELINE.md`. Older status documents carry a historical banner. `README.tmp` removed.
- New tests (nothing existing changed or weakened): database `0999` (whole-schema exposure), `0014`, `0226`, `0505`, `1002`; handler tests for `staff-login`, `admin-users`, `attendance-event`, `widget-today` and the `notify-push` secret gate; `docs-consistency`; a known-defect marker for KI-2. New `npm run test:coverage` (measured, not enforced).
- Findings recorded, not fixed: KI-1 (five functions callable by the visitor role), KI-2 (amount in words below one rupee). No migration was applied and nothing was deployed.

## 27 Nov — Home: Owner-only Latest closing summary (migrations `0227` and `0704`)
- New card on Home, above the Action Centre, for the Owner only (`ops.view` with the second factor): the latest submitted closing named like "2026-11-22 — Closing 1 — Night", with **Carried CC**, **Total Deposits**, **Book Bills**, **Manual Returns** and **MEDIQ Collected**. Book Bills, Manual Returns and MEDIQ are totals since the last Final Closing (the Final's own figures included, the same rule as the Final page; if the latest closing is a Final it shows only its own). Deposits are the latest closing's cumulative Total Cash Deposits; Carried CC is what that closing carried in. MEDIQ is the extra MEDIQ collected, as the Final page adds it up.
- **Database:** `0227_closing_ops_summary` (Closing range, internal only, adds stored values, no money rule changed) and `0704_ops_closing_summary` (the Owner door, returns null without `ops.view`). The Ops exposure guard `0749` now whitelists `ops_closing_summary` (seven functions). Test: `supabase/tests/0227_closing_ops_summary_test.sql` (25 checks, including a match with `closing_final_breakdown`).
- **Web:** `home/domain/closing-summary.js` (words and boxes), `home/ui/closing-summary.js` (section, own realtime channel, keeps the last figures when a refresh fails), CSS in `css/home.css`; `watchClosings` takes an optional channel name.
- Tests: 14 new unit tests plus a gating test (the card is shown to the Owner only and is never requested for anyone else).

## 26 Nov — Audit tab chips about 60% of their old size
- The two rows of tabs on the Audit pages (Overview / Team Audit / Individual Audit / Tools, and the screens under them such as Monthly Overview, Rounds & Progress, Review) were tall and wide. Height, side padding and text are now about 60% of before (tabs 44 px to 26 px, screens 40 px to 24 px). CSS only (`css/audit.css`). Not yet seen on the owner's phone.

## 28 Nov — Phase 6 is live; two registry rows renamed
- Migration `1404` was applied by hand on the live database (the Supabase integration could not run: the registry held `1205` and `1206` under timestamp versions `20261127122600` and `20261127122609` while `main` had no such files yet). Registered as `1404`; the 15-minute schedule `attendance-health-check` is running (37 successful runs by the time of checking).
- Edge Function `attendance-health` deployed (v1, `verify_jwt` off, same code as `main`). Not called from outside (the sandbox cannot reach supabase.co); the database side was checked with a refused unknown-device call.
- Registry: after PRs #112 and #114 put `1205` and `1206` into `main`, the two rows were renamed to `1205` and `1206` (version only; names and SQL untouched, procedure as in `docs/ops/f7-registry-reconciliation.md`). Backup first: `supabase_migrations.schema_migrations_backup_20261128` (137 rows). Result: 137 rows, every file has a row, no timestamp versions.

## 27 Nov — Automatic attendance, Phase 6: tracking can't be switched off silently (staff are not blocked)
- Decision: staff keep using Dua as normal; no block screen. There is no opt-out tick (the owner's switch applies to everyone with the check-in right). Phase 6 makes sure the owner always knows when tracking is off.
- **Phone (needs a new APK).** Every 15 minutes the phone reports its own tracking state (which problem, how many events are waiting; no location) to a new Edge Function `attendance-health` with its device key.
- **Server (migration `1404`).** The phone's state is stored; while recording is on every change is kept in an append-only log and the owner is alerted (`attendance.tracking_off`). A scheduled check (pg_cron, every 15 minutes) alerts for a phone that stopped reporting for an hour (07:00–22:00 Pakistan), for tracking still off (daily reminder) and for a check-in open over 14 hours (`attendance.checkout_missed`). New owner reads `mgmt_attendance_health` (who is at work, each phone's state) and `mgmt_attendance_gaps`. Alerts carry dates only.
- **Web.** Owner: "Who is at work" card and "Times a phone was not tracking" under the day's records. Staff: a red strip at the top of Dua with the one thing to fix, linking to Attendance (never blocks anything). New alert wording for the two alert kinds.
- Tests: 51 new database checks (3,260 total), 88 new unit tests (3,543 total: parser, alert wording, strip, owner cards, wording helpers), 3 new Java logic tests (16, run locally); shell check pins the health address to the events address. The Android classes compile in CI only (PR debug build).

## 27 Nov — Attendance page: three fixes from the first look at the new page (web only, no new APK, no migration)
- A **check-out** refused because you are not at the pharmacy no longer says "Check in when you arrive"; it says the check-out was not recorded.
- Journal lines show the time with the day small underneath (older lines no longer wrap the title); a week row with nothing to show no longer carries an empty "—" chip.
- An **older copy of the app** (built before Phase 4) is now left alone when the owner switches recording on: the page no longer registers the geofence again on every visit or asks for a key that app cannot use. It still receives place changes.
- Seen in that screenshot (not a bug): recording was still OFF, so the 27 Nov 00:23 manual check-out from home (15 km away) was refused, as designed (a manual check-out must be at the pharmacy), and the 26 Nov check-in stays open until the owner closes it or recording is on. Re-registering the geofence after an app update produced one extra "Arrived" (16:04), as documented.

## 27 Nov — Automatic attendance, Phase 4: the phone records arrivals and leaving itself (off until the owner switches it on) + a tidier Attendance page
- **Server (migration `1403`, app range, after `1401`).** Owner switch `auto_enabled` (default OFF) with `mgmt_attendance_auto_set` (reason, idempotent, logged); per-device attendance secret (`app_device_attendance_enroll`, hash only, cleared when the phone changes hands); `app_attendance_event` (service role only) measures the distance itself, refuses mock/weak/no-place/wrong-side, ignores harmless repeats (already in, not in, older than the last record, over a day old, in the future), never records one event id twice, handles one person at a time, and checks the person's current `attendance.check_in` every time; `mgmt_attendance_auto_events` keeps every event with its outcome (append-only). Recorded rows are ordinary `mgmt_attendance` rows with source `auto` (new reason `still_inside`). New Edge Function `attendance-event` (public, secret-checked; added to the CI type-check list).
- **Phone (needs a new APK).** After a stay inside: fresh GPS fix, then queue an "in"; after leaving: wait the stay time, fresh fix, still outside then queue an "out" (back inside = cancelled). Weak fix: tried again 5 times, then sent so the owner sees the refusal. Encrypted queue (50), sent when there is a network, also by the 15-minute check. The endpoint is pinned to our own function; the secret is never logged.
- **Web.** Owner checkbox "Record arrivals and leaving automatically" (Test mode / On); the page tells the phone the switch and key; the journal shows what happened to each event (recorded, refused, not needed, cancelled, waiting); refused automatic attempts are marked "Automatic".
- **Attendance page redesigned**: status blocks, clean row lists instead of cramped tables (staff days, owner day, owner week grouped by day), a tick grid for the phone checklist, normal-sized checkboxes, consistent spacing; checked at phone width in light and dark.
- Tests: 50 new database checks (3,209 total), 3,455 unit tests (parser, bridge, page, wording), 13 Java unit tests run locally, shell check pins the new endpoint.
- **Live (27 Nov, after merge of PR #104)**: `1403` applied (registry row `1403 app_attendance_auto_events`, by the Supabase GitHub integration; objects, grants, triggers and the unchanged `auto_enabled = false` checked against the repo) and `attendance-event` v1 deployed (`verify_jwt` off; its code matches the repo). A live database check refused an unknown device and stored nothing. Not checked: the function's URL from outside (the authoring environment cannot reach it). The new APK is untested on a phone; recording is still OFF.

## 26 Nov — Fix: the phone now learns about a place added after Dua was opened (web only, no new APK, no migration)
- Found from a screenshot of the first real phone test: the place existed and a manual check-in worked, but the Automatic attendance card said "The owner has not added the pharmacy place yet". The phone fetched places only when Dua started, and "Check again" only re-read the phone's own status.
- Now the Attendance page asks the server for the places when it opens, on **Check again**, and after the owner saves a place or limits. Nothing is registered again when the phone already watches the same places (registering restarts the stay timer).
- A refused attempt with no measured distance no longer reads "(— from the nearest place)".
- Limit that remains: a staff phone learns of a changed place only when that person opens Dua. Phase 5 (a device key the phone can use while Dua is closed) removes it.
- Tests: 2,849 unit tests.

## 26 Nov — Automatic attendance, Phase 3 (native geofencing, detection only) — needs a new APK; migration 0112 not applied live
- The Android app registers the pharmacy's geofence with Google Play services (DWELL after the stability period, and EXIT). It keeps watching with Dua closed and the screen locked, is registered again after a restart or an app update, and is checked every 15 minutes. The person is told once if location, "all the time" permission or background use is taken away. Detections go to a local journal on the phone and are shown on the Attendance page as **test mode**: **nothing is recorded as attendance yet** (Phase 4).
- New permissions `ACCESS_BACKGROUND_LOCATION` and `RECEIVE_BOOT_COMPLETED`; new native classes `AttendanceGeofence`, `GeofenceReceiver`, `BootReceiver`, `AttendanceWatchdogWorker`, `AttendanceStore`, `AttendanceLogic` and six plugin methods. The shell check pins the new permissions, the unexported receiver, the mutable PendingIntent and DWELL with a loitering delay. CI runs `AttendanceLogicTest`.
- Migration `0112_mgmt_attendance_auto_setup`: `stable_seconds` setting (default 120, owner-set 30–600 via `mgmt_attendance_stable_set`, reason required and logged), `mgmt_attendance_my_site` (the narrow read a staff phone uses: active places, stay time, accuracy limit), and `mgmt_attendance_setup` also reports the stay time.
- Web: *Automatic attendance* card (shown only inside the app with the new APK) with a checklist and repair buttons; the owner's *Limits* gain the stay time; sign-in hands the places to the phone, sign-out and a lost right clear them. An older APK ignores all of it.
- Tests: 28 new database checks (exposure whitelist now 54 functions), 31 logic assertions run here, 22 new unit tests. **Not tried on a real phone and the Android code has not been compiled yet** (the pull request build does that).

## 26 Nov — Status bar no longer widens the page on a phone (D-71)
- The strip of pills at the top (Latest sale, Credit inbox, Stock, Candela today, time) was wider than a phone and made the whole page slide sideways. It now scrolls inside its own bar and the page stays at screen width. CSS only (`css/components.css`); new test `status-bar-css`. Not yet seen on the owner's phone.

## 26 Nov — Stage 7: testing and hardening (f13)
- Full unit suite, lint, format, secrets and vendor checks pass (183 files, 2,816 tests). The whole database set passes on a PostgreSQL 16 replay of all 127 migrations (111 test files, 4,305 checks, security guards 0199, 0749, 1299 and 1399 included).
- Live read-only audit: advisors, `search_path` on every definer function (356 of 357; the exception is the platform function `rls_auto_enable`), closed tables closed, who-can-call-what identical to the replay, tables identical, functions identical apart from 31 comment-only differences. Wrong-role and task-flow checks ran live in rolled-back transactions and passed.
- Found, not changed (written up for the Owner in `docs/ops/f13-stage7-audit-and-phone-test.md`): a Senior with personal `tasks.manage`, a Junior denied `tasks.view_own`, Juniors holding closing grants, four Invoice Desk helpers callable by `anon` and performance advisor items.
- Live registry: `0419 audit_live_balances` and `0310 inventory_deactivated` were registered with timestamp versions by another session; renamed to their repo numbers after a backup. No other live change.
- New: the phone test script and close-out list in the f13 doc. No code or feature change.

## 26 Nov — Automatic attendance, Phase 2 (Attendance module) — built and tested; migration 0111 NOT applied live
- Attendance has its own side-menu entry (`nav.links`). A person whose only Manager page is Attendance sees a single entry named **Attendance** (`navLinks` no longer lists one page twice).
- Staff see **My last two weeks** (per day: first in, last out, time at work, refused attempts). The owner sees **the week up to the chosen day** (one line per person per day, time at work, refused count, a "No check-out" flag for a past day left open) next to the existing day view, places and limits.
- Migration `0111_mgmt_attendance_views`: `mgmt_attendance_my_history` (own rows only, `attendance.check_in`), `mgmt_attendance_summary` (everyone, `attendance.view_all`) and the internal `mgmt_attendance_days` (not callable). A night shift counts on the day it started; the "out" after midnight makes no row for the next day. Read-only; 0110 is unchanged.
- Fixed a test that only passed on 25 Nov (its fixture used a fixed date; the page opens on today).
- Tests: `0111_mgmt_attendance_views_test` (25 checks), the exposure whitelist (52 functions), 9 new unit tests (2,797 in all); full database suite passes (3,124 checks). Not tried on a real phone. No role preset carries an attendance permission (unchanged: the owner grants it per person).

## 25 Nov — Sales Sale Book, Targets and Manage Fields routed (D-70)
- Three Sales pages were written on 9 Nov but no route pointed to them, so they could not be opened. They now have routes under Sales: **Sale Book** `/sales/reports` (monthly report, a year, all time; print or save as PDF; permission `sales.view_history`), **Targets** `/sales/targets` (`targets.manage`) and **Manage Fields** `/sales/fields` (`settings.manage`). The permissions are the ones the database already checks. Calculations unchanged; one clean-up (the monthly report is calculated once, not twice).
- Tests: new `sales-reports-page` (8): routes and permissions, monthly, year and all-time views, empty period, failed load shows "Could not load", failed build shows an error. No database change.
- Not verified: the three pages on a real phone.

## 25 Nov — Menu and bell (D-69)
- Bell in the top bar with the unread number, tab-title number `(3) Page · Dua`, app badge where supported, and an in-app notice for each new message (checked every minute and whenever the app is shown again; a failed check clears the number). Inbox left the side menu.
- Team is a side-menu entry under Tasks (Owner only); Tasks and Inbox have their own icons. Pure helper `navLinks`; manifests may use `nav.links`, `nav.hidden` and `bell`.
- Tests: new `nav-bell` (9). No database change.

## 25 Nov — Operations Redesign, Stage 4 (Inbox and reminders) — built, tested and applied live (1300, 1301, 1204); merge pending
- New module `inbox` (`/inbox`, permission `ntf.view_own`): a person's own messages with Open, Mark as read, Mark all as read and a New filter. Home gets a **Messages** section (count and the newest three). Staff messages: task assigned to you, sent back for correction, your request decided, deadline changed or task cancelled. Verifiers and the Owner: work handed in. Owner: new change requests. Overdue reminders: one each morning at 08:00 Pakistan time while a task stays overdue. In-app only (D-58). Decision D-68.
- Migrations `1300_ntf_core` (closed table, server-only `ntf_send`, daily prune), `1301_ntf_reads` (four browser functions), `1204_task_notices` (trigger on the task history table plus the reminder job, in the Task Master range; no lifecycle function changed). Tests `1300`, `1301`, `1204`, and the new guard `1399_ntf_exposure_test.sql`; `0001_core_test.sql` now expects a Junior to hold 7 permissions. Apply and rollback: `docs/ops/f12-stage4-apply-and-rollback.md`.
- Verified locally: all database tests that can run without pgcrypto, and the unit suite. Not verified: anything on the live database, and the screens on a real phone.

## 25 Nov — Audit: four-tab layout (UI and navigation only; no database change)
- Four persistent tabs (Overview, Team Audit, Individual Audit, Tools) on every Audit page except counting. Spec: `docs/modules/audit-tabs.md`.
- Overview rewritten to exactly five sections (Quick actions, Product search, Pending actions, Individual audit, Active team audit). Pending actions include approved corrections not yet recompiled and Team rounds ready to finalize. The `/audit/attention` page is removed; product search no longer repeats on the Team audits page.
- Team Audit: Compile & Review and Corrections are separate screens (`/audit/corrections` is new); the audit and round are shown on every Team screen. Finalization shows a checklist that mirrors the database's refusals and blocks the button before the click. Reports gained the round-wise combined variance report (any or all compiled rounds, each with its own totals) and a Missing counts CSV.
- Individual Audit: Monthly Overview, Rounds & Progress, Review & Corrections (no compile button, conflicts, next round or final), Reports (per round, per person, combined month). The month picked is kept across the screens.
- Variance is never added across rounds: the summary export no longer has an "All rounds" row.
- Individual rounds lists (Rounds & Progress, Reports): one list newest first (default) with a Group by people switch, each round showing its template or companies; Reports shows the combined variance report first. Migration `0418_audit_individual_overview_scope` (read function gains `template_name`, `companies`). The tab bar's own class names no longer clash with the Expiry and Barcode tabs (it was wrapping onto two rows on a phone).
- Tests: hub-layout tests replaced; new `audit-overview`, `audit-workspace`, `audit-reports-combined`, `audit-final-checks`. `npm run verify`: 171 files / 2,647 tests pass. Database tests were not run (no database change). Not yet run on a real phone (PHONE 5 to 7 in `audit.phone-tests.md`) and the Team screens have not been exercised on real Team audit data (the live database held only Individual audits).

## 25 Nov — Closing start page and saved-closing view (owner review of the audit)
- **Start page:** the Opening closing card is hidden as soon as an opening exists (any saved closing, or an opening draft). The day panel shows only the draft to *Continue* for the chosen day, or, when there is none, the slot to start; saved closings are no longer repeated there (they are listed once, under Saved records). Every record shows **Responsible: name** and, once saved, its **Variance** in words (a Final shows its Final variance, any other closing its own shift variance).
- **Saved closing (view):** ends with the **Aggregated Final Closing** card (target, net cash available, Plus/Less for the full period since the last Final), as on the ledger's last section. Not shown for the opening closing.
- **Migration `0225_closing_list_variance`** (range 0200–0299): additive, read-only. `closing_saved_list` and `closing_my_recent` keep their names, arguments and grants and gain `shift_variance` / `final_variance`. **Applied to the live project (DuaPharmaPlus) on 25 Nov 2026 and registered as `0225` (`closing_list_variance`).** Registry backup first: `supabase_migrations.schema_migrations_backup_20261125_pre_list_variance` (119 rows; 120 after). Applied by hand with `execute_sql` in one transaction. Checked live: both functions were byte-identical to the repo's previous versions before, and their `md5(pg_get_functiondef)` equals the local replay after; `anon` cannot execute, signed-in users can; closing counts unchanged (31 closings, 30 results); called as the Owner in a rolled-back transaction, all 24 saved closings returned the new keys. Rollback: put back the 0214 `closing_saved_list` and 0217 `closing_my_recent` bodies and delete registry row `0225`. Test: `supabase/tests/0225_closing_list_variance_test.sql`.
- **Fragile code fixed:** a real code error (`TypeError`) is no longer reported as "No connection" (only a network message, or the browser being offline, is); the restore-after-crash check compares times as times, not as text; a missing opening closing is never re-created as an ordinary closing from the ledger; the `online` listener of a left ledger is removed; the conflict backup is cleared once the typing is saved. `reconciliation()` moved to `domain/compute.js` (shared by the banner, Submit review and saved view).
- Tests: 19 new (`closing-records`, start-page and ledger tests). Verified locally: `npm run verify` and all database tests (migrations replayed on a local Postgres 16).

## 25 Nov — Closing workflow audit (open to submit): four fixes
- **Net Cash Available (Shift):** the Final Audit banner and the Submit review showed net cash + net sale (e.g. Target 100, Available 190, Less 10). A Shift now shows net cash, so target, cash available and Plus/Less add up (BUSINESS_RULES 14–15). Both screens use one helper, `reconciliation()` in `ui/sections-late.js`. Final mode was already right.
- **Submit review** always reads the figures again before it opens (it could show the figures from before the last autosave), says so when they cannot be read, and opens only once if Submit is tapped twice.
- **Back to days / Save as Draft** wait for a save already in flight instead of reporting a failed save or showing no confirmation.
- **After submit** the open-closing target and the conflict backup copy are cleared, so browser Back no longer lands on "Could not load this closing".
- Tests: 7 new ledger page tests (`closing-pages`) and `closing-reconcile` (fixture-driven). No database change. Verified: `npm run verify` (2,653 tests) and all 102 database test files on a local Postgres 16.

## 24 Nov — Operations Redesign, Stage 3b (Task Master screens) — migration 0703 applied live 25 Nov
- New module `tasks` (`js/modules/tasks`: manifest, `domain/`, `data/`, `ui/`). Pages: **My Tasks** (`/tasks`; overdue, urgent, due within two days, other pending, returned, awaiting verification; accept, start, hand in with a note or a tick, ask for a new deadline or another person, comments, history), **To Verify** (`/tasks/verify`; approve, or send back with a reason), **All Tasks** (`/tasks/manage`; create, assign, re-date, cancel, filter), **Requests**, **Schedules** (including Generate now) and **Team** (`/tasks/requests`, `/tasks/schedules`, `/tasks/team`). All data comes from the existing Task Master database functions; no new function was needed.
- Home: staff get **My Work Snapshot** and **My Tasks**; the Owner gets **Staff & Team**. Styles in `css/tasks.css`; `sw.js` regenerated.
- Migration `0703_ops_task_rules` (range 0700–0749): adds the category `tasks`, the rules `task_overdue` and `task_verification_waiting` (both on, no settings) and replaces `ops_action_items()` with the 0701 body plus two task checks. Test `0703_ops_task_rules_test.sql`; `0700_ops_rules_test.sql` now expects seven rules. Apply and rollback: `docs/ops/f11-stage3b-apply-and-rollback.md`. Decision D-67.
- Tests: 61 new unit tests (`tasks-domain`, `tasks-pages`, `tasks-manifest`, `home-tasks-sections`, three more in `home-ops-gating`). No attendance and no notifications (D-51, D-58).
- Verified locally: lint, format, secrets and vendor checks, the full unit suite, and every non-eBill database test against a local Postgres 16 replay. 0703 was applied by hand on 25 Nov 2026 (backup `schema_migrations_backup_20261125_pretask_rules`, 115 rows; hash matches a local replay; live Owner and Junior checks pass). Not verified: the screens on a real phone.

## 24 Nov — Workspace Sheets: formula engine (Phase 6)
- New `docs/modules/workspace.formulas.md`: the rules, written before the code (values, errors, conversions, comparison, rounding, circular references, how structure changes rewrite formulas).
- New pure code in `js/modules/workspace/domain/formulas/` (no DOM, no network, no `eval`, no `new Function`): `a1.js`, `lexer.js`, `parser.js`, `values.js`, `functions.js`, `evaluator.js`, `dependencies.js`, `engine.js` (incremental recalculation by position), `rewrite.js` (insert, delete and copy rewriting of formula text) and `sheetCalc.js` (maps a sheet's stable ids to the engine). 11 functions (`SUM AVERAGE MIN MAX COUNT COUNTA IF AND OR ROUND ABS CONCAT`), 5 error values (`#REF! #VALUE! #DIV/0! #NAME? #CIRC!`), same-sheet references and ranges, `+ - * / ^ & = <> < > <= >=`. Circular references are found from the dependency graph (so `=IF(TRUE,1,A1)` in A1 is circular), with an iterative algorithm: a chain of 50,000 formulas does not overflow the stack.
- In the app: a formula cell shows its calculated result (with the cell's number format), the bar shows the formula and "Shows: result", errors show in red, a number too wide for its column shows `####` instead of being cut short, and typing `=` stores a formula (a formula that cannot be read is refused with a plain reason and place; text that must start with `=` takes an apostrophe). Results are never stored.
- Tests (553 for formulas, in 7 files; Workspace unit tests 927 in 21 files; whole suite 3,139): `tests/fixtures/workspace-formula-cases.json` (282 cases with invented numbers and hand-checked answers), parser and lexer, value rules with property checks, engine (incremental recalculation always equals recalculating from scratch, over random sheets and edits with cycles; the report of changed cells is exact; 50,000-formula chain; 10,000 dependents), rewrite (inserting rows never changes a number; deleting rows nobody reads never changes a number; round trips), sheet adapter, and a fuzz test (60,000 hostile or damaged formulas: nothing throws, nothing is executed) with a static guard that the formula files contain no eval, dynamic code, network, DOM, storage or timers. Seventeen deliberate mutations of the code were tried: sixteen were caught, and the seventeenth showed a redundant pass in the engine, which was removed.
- Bugs found by the tests and fixed: the engine's "what changed" report named a cell twice-edited in one batch as changed and could miss a cell (found by the property test; the bookkeeping was rewritten and a redundant pass removed); text numbers, rounding and comparison rules were fixed in the brief before coding.
- Checked in a real Chromium 153 (harness, about 1,900 formulas, reference model as server): results with number formats, `#DIV/0!` red and centred, a circular pair showing `#CIRC!`, running totals, the bar, an edit that recalculated its dependents (about 110 ms to save and redraw), scrolling as before, no CSP or script errors, and no number cut short. `ROUND(SUM/COUNT,2)` over 1,499 rows (602,566) was checked against an independent calculation. The real browser also showed a number cut as "170,0…", which is now `####`.
- Not verified: a real phone, a screen reader, two real accounts, the editing of formulas against the real database. Nothing calls `rewrite.js` yet: the row and column screens (Phase 5, increment 7) must store the rewritten formula text in the same batch as the structure change.

## 24 Nov — Workspace Sheets: cell editing (Phase 5, increment 5)
- New `domain/cellInput.js` (pure): `parseCellInput`, `editState`, `buildCellEdit`. Only a plain number becomes a number (`00123`, `1e5`, `1,200` stay text); `TRUE`/`FALSE` become booleans; a leading apostrophe forces text; empty clears the content and keeps the cell's formatting; text starting with `=` is **refused for now** (formulas are Phase 6) with a message; text over 32,767 characters is refused. A cell write replaces the cell's whole state, so every edit resends the cell's existing `style_id` (leaving it out would strip the formatting).
- New `ui/cellEditor.js`: the edit bar above the grid. A draft is never dropped silently (moving to another cell, switching sheet, leaving the page or closing the tab with unsaved text is refused or asked about). The base of a save is the version the edit STARTED from, so a change by someone else that arrives while typing is still met as a conflict. A save with no answer is kept and resent with the SAME operation id and the box is locked until answered; "Discard" is explicit. A conflict shows both versions with "Use mine" or "Keep theirs"; if the row or column was deleted meanwhile the typed text is kept in a message. A viewer, an archived workbook, and cells that cannot be reproduced from typed text (formulas, numbers too large or precise) are shown but not editable.
- `ui/sheet.js` now owns the sender and wires the editor; `css/workspace.css` has the edit bar rules, including one that makes the `hidden` attribute win inside the bar.
- Tests: `workspace-cellinput.test.js` (17), `workspace-sheet-edit.test.js` (27), `workspace-sheet-ui.test.js` (35). Workspace unit tests: 362 in 14 files; whole suite and the database suite (3,870 checks) pass on the working tree before the PR.
- **Found only in a real browser (Chromium 153, throwaway harness):** the "Use mine" and "Keep theirs" buttons were visible all the time, because `.ws-edit-choice { display: flex }` overrode the `hidden` attribute. jsdom cannot show this (it applies CSS in source order and ignores specificity and `!important`), so a test now guards the rule in the stylesheet text, and removing the fix makes it fail. Re-checked in the browser: after a tap only the cell name shows; Save and Cancel appear only with unsaved text.
- Also checked in the real browser: tap a styled price cell, type 777, Enter: the cell shows `PKR 777`, the server cell keeps its style id, a formula entry is refused with nothing sent, a draft blocks moving to another cell with a clear message, and a real conflict (another person changes the cell while typing) leaves the server value untouched, shows both versions, and "Keep theirs" resolves it. No CSP or script errors.
- Not verified: a real phone (soft keyboard over the bar, tap targets, IME), a screen reader, two real accounts, the edit flow against the real database (the browser harness uses the reference model as the server; the data layer was seen working live only for creating the first sheet).

## 23 Nov — Foundation: `rls_auto_enable()` no longer executable by signed-in users (migration 0017, applied live)
- New `supabase/migrations/0017_foundation_rls_auto_enable_revoke.sql` (guarded: does nothing where the platform function does not exist, such as CI) revokes `EXECUTE` on `public.rls_auto_enable()` from `PUBLIC`, `anon` and `authenticated`. This was the one security advisor warning that was not by design. The function body is unchanged (md5 `846ec2fb…` before and after).
- Why it is safe: the earlier note said `authenticated` had to keep execute for an event-trigger reason. Re-tested on PostgreSQL 16: tables made by a role without execute, by a signed-in role, by the owner and by a superuser (including `CREATE TABLE AS`) all still get row level security. On the live project a probe table created after the change received row level security and was dropped; nothing was left behind.
- Test `supabase/tests/0017_foundation_rls_auto_enable_revoke_test.sql` (11 checks; builds a stand-in function and event trigger inside a transaction and rolls back). A mutation (migration doing nothing) is caught. Whole database suite: 3,870 checks pass.
- Applied live by hand as one batch ending with the registry row (`0017`, D-35); not through `apply_migration`. Rollback: `grant execute on function public.rls_auto_enable() to authenticated;`.
- What stays in the advisor and why: 231 warnings that signed-in users can call `SECURITY DEFINER` functions (this is how every screen reaches the database; each function checks permissions inside, and the review of them is the open item in `docs/ROADMAP.md`); 23 information notices for tables with row level security and no policy (reached only through those functions).

## 24 Nov — Fix: Sale Report page showed no report (CSS class collision)
- Cause: `css/ebill.css` defined a bare `.sr` rule (a 1px clipped "screen reader only" box) and, loading after `sales.css`, it overrode the Sale Report container, which also uses `.sr`. The report rendered but collapsed to an invisible 1px box; Copy, Print data and Gmail still worked because they are built from the data, not the screen.
- Fix: Emergency Billing's helper is now `.eb-sr-only` (one use, the Delete column header in `ebill/ui/pos.js`). Test: `css-class-collisions.test.js` fails if any other stylesheet defines a bare `.sr`.

## 24 Nov — Closing: "Carried CC from Previous" is editable on Shift and Final closings (migrations 0223, 0224)
- On every non-opening closing, Shift or Final (new, or reopened for correction), step 8 Card shows Carried CC from Previous as a normal box. Empty = use the carried figure (shown as the placeholder); a typed value, including 0, replaces it.
- Database: `closings.ov_prev_cc` (null = carried). `closing_apply_carry` honours it in both modes (0224 lifted the Final-only limit of 0223), so open, save and the submit-time carry check no longer overwrite it. `closing_apply_payload` / `closing_patch_draft` accept `overrides.prev_cc` (left alone when the key is absent); `closing_reopen` / `closing_correct` copy it to the revision.
- Code: `domain/form.js` (override in form, payload, simple paths, `localTotals` with `carry.final`), `ui/sections-late.js`, `ui/ledger.js`, `data/api.js`. Tests: `closing-form.test.js` (now 19).
- Migrations 0223 and 0224 were applied with the Supabase connector on 24 Nov 2026 (functions rewritten from their live definitions with asserted string replacements).

## 24 Nov — Dua is installable on Android, with two long-press shortcuts (Foundation request 6)
- New `manifest.webmanifest` (name Dua, `start_url` and `scope` `./`, standalone, theme `#142b4a`, background `#f4f7fb` from `css/tokens.css`) and PNG icons made from `assets/icon.svg`: `icon-192.png`, `icon-512.png` and a maskable `icon-maskable-512.png`. Chrome on Android now offers Install, and the installed app opens in its own window.
- Long-pressing the icon offers **Counting** (`./#/audit/count`) and **Individual audit** (`./#/audit/individual`). Both are existing routes; the router still refuses a screen the person has no key for, and a signed-out person sees sign-in. iPhones ignore manifest shortcuts and only get the normal home-screen icon.
- `index.html` links the manifest and the content security policy gains `manifest-src 'self'` (nothing else in it changed). No runtime code, module, sign-in, routing or service worker logic changed.
- `tools/sw-precache.mjs` now also keeps the icons named in the manifest, so `sw.js` was regenerated (cache list 332 → 335 files). Test: `tests/unit/pwa-manifest.test.js` (9).
- Not verified: install and the shortcuts on a real Android phone.

## 23 Nov — Operations Redesign, Stage 3a (Task Master database layer)
- New migrations `1200_task_core`, `1201_task_lifecycle`, `1202_task_schedules`, `1203_task_reads` (applied live and registered on 24 Nov 2026: `docs/ops/f10-stage3a-apply-and-rollback.md`). Design and rules: `docs/DECISIONS.md` D-65.
- New security guard `1299_task_exposure_test.sql`. `0001_core_test` now expects a Junior to hold 6 permissions (adds `tasks.view_own`).
- No screens yet: My Tasks, the Owner's Tasks page, verification and the dashboard sections come in Stage 3b.

## 24 Nov — Sales Add Entry: auto-pull from the evening closing and Candela
- Opening Add Entry on a day with no record now fills itself, and a **Pull / Pull again** card does it on request (also on a saved day, where it overwrites only the fields it fills). It never saves: the person checks the numbers and presses Save.
- Mapping (checked on 23 Nov 2026): Cash Sale = the evening closing's System Cash Sales Total (207,202); Bank Alfalah = its Bank Alfalah machine (46,451); Bank Alfalah 2 = its Keenu machine (116,020); Cash Returns = Cash Sale − Candela cash rounded to the rupee (207,202 − 178,128 = 29,074); COMP SALE = Candela's total rounded (445,410); each credit client = Candela's credit for that customer (Askari 7,360.32, PARCO 4,048.14). Known full names are spelled out in `ALIASES` in `autofill.js` (LDA = Lahore Development Authority, PSO = Pakistan State Oil). A Candela customer with no matching field is listed with its amount, never guessed; nothing is created in Manage Fields.
- Sources are two new read-only published interfaces (docs/MODULES.md §8.1), so Sales still reads no other module's tables: `closing_day_feed` (migration `0222_closing_day_feed`, same read gate as the saved-closings list) and `candela_day_feed` (migration `0901_candela_day_feed`, `candela.view` only). Each source is asked separately: a person who may read only one gets that one, with a note about the other; a person who may read neither sees no card. No permission was widened.
- Code: `js/modules/sales/domain/autofill.js` (pure), `data/api.js` (`autofillSources`), `ui/entry.js`. Tests: `sales-autofill.test.js` (24), `sales-entry-autofill.test.js` (11), database tests `0222_closing_day_feed_test.sql` and `0901_candela_day_feed_test.sql`; the whole database suite passes on PostgreSQL 16. `sw.js` regenerated.
- **Migrations 0222 and 0901 were applied by hand on 24 Nov 2026** (RUNBOOK §4: the file's SQL plus its registry row in one batch, not `apply_migration`) and registered as `0222` and `0901`. Checked afterwards: both functions are `security definer` with `search_path=public`, `anon` and `public` cannot execute them, `authenticated` can; the live function bodies hash identically to the repo files (`closing_day_feed` 49ae45d4…, `candela_day_feed` e21bdb48…); the same queries on live data return the 23 Nov figures (207,202 / 46,451 / 116,020; Candela 178,128.42 / 445,409.81; Askari 7,360.32, PARCO 4,048.14); registry 113 rows, none with a timestamp version. The security advisor shows nothing new (both functions appear only in the generic signed-in-can-execute-SECURITY-DEFINER notice that covers every RPC).
- Not verified: a real phone, and the live data (names of the live credit customers against the live field labels).

## 22 Nov — Operations Redesign, Stage 2b (Business Intelligence, Staff sections, realtime)
- Owner Home: Business Intelligence for 7, 30 or 90 days with fair comparison; closings refresh the lists in real time.
- Staff Home: My Payroll (own closed payslips, read only, per-person permission `payroll.view_own`) and My Recent Activity.
- New migrations `0220_closing_ops_period`, `0702_ops_bi_summary`, `0109_mgmt_my_payslips` (applied live and registered on 23 Nov 2026: `docs/ops/f9-stage2b-apply-and-rollback.md`). New security guard `0749_ops_exposure_test.sql`; `0199` lists `mgmt_my_payslips`. `payroll.view_own` is granted person by person only..

## 22 Nov — Workspace Sheets: migration 1111 applied live
- Applied `1111_workspace_style_validator_fix` to the live project by hand as one `execute_sql` batch (not `apply_migration`, D-35), on the owner's instruction, and registered it as version `1111` in the same batch. Before: registry held `1100`, `1101`, `1102`, `1110`; no sheet, cell or style rows existed.
- Verified live: function body hash equals the repo file (`22dd6078…`); `search_path` pinned to `public`; `anon` and `authenticated` cannot execute it; `size "big"`, `size 8.5`, `weight null`, `numfmt.decimals 2.5`, a null border side and sizes 7 and 73 are refused; a full valid style, `{}` and `numfmt: {}` (type optional) still pass. Only the changed function and the registry were touched; the live Workspace data (2 notes) was not.
- Not re-run live: the database test files (they need a clean PostgreSQL; they passed on PostgreSQL 16 before).

## 23 Nov — Workspace Sheets: read-only grid and New workbook (Phase 5, increment 4; merged as PR #77)
- New route `/workspace/sheet` (`ui/sheet.js`): opens the workbook home chose, shows title, role, sheet tabs, a bar with the content of the selected cell, the grid, and Refresh (pulls what changed; opens again after a restore; also refreshes quietly when the person returns after a minute). A failed refresh never blanks the grid. A workbook with no sheet offers "Add a sheet" to owners and editors (the only write on this screen).
- New grid (`ui/gridView.js` with pure logic in `domain/grid.js`): draws only the rows and columns on screen (a 3,100-row sheet is about 170 cells in the page), native scrolling, frozen rows and columns, A/B/C and 1/2/3 headers, stored row heights and column widths, number formats (number, currency, percent, date), bold, size, colours, alignment and borders, tap or arrow keys to select. Cell text is always set as text. Styles go through `sanitizeStyle` and the DOM style API (the page's policy refuses inline style attributes). The grid always draws on a light sheet so an author's colours are readable in dark mode.
- Home: **New workbook** is enabled (for people with `workspace.create`); workbooks open in the grid. Route registered in `manifest.js`; `sw.js` regenerated (5 files).
- Tests: `workspace-grid.test.js` (19) and `workspace-sheet-ui.test.js` (35); whole suite 2,223 tests (318 Workspace in twelve files). Mutations of the code were each caught. Found by them: numbers over 12 digits were rounded (a barcode lost digits; now exact), and a failed "Add a sheet" message was wiped by the refresh that followed. Found only in a real browser (Chromium, throwaway harness outside the repo): the role pill was white on white, and scrolled column and row headers painted over the frozen ones.
- Not done: editing, formulas (shown as text), copy and paste, resize, accessibility beyond ARIA grid attributes and arrow keys, offline. Not verified: a real phone (grid scrolling, touch feel, iOS Safari), a screen reader. No migration; the live project was not touched.
- Live evidence (23 Nov, read-only look at the database): after the merge two workbooks were created with New workbook (14:04 and 18:46 UTC); each has one sheet and one `add_sheet` operation applied at version 1, so the data layer's sender and `workspace_apply_ops` worked from the real app. Whether the grid was tried on a real phone is not recorded.
- Known at the time, not Workspace: `tests/unit/cover.test.js` failed on `main` itself and `main`'s CI was red before this PR. Since fixed by commit `b60b3ec` (23 Nov 2026); CI on `main` is green again.

## 22 Nov — Workspace Sheets: data layer (Phase 5, increment 3; merged as PR #70 on 23 Nov)
- New `js/modules/workspace/data/workbooks.js`: open a workbook and build the local copy (`openWorkbookFull`: styles and cells page by page, then pull from the `head_version` it opened at so edits made while paging are not missed); `pullAndApply`; `createOperationSender` (batches of at most 200 operations / 3 MB; a batch that was not answered is kept and sent again with the SAME operation ids and content, D-45; a batch the server refuses is held, never dropped; `drain` waits 2 s to 60 s between failures); restore points (`createSnapshot`, `listSnapshots`, `restoreSnapshot`, owner only in the database). Operations are checked before sending (ids in integer range, envelope, size). Every call goes through `data/api.js`; eight new friendly messages added there.
- Tests: `tests/unit/workspace-workbooks.test.js` (41 tests) run the data layer against the JS reference model acting as the server. Five deliberate mutations were each caught. Whole suite 2,043 tests, lint, prettier, secrets, vendor checks and the whole database suite (3,643 checks) pass. No migration written or applied; the live project was only read. Not imported by any screen yet, so `sw.js` was not regenerated. Still no Sheets screens.
- Live read-only check before and after: registry 1100, 1101, 1102, 1110, 1111; all 51 `workspace_*` functions have a pinned `search_path`, none is callable by `anon`, internal helpers are not callable by signed-in users. Advisor: nothing new from Workspace (`workspace_save_keys` and `workspace_sheet_revisions` have row level security and no policy on purpose, reached only through functions); known and not Workspace: `rls_auto_enable()` executable by signed-in users.

## 22 Nov — Operations Redesign, Stage 2a (Owner Action Centre and Recent Activity)
- New migrations `0219_closing_ops_feed`, `0700_ops_rules`, `0701_ops_action_items` (applied live and registered on 22 Nov 2026; procedure, verification and rollback in `docs/ops/f8-stage2-apply-and-rollback.md`).
- Home shows an Action Centre and Recent Activity to the Owner only; new shared refresh service with last-updated time and stale-data warning.
- Decisions D-56 to D-58 and D-60 recorded (schedules, no evidence storage, in-app notifications, activity defaults and deposit figure).

## 21 Nov — Operations Redesign, Stage 1 (audit and plan)
- Added `docs/OPERATIONS_REDESIGN_PLAN.md`: audit of the current app, gap analysis against the redesign brief, architecture decisions, Task Master / notifications design, eleven owner decisions, stage-by-stage acceptance. Nothing in the redesign is built yet.
- Added migration `0015_core_trigger_search_path` (pins `search_path` on `set_updated_at` and `activity_log_immutable`, removes their PUBLIC execute right) with test `0015_core_trigger_search_path_test.sql`. Applied live and registered as `0015`.
- Added `tools/check-registry.mjs` (compares migration files with a read-only registry export) and `docs/ops/f7-registry-reconciliation.md` (guarded, reversible procedure for the 12 timestamp-versioned rows). Executed live: 13 rows renamed (incl. `0218`), 0 timestamp versions remain.

## 22 Nov — Workspace Sheets: browser reference model and database parity test (merged to main, PR #66)
- New `js/modules/workspace/domain/spreadsheet.js`: a pure model of the `1102` rules (apply operation batches with the same answers, conflicts, duplicates, log and pull, restore points, a local copy that follows pulled operations, A1 labels, cell input parsing, operation builders).
- New shared fixture `tests/fixtures/workspace-sheet-cases.json` (10 operation sequences) and tool `tools/workspace-sheet-cases.mjs`, which generates `supabase/tests/1102_workspace_sheet_parity_test.sql` (85 checks). Verified on PostgreSQL 16: the database and the model answer identically.
- Finding and fix: the `1102` style validator accepted some malformed styles (for example `size: "big"`). New migration `1111_workspace_style_validator_fix` (with a 20-check database test) refuses them; written on the owner's instruction and now recorded as live migration `1111` (verified in the 22 Nov live registry). No workbook/grid screen exists yet; future UI must use the existing style sanitization rules.
- Tests: 47 new unit tests; whole database suite passes. The live registry now includes `1111`; treat this migration as applied live. The audit query confirmed its registry row; do not reapply it. The reference model and fixtures/tests are merged to main; still no Sheets screens.

## 22 Nov — Migration registry: all versions four-digit; `0412` reconciled
- Read-only check of `supabase_migrations.schema_migrations`: 93 rows, all four-digit; 92 migration files on `main` plus live-only `0015`. The 12 timestamp rows reported by the 21 Nov audit were already numbered.
- Backup `supabase_migrations.schema_migrations_backup_20261122` (92 rows), then the guarded rename `20261122035159` → `0412` (exactly one row or nothing). Afterwards 93 rows, 0 timestamp rows. The 0015 source remains only on `ops-redesign-stage1`; add it to main without reapplying.
- Open: `0015_core_trigger_search_path` is registered live but its file exists only on the unmerged branch `ops-redesign-stage1`. The old backup `..._20261112` was dropped on 22 Nov 2026 at the owner's request; backups `..._20261121` (91 rows, origin not documented) and `..._20261122` (92 rows) remain and can be dropped after review.
- The earlier "13 timestamp rows / 90 files" wording in the entry below and in several docs was wrong and is corrected here.

## 22 Nov — Audit: Individual Audit compiles itself on submit (migration 0412, applied live)
- Migration `0412_audit_individual_autocompile.sql`: an Individual Audit round is compiled in the same transaction as the person's submit, so they can start the next one without waiting for the main auditor. New internal `audit_compile_round_core` (not callable by users); `audit_compile_round` still needs `audit.compile` and still compiles normal rounds by hand.
- No cross-round conflicts are raised in the individual engagement (owner decision AUD-14). `audit_reopen` refuses with `self_pick_open` when the person already has another open Individual Audit. No `audit.compiled` owner alert for individual rounds; the `audit.submitted` alert still fires.
- Screen: after submit the counting screen shows "Your result" (items, differences, value) and **Start another audit**.
- Applied to live DuaPharmaPlus with the Supabase `apply_migration` tool, which registered it as `20261122035159` (the RUNBOOK says to apply by hand under the repo number). The SQL is verified identical to the tested copy (function body hashes, D-47). The row was renamed to `0412` the same day (see the registry entry above).
- Tests: new `0412_audit_individual_autocompile_test.sql` (16 checks); full database suite and `npm run verify` (125 files / 1,933 unit tests) pass. Phone check (PHONE 4) pending.
- Documents updated: Audit brief (R8, AUD-14), progress, handover and phone tests; Audit 2.0 note; USER_GUIDE (new Audit section), ADMIN_GUIDE, BUSINESS_RULES, DECISIONS (D-50), SECURITY_MODEL, RUNBOOK, TESTING, ROADMAP, PROJECT_STATUS, MODULE_PROGRESS_REGISTER, README, PROJECT_PROGRESS.

## 21 Nov — Closing: Owner-only Shift ↔ Final change (PR #60, applied live)
- Migration `0218_closing_mode_change.sql`: `closing_change_mode`, `closing_is_admin_owner`, trigger `closings_mode_guard`. Only an admin at MFA level 2 may change a closing's type; the database refuses every other route, including the ordinary draft save.
- Draft: changes in place, figures and rows kept. Submitted: reopened through the existing `closing_reopen` as a new revision carrying the new type; original kept until the revision is submitted; resubmitted with the ordinary `closing_submit`. CLS-6 and CLS-7 hold. Audit: `closing.mode_changed` in the activity log.
- Screens: Review "Change to Final/Shift", ledger "Type" button (Owner only); other devices follow the change.
- Applied to live DuaPharmaPlus the same day (registry version `20261121182327`); no closing data changed. Owner try-out pending.
- Tests: new `0218_closing_mode_change_test.sql` (all database tests pass), `closing-mode-change.test.js` (18 tests).

## 21 Nov — Full module, CI and live Supabase audit
- Audited main commit `96694979e65242f5ee24eb86f215630686b552c8`: 13 registered modules, 707 repository files, 121 front-end test files / 1,891 recorded unit tests, 77 database test files and 89 migration files.
- Verified GitHub Actions CI run #401 (app, database, functions) and Pages deployment #226 succeeded on the same commit.
- Queried live DuaPharmaPlus: ACTIVE_HEALTHY on PostgreSQL 17.11; 124 public tables all with RLS; 337 public routines; six active Edge Functions, Inventory sync v24.
- Found 12 migrations whose repo four-digit versions are recorded in the live registry under timestamp versions. Corrected the stale claim that Closing 0214 was missing: it exists in both repository and live registry.
- Updated the master register, project status, roadmap, testing, architecture/security/database/runbook references and module progress/handover documents. Added `docs/PROJECT_AUDIT_2026-11-21.md`.
- Added missing Access and Tools module briefs; refreshed the owner guide with all 70 live permission keys and the current state of all 13 modules.
- Remaining work is acceptance, migration-registry reconciliation, security-advisor review, real backup restore, Workspace Sheets UI and operational hardening; see the audit and roadmap.

## 21 Nov — Workspace Sheets database applied live; documents brought up to date
- Migration `1102_workspace_sheets` is applied to the live project and registered as version `1102`. Checked live: 5 Sheets tables with row level security, 15 functions with pinned `search_path`, internal functions not callable by `anon` or `authenticated`, `1100`, `1101`, `1102` and `1110` all registered.
- Workspace Notes accepted by the owner after live testing. The Sheets screens are **not built** yet (domain model, data layer, grid, "New workbook").
- Supabase advisor (live): 14 tables with row level security and no policy (service-role-only by design), 2 unpinned `search_path` functions outside Workspace (`set_updated_at`, `activity_log_immutable`), signed-in-callable SECURITY DEFINER functions (by design, each checks the caller).
- Documentation updated: README, PROJECT_STATUS, MODULE_PROGRESS_REGISTER, ROADMAP, DATABASE_DESIGN, CHANGELOG and the Workspace brief, progress and handover.

## 21 Nov — Branch cleanup and Workspace Sheets database merged
- Reviewed every branch against `main`. 18 were already fully merged and 8 more contributed nothing on trial merge (work already in `main`); all deleted. `module/workspace-sheets` held new work and was merged: migration `1102_workspace_sheets` (sheets, cells, styles, operation log, snapshots, apply/restore) with its 203-check database test. **Not yet applied to the live project.**
- `main` is now the only branch. Verified after merge: 1,891 unit tests (121 files), lint, Prettier, secret and vendor checks pass.
- Documentation updated: branch audit, project status, roadmap, sessions, testing, Workspace handover.

## 21 Nov — Workspace review and search_path follow-up
- Reviewed Workspace (Notes) against the live project: tables, security, permissions and tests match the docs.
- New migration `1110_workspace_guard_search_path` pins `search_path` on the four trigger-guard functions (Supabase advisor warning). No behaviour change; new database test and two tightened checks. Applied to the live project by hand and registered as `1110`.

## 21 Nov — Manager sheets as tables
- Staff Credit, Salary and Generic Sheet are now numbered tables with gridlines, a header row and a TOTALS row, like the old app. Salary and Generic keep the same typing, saving and live totals; Staff Credit opens a person's entries and forms under their row.
- On a phone the table scrolls sideways and the Name column stays in view. Incentive is unchanged.

## 21 Nov — Staff logins created from the Staff Registry (4-digit PIN)
- Owner creates a login from a registry person (username, Junior/Senior, 4-digit PIN); linked to the existing staff row, so no duplicates. Weak PINs refused. Set PIN and Unlock in Users & Access; registry shows who has no login.
- Lockout is now 5 wrong PINs for 1 hour. Older 6-digit PINs keep working until reset.
- Removed self sign-up: `request-access`, `claim-account`, access requests screen, setup codes (tables kept as history).
- Database: `0014_staff_logins_pin4` (one login per person; `access_locked_usernames()`). New server secret `PIN_PEPPER`.

## 21 Nov — Emergency Billing: full-screen audit and fix
- Bug fixed: in full screen the billing key handler swallowed Escape before any popup saw it, so Escape could not close Product Help (F5), held bills, Search receipt or the PIN question.
- Full screen now stays until the cashier presses Exit full screen. If the browser ends it (Esc in Firefox/Safari, a long Esc press, a print window) the full layout stays, an open popup is closed, and real full screen returns on the next click or key press. Removed screens ignore full-screen events.
- Tests: 8 full-screen tests (suite: 1,891 unit tests, all database tests pass) (replacing one that encoded the bug); checked in real Firefox.

## 21 Nov — Emergency Billing: Phase 5 complete and Phase 6 testing
- **Phase 5 (merged 20 Nov, PR #45):** partial-refund dialog (item and quantity, amount preview, retry-safe); receipts in the shop's own slip layout (Primary, Gift, Summary, Secondary; 58/80 mm; Duplicate on reprints and extra copies; offline bills carry a temporary-reference note) with live Print/Copies/Type controls, Search receipt, History reprint and offline printing; Settings > Receipt form with live preview, test slip and logo; reports and CSV/Excel/PDF exports with a pending/failed-invoice warning (files named `-INCOMPLETE`).
- **Database:** migrations `0633`, `0634`, `0640`, `0641` (20 Nov) and `0642` (receipt slip fields STN/NTN, POS number, slip title, footer to 400 characters) applied live by hand with the owner's approval and registered; read-only safety checks passed (no anon/public execute, helpers internal, RLS on).
- **Phase 6 (this entry):** new database test `0650` (300 random invoices, 1,054 random partial refunds add up to net to the paisa); preview-vs-database cross-check of 1,963 refunds found and fixed a 0.01 rounding difference (exact fractions now); large-data tests (30,000 products, 300-line bill, 5,000-invoice report); real Firefox print-engine check of the slips at 58 and 80 mm (found and fixed a pale background behind the slip); screenshot fixes (report totals, print controls spacing). Fixed the billing cash box not clearing when cash entry is switched off, and `css/ebill.css` Prettier.
- Tests: 1,874 unit tests in 120 files; 75 database test files (3,226 checks) pass.
- Remaining (owner): grant `ebill.*` rights (none granted live), fill in Settings > Receipt, real-device and real-printer checklist: `docs/modules/ebill-phase6.md`.

## 19 Nov — Workspace Phase 4: Notes editor, sharing and history
- Workspace Notes are now a registered module (`/workspace`, `/workspace/note`): home with search (titles and note text), Mine / Shared / Archived / Trash tabs and personal folders; rich-text editor (headings, bold, italic, underline, bulleted/numbered/checklists, links, undo/redo); autosave with same-operation-id retry; conflict banner (keep mine / use latest / copy mine); sharing dialog (owner/editor/viewer, transfer ownership, hide history from viewers); history with preview and owner-only restore; archive and delete.
- Vendored ProseMirror bundle (`vendor/workspace/`, nine MIT packages pinned at least 14 days old, reproducible esbuild recipe, licences, SHA-256 in `tools/check-vendor.mjs`). The editor schema is proved equal to the note validators by running the shared cases through the real library.
- `sw.js` file list regenerated (adds Workspace files and two stylesheets `main` had missed).
- Database: no new migration. Live registry: `1100` and `1101` applied by hand on 18 Nov 2026; function bodies verified identical to the tested copy.
- Tests: 176 Workspace unit tests; full suite after merging `main` 1,669 unit tests (one pre-existing failure in `ebill-page.test.js`, fixed 21 Nov), 71 database test files pass.
- Known: the router carries no ids, so the open note id lives in session storage (no deep links); `css/ebill.css` failed Prettier on `main` itself (fixed 21 Nov).
- Handover for the next session: `docs/modules/workspace.next-session.md`; remaining design: `docs/modules/workspace.design.md`.

## 19 Nov — Documentation reconciliation
- Added `docs/MODULE_PROGRESS_REGISTER.md` as the consolidated source for registered modules, backend-only work, live-status evidence, outstanding acceptance and all branch comparisons.
- Corrected stale status in README, canonical project status, roadmap, testing guide, shared module contract and module briefs/progress handovers: Manager 0108, Closing through 0211 (with 0214 live/source drift flagged), STR, Audit C1, Emergency Billing Phase 5, Invoice Desk integration and Workspace Phase 3 backend-only state.
- Reconciled the branch list: nine non-main refs are all 0 commits ahead of `main`; no branch should be merged again. Branch deletion was not performed.
- No application source, migrations, Supabase data, secrets or runtime configuration were changed.

## 4–5 Nov — Plan, rules and design
- Owner's fresh-build plan received; decisions confirmed (GitHub Pages, free Supabase, Candela stays the source of truth, midnight business day, username + PIN for staff).
- **Phase 0:** business rules read from the old code and written down (`BUSINESS_RULES.md`): closing calculation, sales TOTAL/DIFF, carry-forward, Final Closing, STR/audit rules, emergency billing.
- **Phase 1:** architecture, database design, security model, 22 decisions.

## 5 Nov — Phase 2: foundation (accepted by the owner)
- Database: people, roles, permissions (per-person allow/deny), settings with history, append-only activity log; admin MFA enforced in the database.
- Four Edge Functions: staff login with lockout, access requests, one-time setup codes, admin actions.
- App shell, router, module registry, sign-in / request / set-PIN / MFA screens, Users & Access page.
- CI (lint, tests, database tests, function checks); secret scan; vendored Supabase client.
- Live on the owner's new Supabase project; owner tested request → approve → PIN → sign-in → lockout.

## 5 Nov — Sales history
- Old backup studied: 2,379 days + 80 months. The old TOTAL formula reproduced 2,268 days; 110 old days held negative client values that the old app had stored as reductions; 30 days typed as April 2021 were April 2022; one day (25 Sep 2026) had a stale total. Owner decisions applied.
- One-time, token-protected import function; verified; removed.

## 5–6 Nov — Sales, first pages
Add Entry (live total, corrections with reason, safe retries), Daily Data, Index, Diff Report, Cash to Deposit (with 72 mm receipt), Last Day for staff; payment-method table; revisions; page-level permissions and sub-menus.

## 6 Nov — Daily Check List and design
Daily Check List (the owner's priority): all 19 sections and defaults carried over exactly from the old code, autosave, offline copy, conflict check, live stock figures, progress, Preview / Copy / Print / Email, shared dropdown lists. Design refresh: original fonts and logo, status bar, header, tab navigation, teal hero banners. Fixed: pages sharing one event container.

## 7 Nov — Sale Report, Cover, Dashboard, Gmail
- **Sale Report** with Customize Rows (saved per person), Till/Patty, print, copy; Monthly Target card (targets and preferences tables).
- **Cover (home):** greeting, key numbers, Needs attention, tiles per permission.
- **Dashboard:** 11 KPI cards (like-for-like comparisons), insights, Race the forecast, five charts with ranges/compare/year filter, summary table, top 10 days, weekday averages, best/worst months, year calendar. Summary views keep the phone's downloads small.
- **Send via Gmail** for the Sale Report and Daily Check List (send-only permission; recipients remembered).

## 10 Nov — Completing Sales, and documentation
- **Reports:** monthly report and Sale Book (year / all time), landscape print and Save as PDF.
- **Manage Fields, Targets page**, Add Entry opens on the next unrecorded day with a recent-entries list, Index shows target progress.
- Security: unsent drafts are cleared at sign-out.
- Merged with the other session's inventory-feed work; migration numbering and registry problem found, documented and worked around.
- This documentation set.

## Totals at 10 Nov
10 migrations · 33 tables / 6 views / 25 functions · 29 permissions · 5 Edge Functions · ~5,600 lines of JavaScript · 242 front-end tests · 195 database checks.

## 13 Nov — Foundation close-out and current status reconciliation

- Daily encrypted database backup workflow is live; first successful Google Drive backup was recorded on 13 Nov. Owner notifications, retry handling, backup self-diagnosis and the Tools status view are implemented.
- `public.rls_auto_enable()` execute was revoked from `PUBLIC` and `anon`; automatic RLS behaviour was checked. The remaining `authenticated` execute grant is documented as a platform/event-trigger limitation to review if the advisor continues to flag it.
- CI now lints workflow files with actionlint. The latest main project progress entry reports 357 unit/jsdom tests and a full database suite including Closing, Manager and Inventory.
- Manager migrations 0101–0103 are recorded as applied and checked live. Closing has a partial guided ledger UI; its remaining sections and submit/ledger workflows are still pending.
- Inventory's enhanced delta-feed migrations 0301–0304 and Edge Function v14 were applied and verified live on 12 Nov (their source reached `main` with the rest of the module; see the 17 Nov entry below).
- Local backup restore test passed 39/39 checks. A restore from a real Drive backup into a separate Supabase project remains outstanding.

## 17 Nov — Inventory complete
- Migrations 0301–0307 and Edge Function v23 are live, registered and on `main`. All six screens are built: Overview, Stock Ledger, Reorder, Excess Working, Health, Sync.
- `0307` ended the hourly "statement timeout" failures: the sync file now goes to the database as one whole request body instead of a named argument that PostgREST re-parsed (mean 4.8 s of the 8 s limit). Applied by hand and registered. The cron stays at minute 0.
- Home shows a Stock row (stock value, to reorder, not selling, excess) to people with `inventory.view`.
- Stock Ledger, Reorder and Excess Working export to Excel (a small writer, no library, values only), PDF (the browser print dialog, landscape) and CSV.
- Details and evidence: `docs/modules/inventory.progress.md`.

## 18 Nov — Branch consolidation, Audit, Emergency Billing, Workspace
- Merged into `main`: `feat/closing-staff-mobile-ux` (PR #32; its changes already matched `main`), `module/audit-a5` (A5, B1, `0408` fresh stock, Inventory `0308`), and `module/workspace` (brief, `1100_workspace_core.sql` and test; the Home page conflict was resolved in favour of `main` because the workspace change there was formatting only).
- Prettier applied to six Home/shell files that `main` had left unformatted, so the CI format check passes. `npm test` still shows 15 failures (cover, service-worker, shell), identical on `main` before this merge; recorded in `docs/PROJECT_STATUS.md`.
- Branches reduced to `main` plus three: `module/audit-a5`, `feature/backup-emergency-pos`, `module/workspace`. All others were deleted: 12 were fully merged; three held superseded, unmerged work (the 11 Nov session plan, an early inventory-sync design, and the first inventory-feed branch) and are kept as tags `archive/docs-session-plans`, `archive/design-inventory-delta-sync` and `archive/foundation-inventory-feed` (restore with `git checkout -b <name> <tag>`).
- Documents updated: PROJECT_STATUS, SESSIONS, ROADMAP, CHANGELOG, and the Audit, Emergency Billing and Workspace module files.

## Current status pointer

The dated entries above are historical. For the current module-by-module distinction between integrated, live, in-progress and pending, see [PROJECT_STATUS.md](PROJECT_STATUS.md). Do not use the 10 Nov totals as current totals.
