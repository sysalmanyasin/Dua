# Dua — Fazal Din's Pharma Plus

A modular pharmacy operations web app: plain HTML and JavaScript ES modules (no build step), Supabase (Postgres, Auth, Edge Functions) and GitHub Pages, plus an Android shell (`android-app/`) for attendance, push alerts and a home-screen widget.

**Live site:** https://sysalmanyasin.github.io/Dua/
**Repository:** https://github.com/sysalmanyasin/Dua
**Current status:** [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md) (snapshot 29 Nov 2026 at `d86da26`; live Supabase project re-read 29 Nov 2026; owner acceptance recorded 29 Nov 2026)
**Known issues:** [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md)
**What is tested, and what is not:** [docs/TEST_ACCEPTANCE_MATRIX.md](docs/TEST_ACCEPTANCE_MATRIX.md)

## Status in one paragraph

Fifteen modules are on `main` and registered (home, sales, manager, access, tools, closing, inventory, str, candela-sales, ebill, audit, invoice-desk, workspace, tasks, inbox). Their automated checks pass: lint, formatting, unit tests, the database security tests on PostgreSQL 16 (146 migrations in the repository; the last recorded full run covered 143, see `docs/PROJECT_STATUS.md`), Deno type-checks and handler tests of the 9 Edge Function folders in the repository (8 are deployed; `notify-ntfy` is retired and not deployed), secret and vendor scans. **Acceptance:** on 29 Nov 2026 the owner stated that everything built so far is tested and accepted; this is recorded in `docs/TEST_ACCEPTANCE_MATRIX.md` as an owner statement, not as new test evidence. The release path (backup restore drill, the remaining live-project checks such as Auth settings and a function-body comparison, a separate production project) is **not** accepted and stays open. Still true: there are no browser end-to-end tests, no real restore of a Drive backup has been recorded, "production" and "staging" are the same Supabase project, and known defects (`docs/KNOWN_ISSUES.md`) are open. On 29 Nov 2026 the live project was re-read (read-only): migration registry, table and RLS counts, Edge Functions, cron jobs, backup log and the security advisor; the results are in `docs/PROJECT_STATUS.md` under "Live verification". Older dated documents were not re-checked. Do not infer that a feature is live because its code exists.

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
