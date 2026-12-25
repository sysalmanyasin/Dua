# Architecture (as built)

> **Module, function and route counts re-checked against the code on 25 Dec 2026 (`dcda001`). Live-project statements were not re-read.**
>
> **Earlier: re-verified against the code on 11 Dec 2026 (documentation reconciliation, `main` at `757e3c2`; first verified 27 Nov 2026, Audit 0, `07e87e4`).** The module registry `js/modules/index.js` lists 17 module ids; each module's `manifest.js` defines its routes. `js/core/config.js` holds the URL and publishable key of the one Supabase project (`sdsynzsflubdxnelgthh`). Statements about the live project in this file were re-read on 10 Dec 2026 (read-only); where a section says "live", `docs/PROJECT_STATUS.md` holds the evidence. See `docs/AUDIT_0_BASELINE.md`.



One static web app on GitHub Pages plus one Supabase project. No build step for the app code: the browser loads the same JavaScript files that are in the repository. The one generated file is the offline service worker `sw.js`, built from `sw.template.js` by `tools/sw-precache.mjs` when CI runs and when the site is deployed (it is not committed). `npm` is used only for development tools (lint, tests).

```
Phone / shop PC (browser)
  index.html ─ css/ ─ js/core ─ js/shared ─ js/modules/<name>/        vendor/ (Supabase client, Chart.js, fonts)
      │  HTTPS, publishable key only, the signed-in user's token
      ▼
Supabase project "DuaPharmaPlus"
  Postgres: tables + views + functions, row-level security on everything
  Auth:     owner (email + password + MFA), staff (hidden email + 4-digit PIN)
  Edge Functions (13 folders, the newest `agico-ingest`; 11 deployed, `widget-summary` written 21 Dec 2026 and not yet deployed): staff-login · admin-users · sync-inventory-from-dropbox · notify-push · widget-today · widget-summary (Windows desktop widget, migration 1701) · attendance-event · attendance-health · attendance-enrol · ingest-candela-snapshot · gateway-requests · restore-drill (starts the restore test on GitHub; deployed 16 Dec 2026, needs the Edge secret GITHUB_DISPATCH_TOKEN) · agico-ingest (receives AGICO e-mails from the mailbox script; needs AGICO_INGEST_KEY)
      ▲
GitHub: repository → Actions (lint, tests, database tests, function type-checks); Pages publishes the site from `main` separately (not gated by Actions)
Google: only when someone presses "Send via Gmail" (sign-in window + Gmail send)
AGICO mailbox: a Google Apps Script (integrations/agico-gmail) posts claim e-mails to agico-ingest
```

## Layers of the front end
| Folder | Role |
|---|---|
| `index.html` | Page shell and the **Content Security Policy** (scripts only from this site and Google's sign-in file; no inline scripts or styles; connections only to this site, Supabase, Gmail). |
| `js/core/` | `app.js` (start-up, sign-in state), `auth.js`, `screens.js` (sign-in/MFA/request/claim screens), `shell.js` (status bar, header, tabs, page loading), `registry.js` (which modules and pages a person may open), `router.js`, `statusbar.js`, `config.js`, `supabase.js`, `gmail.js`, `prefs.js`, `logger.js` |
| `js/shared/` | `html.js` (escaping templates), `format.js`, `icons.js`, `ui.js` (hero banner), `chartjs.js` (lazy Chart.js), `mailDialog.js` |
| `js/modules/home/` | The Cover |
| `js/modules/access/` | Users & Access |
| `js/modules/sales/` | Dashboard, Index, Add Entry, Daily Data, Sale Report, Daily Check List, Diff Report, Cash to Deposit, Reports, Targets, Fields, Last Day |
| `js/modules/manager/` | Staff Registry, Credit, Salary, Incentive, Petty, Ledgers, Credit Inbox, Attendance and reports (13 routes) |
| `js/modules/closing/` | 14-section closing ledger, shared drafts, ledgers, Book/PDF, history, review and settings (12 routes) |
| `js/modules/inventory/`, `str/`, `candela-sales/`, `ebill/`, `audit/`, `invoice-desk/`, `workspace/`, `tasks/`, `inbox/`, `tools/`, `counter-counselling/`, `agico-claims/` | The other registered modules; routes are in each `manifest.js` |
| `css/` | `tokens.css` (the original brand colours, light and dark), `fonts.css`, `base.css`, `components.css`, `sales.css`, `checklist.css` |
| `vendor/` | Third-party code copied into the repo and hash-checked: Supabase client 2.45.4, Chart.js 4.4.7, zxing-wasm 3.1.7 with its `.wasm` (barcode scanning; needs `'wasm-unsafe-eval'` in the CSP), Inter and IBM Plex Mono fonts, and `vendor/workspace/prosemirror-bundle-1.0.0.mjs` (nine ProseMirror packages bundled once for Workspace Notes; recipe and licences beside it). Nothing third-party is fetched at run time except Google's sign-in script when Gmail is used. |
| `supabase/` | `migrations/`, `functions/`, `tests/`, `seed/` (templates only) |
| `tools/` | `check-secrets.mjs`, `check-vendor.mjs`, `import/` (the check-only history importer), `backup/` (encrypted backup and restore verification) |
| `tests/unit/` | front-end tests |
| `docs/` | this documentation; `docs/MODULES.md` is the shared contract for module builders |

## A module
Each folder under `js/modules/<name>/` has `manifest.js` (id, title, icon, status pill, and its pages: path, title, description, who may open it), `domain/` (pure calculations: no screen, no database), `data/` (the only place that calls Supabase), `ui/` (pages), and tests in `tests/unit`. A module never reads another module's tables; the home page and the status bar ask each module through its manifest.

- **Page-level permissions:** a page lists `permission` or `anyOf`; people only get tabs for pages they may open, and a page they may not open is not routable. This is convenience: the database refuses the data regardless.
- **Lazy loading:** a module's page code is downloaded only when its tab is opened. Chart.js loads only on the Dashboard. Google's script loads only when Send via Gmail is pressed.
- **Isolation:** every page is mounted in a fresh container, so one page's handlers cannot run on the next page; a page that crashes shows a message and the app keeps working.

## Data flow for one action (saving a day)
Add Entry page → `domain/entry.js` parses what was typed → `data/api.js` calls `sales_save_day(date, header, lines, reason, key)` → the database function checks the permission, validates, keeps the old version if it is a correction, computes the total with the same rule the screen previewed, writes the day and its lines, logs it, and remembers the key so a retry is harmless → the page reloads the saved day.

## Safety rules that are enforced by tooling
- No `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval`, `new Function`, `document.write` in app code (ESLint fails the build). All text goes through `html\`...\``, which escapes everything unless wrapped in `raw()`.
- No secrets in Git: `tools/check-secrets.mjs` fails on private keys, GitHub tokens, database URLs with passwords and any JWT that is not the public `anon` key.
- Vendored files must match their recorded SHA-256.
- Because the policy blocks inline styles, widths and positions are set from script (`style.width = …`), never as `style="…"` attributes.

## Inventory data flow
There are **two writers** of the stock, and exactly one may be live at a time (status on 10 Dec 2026 in `docs/PROJECT_STATUS.md`, operating procedure in `docs/RUNBOOK.md`).

1. **Dropbox path (live on 10 Dec 2026).** Candela's old export script on the shop server writes a file to Dropbox. The pg_cron job `inventory-hourly-sync` calls the Edge Function `sync-inventory-from-dropbox` at minute 0 of every hour. The function checks Dropbox's content hash and, only when the file changed, sends it to the database in one request body (`inventory_apply_sync_body`, migration 0307), which compares row hashes and writes only changed rows (migrations 0301-0307). Log rows have `source = 'dropbox'`. The watchdog job `ops-check-inventory-feed` (every 30 minutes) alerts when the feed goes stale.
2. **Candela Gateway path (deployed, dormant on 10 Dec 2026).** See the next section. In `live` mode it calls the same `inventory_apply_sync_body`; log rows have `source = 'gateway'`.

Phones read a changed-rows feed into a local copy, never the products table. All six Inventory screens and the Stock row on Home are integrated; the Inventory screens do not care which writer fed the data. See `docs/modules/inventory.md` and `docs/modules/inventory-sync-design.md`.

## Candela Gateway (built, deployed, currently in shadow mode)
**What exists in source.** A PowerShell client in `candela-gateway/` runs on the shop server as the Windows account `fdpp` (D-74). It runs only SQL that passes a read-only guard (`Gateway.ps1` and `candela-gateway/tools/sql-guard.mjs` must stay identical, and the SQL files are hash-locked in `queries.json`): **5 scheduled queries** (`products_inventory`, `payment_summary`, `credit_by_customer`, `str_headers`, `str_line_items`) and **7 on-demand reports** (`reports.json`: sales range, top bills, top products by quantity and value, returns by date, bill lines, product ledger). The device token is 64 hex characters, created by `New-GatewayToken.ps1` and stored protected with Windows DPAPI. Two scheduled tasks are provided by the installers: `CandelaGateway-Cycle` (hourly, minute 57) and `CandelaGateway-Poller` (every minute, asks `gateway-requests` whether an on-demand report was requested).

**Server side.** `ingest-candela-snapshot` authenticates the device by the SHA-256 of the `x-gateway-token` header (`gw_auth_device`), then acts according to the function secret `GATEWAY_INGEST_MODE` (a server decision, D-75): `off` refuses, `shadow` saves a read-only comparison in `gw_shadow_report` and touches nothing else, `live` applies the snapshot through `inventory_apply_sync_body` and logs refusals to the sync log. `gateway-requests` is polled by the same device token and serves the on-demand report queue (`gw_requests`, master switch `gw_settings.requests_enabled`, hourly cleanup by cron job `gw-requests-sweep`). Tables `gw_devices`, `gw_status`, `gw_settings`, `gw_report_types`, `gw_requests`, `gw_shadow_report` (migrations `1500`-`1508`, prefix `gw_`) are closed to browsers. The browser side is the Candela Sales module (Ask Candela reports, Gateway status and the Setup and rollback guide, permission `gateway.manage`).

**What is true now (live read 10 Dec 2026, about 19:00 UTC):** the function `GATEWAY_INGEST_MODE` secret cannot be read, but every `gw_status` row says `last_mode = shadow`; the Gateway wrote the stock only between 9 Dec 06:08 and 10 Dec 06:17 UTC; the device has not reported since 06:58 UTC; on-demand reports are switched off; the Dropbox cron job is active. Design, phases and acceptance gates: `docs/modules/gateway-design.md`.

## Offline behaviour
Several features keep working through a dropped connection by saving to the phone and retrying: the Daily Check List, Emergency Billing (`ebill/data/localDb.js`), Audit counting and barcode (`audit/data/outboxStore.js`, `barcodeStore.js`), the shared outbox (`js/shared/outbox.js`) and the Inventory local copy (`inventory/data/idbStore.js`). The service worker (`sw.js`) serves the app shell offline; it never caches Supabase or Google traffic. Other screens need a connection and say so. Drafts are removed at sign-out. Workspace offline editing is not built.

## Environments
There is **one** Supabase project, `DuaPharmaPlus`, and the live site uses it (`js/core/config.js`).

## Continuous checks (GitHub Actions)
`app` (lint, formatting, unit tests, secret scan, vendor hashes, workflow lint) · `database` (all migrations on an empty PostgreSQL 16, then the security tests; the same job also runs on PostgreSQL 17 as `database (PostgreSQL 17)`) · `functions` (every Edge Function folder, 13 on 25 Dec 2026, type-checked with Deno; the list is in `ci.yml` and kept equal to the folders by `tests/unit/docs-consistency.test.js`). Also `backup.yml` (scheduled encrypted backup), `restore-drill.yml` (the restore test started from the Tools tab), `pages.yml` (deploys the site after CI has passed on `main`), `android-build.yml` (Android shell), `mailroutine-build.yml` (Mail Routine) and `inventory-lookup-build.yml` (Inventory Lookup, Flutter), `windows-release.yml` (Windows desktop shell, `windows-app/`, tags `win-v*`), `refresh-windows-feed.yml` (standalone refresh of the Windows update feed) and `sync-lockfile.yml` (updates the Windows app's `Cargo.lock` on the `sync-lockfile` branch). **The deploy is gated by CI only once the owner sets Settings → Pages → Source to "GitHub Actions":** until then GitHub Pages publishes from `main` through its built-in branch deployment, which starts in parallel with CI and is not gated by it (KI-4).
