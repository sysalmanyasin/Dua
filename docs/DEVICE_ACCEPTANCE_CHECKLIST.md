# Real-device acceptance checklist

**Owner statement, 11 Dec 2026 (evening): phone and printer testing is done and working.** That statement names no devices, screens or steps and no per-step result was handed over; this checklist is how to record it as evidence. Written 11 Dec 2026 from the routes and permissions on `main` (`docs/MODULE_FACTS.md`, `docs/PERMISSIONS.md`). **This file is the blank template: nothing is recorded in it.** The first run (13 Dec 2026, sections 1 to 4, one Android phone) is recorded in `docs/DEVICE_ACCEPTANCE_RUN_2026-12-13.md`. Every result column here is empty on purpose: a result is recorded only when a person using a real phone, tablet, printer or computer says so. Browser screenshots, jsdom tests and CI are **not** acceptance (`docs/PROJECT_STATUS.md`, evidence ladder).

## How to use it

1. Copy this file (or print it); results go in the copy, never in this template. Fill the **Run record** once per session, then mark each step **P** (pass), **F** (fail) or **N** (not applicable, say why).
2. A failed step needs a note: what you did, what you saw, what you expected, a screenshot if no private figures show.
3. When a section is finished, the owner signs it. Only then is the matching row in `docs/TEST_ACCEPTANCE_MATRIX.md` changed from "No" to a dated "Owner accepted on device (who, device, date)". Anything not signed stays "No".
4. Never type real customer, salary or credit figures into a screenshot you share. Use today's normal data and crop.
5. Use the real production app (https://sysalmanyasin.github.io/Dua/) with real logins, one section at a time. Do not test destructive steps (closing correction, refunds, task cancellation) on real records unless the step says so.
6. **Evidence tags** in the Notes column: **S** = a screenshot was taken, **DB** = the result was checked against the database or the server request log, **OR** = reported by the owner with nothing else to check it against. Prefer S and DB; an OR-only pass is weaker.
7. **Severity** of a fail, written at the start of its note: **Blocker** (wrong money or stock figures, data lost, nobody can sign in), **Major** (a wrong or misleading message, a feature that does not work), **Minor** (looks wrong, still correct).
8. **Smoke test:** the short list near the end of this file is run after every deploy (about 15 minutes). The long sections are run before the owner signs a section, and again after a change to that module.
9. Say in the Run record which login you used and what it can do (a staff login with personal grants is not a plain Junior), and whether you were at the pharmacy.

### Run record (fill in)

| Item | Value |
|---|---|
| Tester name and role (Owner / Senior / Junior) | |
| Date and time | |
| Phone / tablet model and OS version | |
| Browser (name, version) or Dua Android app version (Settings, About) | |
| Network (shop Wi-Fi / mobile data / offline test) | |
| App version shown in the app (if any) and `main` commit if known | |

Devices to cover at least once: **an Android phone** (Chrome and the Dua app), **an iPhone** (Safari; attendance enrolment), **a desktop browser**, **the shop printer** (Reports printing). Where a step says "both themes", switch the theme with the **Light / Dark / System** buttons in the app menu and repeat.

## 1. Sign-in and sessions (all devices)

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 1.1 | Staff: open the app, sign in with username and 4-digit PIN | Home opens; your name shows; no owner-only tabs | | |
| 1.2 | Staff: enter a wrong PIN 5 times for the same username | After the fifth the message says to wait about an hour or ask the owner; a correct PIN is also refused while locked | | |
| 1.3 | Owner: unlock that user in `/access` | The user can sign in again at once | | |
| 1.4 | Owner: sign in with e-mail, password and the second factor | Home shows owner tabs (Tools, Users & Access); signing in without the second factor does not give owner rights | | |
| 1.5 | Sign out, then press Back | No private screen is shown after sign-out | | |
| 1.6 | Close the browser, reopen it | Session behaves as you expect (still signed in or asked again); note which | | |

## 2. Inventory register-look redesign (phone and desktop, both themes)

Routes: `/inventory` Overview, `/inventory/ledger` Stock Ledger, `/inventory/reorder` Reorder, `/inventory/excess` Excess Working, `/inventory/health` Health, `/inventory/deactivated` Deactivated, `/inventory/sync` Sync. Sign in as a person who holds `inventory.view` (the Owner), and once as a Junior (only `inventory.search`).

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 2.1 | Open each of the 7 screens at phone width, light theme | Layout fits the screen, no sideways scrolling of the page, text readable | | |
| 2.2 | Repeat 2.1 in the dark theme | Same, with readable contrast; no white boxes | | |
| 2.3 | Overview: search a product by name and by code | Rows show quantity, price as `₨ 1,234`, status words; a loss shows in brackets and red `(₨ 1,234)` | | |
| 2.4 | Open a product's details (Home, "Find a product", tap a result) | Figures agree with the Stock Ledger for the same product | | |
| 2.5 | Reorder: switch tabs, set Top N on a tab where it shows | The Top N box is hidden on the "All low cover" tab and shown on "Top sellers" | | |
| 2.6 | Health: look at both charts, press Refresh once | Two bar charts draw in the theme colour; no doughnut | | |
| 2.7 | Reports: run one report (for example Stock Ledger, Dead stock), press the **PDF** button, print or save to PDF (choose **A4** in the phone print dialog; it may default to Letter) | Only the report prints (no menus); long reports continue on following pages; ₨ and brackets correct | | |
| 2.8 | Reports: **CSV** and **Excel** export, open the file on the phone/PC | Same figures as on screen | | |
| 2.9 | Keyboard or screen-reader (desktop): tab through Overview | Focus ring is visible and not cut off on the menu links | | |
| 2.10 | Junior login: open `/inventory` | Can search products; cannot open screens that need `inventory.view` or see cost prices | | |
| 2.11 | Sync screen (owner or a person with `inventory.sync`) | Shows when stock last updated and "Source: Dropbox". **While the Gateway is dormant** (live read 12 Dec 2026) it offers **Sync now** (reads the newest Dropbox file at once; it cannot make the shop computer write a new one) and **Re-read the whole file**; a sync that would remove more than 20% of products is refused with an explicit confirmation | | |

## 3. Inventory Lookup app (Android, Flutter)

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 3.1 | Install the APK from the release or build artifact; open it | App opens; sign-in screen | | |
| 3.2 | Sign in with a staff username and PIN | Search screen opens | | |
| 3.3 | Search a product by name and by part of a code | Matching products listed | | |
| 3.4 | Open a product | Details show for a person holding `inventory.search`; the sales figures in the detail appear **only** for a person who also holds `inventory.view` (a Junior sees none); the app shows no cost price | | |
| 3.5 | Close the app completely, reopen it | Still signed in (refresh token) or asks to sign in; note which | | |
| 3.6 | Turn on aeroplane mode, search | A clear offline message, no crash | | |
| 3.7 | Owner disables that staff login, then open the app again | The app is signed out or refuses; no stale data shown after sign-in fails | | |

## 4. Attendance (Android app, iPhone, manager screen)

Route for the manager view: `/manager/attendance`. Permissions: `attendance.check_in` (person), `attendance.view_all` and `attendance.manage` (owner).

| # | Step | Expected | P/F/N | Notes |
|---|---|---|---|---|
| 4.1 | Android app: allow location and notifications, sign in | The app is enrolled to this person | | |
| 4.2 | Arrive at the pharmacy; wait for the automatic check-in, or tap check-in | An accepted record appears with the right time (Pakistan time) | | |
| 4.3 | Try to check in away from the pharmacy | Refused with a reason; the refusal is visible to the owner | | |
| 4.4 | Owner phone: arrival alert (also check that a leaving the same evening is recorded the same evening, not the next morning) | A notification "Name arrived HH:MM" arrives (background or closed app); it does not draw a tray notification while the app is open in the foreground | | |
| 4.5 | iPhone (Safari): follow the enrolment steps the owner gives | The iPhone is enrolled and a check-in is recorded | | |
| 4.6 | Owner: `/manager/attendance` | Shows each person's records including refused attempts; times agree with what the people saw | | |
| 4.7 | Turn off location or the app's permission, wait | The owner sees the health warning for that device | | |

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
| 8.6 | Counter PC, normal browser window: add a long bill (20+ lines), then look at the right-hand column | Net total, Cash and Save invoice stay in view without scrolling the page; the grid scrolls inside itself | | |
| 8.7 | Phone: open `/ebill`, add items | Net total and Save invoice are pinned at the bottom; every button and box is easy to tap | | |
| 8.8 | Dark mode on the counter PC and the phone | Popups dim the screen (not lighten it); statuses show a word and a mark | | |
| 8.9 | Press Tab through the billing screen | A focus ring is visible on every stop, none cut off at the screen edge | | |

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

## Sign-off

| Section | Tested on (devices) | Result | Owner signature and date |
|---|---|---|---|
| 1 Sign-in | | | |
| 2 Inventory redesign | | | |
| 3 Inventory Lookup | | | |
| 4 Attendance | | | |
| 5 Push | | | |
| 6 Tasks and Inbox | | | |
| 7 Sales, Closing, Manager | | | |
| 8 Emergency Billing | | | |
| 9 Audit and Workspace | | | |
| 10 Candela Sales and Gateway | | | |
| 11 Backups and restore drill | | | |
| 12 to 16 (proposed) | | | |
