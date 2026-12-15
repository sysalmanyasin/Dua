# Tools — progress

Updated: 22 November 2026  
Status: integrated operations module on `main`.

## Implemented source and operations

The Tools manifest registers the owner-facing operations page for alerts, backup status and feed health. The repository contains the daily encrypted backup workflow, notification/operations functions and restore-test tooling. The live project has the `notify-ntfy` Edge Function active (v12); backup scheduling and monitoring are documented in `docs/RUNBOOK.md`.

## Redesign (15 Dec 2026, branch `redesign/tools`, not yet merged)

Operational control centre in the Dispensary Register: verdict, four status lines, ruled backup and alert records, closed folds for menu layout and password. Spec `docs/superpowers/specs/2026-12-15-tools-redesign-design.md`. Checked in a stub-data browser harness at 390 and 1280 px, light and dark, plus a read-only code review; not tried on a real phone.

## Remaining

- Restore a real encrypted Drive backup into a separate empty Supabase project using the documented restore procedure.
- Record the restore drill result and verify row counts, hashes, migration registry, users, RLS, grants, policies and function permissions.
- Continue monitoring daily backup success and alert delivery; keep the backup environment restricted to `main`.

## Verification boundary

The documented local 39/39 restore round trip and upload checksum do not prove a real Drive-to-Supabase restore. That drill remains open.
