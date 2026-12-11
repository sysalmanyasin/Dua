# Documentation audit, 11 Dec 2026

Base: `main` at `757e3c2`. Branch: `docs/full-documentation-reconciliation`. Scope: documentation and documentation tests only; no application code, migration, Edge Function, workflow or production change. This file is a **dated record**. The current state is in `docs/PROJECT_STATUS.md`.

## Method and limits

- Source facts (counts, routes, modules, functions, workflows) were read from the repository. Live facts were read **read-only** from the Supabase project `DuaPharmaPlus` on 10 Dec 2026 (about 19:00 UTC): migration registry, Edge Function list, catalogue counts, cron jobs, Gateway and inventory log tables, backup log, permission grants. No write was made and no secret value was read.
- Run locally: `npm ci`, lint, format check, secret scan, vendor check, the whole unit suite (293 files, 5,123 tests on `main`; 5,133 on the branch tip), `build:sw`, the Android shell check. CI results (database suite, `deno check`, `actionlint`) were read from the GitHub Actions API for `757e3c2`; they were **not** run locally (no PostgreSQL, Deno or Gradle in the auditing environment).
- **Run later the same day (11 Dec 2026 about 07:56 UTC):** the Supabase security and performance advisors, read-only; findings are KI-20 and KI-21. **Not done / not claimed:** the Auth settings other than what the advisor reports, comparison of deployed function bodies with the repository (KI-10), Windows server and SQL Server login checks, real-device acceptance of anything, a restore drill. 105 Markdown files exist; the module-level documents under `docs/modules/` were checked only where they concern the Gateway, Inventory, Candela Sales, Tasks and Inbox, so the rest are classified "partially verified" or "historical", not "verified".

## Classification (105 Markdown files)

| Class | Files |
|---|---|
| **Updated** (verified and corrected) | `README.md`, `docs/PROJECT_STATUS.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE_DESIGN.md`, `docs/SECURITY_MODEL.md`, `docs/SETUP.md`, `docs/TESTING.md`, `docs/TEST_ACCEPTANCE_MATRIX.md`, `docs/RUNBOOK.md`, `docs/USER_GUIDE.md`, `docs/ADMIN_GUIDE.md`, `docs/ROADMAP.md`, `docs/KNOWN_ISSUES.md`, `docs/CHANGELOG.md`, `docs/ANDROID_ARCHITECTURE.md`, `docs/MODULES.md` (note only), `docs/modules/gateway-design.md`, `docs/modules/inventory.progress.md`, `docs/modules/candela-sales.md`, `docs/modules/candela-sales.progress.md`, `candela-gateway/README.md` |
| **Partially verified** (read; counts and paths checked; behaviour statements not re-proven) | `docs/MODULES.md`, `docs/BUSINESS_RULES.md`, `docs/DECISIONS.md`, `docs/README.md`, `docs/modules/gateway-guide.md` (generated from `js/modules/candela-sales/domain/guide.js`; its text describes the procedure, which the live state shows was used), `docs/modules/inventory.md`, `docs/modules/inventory-sync-design.md`, `docs/modules/tasks.owner-manual.md`, `docs/modules/inbox.progress.md`, `android-mailroutine/README.md`, `vendor/README.md` |
| **Historical (kept, not edited)** | `PROJECT_PROGRESS.md`, `docs/MODULE_PROGRESS_REGISTER.md`, `docs/AUDIT_0_BASELINE.md`, `docs/PROJECT_AUDIT_2026-11-21.md`, `docs/PROJECT_AUDIT_2026-11-22.md`, `docs/SESSIONS.md`, `docs/OPERATIONS_REDESIGN_PLAN.md`, `docs/IPHONE_*.md`, `docs/SALES_DESIGN.md`, all `docs/superpowers/**`, all `docs/ops/**`, the other `docs/modules/*.progress.md`, `*.next-session.md`, `*.session-prompt.md`, `*.audit-*.md`, `*.acceptance.md` |
| **Not inspected in this pass** | `docs/ios/*`, `docs/modules/{access,audit*,closing,ebill*,invoice-desk,manager,str,tools,workspace*,DESIGN_SYSTEM}.md`, `android-mailroutine/docs/MANUAL_TEST.md`, `vendor/workspace/build/BUILD.md`, `docs/modules/workspace-browser-harness/README.md` |
| **Missing** | A per-module accepted-on-device record for anything after 29 Nov 2026; the reason for the 10 Dec move back to Dropbox (owner says it is temporary; no reason given); unit tests for `inventory-lookup/` |
| **Blocked** | Byte comparison of 8 of the 10 deployed function bodies (2 done, see KI-10); Auth settings (beyond the advisor); local database and Deno runs |

## Discrepancy register (code or live state versus documents)

| # | Finding | Evidence | Where fixed |
|---|---|---|---|
| D1 | Documents said the Gateway was live and the Dropbox pull off; production is on Dropbox with the Gateway dormant in shadow mode | live `cron.job` (job 1 active), `inventory_sync_log` (source `gateway` 9 Dec 06:08 to 10 Dec 06:17 UTC, `dropbox` hourly since), `gw_status.last_mode = shadow`, `gw_settings.requests_enabled = false`, device last seen 06:58 UTC | PROJECT_STATUS, RUNBOOK, ARCHITECTURE, gateway-design, Gateway README, candela-sales docs, USER_GUIDE, KNOWN_ISSUES (KI-18, KI-19), ROADMAP |
| D2 | ARCHITECTURE and SECURITY_MODEL described the Gateway as "client built, not scheduled, nothing sent", token protection "planned" | `candela-gateway/*.ps1`, migrations `1500`-`1508`, two deployed functions | ARCHITECTURE, SECURITY_MODEL |
| D3 | Module count 13 in ADMIN_GUIDE | `js/modules/index.js` lists 15 | ADMIN_GUIDE, USER_GUIDE |
| D4 | Edge Function counts "9" (SETUP, TESTING, ARCHITECTURE, README, KNOWN_ISSUES) and "8 deployed" | 11 folders; live list has 10 | those files |
| D5 | Migration counts 143/146/153 | 167 files; live registry 167, same versions | README, PROJECT_STATUS, DATABASE_DESIGN, SECURITY_MODEL, ROADMAP |
| D6 | Unit test counts 203/218 files, 3,927 tests; DB counts 132 files | 293 files, 5,123 tests; 151 DB test files | PROJECT_STATUS, TESTING |
| D7 | `inventory-lookup/` (Flutter app, own workflow) absent from every document | folder, `pubspec.yaml`, workflow | README, PROJECT_STATUS, ANDROID_ARCHITECTURE, TEST_ACCEPTANCE_MATRIX |
| D8 | Tasks and Inbox absent from ADMIN_GUIDE and USER_GUIDE | `js/modules/tasks`, `js/modules/inbox` manifests | ADMIN_GUIDE, USER_GUIDE |
| D9 | SETUP told a new project to deploy `notify-ntfy` as a live function | live project does not have it; replaced by `notify-push` | SETUP |
| D10 | Backup status stale (20 rows, latest 28 Nov) | live `backup_log`: 30 rows, newest ok 10 Dec | KNOWN_ISSUES (KI-5), PROJECT_STATUS |
| D11 | Redesign spec says "not merged"; progress said data/ untouched | PR #202 merged; PR #198 changed `data/feed.js` | inventory.progress |
| D12 | `docs/ARCHITECTURE.md` named `tools/sql-guard.mjs` | file is `candela-gateway/tools/sql-guard.mjs` | ARCHITECTURE |

## Unverified security assumptions and implementation gaps (reported, not changed)

- Owner MFA enforcement and Auth rate limits: documented in code (`has_perm` requires MFA level 2 for admins) but the Auth configuration was not read.
- CORS: each Edge Function sets its own headers; not tested against a real browser origin here.
- Gateway: the client-side SQL guard is a text check; the real limit would be the SQL Server login's rights, and KI-13 (owner-accepted, open) records that the login has sysadmin, `db_owner`, `db_datawriter` and `db_ddladmin` on the Candela database. That was read from the owner's test output of 7 Dec; this audit did not inspect the server. The token store depends on Windows account and folder permissions on the shop server.
- Backups: encrypted and uploaded by `backup.yml` (an `age` public key if the variable is set, otherwise a passphrase secret); decryption and restore from a Drive copy has never been recorded (KI-5). Scheduled runs succeeded on 5, 6, 8 and 10 Dec but the cadence is irregular.
- Dropbox App Secret exposure (KI-14) remains open.
