# Roadmap — remaining work

**Status snapshot:** 29 November 2026, with item 0 and the 11 Dec notes added by the documentation reconciliation (migration and function counts in the text below are from 29 Nov; the current ones are in `docs/PROJECT_STATUS.md`: 167 migration files, the same 167 live registry versions on 10 Dec 2026). Item text below is from 22 Nov unless marked; where it contradicted the code or the live project it was corrected on 29 Nov. This file lists unfinished work only. Current verified state: `docs/PROJECT_STATUS.md`; defects and gaps: `docs/KNOWN_ISSUES.md`. **Corrections applied 29 Nov:** `main` has 146 migration files and the live registry has the same 146 versions; `0015` and `0017` are on `main`; the CI run numbers quoted on 22 Nov are history. **Done since Audit 0:** KI-1 (migrations `1004`, `1405`, live 28 Nov), KI-2, KI-11 and KI-12 (closed 29 Nov), handler tests for all 9 Edge Function folders, and the live part of KI-9 (the owner deleted the retired functions on 29 Nov). **Still open from Audit 0:** KI-4 (confirm branch protection and CI gating of Pages), KI-7 (run the database suite on PostgreSQL 17) and the release-path items below.

## P0 — Deployment, migration and security confidence

0. **Inventory writer (added 11 Dec 2026, updated 12 Dec):** the Dropbox pull is the live writer and the Candela Gateway is deployed but dormant in shadow mode (live read 12 Dec 2026; RUNBOOK, PROJECT_STATUS, KI-19). The owner has said the move to Dropbox is intentional and temporary and the Gateway will return; no date is set. KI-14 (Dropbox App Secret changed, per the owner) and KI-18 (Dropbox Sync now restored) are closed. Still open: the reason for the move is not recorded; deleting every copied `sync.txt` was not confirmed; and, if the Gateway is retired for good, retiring its `gw_*` cron job, tables, functions and the installed tasks in a reviewed PR (a merge deploys, KI-15).
1. **Migration registry numbering:** **Reconciled.** On 29 Nov 2026 the live registry has 146 rows with the same versions as the 146 migration files on `main`, and none uses a timestamp version. `0015_core_trigger_search_path.sql` is on `main` (never reapply it). Do not edit applied migrations or insert duplicate rows. Migration `0214_closing_staff_see_all` is present in both repository and live registry; the old missing-file warning was incorrect.
2. **Security advisor review:** review the 289 authenticated-callable SECURITY DEFINER functions (security advisor, 29 Nov; it was 220 on 22 Nov) for explicit permission checks and least-privilege grants; migration `0015` fixed the two trigger search-path findings. Do not blanket-revoke RPCs without mapping required clients.
3. **Real backup restore drill:** **Done 15 Dec 2026.** An actual encrypted Drive backup was restored into a separate empty Supabase project and ended `RESTORE VERIFIED`; the drill is recorded in `backup_log` (KI-5 closed; RUNBOOK §6; short guide `docs/ops/restore-drill-quickstart.md`). The one-tap version passed on 16 Dec 2026 (KI-23). Repeat at least quarterly; a monthly reminder is set. KI-22 is narrowed: the stored ops secret works.
4. **Performance hygiene** (figures from 22 Nov, not re-checked on 29 Nov): prioritize 124 unindexed foreign keys and five RLS initplan warnings; review 23 unused indexes only after representative workload observation. The advisor also reported one duplicate permissive policy on `payment_methods`.
5. **CI baseline:** the CI and Pages run numbers quoted on 22 Nov are history. Check the exact commit after every merge.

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

On 29 Nov 2026 the owner stated that everything built so far is tested and accepted (`docs/PROJECT_STATUS.md`); the items above are the recorded gaps that the owner waived, not closed ones.

## P2 — Finish active module scope

### Emergency Billing
- **Done (21 Nov 2026):** Phase 5 (partial refunds by item and quantity, receipt settings and printing in the shop's own slip layout, Search receipt, reports and CSV/Excel/PDF exports with pending/failed warnings) and migrations `0633`, `0634`, `0640`, `0641`, `0642`, all applied live with the owner's approval. Phase 6 automated testing (money fuzz, preview-vs-database cross-check, large data, real print-engine layout, screenshots).
- **11 Dec 2026:** the owner says Emergency Billing is now shared with the senior team and that phone and printer testing is done. A live read late that evening found `ebill.use` granted to one person and no `ebill.*` right on the Senior or Junior role, so the rest of the senior team may still lack it: check in Access.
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
- **Not built (per `docs/modules/workspace.design.md`):** cell formats beyond display, row and column structure operations, CSV, offline editing and synchronisation, attachments. Run real-browser CSP and phone grid-performance checks as the UI takes shape.
- **Then:** formatting/sort/filter/CSV (7), IndexedDB offline queue with sign-out hook (8), synchronisation and conflict merge screens (9), attachments (10), integration and acceptance (11). Details and acceptance gates: `docs/modules/workspace.design.md`.

### Closing / Manager / STR
- Treat the core implementations as built; prioritize acceptance and documented integration gaps rather than rebuilding their existing screens.
- Registry reconciled (22 Nov 2026); `0015_core_trigger_search_path.sql` is on `main`. The 12 Nov registry backup is dropped; the 21 and 22 Nov backups can go after review.
- STR supplier/pack metadata and presentation follow-ups should not block unrelated module acceptance.

## P3 — Quality and future modules

- Sentry production error monitoring.
- Accessibility audit, low-end Android performance and long-running/offline testing.
- Broader security review and remaining Supabase advisor findings.
- Quarterly restore drills (the first real Drive restore passed on 15 Dec 2026; next due by 15 Mar 2027).
- Android attendance (arrival and leaving tracking), push alerts and the home-screen widget are built (migrations `1401`–`1408`; Edge Functions `attendance-enrol`, `attendance-event`, `attendance-health`, `notify-push`, `widget-today`; see `docs/ANDROID_ARCHITECTURE.md`). What remains is real-device acceptance, not a later project.

## Decisions still requiring the owner

- Whether the Closing Inventory Audit gate should be re-enabled.
- Emergency Billing: confirm the `ebill.*` grant for the whole senior team (live on 11 Dec 2026: `ebill.use` for one person, none on a role).
- Audit Barcode is built; confirm owner acceptance of scanner/offline workflows and complete Foundation OD-6 shared outbox/sign-out hardening.
- Senior vs Junior permission differences.
- Whether to port Bar Race, briefing email and other Sales extras.

Do not mark a roadmap item complete because a design, route or migration file exists. Require integrated code, reproducible tests, live verification where applicable and owner acceptance.
