# Tools — module brief

> **Reading this file (11 Dec 2026):** status lines and counts in this document are dated snapshots (most are from 22 Nov 2026) and are **not** kept current. For what the code contains now (routes, permissions, migration ranges, tests) see [MODULE_FACTS.md](../MODULE_FACTS.md); for what is deployed, tested or accepted see [PROJECT_STATUS.md](../PROJECT_STATUS.md) and [TEST_ACCEPTANCE_MATRIX.md](../TEST_ACCEPTANCE_MATRIX.md).

**Purpose:** give the owner a permission-gated operational overview of notifications, encrypted database backups and the Inventory feed.

## Current implementation

- Registered module id: `tools`; route: `/tools`; manifest permission: `tools.view` (owner only).
- The page reads the `tools_overview()` RPC and presents backup freshness/failure state, last restore-drill status, recent backup records, Inventory feed health and recent notifications.
- The owner can acknowledge pending/failed notifications through `notifications_ack`.
- Backup and notification execution is performed by GitHub Actions, Supabase Edge Functions and scheduled database jobs; the Tools page is a monitoring/acknowledgement surface, not a manual restore console.
- The domain helpers classify backup status (30-hour freshness threshold), restore-drill status (100-day reminder), Inventory feed status (3-hour threshold) and notification state.

## Code ownership

- `js/modules/tools/manifest.js`: route and owner permission metadata.
- `js/modules/tools/domain/tools.js`: pure status/age rules.
- `js/modules/tools/data/api.js`: `tools_overview` and `notifications_ack` calls.
- `js/modules/tools/ui/page.js`: the page. It draws the frame once and redraws only the status parts, so an acknowledge never wipes typed text or closes an open fold.
- `js/modules/tools/ui/overview.js`: the verdict and the four status lines, worked out only from the domain rules and the server's counts (no score, no new threshold). A part that has not reported reads "Not recorded", never healthy.
- `js/modules/tools/ui/menuLayout.js`: the menu layout editor (unchanged in what it does; shown only with `settings.manage`).
- `css/tools.css`: page classes use the `tc-` prefix under a `.tc` root; the editor's keep `tl-`. Shared tokens only.
- `tests/unit/tools.test.js`: status-rule tests.
- Backup workflow, notification Edge Function, cron/Vault configuration and restore tooling are documented in [RUNBOOK](../RUNBOOK.md).

## Visual structure (15 Dec 2026, branch `redesign/tools`)

Hero, then a verdict sentence naming the worst problem with a 3 px status rule, then four ruled lines (Backup, Restore test, Inventory feed, Alerts) that jump to their sections, then Backups, Inventory feed and Alerts (two columns from 900 px), then Menu layout and Change password as closed folds. Every state is a word plus a mark (✓ ! ✕). Uses `hero()`, `sectionLabel()`, `.status-word`, `.note-*`, `.card`, `.btn`. All targets are 44 px. Backup history shows the newest 3 records and folds the rest; alerts keep "3 newest, older folded". Existing functionality, thresholds, acknowledgement rules and the password flow are unchanged. One rule changed: a failed restore test newer than the last good one now shows as failed.

**Limits that remain:** a failed restore test is only seen while it is among the 10 newest `backup_log` records the server sends (a daily backup adds one a day), so it can drop out of view after about 10 days; fixing that needs a `tools_overview()` change. Ages are as of "Checked at"; the page does not refresh itself. Unsaved menu edits survive redraws, not leaving the page. Only 20 alerts and 10 records are sent.

## Security and operational boundaries

- `tools_overview()` returns no data without the required owner/MFA authorization; the UI must not become a substitute for database authorization.
- Notification delivery secrets and backup credentials remain in GitHub environment secrets, Supabase Edge Function secrets or Vault, never in source or browser code.
- A local restore test and a successful upload checksum do not prove that a real encrypted Drive backup can be restored into a separate Supabase project.

## Remaining work

- Perform and record a real encrypted Drive restore into a separate empty Supabase project.
- Verify restored data counts, migration registry, RLS, grants, policies, users and function permissions.
- Continue monitoring scheduled backup success, alert delivery and Inventory feed health.

See [Tools progress](tools.progress.md), [Runbook](../RUNBOOK.md) and [Master Module Progress Register](../MODULE_PROGRESS_REGISTER.md).
