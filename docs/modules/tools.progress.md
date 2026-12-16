# Tools — progress

Updated: 15 December 2026 (restore drill)  
Status: integrated operations module on `main`.

## Implemented source and operations

The Tools manifest registers the owner-facing operations page for alerts, backup status and feed health. The repository contains the daily encrypted backup workflow, notification/operations functions and restore-test tooling. The live project has the `notify-ntfy` Edge Function active (v12); backup scheduling and monitoring are documented in `docs/RUNBOOK.md`.

## Redesign (15 Dec 2026, branch `redesign/tools`, not yet merged)

Operational control centre in the Dispensary Register: verdict, four status lines, ruled backup and alert records, closed folds for menu layout and password. Spec `docs/superpowers/specs/2026-12-15-tools-redesign-design.md`. Checked in a stub-data browser harness at 390 and 1280 px, light and dark, plus a read-only code review; not tried on a real phone.

## Remaining

- Repeat the restore test at least every quarter (next by 15 Mar 2027); the one-tap button on the Tools tab passed on 16 Dec 2026 (the first real drill, by hand, passed on 15 Dec 2026). A monthly reminder is set in the owner's calendar.
- Fix the ops report secret (KI-22) so a drill can be recorded through `notify-push` instead of the SQL fallback.
- Continue monitoring daily backup success and alert delivery; keep the backup environment restricted to `main`.

## Verification boundary

The real Drive-to-Supabase restore drill passed on 15 Dec 2026 (`RESTORE VERIFIED`, recorded in `backup_log`). Evidence is the owner's terminal output, not an automated test; the script fixes made that day have not yet run end to end.
