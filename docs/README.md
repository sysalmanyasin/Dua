# Dua documentation index

> **Current verified snapshot: [PROJECT_STATUS.md](PROJECT_STATUS.md) (refreshed 19 Dec 2026, `main` at `0e89b96`; the method of the full documentation audit of 11 Dec 2026 and what it did not check: [DOCUMENTATION_AUDIT_2026-12-11.md](DOCUMENTATION_AUDIT_2026-12-11.md)).** The 27 Nov Audit 0 baseline, the 21/22 Nov audits and all session notes are historical evidence, kept but not the source of truth for current state.

Start with these documents; dated history is not a substitute for current status.

## Project status and planning

- [Canonical project status](PROJECT_STATUS.md) — current verified snapshot (rewritten in Audit 0).
- [Known issues and remaining work](KNOWN_ISSUES.md) — defects, risks, test gaps, what was not verified.
- [Real-device acceptance checklist](DEVICE_ACCEPTANCE_CHECKLIST.md) — blank, step by step, with sign-off; this template stays blank.
- [Real-device acceptance, run 1 (13 Dec 2026)](DEVICE_ACCEPTANCE_RUN_2026-12-13.md) — sections 1 to 4 on one Samsung A71 with the results, evidence and the issues found; not signed by the owner.
- [Test acceptance matrix](TEST_ACCEPTANCE_MATRIX.md) — per module: tests, results, missing coverage, acceptance criteria.
- [Documentation audit, 11 Dec 2026](DOCUMENTATION_AUDIT_2026-12-11.md) — method, limits, per-document classification, discrepancy register.
- [Audit 0 baseline](AUDIT_0_BASELINE.md) — historical: commands run and results on 27 Nov 2026.
- [Master module progress register](MODULE_PROGRESS_REGISTER.md) — all registered modules, non-registered work, branches, evidence and outstanding work.
- [22 Nov 2026 code and live Supabase audit](PROJECT_AUDIT_2026-11-22.md) — historical; live findings not re-checked.
- [21 Nov 2026 repository and live-system audit](PROJECT_AUDIT_2026-11-21.md) — historical snapshot, superseded for current state.
- [Roadmap](ROADMAP.md) — remaining work ordered by risk and dependency.
- [Changelog](CHANGELOG.md) and [project progress history](../PROJECT_PROGRESS.md) — historical milestones; older entries are not current status.

## Building and design

- [Shared module contract](MODULES.md) — required before changing code.
- [Architecture](ARCHITECTURE.md)
- [Database design](DATABASE_DESIGN.md)
- [Security model](SECURITY_MODEL.md)
- [Module facts (generated from source)](MODULE_FACTS.md) — routes, permissions, migration ranges and test counts per module.
- [Permissions reference](PERMISSIONS.md) — all 82 permission keys, role templates and where each is used.
- [Android applications](ANDROID_ARCHITECTURE.md) — Dua shell, Mail Routine and Inventory Lookup.
- [Windows application](WINDOWS_APP.md) — the desktop shell (Tauri v2): tray, auto-update, release steps, rollback.
- [Business rules](BUSINESS_RULES.md)
- [Owner decisions](DECISIONS.md)

## Operations and verification

- [Testing and verification](TESTING.md)
- [Runbook](RUNBOOK.md)
- [Restore drill: short guide](ops/restore-drill-quickstart.md) — quarterly backup restore test from a phone or a computer (first passed 15 Dec 2026).
- [Setup](SETUP.md)
- [Admin guide](ADMIN_GUIDE.md)
- [User guide](USER_GUIDE.md)

## Module specifications and progress

Each module has a brief and, where applicable, a `*.progress.md` file under [modules/](modules/). Use the progress file for detailed session evidence and handoff. Use the Master Module Progress Register for the cross-module view.

Workspace has three extra files: [workspace.next-session.md](modules/workspace.next-session.md) (start here), [workspace.design.md](modules/workspace.design.md) (design for the parts not built yet) and [workspace.progress.md](modules/workspace.progress.md) (evidence).

**Status rule:** distinguish source integrated on `main`, migration/function recorded live, tests run, real-device acceptance and owner sign-off. Never collapse them into a single “complete” label.
