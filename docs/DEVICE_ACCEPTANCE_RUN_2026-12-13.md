# Real-device acceptance: run 1 (13 Dec 2026)

This is the filled copy of `docs/DEVICE_ACCEPTANCE_CHECKLIST.md` for the first run. The checklist itself stays blank (a repository test enforces that). Step numbers are the checklist's.

**Owner statement, 11 Dec 2026 (evening): phone and printer testing is done and working.** That statement named no devices, screens or steps and no per-step result was handed over. **Run 1 (13 Dec 2026) is the first run that records per-step results:** the owner ran sections 1 to 4 on one Samsung A71 (Dua Android app and the Inventory Lookup app, Wi-Fi), and each result was checked against a screenshot and, where a record exists, against the live database (read-only) and the server request log. **Sections 5 to 11 and the proposed sections 12 to 16 have not been run.** Written 11 Dec 2026 from the routes and permissions on `main` (`docs/MODULE_FACTS.md`, `docs/PERMISSIONS.md`); results and corrections added 13 Dec 2026. A result is recorded only when a person using a real phone, tablet, printer or computer says so. Browser screenshots, jsdom tests and CI are **not** acceptance (`docs/PROJECT_STATUS.md`, evidence ladder).

## How to use it

1. Copy this file (or print it). Fill the **Run record** once per session, then mark each step **P** (pass), **F** (fail) or **N** (not applicable, say why).
2. A failed step needs a note: what you did, what you saw, what you expected, a screenshot if no private figures show.
3. When a section is finished, the owner signs it. Only then is the matching row in `docs/TEST_ACCEPTANCE_MATRIX.md` changed from "No" to a dated "Owner accepted on device (who, device, date)". Anything not signed stays "No".
4. Never type real customer, salary or credit figures into a screenshot you share. Use today's normal data and crop.
5. Use the real production app (https://sysalmanyasin.github.io/Dua/) with real logins, one section at a time. Do not test destructive steps (closing correction, refunds, task cancellation) on real records unless the step says so.
6. **Evidence tags** in the Notes column: **S** = a screenshot was taken, **DB** = the result was checked against the database or the server request log, **OR** = reported by the owner with nothing else to check it against. Prefer S and DB; an OR-only pass is weaker.
7. **Severity** of a fail, written at the start of its note: **Blocker** (wrong money or stock figures, data lost, nobody can sign in), **Major** (a wrong or misleading message, a feature that does not work), **Minor** (looks wrong, still correct).
8. **Smoke test:** the short list near the end of this file is run after every deploy (about 15 minutes). The long sections are run before the owner signs a section, and again after a change to that module.

### Run record (fill in)

| Item | Value |
|---|---|
| Tester name and role (Owner / Senior / Junior) | Run 1: the owner. Signed in as staff login `drsalman` (Senior, with personal grants for `ebill.use`, `inventory.view`, `inventory.view_cost`, audit rights) and as the owner (Salman Yasin, with the second factor). No Junior login was available (`husnain` has a personal deny of `inventory.search`). |
| Date and time | Run 1: Sunday 13 Dec 2026, 11:58 to 17:50 Pakistan time |
| Phone / tablet model and OS version | Run 1: Samsung A71 (Android version not recorded) |
| Browser (name, version) or Dua Android app version (Settings, About) | Run 1: Dua Android app and the Inventory Lookup app. App versions not recorded. **Chrome was not used.** |
| Network (shop Wi-Fi / mobile data / offline test) | Run 1: Wi-Fi throughout (the owner was at home by 13:05 for step 4.3; where the earlier steps were done was not recorded); aeroplane mode for step 3.6 |
| App version shown in the app (if any) and `main` commit if known | Run 1: not shown in the app. Repository `main` was `ecefd4f` (PR #237) when this file was updated; the deployed build was not confirmed to be the same |

Devices to cover at least once: **an Android phone** (Chrome and the Dua app), **an iPhone** (Safari; attendance enrolment), **a desktop browser**, **the shop printer** (Reports printing). Where a step says "both themes", switch the theme with the **Light / Dark / System** buttons in the app menu and repeat.

## 1. Sign-in and sessions (all devices)

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 1.1 | Staff: open the app, sign in with username and 4-digit PIN | Home opens; your name shows; no owner-only tabs | P | Android app, staff login `drsalman`. Home opened, name shown, no Tools or Users & Access. **S, DB** (login logged 11:58). Chrome and iPhone not run. |
| 1.2 | Staff: enter a wrong PIN 5 times for the same username | After the fifth the message says to wait about an hour or ask the owner; a correct PIN is also refused while locked | P | Message: "Too many attempts. Try again in about an hour or ask the owner to unlock you." Five failures logged 12:07:17 to 12:07:42; the correct PIN at 12:09 was refused and not logged. **S, DB** |
| 1.3 | Owner: unlock that user in `/access` | The user can sign in again at once | P | Users & Access showed "senior · locked"; Unlock gave "Unlocked. They can try their PIN again now."; a new session for the user appeared at 12:10:57. **S, DB** |
| 1.4 | Owner: sign in with e-mail, password and the second factor | Home shows owner tabs (Tools, Users & Access); signing in without the second factor does not give owner rights | P | The second-factor code was asked and the owner tabs appeared. **OR.** The negative check (sign in without the second factor) was **not run**. |
| 1.5 | Sign out, then press Back | No private screen is shown after sign-out | P | Only the sign-in screen after sign-out and Back. **S** |
| 1.6 | Close the browser, reopen it | Session behaves as you expect (still signed in or asked again); note which | P | Android app: still signed in after being fully closed and reopened. **OR** |

## 2. Inventory register-look redesign (phone and desktop, both themes)

Routes: `/inventory` Overview, `/inventory/ledger` Stock Ledger, `/inventory/reorder` Reorder, `/inventory/excess` Excess Working, `/inventory/health` Health, `/inventory/deactivated` Deactivated, `/inventory/sync` Sync. Sign in as a person who holds `inventory.view` (the Owner), and once as a Junior (only `inventory.search`).

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 2.1 | Open each of the 7 screens at phone width, light theme | Layout fits the screen, no sideways scrolling of the page, text readable | P | Android app, light theme, phone width, as `drsalman`: 6 of 7 screens checked (Sync is hidden for this login, which has no `inventory.sync`; tested in 2.11). No sideways scrolling or overlap. **S.** The tab strip is cut off at the ends and scrolls sideways (minor, O-8). |
| 2.2 | Repeat 2.1 in the dark theme | Same, with readable contrast; no white boxes | P | Dark theme: Overview and Stock Ledger seen, all 6 screens reported fine; no white boxes. **S, OR** |
| 2.3 | Overview: search a product by name and by code | Rows show quantity, price as `₨ 1,234`, status words; a loss shows in brackets and red `(₨ 1,234)` | P | Searched "losec" and code 010800; stock 406, 29 packs of 14 agree with the database. A quantity below zero shows red `-33`; a money loss shows in brackets, `(₨ 9,054)`. A phone font may draw the single character `₨` as "Rs". **S, DB.** Note: the Overview search is loose (163 results for "losec", only 1 truly matching, O-11); the Lookup app is exact. |
| 2.4 | Open a product's details (Home, "Find a product", tap a result) | Figures agree with the Stock Ledger for the same product | P | The details card opens from the **Home** "Find a product" search, not from the Inventory Overview (Overview rows show the details inline). Figures agree with the Ledger and the database. **S, DB.** It showed the price as a whole rupee, `74`, against `73.85` elsewhere (O-12, fixed on the branch). |
| 2.5 | Reorder: switch tabs, set Top N on a tab where it shows | The Top N box is hidden on the "All low cover" tab and shown on "Top sellers" | P | Top N shown on "Top sellers", hidden on "All low cover". **S.** The screen has two tabs, not an "All" tab. A product below zero showed "-3 days of cover" (O-14, fixed on the branch). |
| 2.6 | Health: look at both charts, press Refresh once | Two bar charts draw in the theme colour; no doughnut | P | Two teal bar charts, no doughnut; Refresh reloaded without an error and the "as of" time stayed at the hour of the latest sync. **S, OR** |
| 2.7 | Reports: run one report, press the **PDF** button, print or save to PDF | Only the report prints (no menus); long reports continue on following pages; ₨ and brackets correct | P | Dead stock report, 23 pages, only the report prints, header row repeats, figures match the screen. **S.** The phone print dialog offered **Letter** paper; choose A4 there (the page itself asks for A4 landscape, and the Android print dialog ignores that). Price and Value columns mix decimals in the PDF (O-15). |
| 2.8 | Reports: **CSV** and **Excel** export, open the file on the phone/PC | Same figures as on screen | P | CSV and Excel downloaded and opened; 508 products, first row as on screen. **OR** |
| 2.9 | Keyboard or screen-reader (desktop): tab through Overview | Focus ring is visible and not cut off on the menu links | not run | Needs a desktop with a keyboard. |
| 2.10 | Junior login: open `/inventory` | Can search products; cannot open screens that need `inventory.view` or see cost prices | not run | No plain Junior login: `husnain` has a personal deny of `inventory.search`, which tests "a deny beats the role", not this step. |
| 2.11 | Sync screen (owner or a person with `inventory.sync`) | Shows when stock last updated and "Source: Dropbox". **While the Gateway is dormant** (live read 12 Dec 2026) it offers **Sync now** (reads the newest Dropbox file at once; it cannot make the shop computer write a new one) and **Re-read the whole file**; a sync that would remove more than 20% of products is refused with an explicit confirmation | P | As the owner: "Last checked 13 Dec, 05:00 pm · 5,784 products", "Source: Dropbox", **Sync now** and **Re-read the whole file**, recent runs (56 changed at 5 pm, 39 at 4 pm) all agree with `inventory_sync_log`. **S, DB.** The 20% removal refusal was **not tested** (it would need a destructive change to live data). |

## 3. Inventory Lookup app (Android, Flutter)

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 3.1 | Install the APK from the release or build artifact; open it | App opens; sign-in screen | P | Lookup app installed and opened. **S** |
| 3.2 | Sign in with a staff username and PIN | Search screen opens | P | Staff PIN sign-in worked (logged 12:53:44). **DB** |
| 3.3 | Search a product by name and by part of a code | Matching products listed | P | "losec" returned exactly 1 product; "0108" returned exactly the 7 products whose code contains it, matching the database. **S, DB** |
| 3.4 | Open a product | Details show for a person holding `inventory.search`; the sales figures in the detail appear **only** for a person who also holds `inventory.view` (a Junior sees none); the app shows no cost price | P | For a person with `inventory.view`: stock, price, supplier, dates, sales 0/30/60/90 days all agree with the database; no cost price anywhere (the login does hold `inventory.view_cost`). **S, DB.** The Junior side (no sales figures) was **not run**. It showed "29.0 packs of 14" (O-17, fixed in source). |
| 3.5 | Close the app completely, reopen it | Still signed in (refresh token) or asks to sign in; note which | P | Still signed in after the app was fully closed and reopened. **OR** |
| 3.6 | Turn on aeroplane mode, search | A clear offline message, no crash | F | **Major (D-3).** Aeroplane mode: the app printed a raw technical error (`ClientException with SocketException: Failed host lookup: ...supabase.co ... /rest/v1/rpc/inventory_search`) and then **"No results"**, which reads as "not in stock". **S.** Fixed in source (plain message, no "No results" on a failure); not yet built into an app. |
| 3.7 | Owner disables that staff login, then open the app again | The app is signed out or refuses; no stale data shown after sign-in fails | P | The login was disabled at 13:00:55 and the app refused a search at 13:01 (code 42501), showing no products. **S, DB.** Same display problem as D-3: raw `Not permitted: {"code":"42501"...}` and "No results" (fixed in source). Re-enabled at 13:02:06; the same session worked again at once. |

## 4. Attendance (Android app, iPhone, manager screen)

Route for the manager view: `/manager/attendance`. Permissions: `attendance.check_in` (person), `attendance.view_all` and `attendance.manage` (owner).

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 4.1 | Android app: allow location and notifications, sign in | The app is enrolled to this person | P | Phone tab: "Watching the pharmacy ... even when the app is closed", FDPP Bahria Town, 200 m, 30 s. All six checks green (precise location, location on, allowed all the time, not restricted, battery unrestricted, pharmacy registered). **S.** The phone-health log still showed "silent" from 15:45 with nothing later (O-19, open). |
| 4.2 | Arrive at the pharmacy; wait for the automatic check-in, or tap check-in | An accepted record appears with the right time (Pakistan time) | not run | The tester was at home. To do at the pharmacy. |
| 4.3 | Try to check in away from the pharmacy | Refused with a reason; the refusal is visible to the owner | P | At home, 15 km away, Check in was refused: "You are not at the pharmacy. Check in when you arrive. You are about 15057 m away." The server row says rejected, reason outside, 15,057 m, mock location false; Today shows "1 refused attempt today". **S, DB** |
| 4.4 | Owner phone: arrival alert | A notification "Name arrived HH:MM" arrives (background or closed app); it does not draw a tray notification while the app is open in the foreground | not run | Needs a real arrival. **Check at the same visit:** on 11 Dec the owner's automatic arrival was recorded at 16:17 but the leaving only at 08:13 the next morning (O-22); if the owner left that evening, automatic leaving was missed for about 16 hours. |
| 4.5 | iPhone (Safari): follow the enrolment steps the owner gives | The iPhone is enrolled and a check-in is recorded | N | The iPhone setup page and shortcuts are not published yet; the manager screen says setup codes are switched off. Blocked, not failed. |
| 4.6 | Owner: `/manager/attendance` | Shows each person's records including refused attempts; times agree with what the people saw | P | Today and History agree with the database: 2 at work (09:06 app, 11:52 automatic), 1 refused attempt, other phones reporting. **S, DB, OR.** The orange box said "8 times a phone stopped tracking today" but counted stops that began on earlier days (O-21, open). |
| 4.7 | Turn off location or the app's permission, wait | The owner sees the health warning for that device | P | Location switched off for the app: Home showed a red banner "Attendance is not being recorded. Location is switched off on this phone. Switch it on." **S.** The owner's Today list was not looked at for it. The server log did not add a row for it before the banner showed. |

## 5. Push notifications (owner phone)

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 5.1 | Submit a closing (a test shift) | Owner gets a push with the closing figures within about a minute | | |
| 5.2 | Complete an audit round compile (if one is due) | "Audit Round Complete" push | | |
| 5.3 | Force-stop the app, trigger an alert | Push still arrives | | |
| 5.4 | Tools tab (`/tools`): look at Alerts | Sent alerts are listed; any failed alert shows its reason | | |
| 5.5 | Sign out of the app on a phone, trigger an alert | That phone no longer receives it | | |

## 6. Tasks and Inbox (staff phone and owner)

Routes: `/tasks`, `/tasks/verify`, `/tasks/manage`, `/tasks/requests`, `/tasks/schedules`, `/tasks/team`, `/tasks/guide`, `/inbox`.

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 6.1 | Owner: create a test task for a Junior | Junior sees it in `/tasks` and a message in `/inbox`; Home shows the unread count | | |
| 6.2 | Junior: hand the task in | Task shows as waiting; the Junior cannot verify it | | |
| 6.3 | Owner (or the Senior named as verifier): verify, then send a second task back for correction | Messages reach the right person; sent-back task is editable | | |
| 6.4 | Junior: request a change to a deadline | Appears in `/tasks/requests` for the owner | | |
| 6.5 | Owner: create a recurring schedule | Next day's task appears (the generator runs at 19:05 UTC); check next morning | | |
| 6.6 | Leave a task overdue past 08:00 Pakistan time | Only the person holding it gets the reminder | | |
| 6.7 | Junior opens `/tasks/manage` | Not allowed | | |

## 7. Sales, Closing and Manager (phone, staff and owner)

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 7.1 | Sales: `/sales/entry` add an entry; `/sales/yesterday` as staff | Entry saved; staff sees only the last closed day total | | |
| 7.2 | Closing: `/closing` enter a shift closing and submit | Net cash, variance and totals agree with a hand count | | |
| 7.3 | Closing: draft on two devices | The second device sees the draft (shared draft) | | |
| 7.4 | Closing review: `/closing/review` as owner | Submitted closing visible; correction needs permission and leaves history | | |
| 7.5 | Manager: `/manager/salary` and `/manager/credit` as owner | Figures agree with the last month's sheet; a staff login cannot open them | | |
| 7.6 | Manager reports: print with "leave off this print" people selected | The choice is remembered on this device and applies to all reports; the printed pages are complete | | |

## 8. Emergency Billing, including offline (shop device)

Routes: `/ebill`, `/ebill/history`, `/ebill/settings`. Needs `ebill.use` (no role carries it; the owner grants it).

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 8.1 | Owner grants `ebill.use`; open `/ebill` on the shop device | Emergency POS opens | | |
| 8.2 | Prepare for offline, switch to aeroplane mode, save an invoice with its PIN | Saved on the device as Pending; a sign-out is blocked while invoices are waiting | | |
| 8.3 | Back online: sync | Invoice becomes Synced, appears in `/ebill/history` | | |
| 8.4 | Print or export an invoice (CSV, Excel, PDF) on the shop printer | Output matches the screen | | |
| 8.5 | Hold and resume a bill | Resumed bill is unchanged | | |

## 9. Audit, barcode scanning and Workspace (phone)

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 9.1 | Audit: `/audit/count` count assigned items as a Junior | Counts save; fractions accepted; submit works | | |
| 9.2 | Scan barcodes with the phone camera while counting | A read code finds the product; a repeated read is handled | | |
| 9.3 | Owner: `/audit/compile` a round, then review | Variances and the compiled result agree with the counts | | |
| 9.4 | Workspace: open a shared note and a sheet; use the filter on the sheet | Filter changes only your own screen, not the shared data | | |
| 9.5 | Workspace: edit on two devices at once | Both edits are kept or a conflict is shown, never silently lost | | |

## 10. Candela Sales and Gateway (owner)

The Gateway is **deployed but dormant** (live read 10 Dec 2026): the Dropbox pull is the live writer and on-demand reports are switched off. Run 10.1 to 10.3 now. Run 10.4 onward **only after the owner decides to bring the Gateway back** (`docs/RUNBOOK.md`, cut-over steps, shadow check first).

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 10.1 | `/candela-sales` Overview and Daily History | Totals agree with Candela on the shop server for the same day | | |
| 10.2 | `/candela-sales/gateway` | Shows shadow mode, last check-in, on-demand switch OFF | | |
| 10.3 | `/inventory/sync` "Sync now" | Reads the newest Dropbox file and the Stock time moves (expected while Dropbox is the source) | | |
| 10.4 | After cut-over: switch on-demand reports on, run one report in `/candela-sales/ask` | Report returns within about a minute; figures agree with Candela | | |
| 10.5 | After cut-over: Stock pill time moves hourly and no Dropbox rows are written | `inventory_sync_log` shows source `gateway` only | | |
| 10.6 | Rehearse the way back to Dropbox once | Stock keeps updating after the switch back | | |

## 11. Backups and restore drill (owner, with a spare Supabase project)

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 11.1 | `/tools`: backups panel | Newest backup is under 30 hours old | | |
| 11.2 | Download the latest encrypted backup from Drive | File downloads | | |
| 11.3 | Decrypt it (key held by the owner; never shared) | Decrypts without error | | |
| 11.4 | Restore into a **separate, empty** project following `docs/RUNBOOK.md` | Restore completes | | |
| 11.5 | Compare table row counts with production for 5 big tables (sales, closings, staff, inventory products, notifications) | Counts match within the backup's age | | |
| 11.6 | Sign in to the restored project as the owner | Works; then delete the restored project | | |
| 11.7 | Record the drill in `backup_log` as the runbook says | A `restore_drill` row exists (none exists on 10 Dec 2026, KI-5) | | |

## 12. Daily Check List (staff phone) - proposed, not run

Route `/sales/checklist` (no permission needed). Added 13 Dec 2026 because the module had no steps here.

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 12.1 | Open the list on a phone, tick several items | The ticks are kept without a save button; text readable | | |
| 12.2 | Close the app completely, reopen the list | The same ticks are there | | |
| 12.3 | Aeroplane mode: tick an item, then switch the network back on | The change is kept on the phone and reaches the server later; nothing is silently lost | | |
| 12.4 | Same list on two devices, change different items | Both changes kept, or a conflict is shown; never silently lost | | |

## 13. Invoice Desk (owner or `invoice_desk.manage`) - proposed, not run

Routes `/invoice-desk`, `/invoice-desk/history`, `/invoice-desk/products`.

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 13.1 | Make a test invoice in each template | Amount in words is correct; totals agree with a hand sum | | |
| 13.2 | Print on the 80 mm printer | Fits the paper width, nothing cut off | | |
| 13.3 | History: find the invoice. Products: change one product | The invoice is listed; the product change is saved | | |

## 14. STR (`str.view`) - proposed, not run

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 14.1 | Open Transfers, a transfer's detail, Report and Zero Dispatch at phone width, light and dark | Each fits the screen, no sideways scrolling | | |
| 14.2 | Compare one transfer in its detail and in the Report | Same figures | | |
| 14.3 | A login without `str.view` tries `/str` | Not allowed | | |

## 15. Home for each role - proposed, not run

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 15.1 | Owner Home: Latest sale, This month so far, Needs attention, Credit inbox | Figures agree with Sales and the credit inbox | | |
| 15.2 | Staff Home: Find a product, stock value, messages | Stock value shows only for a person holding `inventory.view` | | |
| 15.3 | **After a fresh sign-in** (sign out, sign in) on a phone: Home "Find a product" | The line says the full product count (the same number as Inventory Health), not 1,000, and no "Could not refresh" | | Regression check for D-6 |
| 15.4 | Home product details for a product whose price has paise (for example Losec, 73.85) | Price shows the same as Inventory (`73.85`), not rounded | | Regression check for O-12 |

## 16. Browser, installed app and phone features - proposed, not run

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 16.1 | Chrome on the phone: repeat steps 1.1 to 1.6 and 2.1 | Same results as in the app | | Run 1 did not use Chrome |
| 16.2 | After a deploy, close and reopen the app twice | The new version is loaded (a changed screen appears) | | Service worker update |
| 16.3 | Desktop browser, developer tools open: Home, Inventory, Attendance | No red errors or blocked-by-policy messages in the console | | |
| 16.4 | Android home-screen widget (if installed) | Shows current figures and updates | | |

## Smoke test after every deploy (about 15 minutes)

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| S1 | Sign in as staff, then sign out and press Back | Home opens; after sign-out only the sign-in screen (1.1, 1.5) | | |
| S2 | Sign out and sign in again, open Home, look under "Find a product" | The full product count, no "Could not refresh" (15.3) | | |
| S3 | Search one product by name, open its details from Home | Stock and price agree with Inventory Overview (2.3, 2.4) | | |
| S4 | Inventory Health: stock value | Agrees with Home's stock value | | |
| S5 | Attendance, Phone tab | All checks green (4.1) | | |
| S6 | Owner: Inventory, Sync | "Last checked" is within the last 2 hours (2.11) | | |
| S7 | Lookup app: search one product | Right quantity and price (3.3) | | |

## Issues found in run 1 (13 Dec 2026)

Status words: **Fixed on branch** = the change is in the pull request `fix/device-acceptance-2026-12-13`, not live until it is merged (and, for the database change, applied). **Needs a decision** = the owner chooses what the screen should do. **Open** = not fixed, not yet understood or needs a visit to the pharmacy.

| ID | Severity | Where | What | Status |
|---|---|---|---|---|
| D-6 | Blocker | Inventory (every screen, Home) | A phone building its first copy of the products stopped after 1,000 of 5,784 and showed "Could not refresh"; the owner's Overview showed Stock worth ₨ 1,722,721 instead of about ₨ 22.2 million. Cause: the daily clean-up (`inventory_prune`) set a purge point of 7197 at 13:00 and the feed then told every first download to start over after page 1. A phone that was already up to date was not affected, but a sign-out wipes the copy, so the next sign-in failed. | **Fixed on branch:** migration `0314` (not applied to the live project) and the app change, with tests that reproduce it. Apply the migration first, then merge. |
| D-6b | Major | Inventory | A refresh that leaves a partial list gave only a small "Could not refresh" line. | **Fixed on branch:** the screen now says the list on the phone is incomplete and totals may be too low. |
| D-3 | Major | Inventory Lookup app | Offline or refused searches showed raw technical errors and "No results". | **Fixed in source;** the Dart code was not built or run here, so build and retest 3.6 and 3.7. |
| D-1 | Minor | Emergency POS | The top row (Online, Pending, buttons) overlapped at phone width. | **Fixed on branch (CSS in `css/responsive-fixes.css`);** retest on the phone. |
| D-2 | Minor | Header chip | The "Stock hh:mm" chip can lag behind the "as of" line until the page is reloaded. | Open |
| O-22 / D-5 | Possible Major | Attendance | The owner's 11 Dec automatic leaving was recorded at 08:13 the next morning, about 16 hours after the arrival. Not confirmed whether the owner left that evening. | Open: check at the pharmacy (step 4.4) |
| O-19 | Minor | Attendance, Phone tab | Phone-health log showed "silent" from 15:45 while the Phone tab was green. | Open: re-check at the pharmacy |
| O-21 | Minor | Attendance, Today | "8 times a phone stopped tracking today" counted stops that began on earlier days. | Open: a one-line fix is known (count only gaps that began today) |
| O-12 | Minor | Home details | Price shown as `74`, Inventory says `73.85`. | **Fixed on branch** |
| O-14 | Minor | Reorder, Health, Ledger | "-3 days of cover" for a product below zero. | **Fixed on branch** (shows 0) |
| O-17 | Minor | Lookup app | "29.0 packs of 14". | **Fixed in source** |
| O-18 | Minor | Attendance | "about 15057 m away". | Open: a small fix is known (show kilometres from 1,000 m) |
| O-6 / O-13 | Minor | Health, Reorder, Excess | Several counts for one word: Excess 253 (top) vs 1,479 (chip); Reorder 446, 1,064 and 1,569 on three screens. Probably different rules. | Needs a decision: name the rule on each screen, or use one rule |
| O-7 | Minor | Excess Working | **Retain** and **Save adjustments** ("shared with every owner device") are visible to a Senior login. | Needs a decision: which permission guards them |
| O-11 | Minor | Overview, Home search | A distinctive word ("losec") returns 163 loose matches; the Lookup app returns exactly 1. | Needs a decision |
| O-9 / O-15 | Minor | Excess, PDF | Quantities with three decimals (203.778) and mixed decimals in PDF Price and Value. | Needs a decision |
| O-8 | Minor | Inventory sub-menu | The strip is cut off at the ends (it scrolls sideways). | Open |
| O-16 | Minor | Printing | The phone print dialog defaults to Letter. | Documented in step 2.7: choose A4 |
| (blocked) | - | iPhone attendance | Setup page not published, setup codes off. | Known (`docs/IPHONE_ATTENDANCE_DESIGN.md`) |
| (not run) | - | 2.9, 2.10, 3.4 (Junior side), 4.2, 4.4, 6.7, sections 5 to 11 | Need a desktop, a plain Junior login, a visit to the pharmacy, or other devices. | Open |

Withdrawn: **O-10** ("checklist says ₨, app says Rs") was a misreading. The app writes the single character `₨`, and some phone fonts draw it as "Rs".

## Sign-off

Run 1 results are recorded below. **Nothing is signed:** the owner signs a section only when they are satisfied, and `docs/TEST_ACCEPTANCE_MATRIX.md` changes only after that.

| Section | Tested on (devices) | Result | Owner signature and date |
|---|---|---|---|
| 1 Sign-in | Android app (Samsung A71) | 6 of 6 passed. Chrome, iPhone and desktop not run. | |
| 2 Inventory redesign | Android app (Samsung A71) | 9 passed (2.11 apart from the 20% rule), 2.9 and 2.10 not run. D-6 was found while testing and is not yet fixed live. | |
| 3 Inventory Lookup | Android Lookup app (Samsung A71) | 6 of 7 passed, 3.6 failed (D-3). | |
| 4 Attendance | Android app (Samsung A71), at home | 4.1, 4.3, 4.6, 4.7 passed; 4.5 not applicable; 4.2 and 4.4 not run. | |
| 5 Push | | not run | |
| 6 Tasks and Inbox | | not run | |
| 7 Sales, Closing, Manager | | not run | |
| 8 Emergency Billing | | not run (D-1 seen on the POS screen) | |
| 9 Audit and Workspace | | not run | |
| 10 Candela Sales and Gateway | | not run | |
| 11 Backups and restore drill | | not run | |
| 12 to 16 (proposed) | | not run | |
