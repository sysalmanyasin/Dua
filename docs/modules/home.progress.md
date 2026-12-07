# Home 2.0 — implementation progress

> **Current status (21 Nov 2026):** Home 2.0 is integrated on `main`; latest verified CI run #444 and Pages deployment #244 succeeded on commit `18283f1`. It uses existing permission-filtered summaries and adds no migration. Real-device owner acceptance remains.

> **30 Nov 2026 note:** the Home 2.0 helpers `buildDailyProgress`, `buildQuickActions` and `searchPages` were unused since Home 3.0 and were removed from `js/modules/home/domain/cover.js` together with `tests/unit/home-command-centre.test.js`. The "Needs attention" list (`buildAttention`) covers daily progress. This file stays as history.

**Branch:** `main`  
**Scope:** Replace the existing Home page in place. No new module, database migration, business table, or dependency.

## Implemented

- Responsive navy/blue welcome panel with the signed-in person's greeting, branch and Pakistan business date.
- Branded all-time cumulative-sales hero above the snapshot cards. It reads `v_monthly_full` only for `sales.view_history`, includes monthly-only history without double-counting, and totals from April 2020 through the current Pakistan month. A failed history read hides only the hero.
- Business snapshot from the existing `cover_summary()` RPC; the database remains the authority for which sales figures are returned.
- Inventory snapshot from `inventory_cover_summary()`, requested only when the person has `inventory.view`.
- Navigation search is not duplicated on Home; global navigation is the primary route to modules.
- Module exploration moved into the persistent, permission-filtered application navigation.
- Daily progress based only on checklist and sales facts returned by the existing summary.
- Existing attention signals, with action links gated by the permissions needed for their destination.
- Per-device favourites, capped at 12 and revalidated against the current user's accessible routes.
- Home-specific responsive styles, light/dark token support and service-worker precaching.

## Permission and data boundaries

- Home receives the same `modules` list already filtered by `resolveModules()`; it does not import or enumerate other module manifests itself.
- Favourite links are built only from those filtered routes.
- Sales snapshot values are never computed from raw tables in the browser. `cover_summary()` controls sales fields by permission.
- Stock summary is not requested without `inventory.view`.
- Owner notifications are not requested without `notifications.view`; the review shortcut is shown only when both `notifications.view` and `tools.view` are present.
- Missing-sales actions require `sales.enter` or `sales.edit`; checklist links require checklist access.
- No raw `activity_log` query, staff record query, new database permission, or database migration was added.

## Deliberately not fabricated

The current Home data contracts do not provide a permission-safe business activity feed or a verified branch-operational-status signal. Therefore, a Recent Activity feed and an online/open business status indicator are not displayed. Adding those requires an explicit, permission-checked data contract; the Home page must not read the raw audit log or invent status.

Favourites are stored on the current device, not synchronized between devices. Recently visited pages are not yet recorded; this redesign keeps the Home focused on business information rather than module discovery.

## Verification

- Home-specific unit coverage exercises navigation helpers, search, daily progress, staff-only summary presentation, favourites and alert-link permissions.
- No Home schema or business-logic migration was added.
- Repository-wide CI run #401 passed app, database and functions jobs on main commit 96694979; Pages deployment #226 succeeded on the same commit.
- Real-device owner acceptance remains outstanding, especially checking layout and permission-filtered shortcuts with different staff permission sets.

The older 19 Nov paragraph was a historical pre-release note and is superseded by the 21 Nov CI result above.

## Operations redesign, Stage 2a (22 Nov 2026; migrations applied live, merged to `main`)

Owner-only additions, shown only when the person holds `ops.view` (admins at the second factor; no role preset carries it):
- **Action Centre** (after the snapshots): issues computed live by `ops_action_items()` from each module's own data and the Owner's rules in `ops_rules`. Priority and area filters; each issue shows priority, responsible person, explanation and an Open link to the module where it is fixed. There is no dismiss button: an issue clears only when its condition clears.
- **Recent Activity** (before Favourites): the latest 10 events from the categories the Owner has switched on (default: closing drafts and closing completed), read through Closing's own feed function. The audit log is never read or changed.
- **Shared refresh** (`js/shared/refresh.js`): loads on open, every 60 seconds while visible, when the tab returns and when the phone is back online; manual Refresh button; shows the last successful update time; keeps the last good data and warns it may be out of date when a refresh fails; stops by itself when the page is replaced.
- Database: `0219` (Closing-owned read functions), `0700` (rules, categories, permissions), `0701` (the two read functions). Procedure and rollback: `docs/ops/f8-stage2-apply-and-rollback.md`.

Not in 2a (still planned): the Staff dashboard variant, Business Intelligence periods (7/30/90 days), Staff & Team Overview (needs Task Master), real-time updates for important events, Owner screens to edit the rules, and the "full activity history" link.

## Operations redesign, Stage 2b (22 Nov 2026; migrations applied live and merged 23 Nov 2026)

- **Business Intelligence** (Owner, between Action Centre and Recent Activity): Sales, Transactions, Inventory health (now) and Operations for 7, 30 or 90 days (default 30), compared with the previous period of the same length using the average per entered day. Says "No earlier period to compare with" and "few days recorded" instead of showing a misleading percentage. Trend bars have a text alternative. Figures come from `ops_bi_summary()` (0702); detailed financial analysis stays in Sales and Reports.
- **Staff sections** (people without `ops.view`): My Payroll (own closed payslips, read only, needs `payroll.view_own`, which the owner grants per person) and My Recent Activity (own closings, through Closing's own `closing_my_recent`). My Work Snapshot, My Tasks, My Attendance and My Reminders arrive with Task Master and the Android app; nothing is shown in their place.
- **Realtime for important events:** a closing being saved or submitted refreshes the Owner's lists within about 1.5 seconds; the 60-second timer covers everything else; a realtime failure is silent and harmless.
- **Partial failures:** each list keeps its last good content, marked stale with a warning, when only that list fails to refresh.
- Database: `0220_closing_ops_period`, `0702_ops_bi_summary`, `0109_mgmt_my_payslips` (applied live 23 Nov 2026: `docs/ops/f9-stage2b-apply-and-rollback.md`). The Manager exposure guard test (`0199`) now lists `mgmt_my_payslips` as an intentionally browser-callable function.
- **Latest closing summary (27 Nov 2026, Owner only):** a card above the Action Centre with the latest submitted closing's Carried CC, Total Deposits, Book Bills, Manual Returns and MEDIQ Collected. Book Bills, Manual Returns and MEDIQ are added up since the last Final Closing (the Final's own figures included, as on the Final page); a Final as the latest closing shows only its own. Database: `0227_closing_ops_summary` (Closing's internal read) and `0704_ops_closing_summary` (Owner door, `ops.view`). Own realtime channel `home-closing-summary`; keeps the last figures if a refresh fails.

## Home restyle, Dispensary Register (7 Dec 2026; branch `redesign/dispensary-register`; web only, no database change)

What changed (appearance and wording only; every figure, rule, permission and feature is kept):
- **One ruled sheet** holds the money sections: takings, the latest closing summary, stock and business intelligence. A sheet with nothing on it is not drawn (a person with less access gets a smaller sheet, never an empty frame).
- **Takings as a ledger total:** the day's figure has a hairline above and a `4px double` rule below. Hero gradient cards, rings and the rise animation are gone. Changes read `+64,792 vs COMP` / `(24,977) vs COMP` and `+58.6%` / `(7.8%)`; a change that rounds to nothing is plain `0`. Amounts on Home read `₨ 614,758`, a loss `(₨ 48,210)`. No arrows, no minus signs, no coloured dots on the money figures. A 9-digit figure steps down one size (`is-long`) so it fits a 390 px phone.
- **Needs attention and the Action Centre** are a ledger list: a square marker and the severity word in the status colour, the wording, the Open button on the right. No tinted rows and no left bars.
- **Business intelligence:** three panels (Sales, Transactions, Operations; Inventory health stays hidden because the stock row repeats it) in a row on a wide screen and one column on a phone; trend bars on a hairline baseline; wording without arrows ("20% above the previous 30 days").
- **Messages, My work, My tasks, Staff and team:** an unread dot with the time on the right; a ruled strip of numbers (Overdue red only above zero); ledger-row tasks; the team table is a right-aligned grid that fits 390 px, with the completion rate as a percentage over "3 of 4 on time" (`rateParts`). The heading reads "Staff and team".
- **Tokens only:** `css/home.css` has no colour literal, no fade, no all-caps label and no per-area `--h-*` variable; `tests/unit/home-css-tokens.test.js` has an empty allow-list. A legacy rule in `responsive-fixes.css` that squeezed the takings into two columns on a phone was removed.
- **Kept on purpose:** `rateText` in Tasks (the Tasks page still uses its one-line wording), every realtime channel, refresh behaviour and permission gate.

Tests: `home-look` (CSS read as text: each selector defined once, ledger device, no tints, scoped selectors), `home-figures` (`homeMoney`, `pctChange`, `figureClass`), `home-sheet-page`, `shell-notice-position`, and updated `home-closing-summary`, `home-bi`, `home-bi-page`, `home-staff`, `home-tasks-sections`, `home-messages`, `cover`, `theme-system`.

Rulings made while building are in the final message of the session that built this and in `docs/superpowers/plans/2026-12-06-home-redesign.md`'s review focus.

