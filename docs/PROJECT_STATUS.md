# Project status

**Snapshot:** 28 Nov 2026, `main` at `fb462f8` plus the Audit 0 follow-up branch (first baseline: 27 Nov, commit `07e87e4`, merged as PR #111). **Method:** every statement below was checked against the source or by running the check; `docs/AUDIT_0_BASELINE.md` lists the commands. The previous status text (22 Nov) was replaced because it contradicted the code in many places; it remains in git history. Other dated documents (`PROJECT_PROGRESS.md`, `CHANGELOG.md`, `PROJECT_AUDIT_*`, `modules/*.progress.md`) are history, not current status.

**Repository:** https://github.com/sysalmanyasin/Dua. **Live site:** https://sysalmanyasin.github.io/Dua/.

<!-- repo-facts -->
- Migration files: 146
- Database test files: 136
- Registered modules: 15
- Edge Functions: 9
<!-- /repo-facts -->

The block above is checked by `tests/unit/docs-consistency.test.js`. Update it when you add a migration, a database test file, a module or a function. (Re-measured on 29 Nov 2026 at `e254a95`: 143 migrations, 132 database test files, 9 Edge Functions; results in the Evidence table.)

## What the words mean

- **Verified (automated)**: the code exists on `main` and its automated tests passed in this audit. It is **not** the same as accepted.
- **Accepted**: the owner or a real device has confirmed it. On 29 Nov 2026 the owner stated that everything built so far is tested and accepted, so all 15 modules are recorded as accepted on that basis. This is the owner's statement; no new test or device evidence was collected for it. The module gaps in sections 2 to 4 remain true and are waived by the owner, not closed. **The release path is explicitly not accepted:** the restore drill (KI-5), live-project advisor, Auth and function-body checks, KI-9 and the production/staging split (KI-3) remain open blockers. Next work chosen by the owner: delete the two retired functions (KI-9), then browser end-to-end tests.
- **Recorded live**: an older document says it was applied to the live Supabase project. **Not re-checked by this audit.**

## 1. Implemented and verified (automated only)

Fifteen modules are registered in `js/modules/index.js` and their automated tests pass: **home, sales, manager** (including attendance), **access, tools, closing, inventory, str, candela-sales, ebill** (Emergency Billing), **audit** (counting, compile, expiry, barcode, outbox), **invoice-desk, workspace** (notes and sheets), **tasks, inbox**. Behind them: 146 migrations that apply cleanly to an empty PostgreSQL 16, 9 Edge Functions that type-check and have handler tests, a service worker whose precache list is current, and an Android shell that passes its consistency check. See `docs/TEST_ACCEPTANCE_MATRIX.md` for each module's tests and what is still missing.

## 2. Implemented but not fully tested

- **Edge Function handlers** all have handler tests against fake Supabase, Dropbox and ntfy clients (`tests/unit/edge-*.test.js`). They prove each handler's own checks, not a real Supabase Auth round trip, real Dropbox, real ntfy or real Firebase delivery. `notify-push` delivery to Firebase itself is not covered (only its secret gate).
- **Invoice Desk:** domain, database (`1000`-`1003`) and page tests (Create, History, Products); no browser end-to-end test; no physical-printer check; KI-2 and KI-11 open, KI-12 awaits an owner decision.
- **Tasks:** 7 routes, 3 unit-test files.
- **Workspace:** editor and sheets are tested in jsdom only.
- **Closing, Audit, Inventory, Emergency Billing, STR, Manager:** automated tests pass; owner/device acceptance remains, and some migrations have no test of their own (see `docs/KNOWN_ISSUES.md`).
- **Android app:** compiles in GitHub Actions per the Actions API (logs not read here); no device test recorded in this audit.
- **Gmail send and Drive backup upload:** need real Google accounts; not exercised here.

## 3. Incomplete features

- **Workspace sheets:** built: workbooks, virtual grid, cell editing with conflict handling, a formula engine, sheet management (add, rename, reorder, delete). Not built, per `docs/modules/workspace.design.md`: cell formats beyond display, row and column structure changes, CSV, offline editing and synchronisation, attachments.
- **Emergency Billing:** the `ebill.*` permissions are recorded as not yet granted to anyone live.
- **Separate production environment:** does not exist; production uses the staging project (`js/core/config.js:3-7`).
- **Browser end-to-end tests and error monitoring:** not present.
- **Unified Reports, assistant/AI:** not started.

## 4. Known defects

See `docs/KNOWN_ISSUES.md`. Closed on 29 Nov 2026: KI-2 (invoice amounts are whole rupees only, migration `1005`), KI-11 (Invoice Desk live total) and KI-12 (owner: editing an inactive product reactivates it, intended); KI-1 was closed on 28 Nov. KI-9 is partly closed: the two retired Edge Functions are inert and now require a JWT, but still need deleting in the dashboard. Open: the release-path risks KI-3 to KI-8 and KI-10.

## 5. Future roadmap

`docs/ROADMAP.md` is the ordered list of remaining work. Audit 0 adds the items at the end of `docs/KNOWN_ISSUES.md`.

## Evidence

Run on this branch at the merged tip of `main` (see `docs/AUDIT_0_BASELINE.md` for the baseline before Audit 0 and for what could not be run):

| Check | Result |
|---|---|
| `npm run lint`, `format:check`, `check:secrets`, `check:vendor` | pass |
| `npm test` | pass: 218 files, 3,927 tests (re-measured 29 Nov 2026 at `e254a95`) (197 files and 3,514 tests at the first baseline) |
| `bash supabase/tests/run.sh` (PostgreSQL 16.15, local throwaway cluster) | pass at `e254a95`, 29 Nov 2026: 143 migrations, 132 test files, 3,710 `pass:` lines and 1,275 refusal checks (`pass (...)`), 0 FAIL/ERROR (3,209 `pass:` lines at the first baseline). Local schema: 142 tables, 0 without RLS, 382 SECURITY DEFINER, 0 without pinned `search_path`, 0 functions executable by `anon` |
| `deno check` (9 functions), `actionlint`, `build:sw` (no drift) | pass |
| `npm run test:coverage` | 89.5% statements, 86.8% branches, 88.3% functions, 89.5% lines over `js/**` and `supabase/functions/**/*.ts` (v8; not a quality gate) |

Not run or not verifiable here: Gradle unit tests and APK build, live Supabase state, real devices, Gmail, Drive restore, owner acceptance.

## Where to look next

`docs/TEST_ACCEPTANCE_MATRIX.md` (per-module tests and gaps), `docs/KNOWN_ISSUES.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY_MODEL.md`, `docs/DATABASE_DESIGN.md`, `docs/TESTING.md`, `docs/RUNBOOK.md`, `docs/SETUP.md`, `docs/MODULES.md`, `docs/ROADMAP.md`.
