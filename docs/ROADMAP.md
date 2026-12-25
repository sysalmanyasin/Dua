# Roadmap — remaining work

**Counts on 25 Dec 2026 (`dcda001`):** 187 migration files, 17 modules, 13 Edge Function folders. The priorities below were not re-assessed.

**Status snapshot:** 19 December 2026, `main` at `0e89b96` (180 migration files, 16 modules, 11 Edge Function folders, 10 workflows; current counts and evidence are in `docs/PROJECT_STATUS.md`). This file lists unfinished work only; defects and gaps are in `docs/KNOWN_ISSUES.md`. **Done since Audit 0:** KI-1, KI-2, KI-11 and KI-12 (28 and 29 Nov); KI-5 (real Drive restore, 15 Dec; one-tap restore test, KI-23, 16 Dec); KI-9, KI-10, KI-13, KI-19 and KI-20 (18 Dec); KI-7 (PostgreSQL 17 in CI, #283), KI-8 (vitest 5) and KI-21 (foreign-key indexes `1604`, RLS policies `1606`), 18 and 19 Dec. **Still open:** KI-4 (the deploy is gated by CI only after the owner switches Pages to the workflow), KI-6 (backup guard), KI-15 (a merge that touches `supabase/` deploys; the RUNBOOK wording), KI-17 (newer Gateway reports not fully proven), KI-22 (old ops secret copy) and KI-24 (`notify-drain` cron path in `0012`). Item text below was corrected on 19 Dec 2026 where it contradicted the code or the live reads in `docs/PROJECT_STATUS.md`.

## P0 — Deployment, migration and security confidence

0. **Inventory writer (decided 18 Dec 2026):** the Dropbox pull is the normal, live writer of the stock; the Candela Gateway stays deployed in shadow mode and is for emergencies only (KI-19 and KI-13 closed; live read 18 Dec 2026). Nothing is needed unless the owner decides to retire the Gateway for good: that means retiring its `gw_*` cron job, tables, functions and the installed Windows tasks in a reviewed PR (a merge deploys, KI-15). Still unverified: that every copied `sync.txt` was deleted (KI-14 is closed on the owner's report that the secret was changed).
1. **Migration registry numbering:** **Reconciled.** The live registry matched the repository's files through `1606` on the live read of 18 Dec 2026 (180 files); none uses a timestamp version. Do not edit applied migrations or insert duplicate rows, and commit every migration the same day it is applied (RUNBOOK, KI-16).
2. **Security advisor review:** reviewed. The advisor lists about 301 SECURITY DEFINER functions executable by signed-in users and 38 RLS tables with no policy; both are by design (each function checks `has_perm` or the caller inside; the tables are closed to browsers). Re-check after any migration that adds an RPC, and revoke execute from `public, anon` in the migration that creates a function (the KI-1 rule).
3. **Real backup restore drill:** **Done 15 Dec 2026.** An actual encrypted Drive backup was restored into a separate empty Supabase project and ended `RESTORE VERIFIED`; the drill is recorded in `backup_log` (KI-5 closed; RUNBOOK §6; short guide `docs/ops/restore-drill-quickstart.md`). The one-tap version passed on 16 Dec 2026 (KI-23). Repeat at least quarterly; a monthly reminder is set. KI-22 is narrowed: the stored ops secret works.
4. **Performance hygiene:** **Done 18 and 19 Dec 2026** (KI-21). Migration `1604` indexed the 158 uncovered foreign keys; migration `1606` fixed the five RLS initplan policies and the duplicate permissive policy on `payment_methods`. Unused indexes are deliberately left (almost all are the new foreign-key indexes, which have had no time to be used); look again after about 90 days of use (mid-March 2027).
5. **CI baseline:** CI runs `app`, `database` (PostgreSQL 16), `database (PostgreSQL 17)` and `functions` on every pull request; the last run, on `0e89b96`, passed all four. Branch protection read on 11 Dec 2026 listed `app`, `database` and `functions` as required; whether `database (PostgreSQL 17)` should be required too is an owner decision. Check the exact commit after every merge.

## P1 — Owner acceptance and production confidence

1. **Sales / Gmail:** complete owner phone acceptance; add the deployed origin in Google Cloud and verify a real send from the owner's account.
2. **Manager:** complete phone try-outs #2–#4; test Credit Inbox against real Closing credit-feed data.
3. **Closing:** complete owner try-out #5, validate PDF/book and correction flows, decide whether the Inventory Audit requirement should be enabled, and formally accept.
4. **Inventory:** check PDF print dialog on actual pharmacy phones; monitor minute-0 sync and failed-sync count; remove old-call fallback only after clean operation is confirmed.
5. **STR:** phone try-outs #1/#2, supplier/pack metadata integration and owner acceptance.
6. **Candela Sales:** owner phone try-out and confirm hourly history continues to append.
7. **Audit:** PHONE 1 offline count/reconnect; PHONE 2 two-person/two-round end-to-end; print/PDF and CSV on phone and desktop.
8. **Invoice Desk:** rerun full repository and database verification; compare all three rendered invoices to source workbooks; include Safari Book Land logo; Android/Windows browser and physical 80mm printer tests.
9. **Home:** real-device acceptance of Home 2.0 and its permission-filtered shortcuts.

**11 Dec 2026:** the owner reports that phone and printer testing is done and working. The items above were not individually re-checked.

**18 Dec 2026:** the owner confirmed the phone checks of the redesigned screens (Tasks, Emergency Billing) and of the counselling shifts.

On 29 Nov 2026 the owner stated that everything built so far is tested and accepted (`docs/PROJECT_STATUS.md`); the items above are the recorded gaps that the owner waived, not closed ones.

## P2 — Finish active module scope

### Emergency Billing
- **Done (21 Nov 2026):** Phase 5 (partial refunds by item and quantity, receipt settings and printing in the shop's own slip layout, Search receipt, reports and CSV/Excel/PDF exports with pending/failed warnings) and migrations `0633`, `0634`, `0640`, `0641`, `0642`, all applied live with the owner's approval. Phase 6 automated testing (money fuzz, preview-vs-database cross-check, large data, real print-engine layout, screenshots).
- **11 Dec 2026:** the owner says Emergency Billing is now shared with the senior team and that phone and printer testing is done. A live read late that evening found `ebill.use` granted to one person and no `ebill.*` right on the Senior or Junior role, so the rest of the senior team may still lack it: check in Access.
- **18 Dec 2026:** the redesigned screens were confirmed on a phone and the `ebill.*` permissions are granted to two staff (live read). Check in Access whether the rest of the senior team should hold them.
- **Owner actions:** confirm the `ebill.*` grant and that Settings > Receipt is filled in.
- Open decisions: whether counter "Return" bills are wanted (refunds are a manager action in History today); Settings "Device settings" panel (last sync, pending/failed counts).

### Audit
- Individual Audit rounds compile themselves on submit (migration 0412, live 22 Nov 2026); remaining: PHONE 4 on a real phone.
- C2 Barcode is implemented and integrated on `main`; migration 0411 is live and registered by repo number. Remaining work is real-device scanner/offline acceptance and hardening, not initial implementation.
- After C2, complete D hardening: offline end-to-end, accessibility, low-end-phone behaviour, data-use review and formal acceptance.
- Optional later improvements: expiry-register CSV/print and expiry-by-month summary.

### Workspace (Notes & Sheets)
- **Done (Phases 2–4, merged 19 Nov 2026):** database core and Notes backend (`1100`, `1101`), Notes editor, sharing, history/restore, home with search and folders; registered at `/workspace`.
- **Done 22 Nov 2026 (merged, PR #66):** Phase 5 increment 2, the JS reference model with a parity test against the database.
- **Done 22 Nov 2026 (merged 23 Nov as PR #70):** Phase 5 increment 3, the data layer `data/workbooks.js` (no screens).
- **Done 23 Nov 2026 (merged as PR #77):** Phase 5 increment 4, the read-only grid screen and New workbook.
- **Done by 29 Nov 2026 (per `docs/PROJECT_STATUS.md` section 3):** cell editing with conflict handling, sheet management (add, rename, reorder, delete), and the formula engine (Phase 6, 24 Nov; rules in `docs/modules/workspace.formulas.md`). `1102` (sheets, cells with stable row/column ids, styles, operation log, snapshots) is on `main` and applied live. Notes acceptance was reported by the owner on 21 Nov 2026.
- **Done 1 to 12 Dec 2026 (per `docs/modules/workspace.design.md`):** formats and frozen panes (`1113`), row and column insert and delete (`1112`), copy, cut and paste, undo and redo including rows, columns and sheets (`1114`), fill and AutoSum, sort, hide and show and duplicate a sheet (`1115`), a screen-only filter, CSV and Excel (`.xlsx`) import and export, and print or save as PDF.
- **Not built:** offline editing and synchronisation (IndexedDB outbox, sign-out hook, conflict screens, Realtime), attachments, move rows and columns, cross-sheet references, deleting a workbook forever, importing Excel formulas or formatting. Run real-browser CSP, print-window and phone grid-performance checks, and open an exported file in Excel and Google Sheets.
- **Then:** IndexedDB offline queue with the sign-out hook (design phase 8), synchronisation and conflict screens (9), attachments (10), integration and acceptance (11). Details and acceptance gates: `docs/modules/workspace.design.md`.

### Windows desktop shell
- **Added 19 Dec 2026** (`windows-app/`, Tauri v2; see `docs/WINDOWS_APP.md`). Open: a first install and a first signed update on a real Windows PC, and reconciling `docs/TESTING.md` and `docs/WINDOWS_APP.md` (which say it has not been built) with the Windows workflow runs that succeeded on `0e89b96`.

### Counter Counselling
- **Built (16 to 18 Dec 2026, migrations `1600` to `1603` and `1605`):** companies, monthly schedule with Morning and Evening shifts, calendar, check-in, idempotent reminders (4 PM the day before and 9 AM on the day), a staff alert at 1 PM or 6 PM while the company has not checked in, schedule sharing by manual WhatsApp, and reporting; see `docs/modules/counter-counselling.md`.
- **Open:** a real-phone try-out of the whole module (the owner confirmed the shifts on 18 Dec 2026); the owner's answer to CCS-6 (whether cancelled visits leave the attendance denominator); the Cloud API WhatsApp provider (V2) is not built.

### Closing / Manager / STR
- Treat the core implementations as built; prioritize acceptance and documented integration gaps rather than rebuilding their existing screens.
- Registry reconciled (22 Nov 2026); `0015_core_trigger_search_path.sql` is on `main`. The 12 Nov registry backup is dropped; the 21 and 22 Nov backups can go after review.
- STR supplier/pack metadata and presentation follow-ups should not block unrelated module acceptance.

## P3 — Quality and future modules

- Sentry production error monitoring.
- Accessibility audit, low-end Android performance and long-running/offline testing.
- Broader security review (the advisor findings that remain are by design, KI-21).
- Unit and widget tests and a phone test for the Inventory Lookup app.
- Look again at unused database indexes after about 90 days of use (about mid-March 2027).
- Quarterly restore drills (the first real Drive restore passed on 15 Dec 2026; next due by 15 Mar 2027).
- Android attendance (arrival and leaving tracking), push alerts and the home-screen widget are built (migrations `1401`–`1408`; Edge Functions `attendance-enrol`, `attendance-event`, `attendance-health`, `notify-push`, `widget-today`; see `docs/ANDROID_ARCHITECTURE.md`). What remains is real-device acceptance, not a later project.

## Decisions still requiring the owner

- Whether the Closing Inventory Audit gate should be re-enabled.
- Emergency Billing: whether the whole senior team should hold the `ebill.*` permissions (two staff hold them on the live read of 18 Dec 2026).
- Counter Counselling CCS-6: should cancelled visits leave the attendance-rate denominator?
- Whether `database (PostgreSQL 17)` should be a required check on `main`.
- Switching Settings → Pages → Source to "GitHub Actions" so that `pages.yml` gates the deploy on CI (KI-4).
- Audit Barcode is built; confirm owner acceptance of scanner/offline workflows and complete Foundation OD-6 shared outbox/sign-out hardening.
- Senior vs Junior permission differences.
- Whether to port Bar Race, briefing email and other Sales extras.

Do not mark a roadmap item complete because a design, route or migration file exists. Require integrated code, reproducible tests, live verification where applicable and owner acceptance.
