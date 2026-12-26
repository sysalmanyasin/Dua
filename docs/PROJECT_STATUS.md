# Project status

**Audit snapshot:** 11 Dec 2026, documentation reconciliation on branch `docs/full-documentation-reconciliation`, based on `main` at `757e3c2` (PR #205, "Gateway guide in the app"). Everything in this section was measured on that day; where a fact comes from the live Supabase project it carries the time of the read. Older snapshots further down are **history**, kept so the trail is not lost, and some of their numbers are superseded here.

**Repository:** https://github.com/sysalmanyasin/Dua. **Live site:** https://sysalmanyasin.github.io/Dua/.

**Update, 22 Dec 2026 (widget 1.2.0):** migration `1702_win_widget_ops` (written, tested, and applied to the live project by hand on 23 Dec 2026, registry 182 rows) adds the Owner's closing figures (Carried CC, Total Deposits, Book Bills, Manual Returns) and the month forecast and per-day need to the widget answer; the widget page shows them and the window was enlarged. **Earlier, 21 Dec 2026 (Windows desktop widget, pull request #293):** adds migration `1701_win_widget` (pairing codes and a read-only summary of the last closed day, lifetime sales and this month against its target; range `1700`-`1749` reserved in `docs/MODULES.md` for the owner's request, please confirm), the Edge Function `widget-summary`, a pairing screen on the Tools tab, and a desktop-pinned widget window in `windows-app/` (version 1.1.0). Verified in this environment: lint, format check, the unit tests and the whole database suite (181 migrations on 21 Dec, 163 test files) on a local PostgreSQL 16. **Not verified:** the Rust widget code has not been compiled for Windows (the first build is the CI run), and nothing was installed on a PC. **Update, 21 Dec 2026 (later):** at the owner's request migration `1701` was applied to the live project by hand and registered as `1701_win_widget` (registry 181 rows; grants checked: anon none, owner functions for signed-in users, redeem and summary for the server only), and `widget-summary` was deployed with `verify_jwt = false`. The live endpoint could not be called from the build environment, so the first real pairing is still untested. See `docs/WINDOWS_APP.md` section 10.

**Refresh, 19 Dec 2026 (documentation brought in line with the code):** `main` is at `0e89b96` (PR #289). Since `f902df1` on 18 Dec: counselling schedule sharing (#281, migration `1605`, CCS-10); the CI `database` job now also runs on PostgreSQL 17 (#283, KI-7 closed); migration `1606` fixes five RLS policies that re-evaluated `auth.<function>()` per row and the duplicate permissive policy on `payment_methods` (#284, KI-21 closed); and the Windows desktop shell (`windows-app/`, Tauri v2) with three new workflows (#286 to #289), which `docs/WINDOWS_APP.md` records as not yet built or installed. Checked on 19 Dec 2026 in a clone of `main` at `0e89b96`: lint, format check, secret scan, vendor hashes and `build:sw` pass; unit tests pass (347 files, 6,895 tests, four shards); the repository facts were re-counted at that date (180 migrations, 162 database test files, 16 modules, 11 Edge Function folders, 10 workflows); the block below has the current counts. The database suite and the Deno checks were **not** run in that environment; the CI push run on `0e89b96` (`app`, `database`, `database (PostgreSQL 17)`, `functions`, the Windows app workflow and the site deploy, all success, read through the GitHub API) is the evidence for them. That run list shows both the new "Deploy site" workflow (`pages.yml`) and GitHub's built-in "pages build and deployment", which suggests Pages still publishes from the branch and the switch in KI-4 has not been made (not confirmed in Settings). No live Supabase project was read for this refresh: every statement about the live project below dates from 18 Dec 2026 or earlier.

**Refresh, 18 Dec 2026 (earlier text, kept):** `main` is at `f902df1`. Since the 11 Dec audit: Workspace Sheets and Inventory work (to 12 Dec), the Task Master, Tools, Candela Sales and Emergency Billing redesigns, the restore-test button (16 Dec), the 6 PM staff alert (#274), Emergency Billing redesign (#276), counter-counselling shifts (#277, migration `1603`), removal of the retired `notify-ntfy` function (#278), vitest 5 with 0 audit findings (#279) and 158 foreign-key indexes (#280, migration `1604`). Counts (180 migrations, 162 database test files, 16 modules, 11 functions, 9 workflows) come from the facts block below; unit tests: 346 files, 6,884 tests. Live state, read 18 Dec 2026: migration registry matches the files through `1606`; all 11 functions are deployed and match the repository (`notify-push` is v38); Dropbox sync is running; last backup and restore test 16 Dec 2026 both OK; Emergency Billing permissions are granted to two staff. Owner decisions, 18 Dec 2026: Dropbox is the normal inventory writer and the Candela Gateway is emergency-only; leaked-password protection is not available on the free Supabase plan; SQL login is not needed; a calendar reminder exists for the next restore test (15 Mar 2027). Older sections below are history where they disagree.

**Refresh, 18 Dec 2026 (earlier text, kept):** `main` was at `f902df1`. Since the 11 Dec audit: Workspace Sheets and Inventory work (to 12 Dec), the Task Master, Tools, Candela Sales and Emergency Billing redesigns, the restore-test button (16 Dec), the 6 PM staff alert (#274), Emergency Billing redesign (#276), counter-counselling shifts (#277, migration `1603`), removal of the retired `notify-ntfy` function (#278), vitest 5 with 0 audit findings (#279) and 158 foreign-key indexes (#280, migration `1604`). Counts (180 migrations, 162 database test files, 16 modules, 11 functions, 7 workflows at that date; the facts block below has the current counts); unit tests: 346 files, 6,884 tests. Live state, read 18 Dec 2026: migration registry matches the files through `1606`; all 11 functions are deployed and match the repository (`notify-push` is v38); Dropbox sync is running; last backup and restore test 16 Dec 2026 both OK; Emergency Billing permissions are granted to two staff. Owner decisions, 18 Dec 2026: Dropbox is the normal inventory writer and the Candela Gateway is emergency-only; leaked-password protection is not available on the free Supabase plan; SQL login is not needed; a calendar reminder exists for the next restore test (15 Mar 2027). Older sections below are history where they disagree.

### Current facts (19 Dec 2026)

The block below is checked by `tests/unit/docs-consistency.test.js` against the repository. Update it in the same change as any migration, database test file, module, function or workflow.

**Owner update, 11 Dec 2026 (evening):** the owner reports that the Dropbox App Secret was changed (KI-14 closed), that phone and printer testing is done and working, that Emergency Billing is now shared with the senior team, and that being back on Dropbox is intentional. The Dropbox Sync now button is restored (KI-18). Checked live the same evening: the newest stock runs are `dropbox` and succeeding, but at 23:37 PKT one person holds `ebill.use` and **no `ebill.*` right is granted to the Senior or Junior role** (the first read, earlier that evening, found none). The test results are the owner's statement and were not re-run here.

<!-- repo-facts -->
- Migration files: 192
- Database test files: 169
- Registered modules: 17
- Edge Functions: 13
- GitHub workflows: 12
<!-- /repo-facts -->

"Edge Functions: 13" counts folders under `supabase/functions/` (not `_shared`). `agico-ingest` (24 Dec 2026, AGICO mailbox script; needs the secret `AGICO_INGEST_KEY`) is the 13th. **11 are deployed; `widget-summary` (new, 21 Dec 2026, Windows desktop widget) is in the repository only until migration `1701` is applied and the function is deployed by the owner.** For the 11 and the deployed code of each was compared with the repository on 18 Dec 2026 (byte for byte, ten read plus `notify-push` redeployed as v38). The retired `notify-ntfy` source, its test and its CI line were removed on 18 Dec 2026 (KI-9 closed).

### Evidence ladder (what each claim rests on)

| Level | Meaning | Where it is recorded below |
|---|---|---|
| Implemented in source | The code is on `main` | sections 1 to 3 |
| Tested locally | Run by the auditor in this session | "Evidence, 19 Dec 2026" and "Evidence, 11 Dec 2026" |
| Tested in CI | GitHub Actions result for a named commit | "Evidence, 19 Dec 2026" and "Evidence, 11 Dec 2026" |
| Deployed / verified live | Read from the live Supabase project, with the time of the read | "Live verification, 10 Dec 2026" |
| Accepted on a real device | Owner or device confirmation | not collected in this audit; see "Acceptance" |

### Production state in one table (live read, 10 Dec 2026 about 19:00 UTC)

| Area | State | Evidence |
|---|---|---|
| Migrations | 167 rows in the live registry, the same 167 versions as the 167 files on `main` (no version missing either way) | live `list_migrations` compared with `supabase/migrations/` |
| Edge Functions | 12 deployed (11 on 19 Dec; `widget-summary` added 21 Dec), all `verify_jwt = false` (each checks its own caller): `admin-users`, `attendance-enrol`, `attendance-event`, `attendance-health`, `gateway-requests`, `ingest-candela-snapshot`, `notify-push`, `restore-drill` (deployed 16 Dec 2026 from the merged code, then redeployed with a one-word fix; it needs the Edge secret `GITHUB_DISPATCH_TOKEN`), `staff-login`, `sync-inventory-from-dropbox`, `widget-today`. `notify-ntfy` is not deployed. Function bodies: `staff-login` (with its 4 shared files) and `admin-users` were compared byte for byte with `main` and are identical; the other 8 share the same bulk-deploy time (10 Dec 04:12:35 UTC, 44 s after merge `4dcbcf5`) and unchanged sources but were not compared byte for byte (KI-10) | live function list |
| `public` schema | 148 tables, 0 without RLS; 8 views (all `security_invoker`); 477 routines, 409 SECURITY DEFINER, 0 without a pinned `search_path`; 83 triggers; 111 policies; 306 indexes; 80 permission keys; `anon` can run 0 functions and read 0 tables | live catalog queries |
| Advisors (11 Dec 2026 07:56 UTC) | Security: leaked-password protection disabled (KI-20), plus the two by-design items; Performance: 155 unindexed foreign keys, 5 RLS initplan warnings, 15 unused indexes, 1 duplicate permissive policy (KI-21) | Supabase advisors, read-only |
| Extensions | `pg_cron` 1.6.4, `pg_net` 0.20.4, `supabase_vault` 0.3.1, `pgcrypto`, `uuid-ossp`, `pg_stat_statements`, `plpgsql` | live |
| Cron jobs | 12, all active (names in RUNBOOK) | live |
| Vault | 3 secret names present (values never read) | live |
| **Inventory feed (who writes the stock)** | **The Dropbox path.** Cron job 1 `inventory-hourly-sync` is **active** and the last sync log rows (source `dropbox`) run hourly up to 10 Dec 19:00 UTC. The Gateway wrote the stock from 9 Dec 06:08 to 10 Dec 06:17 UTC (27 rows with source `gateway`) and has not written since | live `inventory_sync_log`, `cron.job` |
| **Candela Gateway** | **Deployed but dormant, in shadow mode.** `gw_status.last_mode` is `shadow` for all six datasets, last ok 10 Dec 06:58 UTC; the one active device was last seen 10 Dec 06:58 UTC (nothing since); `gw_settings.requests_enabled` is `false` (Ask Candela on-demand is off); last request 10 Dec 06:34 UTC | live `gw_status`, `gw_devices`, `gw_settings`, `gw_requests` |
| Live re-read, 12 Dec 2026 03:49 UTC | Dropbox is still the live stock writer (job 1 active, last ok Dropbox sync 12 Dec 03:00 UTC, last Gateway row 10 Dec 06:17 UTC); the Gateway is unchanged and dormant (shadow, last ok 10 Dec 06:58 UTC, on-demand off); 167 migrations in the live registry; Emergency Billing: 6 `ebill.*` keys, granted to **no role and 1 user** (it was 0 users on 10 Dec, matching the owner's report that it is now shared) | live `cron.job`, `inventory_sync_log`, `gw_status`, `gw_settings`, `schema_migrations`, `role_permissions`, `user_permissions` |
| Backups | **Latest restore test: 16 Dec 2026, passed, started from the Tools tab button** (GitHub run succeeded in 10 min 46 s, 153 PASS lines, `RESTORE VERIFIED`; the Tools tab showed a new Restore test record of 4.7 MB; owner's screenshots; KI-23). `backup_log` (live read 15 Dec 2026, before that run): newest ok daily row is 14 Dec 2026 and the last nine daily rows are ok; one `restore_drill` row, `ok`, day 2026-12-15 (created 10:40 UTC). KI-5 is closed: on 15 Dec 2026 the owner restored the real Drive backup `dua-2026-12-14.tar.gpg` into a separate empty Supabase project from a phone and the script ended `RESTORE VERIFIED` (output seen on the owner's screen; see RUNBOOK §6). The drill row was written with the database function because the ops secret in hand was rejected by `notify-push` (KI-22). Earlier read, 12 Dec: 30 rows, 27 ok, 3 not ok; GitHub `backup.yml` scheduled runs succeeded on 5, 6, 8 and 10 Dec (cadence irregular; not proven daily) | live `backup_log`; owner's terminal output and screenshots; GitHub Actions API |
| Emergency Billing | 6 `ebill.*` permissions defined; on 10 Dec granted to no role and no user; on 12 Dec granted to no role and **1 user** (see the 12 Dec row) | live `permissions`, `role_permissions`, `user_permissions` |

**Reading the Inventory and Gateway rows.** Earlier text in this file, in RUNBOOK, `docs/modules/gateway-design.md` and KNOWN_ISSUES said the Gateway was live and the Dropbox pull was off ("cut over 9 Dec"). That was true from 9 Dec until about 10 Dec 06:17 UTC. The live database now shows the rollback described in the in-app Gateway guide has been carried out (Dropbox cron active, mode `shadow`, on-demand switch off). The owner stated on 11 Dec 2026 that the move back to Dropbox is deliberate and temporary and that the Gateway will return (reason and exact time not given; the database puts it between 06:17 and 06:58 UTC on 10 Dec). Whether the Windows scheduled tasks `CandelaGateway-Cycle` and `CandelaGateway-Poller` were unregistered or only paused, and whether the old `SyncInventory` script is the thing now feeding Dropbox, cannot be seen from the database and was **not verified**.

### Evidence, 19 Dec 2026 (clone of `main` at `0e89b96`)

| Check | Result |
|---|---|
| `git clone`, `npm ci` | installs cleanly at `f0451da`; the same results were obtained again after rebasing onto `0e89b96` |
| `npm run lint`, `npm run format:check`, `npm run check:secrets`, `npm run check:vendor` | pass |
| `npm run build:sw` | no drift (tracked files unchanged) |
| `npm test` (vitest 5.1.2, four shards because of a 300 s tool limit) | pass: 347 files, 6,895 tests (2,377 + 1,462 + 1,499 + 1,557; 0 failed) |
| `tests/unit/docs-consistency.test.js` (with `repo-consistency` and `migration-ranges`) | pass on `f0451da` before this update (29 tests in `docs-consistency`) and again on `0e89b96` with this update (52 tests in the three files) |
| Repository facts re-counted from the files | 185 migrations, 166 SQL test files, 17 registered modules, 13 Edge Function folders, 10 workflows (counted on 19 Dec 2026) |
| GitHub Actions on `main` at `0e89b96` (read through the GitHub API) | success: `app`, `database` (PostgreSQL 16), `database (PostgreSQL 17)`, `functions`, the Windows app workflow, the site deploy (`pages.yml`), the built-in Pages build and `Supabase Preview` |
| Not run | database suite, `deno check`, Gradle, live Supabase project (no PostgreSQL, Deno, Gradle or project access in that environment) |

### Evidence, 11 Dec 2026 (run by the auditor on `757e3c2`)

| Check | Result |
|---|---|
| `npm ci` | pass |
| `npm run lint` | pass |
| `npm run format:check` | pass |
| `npm run check:secrets`, `npm run check:vendor` | pass |
| `npm test` (vitest, run as four shards because of a 300 s tool limit) | pass: 293 files, 5,123 tests on `main` `757e3c2` (shards 1,476 + 1,160 + 1,239 + 1,248; 0 failed); 5,133 on the branch tip after the 10 added documentation tests (re-run: 1,476 + 1,170 + 1,239 + 1,248; 0 failed) |
| Re-run on `main` at `4690f84` plus this documentation branch (lint, format, secrets, vendor, `build:sw` no drift, Android shell check, `npm test` in four shards, 12 Dec 2026) | pass: 297 files, 5,331 tests (1,507 + 1,191 + 1,264 + 1,369; 0 failed) |
| GitHub Actions CI, push run on `757e3c2` (run 48580472862) | pass: jobs `app`, `database` (all 167 migrations on an empty PostgreSQL 16, then `supabase/tests/run.sh`), `functions` (`deno check` of the 11 function folders) |
| GitHub Pages deployment on `757e3c2` | success |
| `android-build.yml` (main) | last run 29 Nov 2026 at `d86da26`, success; `main` has Android changes since (`a15605c`) that no Actions run has built |
| `mailroutine-build.yml`, `inventory-lookup-build.yml` | last main runs success (29 Nov and 8 Dec) |
| Database suite, `deno check`, Gradle run **locally by the auditor** | **not run**: the auditing environment has no PostgreSQL, Deno or Gradle. The CI result above is the evidence for the database and Edge Function checks |

### Applications in the repository

| Application | Folder | Status |
|---|---|---|
| Dua web app (17 modules) | `index.html`, `js/`, `css/`, `vendor/` | on `main`, deployed by GitHub Pages |
| Dua Android shell (Capacitor): attendance, push, widget | `android-app/` | compiled in Actions on 29 Nov; no device test recorded |
| Mail Routine (independent Android app) | `android-mailroutine/` | compiled in Actions on 29 Nov |
| **Inventory Lookup** (Flutter, standalone: staff login, product search and detail through `inventory_search` and `inventory_product_detail`) | `inventory-lookup/` | built by `inventory-lookup-build.yml` (8 Dec); first listed in these docs on 11 Dec 2026 |
| Candela Gateway client (PowerShell on the shop server) | `candela-gateway/` | installed once on the shop server; dormant since 10 Dec (see above) |

### Acceptance (unchanged from 29 Nov, restated)

On 29 Nov 2026 the owner stated that everything built to that date is tested and accepted. That statement predates the Gateway cut-over and rollback (9 to 10 Dec), the Inventory register-look redesign, Reports printing changes and the Gateway guide. For those, **no real-device or owner acceptance is recorded**, and browser screenshots or automated tests are not acceptance. **Owner statement, 11 Dec 2026 (evening): phone and printer testing is done and working.** It does not say which devices, which screens or which steps, no per-step result was handed over, and it was not re-run here; it is therefore recorded as an owner statement, not as step-level acceptance. To turn it into evidence, record the results in the checklist. A blank step-by-step checklist with sign-off, ready to run, is `docs/DEVICE_ACCEPTANCE_CHECKLIST.md` (11 Dec 2026; nothing in it has been run).

### Documentation audit status

This reconciliation covers the current documents listed in the README. Per-document results and the discrepancy register are in `docs/DOCUMENTATION_AUDIT_2026-12-11.md`. Dated documents (`PROJECT_PROGRESS.md`, `docs/CHANGELOG.md`, `docs/PROJECT_AUDIT_*`, `docs/MODULE_PROGRESS_REGISTER.md`, `docs/AUDIT_0_BASELINE.md`, `docs/modules/*.progress.md`) remain historical.

**19 Dec 2026 update:** the current documents were re-read against the code for the 16-module state. Corrected: the repository counts and test figures, the CI description (PostgreSQL 16 and 17, `pages.yml`), the Workspace scope, the Emergency Billing grants, the lists of open and closed known issues, the roadmap, the acceptance matrix, and the setup and deployment text. See `docs/CHANGELOG.md`, entry "18–19 Dec".

## Earlier snapshots (history; numbers superseded by the section above)

**Waiting on the live database (25 Dec 2026):** migrations `1116_workspace_cross_sheet_guard.sql` and `1117_workspace_merged_cells.sql` are not applied yet. Apply both, and record them in the registry, before merging the combined workspace pull request.

**Workspace update, 11 Dec 2026 (history; Sheets filter has since been merged, #206):** PRs #176, #178 and #193 are merged and migration 1115 is applied; the live registry at that update had 167 rows, matching the repository's migration count at that point. The Sheets filter (a view on the person's own screen, no database change) is built on branch `workspace/filter`; see `docs/modules/workspace.progress.md`. The repository later reached 192 migration files.

**Update, 10 Dec 2026 (history, superseded by the live read in "Production state"):** the text that stood here said the Candela Gateway was live with the Dropbox pull off. The Gateway wrote the stock only from 9 Dec 06:08 to 10 Dec 06:17 UTC; the owner moved back to Dropbox on purpose (KI-19). The Gateway notes it referred to: `docs/modules/gateway-design.md`, RUNBOOK, KNOWN_ISSUES KI-15 to KI-19 and the in-app Gateway guide.

**Update, 2 Dec 2026 (history):** `main` is at `5898da8` (PR #152, Workspace Sheets toolbar). The live Supabase project was re-read and migration `1113` was applied to it on 2 Dec (owner approved); the migration registry now has 153 rows, the same versions as the 153 files. Unit tests were re-run at `5898da8`: 235 files, 4,203 tests, plus lint, format, secret and vendor checks, all passing. The database suite, Deno checks, Gradle and the GitHub Pages deploy status were **not** re-run or read for this update. See "Live re-check (2 Dec 2026)" below.

**Snapshot (history):** 29 Nov 2026, `main` at `d86da26` (PR #142, Android arrival push). The structural facts below and the live Supabase project were re-read on 29 Nov; the test-run numbers in the Evidence table were measured earlier (at `e254a95`) and were **not** re-run for this update. First baseline: 27 Nov, commit `07e87e4`, merged as PR #111. **Method:** every statement below was checked against the source or by running the check; `docs/AUDIT_0_BASELINE.md` lists the commands. The previous status text (22 Nov) was replaced because it contradicted the code in many places; it remains in git history. Other dated documents (`PROJECT_PROGRESS.md`, `CHANGELOG.md`, `PROJECT_AUDIT_*`, `MODULE_PROGRESS_REGISTER.md`, `modules/*.progress.md`) are history, not current status.

**Update, 10 Dec 2026 (superseded the same day, see "Production state" above):** the text that stood here said the Candela Gateway was live with the Dropbox pull off. The live database shows the Gateway wrote the stock only from 9 Dec 06:08 to 10 Dec 06:17 UTC and the Dropbox path is active again.

**Update, 2 Dec 2026 (history):** `main` is at `5898da8` (PR #152, Workspace Sheets toolbar). The live Supabase project was re-read and migration `1113` was applied to it on 2 Dec (owner approved); the migration registry now has 153 rows, the same versions as the 153 files. Unit tests were re-run at `5898da8`: 235 files, 4,203 tests, plus lint, format, secret and vendor checks, all passing. The database suite, Deno checks, Gradle and the GitHub Pages deploy status were **not** re-run or read for this update. See "Live re-check (2 Dec 2026)" below.

## What the words mean

- **Verified (automated)**: the code exists on `main` and its automated tests passed in this audit. It is **not** the same as accepted.
- **Accepted**: the owner or a real device has confirmed it. On 29 Nov 2026 the owner stated that everything built so far is tested and accepted, so all modules built by then are recorded as accepted on that basis. This is the owner's statement; no new test or device evidence was collected for it. The module gaps in sections 2 to 4 remain true and are waived by the owner, not closed. **The release path was excluded from that statement.** Since then the restore drill (KI-5, 15 Dec; the one-tap restore test, KI-23, 16 Dec), the function-body comparison (KI-10, 18 Dec) and the Auth finding (KI-20, 18 Dec; not available on the free plan, accepted by the owner) are closed. Still open on the release path: deployment gating (KI-4) and KI-15 (a merge that touches `supabase/` deploys).
- **Recorded live**: an older document says it was applied to the live Supabase project. **Not re-checked by this audit** unless it appears in "Live verification" below.

## 1. Implemented and verified (automated only)

Sixteen modules are registered in `js/modules/index.js` and their automated tests pass: **counter-counselling** (companies, monthly schedule with Morning and Evening shifts, check-in, reminders, schedule sharing by WhatsApp; first built 16 Dec 2026, shifts and schedule sharing 18 Dec 2026), **home, sales, manager** (including attendance), **access, tools, closing, inventory, str, candela-sales, ebill** (Emergency Billing), **audit** (counting, compile, expiry, barcode, outbox), **invoice-desk, workspace** (notes and sheets), **tasks, inbox**. Behind them: 192 migration files (all 192 applied to an empty PostgreSQL 16 with the database tests passing on 25 Dec 2026; earlier record: 182 applied cleanly to an empty PostgreSQL 16 and to PostgreSQL 17 in the CI run on `0e89b96`, see Evidence), 12 Edge Function folders that type-check and have handler tests (11 deployed and compared with the repository on 18 Dec 2026; `widget-summary` is new and not deployed), a service worker whose precache list is current (`npm run build:sw` shows no drift), and an Android shell that passes its consistency check. See `docs/TEST_ACCEPTANCE_MATRIX.md` for each module's tests and what is still missing.

## 2. Implemented but not fully tested

- **Edge Function handlers** all have handler tests against fake Supabase and Dropbox clients (`tests/unit/edge-*.test.js`). They prove each handler's own checks, not a real Supabase Auth round trip, real Dropbox or real Firebase delivery. `notify-push` delivery to Firebase itself is not covered (only its secret gate).
- **Invoice Desk:** domain, database (`1000`-`1003`) and page tests (Create, History, Products); no physical-printer check; KI-2, KI-11 and KI-12 are closed (29 Nov).
- **Counter Counselling:** 5 routes. Redrawn in the Dispensary Register on `redesign/counter-counselling` (19 Dec 2026, D-82, not merged); checked in a browser only, no real-phone check yet.
- **Tasks:** 7 routes, 7 unit-test files (147 tests). Redrawn in the Dispensary Register on `redesign/tasks` (16 Dec 2026, D-81, merged); the owner confirmed the phone checks of the redesigned screens on 18 Dec 2026.
- **Workspace:** editor and sheets (57 unit-test files, plus database tests `1100` to `1115`) are tested in jsdom and against the database; real-browser CSP, a real print window or saved PDF, and Microsoft Excel or Google Sheets opening an exported file are not checked (`docs/modules/workspace.design.md`).
- **Counter Counselling:** 8 unit-test files and database tests `1600`, `1601`, `1603` and `1605` pass in CI; the owner confirmed the shifts on a phone on 18 Dec 2026 (owner statement). The rest of the module has no recorded real-phone try-out, CCS-6 (whether cancelled visits leave the attendance denominator) is an open owner question, and the Cloud API WhatsApp provider is not built (`docs/modules/counter-counselling.md`).
- **Closing, Audit, Inventory, Emergency Billing, STR, Manager:** automated tests pass; owner/device acceptance remains, and some migrations have no test of their own (see `docs/KNOWN_ISSUES.md`).
- **Android app:** compiles in GitHub Actions per the Actions API (logs not read here); no device test recorded in this audit.
- **Gmail send and Drive backup upload:** need real Google accounts; not exercised here.

## 3. Incomplete features

- **Workspace sheets:** built (`docs/modules/workspace.design.md`): workbooks, virtual grid, cell editing with conflict handling, a formula engine, sheet management (add, rename, reorder, delete, duplicate), cell formats and frozen panes (`1113`), row and column insert and delete, copy, cut and paste, undo and redo including rows, columns and sheets (`1114`), fill and AutoSum, sort, hide and show (`1115`), a screen-only filter, CSV and Excel (`.xlsx`) import and export, and print or save as PDF. Not built: offline editing and synchronisation (IndexedDB outbox, sign-out hook, conflict screens, Realtime), attachments, move rows and columns, cross-sheet references, deleting a workbook forever, importing Excel formulas or formatting.
- **Emergency Billing:** the `ebill.*` permissions (6 are defined) are granted to two staff (owner decision; live read, 18 Dec 2026). Earlier reads found none (29 Nov) and, on 11 and 12 Dec, one person and no role.
- **Error monitoring:** not present.
- **Candela Gateway:** deployed in shadow mode and kept for emergencies only (owner decision, 18 Dec 2026); the Dropbox pull is the normal stock writer.

## 4. Known defects

See `docs/KNOWN_ISSUES.md`. **Open:** KI-4 (the deploy is gated by CI only after Pages is switched to the workflow), KI-6 (the backup guard names the repository), KI-15 (a merge that touches `supabase/` deploys), KI-17 (newer Gateway reports not fully proven), KI-22 (old ops secret copy), KI-23 (standing risk of the restore-test token) and KI-24 (the `notify-drain` cron path in migration `0012`). **Closed:** KI-1, KI-2, KI-11 and KI-12 (28 and 29 Nov), KI-14, KI-16 and KI-18 (10 and 11 Dec), KI-5 (15 Dec), and KI-7, KI-8, KI-9, KI-10, KI-13, KI-19, KI-20 and KI-21 (18 and 19 Dec).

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

## Evidence (history: 29 Nov 2026, superseded by "Evidence, 11 Dec 2026" above)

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
