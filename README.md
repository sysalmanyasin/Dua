# Dua — Fazal Din's Pharma Plus

A modular pharmacy operations web app: plain HTML and JavaScript ES modules (no build step), Supabase (Postgres, Auth, Edge Functions) and GitHub Pages, plus an Android shell (`android-app/`) for attendance, push alerts and a home-screen widget. The repository also holds a second, completely independent Android app, **Mail Routine** (`android-mailroutine/`); see [Android applications](#android-applications).

**Live site:** https://sysalmanyasin.github.io/Dua/
**Repository:** https://github.com/sysalmanyasin/Dua
**Current status:** [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md) (snapshot 29 Nov 2026 at `d86da26`; live Supabase project re-read 29 Nov and 2 Dec 2026; owner acceptance recorded 29 Nov 2026)
**Known issues:** [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md)
**What is tested, and what is not:** [docs/TEST_ACCEPTANCE_MATRIX.md](docs/TEST_ACCEPTANCE_MATRIX.md)

## Status in one paragraph

Fifteen modules are on `main` and registered (home, sales, manager, access, tools, closing, inventory, str, candela-sales, ebill, audit, invoice-desk, workspace, tasks, inbox). Their automated checks pass: lint, formatting, unit tests, the database security tests on PostgreSQL 16 (153 migrations in the repository, all registered on the live project; the last recorded full database run covered 143, see `docs/PROJECT_STATUS.md`), Deno type-checks and handler tests of the 9 Edge Function folders in the repository (8 are deployed; `notify-ntfy` is retired and not deployed), secret and vendor scans. **Acceptance:** on 29 Nov 2026 the owner stated that everything built so far is tested and accepted; this is recorded in `docs/TEST_ACCEPTANCE_MATRIX.md` as an owner statement, not as new test evidence. The release path (backup restore drill, the remaining live-project checks such as Auth settings and a function-body comparison, a separate production project) is **not** accepted and stays open. Still true: there are no browser end-to-end tests, no real restore of a Drive backup has been recorded, "production" and "staging" are the same Supabase project, and known defects (`docs/KNOWN_ISSUES.md`) are open. On 29 Nov 2026 the live project was re-read (read-only): migration registry, table and RLS counts, Edge Functions, cron jobs, backup log and the security advisor; the results are in `docs/PROJECT_STATUS.md` under "Live verification". Older dated documents were not re-checked. Do not infer that a feature is live because its code exists.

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

CI (`.github/workflows/ci.yml`) runs the same app checks, the database suite on PostgreSQL 16, Deno type-checks of every Edge Function, and `actionlint`. **CI does not gate deployment:** GitHub Pages publishes from `main` on its own (see `docs/KNOWN_ISSUES.md`, KI-4). Never push without the checks passing. Never commit secrets or real staff or business data.

## Android applications

This repository contains **two independent Android applications**. They are separate Gradle projects with separate APKs, application IDs, signing keys, secrets and GitHub Actions pipelines. Neither is a module, library or plugin of the other; a change to one never builds or releases the other.

| | Dua | Mail Routine |
|---|---|---|
| Directory | `android-app/` | `android-mailroutine/` |
| What it is | Capacitor shell around the live web app: attendance, push alerts, home-screen widget | Native Kotlin / Jetpack Compose app for recurring, template-driven emails sent through Gmail |
| Application ID | as configured in `android-app/` (unchanged) | `com.duapharma.mailroutine` (debug builds: `.debug` suffix) |
| Workflow | `.github/workflows/android-build.yml` (tags `android-v*`) | `.github/workflows/mailroutine-build.yml` (tags `mailroutine-v*`) |
| Release secrets | `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `FIREBASE_GOOGLE_SERVICES_JSON_B64` | `MAILROUTINE_KEYSTORE_BASE64`, `MAILROUTINE_KEYSTORE_PASSWORD`, `MAILROUTINE_KEY_ALIAS`, `MAILROUTINE_KEY_PASSWORD` (on the `mailroutine-release` environment) |
| Details | [docs/ANDROID_ARCHITECTURE.md](docs/ANDROID_ARCHITECTURE.md) | [android-mailroutine/README.md](android-mailroutine/README.md) |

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
