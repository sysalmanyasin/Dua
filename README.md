# Dua — Fazal Din's Pharma Plus

A modular pharmacy operations web app: plain HTML and JavaScript ES modules (no build step), Supabase (Postgres, Auth, Edge Functions) and GitHub Pages, plus an Android shell (`android-app/`) for attendance, push alerts and a home-screen widget. The repository also holds two more independent mobile apps, **Mail Routine** (`android-mailroutine/`) and **Inventory Lookup** (`inventory-lookup/`); see [Android applications](#android-applications).

**Live site:** https://sysalmanyasin.github.io/Dua/
**Repository:** https://github.com/sysalmanyasin/Dua
**Current status:** [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md) (refreshed 19 Dec 2026 at `0e89b96`; live Supabase project last read 18 Dec 2026)
**Known issues:** [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md)
**What is tested, and what is not:** [docs/TEST_ACCEPTANCE_MATRIX.md](docs/TEST_ACCEPTANCE_MATRIX.md)

## Status in one paragraph

Seventeen modules are on `main` and registered (home, sales, manager, access, tools, closing, inventory, str, candela-sales, ebill, audit, invoice-desk, workspace, tasks, inbox, counter-counselling, agico-claims). Counts updated on 25 Dec 2026 with migrations `1116`, `1117`, `1803`–`1805` (migration count updated 29 Dec 2026 with `1807`); last full re-check at `dcda001`: 197 migration files, 170 database test files, 13 Edge Function folders, 11 workflows, and 365 unit test files with 7,682 tests passing locally (database and Deno checks were not re-run, and the live project was not read). The rest of this paragraph is the earlier record. On 19 Dec 2026 (`main` at `0e89b96`) lint, formatting, the secret and vendor scans and all unit tests (347 files, 6,895 tests) passed when re-run for this refresh, `npm audit` reports 0 vulnerabilities (vitest 5.1.2), and the CI push run on that commit passed every job: `app`, `database` (all 180 migrations on an empty PostgreSQL 16, then the security tests), `database (PostgreSQL 17)` (the same suite on 17) `functions` (Deno type-checks of the Edge Function folders of that date), and the Windows app and site deploy workflows. The live Supabase project has the same migration versions as the repository through `1606`, and all Edge Functions of that date are deployed and match the repository (checked 18 Dec 2026). **Inventory feed:** the Dropbox pull (`sync-inventory-from-dropbox`, cron job `inventory-hourly-sync`) is the normal, live writer of the stock. The Candela Gateway (`candela-gateway/`, `ingest-candela-snapshot`, `gateway-requests`) is deployed in shadow mode and is kept for emergencies only (owner decision, 18 Dec 2026). See `docs/RUNBOOK.md` and `docs/PROJECT_STATUS.md`. **Acceptance:** the owner stated on 29 Nov 2026 that everything built to that date is tested and accepted (an owner statement, not test evidence; see `docs/TEST_ACCEPTANCE_MATRIX.md`). Since then the owner has confirmed on 18 Dec 2026 the phone checks of the redesigned screens, the counter-counselling shifts, and the Emergency Billing permissions (two staff hold them). The quarterly restore test last passed on 16 Dec 2026 and is next due 15 Mar 2027. Closed since 18 Dec: the database tests on PostgreSQL 17 (KI-7, CI matrix, #283) and the advisor findings (KI-21, migrations `1604` and `1606`). Still open: gating the deploy on CI (KI-4), discarding the old ops secret copy (KI-22) and the `notify-drain` cron path (KI-24); the full list is in `docs/KNOWN_ISSUES.md`. Do not infer that a feature is live because its code exists.

## Read this first

| If you are... | Read |
|---|---|
| using the app | `docs/USER_GUIDE.md` |
| the owner / administrator | `docs/ADMIN_GUIDE.md` |
| operating or fixing it | `docs/RUNBOOK.md`, `docs/SETUP.md` |
| building a module | `docs/MODULES.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE_DESIGN.md`, `docs/SECURITY_MODEL.md` |
| checking business rules | `docs/BUSINESS_RULES.md`, `docs/DECISIONS.md` |
| checking test evidence | `docs/TESTING.md`, `docs/TEST_ACCEPTANCE_MATRIX.md`, `docs/AUDIT_0_BASELINE.md` |
| planning work | `docs/PROJECT_STATUS.md`, `docs/KNOWN_ISSUES.md`, `docs/ROADMAP.md` |

Dated files (`PROJECT_PROGRESS.md`, `docs/CHANGELOG.md`, `docs/PROJECT_AUDIT_*`, `docs/MODULE_PROGRESS_REGISTER.md`, `docs/modules/*.progress.md`) are history.

## Local development

```sh
npm ci
npm run serve              # http://localhost:8080
npm run verify             # lint, format check, unit tests, secret scan, vendor hashes
npm run test:coverage      # coverage report (measured, not enforced)
bash supabase/tests/run.sh # needs a local PostgreSQL and PGUSER/PGPASSWORD/PGHOST; creates and drops its own database
```

`sw.js` (the offline service worker, with a fingerprint of every file the app loads) is **built, not committed**: CI, the deploy workflow (`.github/workflows/pages.yml`) and the unit tests generate it from `sw.template.js` with `node tools/sw-precache.mjs`, so it is always current and two pull requests can never conflict on it. To try the offline cache locally, `npm run serve` builds it first. Edit the worker's behaviour in `sw.template.js`, never in `sw.js`.

CI (`.github/workflows/ci.yml`) runs the same app checks, the database suite on PostgreSQL 16 and 17, Deno type-checks of every Edge Function, and `actionlint`. **CI gates deployment only once the owner sets Settings → Pages → Source to "GitHub Actions"** (`.github/workflows/pages.yml` is ready); until then GitHub Pages publishes from `main` on its own (see `docs/KNOWN_ISSUES.md`, KI-4). Never push without the checks passing. Never commit secrets or real staff or business data. The restore test (`.github/workflows/restore-drill.yml`, started from the Tools tab) restores the newest Drive backup into a scratch project to prove backups can be used; see `docs/RUNBOOK.md` §6.

**AGICO portal check** (`portal-check/`): `.github/workflows/claim-check.yml` runs daily at 4 pm Pakistan time and on request; `.github/workflows/login-test.yml` runs on request. This repository is public and so are run logs, so never type claim numbers into a manual run: use `open` or `all`.

**Claim Check** (`android-claimcheck/`, test version): a small read-only Android app that signs in to the AGICO portal from the phone's own connection and looks up one claim. Built by `.github/workflows/claimcheck-build.yml`. It does not yet run daily or save results.

## Android applications

This repository contains **three independent mobile applications** (Dua and Mail Routine in the table below, plus Inventory Lookup described after it). They are separate Gradle projects with separate APKs, application IDs, signing keys, secrets and GitHub Actions pipelines. Neither is a module, library or plugin of the other; a change to one never builds or releases the other.

| | Dua | Mail Routine |
|---|---|---|
| Directory | `android-app/` | `android-mailroutine/` |
| What it is | Capacitor shell around the live web app: attendance, push alerts, home-screen widget | Native Kotlin / Jetpack Compose app for recurring, template-driven emails sent through Gmail |
| Application ID | as configured in `android-app/` (unchanged) | `com.duapharma.mailroutine` (debug builds: `.debug` suffix) |
| Workflow | `.github/workflows/android-build.yml` (tags `android-v*`) | `.github/workflows/mailroutine-build.yml` (tags `mailroutine-v*`) |
| Release secrets | `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `FIREBASE_GOOGLE_SERVICES_JSON_B64` | `MAILROUTINE_KEYSTORE_BASE64`, `MAILROUTINE_KEYSTORE_PASSWORD`, `MAILROUTINE_KEY_ALIAS`, `MAILROUTINE_KEY_PASSWORD` (on the `mailroutine-release` environment) |
| Details | [docs/ANDROID_ARCHITECTURE.md](docs/ANDROID_ARCHITECTURE.md) | [android-mailroutine/README.md](android-mailroutine/README.md) |

**Inventory Lookup** (`inventory-lookup/`, Flutter, workflow `.github/workflows/inventory-lookup-build.yml`, tags `inventory-v*`) is a third, standalone app: a staff member signs in with the same username and 4-digit PIN through the `staff-login` Edge Function and can search products and open a product's details through the database functions `inventory_search` and `inventory_product_detail`. The session refresh token is kept in the phone's secure storage. It ships only the project URL and the publishable key (public by design); every read is checked by the signed-in person's permissions in the database. It shares the Dua release signing secrets with the Dua app. Its build is a CI artifact or a release on an `inventory-v*` tag. No device acceptance is recorded for it.

### Build Dua

Use the existing Dua build procedure, unchanged: `android-app/` is generated and built by `.github/workflows/android-build.yml` (see [docs/ANDROID_ARCHITECTURE.md](docs/ANDROID_ARCHITECTURE.md)).

### Build Mail Routine

Requires JDK 17, Gradle 8.7 (the project has no wrapper) and Android SDK platform 34.

```sh
cd android-mailroutine
gradle testDebugUnitTest
gradle assembleDebug
```

The debug APK is written to `android-mailroutine/app/build/outputs/apk/debug/`. In CI the workflow runs the unit tests, builds the debug APK and uploads it as the `mailroutine-debug-apk` artifact; it runs only when `android-mailroutine/**` or its own workflow file changes.

**Release.** Run the *Mail Routine APK* workflow on `main` with `publish_release` ticked (or push a tag `mailroutine-vX.Y.Z`). The release job uses the protected `mailroutine-release` environment, signs with `MAILROUTINE_KEYSTORE_BASE64`, `MAILROUTINE_KEYSTORE_PASSWORD`, `MAILROUTINE_KEY_ALIAS` and `MAILROUTINE_KEY_PASSWORD`, verifies the signature, the package name and that the public debug key was not used, and creates a separate GitHub Release (a draft for manual runs). Never commit a production keystore.

**Google OAuth.** Gmail sending (send-only scope `gmail.send`) needs a Google Cloud *Android* OAuth client whose **package name** is `com.duapharma.mailroutine` (or `com.duapharma.mailroutine.debug` for debug builds) and whose **SHA-1** is that of the certificate that actually signed the installed APK. Debug and release are signed with different keys, so each needs its own client entry. The workflow prints the SHA-1 in its job summary. No client ID or secret is compiled into the app.

**Widgets.** Two home-screen widgets: *Next up* (the next scheduled email, when it goes out, whether it is automatic, and any problem) and *Upcoming emails* (Need you / Due now / Upcoming counters plus the next few emails).

**Requirements and upgrades.** Android 8.0 (API 26) or newer. Mail Routine installs and updates independently of Dua. An update must use the same signing key and a higher version code; debug and release builds cannot replace each other. See the [upgrade notes](android-mailroutine/README.md#installing-and-upgrading).

## Windows application

`windows-app/` is a Tauri v2 shell for Windows (workflow `.github/workflows/windows-release.yml`, tags `win-v*`; the standalone update-feed refresh is `.github/workflows/refresh-windows-feed.yml`): it opens the live site, locked to our own domain, with a desktop widget, direct receipt printing, a tray icon, one running copy, start with Windows and signed auto-updates from GitHub Releases. It is separate from the Android apps (own version, own signing key, own releases). **Status: written, not yet built on GitHub or installed on a PC.** Setup, release steps, rollback and the install and update test checklist: [docs/WINDOWS_APP.md](docs/WINDOWS_APP.md).
