# Project status

**Snapshot:** 29 Nov 2026, `main` at `d86da26` (PR #142, Android arrival push). The structural facts below and the live Supabase project were re-read on 29 Nov; the test-run numbers in the Evidence table were measured earlier (at `e254a95`) and were **not** re-run for this update. First baseline: 27 Nov, commit `07e87e4`, merged as PR #111. **Method:** every statement below was checked against the source or by running the check; `docs/AUDIT_0_BASELINE.md` lists the commands. The previous status text (22 Nov) was replaced because it contradicted the code in many places; it remains in git history. Other dated documents (`PROJECT_PROGRESS.md`, `CHANGELOG.md`, `PROJECT_AUDIT_*`, `MODULE_PROGRESS_REGISTER.md`, `modules/*.progress.md`) are history, not current status.

**Repository:** https://github.com/sysalmanyasin/Dua. **Live site:** https://sysalmanyasin.github.io/Dua/.

**Workspace update, 11 Dec 2026:** PRs #176, #178 and #193 are merged and migration 1115 is applied; the live registry (167 rows) matched the 167 migration files by version number. The Sheets filter (a view on the person's own screen, no database change) is built on branch `workspace/filter`; see `docs/modules/workspace.progress.md`.

**Update, 10 Dec 2026:** the Candela Gateway is live: the shop computer uploads the stock every hour (cut over 9 Dec, Dropbox pull off), Ask Candela and a live Sync now work, and migrations `1500`–`1508` are applied. Details: `docs/modules/gateway-design.md`, RUNBOOK ("Current state"), KNOWN_ISSUES KI-15 to KI-18, and the in-app Gateway guide. The test and migration counts in the facts block below are kept by a test.


**Update, 2 Dec 2026:** `main` is at `5898da8` (PR #152, Workspace Sheets toolbar). The live Supabase project was re-read and migration `1113` was applied to it on 2 Dec (owner approved); the migration registry now has 153 rows, the same versions as the 153 files. Unit tests were re-run at `5898da8`: 235 files, 4,203 tests, plus lint, format, secret and vendor checks, all passing. The database suite, Deno checks, Gradle and the GitHub Pages deploy status were **not** re-run or read for this update. See "Live re-check (2 Dec 2026)" below.

<!-- repo-facts -->
- Migration files: 167
- Database test files: 151
- Registered modules: 15
- Edge Functions: 11
<!-- /repo-facts -->

The block above is checked by `tests/unit/docs-consistency.test.js`. Update it when you add a migration, a database test file, a module or a function. The test runs in the Evidence table were measured at `e254a95`, when the repository had 143 migrations and 132 database test files; it now has 146 and 136, and the suite was not re-run for this update. "Edge Functions: 9" counts folders in the repository; 8 are deployed (`notify-ntfy` is retired and not deployed, see KI-9).

## What the words mean

- **Verified (automated)**: the code exists on `main` and its automated tests passed in this audit. It is **not** the same as accepted.
- **Accepted**: the owner or a real device has confirmed it. On 29 Nov 2026 the owner stated that everything built so far is tested and accepted, so all 15 modules are recorded as accepted on that basis. This is the owner's statement; no new test or device evidence was collected for it. The module gaps in sections 2 to 4 remain true and are waived by the owner, not closed. **The release path is explicitly not accepted:** the restore drill (KI-5) and the remaining live-project checks (Auth settings, function-body comparison) remain open blockers. KI-9 is closed live (the owner deleted the retired functions on 29 Nov and the function list confirms it).
- **Recorded live**: an older document says it was applied to the live Supabase project. **Not re-checked by this audit** unless it appears in "Live verification" below.

## 1. Implemented and verified (automated only)

Fifteen modules are registered in `js/modules/index.js` and their automated tests pass: **home, sales, manager** (including attendance), **access, tools, closing, inventory, str, candela-sales, ebill** (Emergency Billing), **audit** (counting, compile, expiry, barcode, outbox), **invoice-desk, workspace** (notes and sheets), **tasks, inbox**. Behind them: 153 migrations (143 of them were applied cleanly to an empty PostgreSQL 16 in the last recorded run, see Evidence), 9 Edge Function folders that type-check and have handler tests (8 deployed), a service worker whose precache list is current, and an Android shell that passes its consistency check. See `docs/TEST_ACCEPTANCE_MATRIX.md` for each module's tests and what is still missing.

## 2. Implemented but not fully tested

- **Edge Function handlers** all have handler tests against fake Supabase, Dropbox and ntfy clients (`tests/unit/edge-*.test.js`). They prove each handler's own checks, not a real Supabase Auth round trip, real Dropbox, real ntfy or real Firebase delivery. `notify-push` delivery to Firebase itself is not covered (only its secret gate).
- **Invoice Desk:** domain, database (`1000`-`1003`) and page tests (Create, History, Products); no physical-printer check; KI-2, KI-11 and KI-12 are closed (29 Nov).
- **Tasks:** 7 routes, 3 unit-test files.
- **Workspace:** editor and sheets are tested in jsdom only.
- **Closing, Audit, Inventory, Emergency Billing, STR, Manager:** automated tests pass; owner/device acceptance remains, and some migrations have no test of their own (see `docs/KNOWN_ISSUES.md`).
- **Android app:** compiles in GitHub Actions per the Actions API (logs not read here); no device test recorded in this audit.
- **Gmail send and Drive backup upload:** need real Google accounts; not exercised here.

## 3. Incomplete features

- **Workspace sheets:** built: workbooks, virtual grid, cell editing with conflict handling, a formula engine, sheet management (add, rename, reorder, delete). Not built, per `docs/modules/workspace.design.md`: cell formats beyond display, row and column structure changes, CSV, offline editing and synchronisation, attachments.
- **Emergency Billing:** the `ebill.*` permissions (6 are defined) are granted to no role and no user on the live project (checked 29 Nov 2026).
- **Error monitoring:** not present.

## 4. Known defects

See `docs/KNOWN_ISSUES.md`. Closed on 29 Nov 2026: KI-2 (invoice amounts are whole rupees only, migration `1005`), KI-11 (Invoice Desk live total) and KI-12 (owner: editing an inactive product reactivates it, intended); KI-1 was closed on 28 Nov. KI-9 is closed live: the owner deleted `notify-ntfy`, `claim-account` and `request-access` in the Supabase dashboard and the function list shows eight deployed functions; the `notify-ntfy` source, test and CI line remain in the repository for a later, separate change. Open: the release-path risks KI-4 to KI-8 and KI-10.

## 5. Future roadmap

`docs/ROADMAP.md` is the ordered list of remaining work. Audit 0 adds the items at the end of `docs/KNOWN_ISSUES.md`.

## Live re-check (2 Dec 2026)

Same project, `DuaPharmaPlus` (`sdsynzsflubdxnelgthh`, PostgreSQL 17, ap-south-1, ACTIVE_HEALTHY). Counts and names only; no business data and no secret value was read.

| Check | Result |
|---|---|
| Change made | Migration `1113_workspace_formatting_and_freeze` applied (owner approved, 2 Dec). It was merged to `main` on 1 Dec in PR #152 but was missing live, so the new Workspace toolbar (freeze panes, italic, underline, strike, wrap, font) would have been refused by the database. Checked after applying: the `workspace_operations` check allows `set_freeze`; `workspace_apply_ops` and `workspace_apply_one` handle it; `workspace_style_valid` accepts the new keys and rejects an unknown font; both definer functions keep `search_path = public, pg_temp`; `anon` cannot run `workspace_apply_ops` |
| Migration registry | 153 rows, versions the same as the 153 files on `main`. `1411`, `0422` and `1113` had been registered under timestamp versions (`20261201…`, `20261202…`); on 2 Dec the version column of those three rows was changed to `1411`, `0422` and `1113`. Names were not changed |
| `public` schema | 142 tables, 0 without RLS; 390 SECURITY DEFINER functions, 0 without a pinned `search_path`; 0 functions executable by `anon`; 8 views |
| Edge Functions deployed | 8, the same list as 29 Nov (`admin-users`, `attendance-enrol`, `attendance-event`, `attendance-health`, `notify-push`, `staff-login`, `sync-inventory-from-dropbox`, `widget-today`); `notify-push` is v27. Function bodies were not compared with the repository (KI-10 stands) |
| Cron jobs | 10, count only |
| Security advisor | 32 INFO (RLS enabled, no policy); 292 WARN (SECURITY DEFINER functions callable by signed-in users, up from 289 as the three functions added since 29 Nov are RPC entry points) |

Not checked on 2 Dec: backups (`backup_log`), Vault, the performance advisor, Auth settings, real devices, Gmail, Drive. The 29 Nov table below is history for those rows.

## Live verification (29 Nov 2026, read-only; history)

Project `DuaPharmaPlus` (PostgreSQL 17, ap-south-1), the same project `js/core/config.js` points at. Nothing was changed on the project. Counts and names only; no business data and no secret value was read.

| Check | Result |
|---|---|
| Migration registry | 146 rows, versions and names the same as the 146 files on `main` |
| `public` schema | 142 tables, 0 without RLS; 384 SECURITY DEFINER functions, 0 without a pinned `search_path`; 0 functions executable by `anon`; 8 views |
| Edge Functions deployed | 8: `admin-users`, `attendance-enrol`, `attendance-event`, `attendance-health`, `notify-push`, `staff-login`, `sync-inventory-from-dropbox`, `widget-today`. All have `verify_jwt = false` (each does its own check). `notify-ntfy` is not deployed. The repository has 9 folders |
| Deployed function bodies | `notify-push` (v26) was read and contains the PR #142 arrival-alert changes. It was read, not hash-compared with the repository, and the other seven were not compared (KI-10) |
| Cron jobs | 10: `attendance-health-check`, `inventory-hourly-sync`, `notify-drain`, `ntf-prune-daily`, `ops-check-backups`, `ops-check-inventory-feed`, `str-archive-hourly`, `str-overdue-check`, `task-generate-daily`, `task-overdue-reminders`. `notify-drain` calls `/notify-push` (migration `0012` in the repository still names `/notify-ntfy`, KI-9) |
| Vault | 3 secret names present: `inventory_sync_secret`, `notify_drain_secret`, `ops_function_base_url` |
| Backups (`backup_log`) | 20 rows, all `daily`: 17 ok, 3 failed; latest ok on 2026-11-28; no `restore_drill` row (KI-5 stands) |
| Emergency Billing | 6 `ebill.*` permissions defined, granted to no role and no user |
| Security advisor | 32 INFO (RLS enabled, no policy: tables reachable only through database functions); 289 WARN (SECURITY DEFINER functions callable by signed-in users: these are the RPC entry points, and the advisor does not check each function's own permission test) |

Not checked: the performance advisor, Auth settings beyond the advisor's finding, the bodies of seven deployed functions, real devices, Gmail, Drive.

## Evidence

Run on this branch at the merged tip of `main` (see `docs/AUDIT_0_BASELINE.md` for the baseline before Audit 0 and for what could not be run):

| Check | Result |
|---|---|
| `npm run lint`, `format:check`, `check:secrets`, `check:vendor` | pass |
| `npm test` | pass: 218 files, 3,927 tests (re-measured 29 Nov 2026 at `e254a95`) (197 files and 3,514 tests at the first baseline) |
| `bash supabase/tests/run.sh` (PostgreSQL 16.15, local throwaway cluster) | pass at `e254a95`, 29 Nov 2026: 143 migrations, 132 test files, 3,710 `pass:` lines and 1,275 refusal checks (`pass (...)`), 0 FAIL/ERROR (3,209 `pass:` lines at the first baseline). Local schema: 142 tables, 0 without RLS, 382 SECURITY DEFINER, 0 without pinned `search_path`, 0 functions executable by `anon` |
| `deno check` (9 functions), `actionlint`, `build:sw` (no drift) | pass |
| `npm run test:coverage` | 89.5% statements, 86.8% branches, 88.3% functions, 89.5% lines over `js/**` and `supabase/functions/**/*.ts` (v8; not a quality gate) |

Not run or not verifiable here: Gradle unit tests and APK build, real devices, Gmail, Drive restore, owner acceptance. For the live Supabase project see "Live verification" above.

## Where to look next

`docs/TEST_ACCEPTANCE_MATRIX.md` (per-module tests and gaps), `docs/KNOWN_ISSUES.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY_MODEL.md`, `docs/DATABASE_DESIGN.md`, `docs/TESTING.md`, `docs/RUNBOOK.md`, `docs/SETUP.md`, `docs/MODULES.md`, `docs/ROADMAP.md`.
