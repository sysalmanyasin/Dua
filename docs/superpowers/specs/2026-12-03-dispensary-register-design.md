# Dispensary Register: frontend redesign

Status: draft for owner approval. Owner: Kanwal. Branches: an integration branch `redesign/dispensary-register`, with `foundation/design-system` and then one `module/<id>` branch per module merging into it.

## Intent

Dua is used at a pharmacy counter on Android phones (shift closing, sales entry, counting, emergency billing) and at a desk on desktop (payroll, ledgers, audits). The frontend works but is uneven: 24 stylesheets (12,755 lines) built on a generic teal-gradient look, with each module drifting from the shared tokens. The owner wants one premium, consistent, pharmacy-specific interface that is fast under counter pressure and avoids the generic dashboard look.

## Goals

- One design system that every module uses, so a change to a token or component reaches all 15 modules.
- A look drawn from pharmacy paper: the register book, the dispensing label, the shelf-edge tag. Called "Dispensary Register".
- Money and quantities read like a ledger: right-aligned mono figures, horizontal rules, negatives as `(1,200) ▼` in red.
- Phone first: a bottom navigation bar on Android, one-handed counting and entry, 44px touch targets, no horizontal page scroll.
- Light, dark and system themes, chosen with a setting that is saved in the user's preferences. Dark is designed, not inverted.
- Grouped navigation that the owner can rename, add to and reorder from the Tools page, with sub-tabs grouped for the long modules (Sales 11 tabs, Closing 12, Manager 12, Audit 12).

## Non-goals

- No change to business logic, existing Supabase calls, RPCs, permissions, routes, route paths or stored data. The one database addition is the `nav_layout` settings row for the customisable menu.
- No framework, no build step, no new third-party dependency, no new CDN (CSP stays `'self'`).
- No new features. Where an item looks like a feature (a nav group, a dark toggle) it is requested by the owner and listed here.

## Anti-goals (a failure even if it works)

- Gradient hero banners, watermark logos, concentric rings, a gradient wash behind a big number.
- A small tracked uppercase heading on every card.
- Identical rounded cards with the same soft shadow everywhere.
- Colour as the only carrier of status.
- A prettier shell that leaves the modules looking old.

## Constraints (from `docs/MODULES.md` and the repo)

- Plain ES modules and the `html` template tag. Class names must not collide across modules (`tests/unit/css-class-collisions.test.js`). The status bar has its own CSS test.
- Foundation-owned files (`css/tokens.css`, `css/base.css`, `css/components.css`, `css/fonts.css`, `js/core/**`, `js/shared/**`) may be edited in this work, as authorised by the owner on 2026-12-02. Foundation changes go first and on their own branch.
- Fonts must be vendored. Inter, IBM Plex Mono and Caladea are already vendored, so no new font files are added.
- A new stylesheet or file must be added to the service worker precache list and the stylesheet link order in `index.html`.
- Page rules from `MODULES.md` §4.2 stay: touch targets at least 44px, text at least 0.8rem, status never colour-only.
- `npm run verify` must pass on every branch (lint, format, 4,203 tests, secrets, vendor check).

## Approaches considered

| Approach                                                                                                                            | Trade-off                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Restyle each module on top of the old tokens.                                                                                    | Safest, but the 150 local custom properties and the patch layers stay, so the app stays inconsistent.                                                            |
| **B. Rebuild the Foundation layer first (tokens, base, components, shell), keep old token names as aliases, then migrate modules.** | **Chosen.** One system, and modules keep working during the migration. Costs a larger first change and needs the alias layer removed at the end.                 |
| C. Add a new override stylesheet loaded last.                                                                                       | Fast, but it adds a third patch layer on top of `responsive-fixes.css` and `table-clarity.css`. Rejected because it repeats the cascade-order problem it should fix. |

Decision: B, made by the owner when authorising Foundation changes.

## Design system

### Colour (names and light values; dark values in brackets)

| Name         | Light     | Dark      | Use                                                    |
| ------------ | --------- | --------- | ------------------------------------------------------ |
| Ink          | `#0F2A2B` | `#E6EFEE` | Text and the sidebar surface (light) or text (dark)    |
| Shelf        | `#EDF1F0` | `#0B1617` | Page background                                        |
| Counter      | `#FFFFFF` | `#122123` | Cards and panels                                       |
| Edge         | `#D5DEDC` | `#26403F` | Hairlines and ledger rules                             |
| Dua teal     | `#0B7F86` | `#3DD6BF` | Brand, primary action, links (dark value used as text) |
| Signal amber | `#E8A317` | `#F2B84B` | Only for "needs attention"                             |
| Rx red       | `#C0392B` | `#F97066` | Cash differences, errors, destructive actions          |
| Ledger green | `#1E7B4F` | `#4CC38A` | Confirmed and balanced                                 |

These are starting values. Every text and surface pair is checked in a script against 4.5:1 (text) and 3:1 (borders and icons) in both themes before a module is migrated. Values that fail are adjusted, not kept.

### Type

- Inter: interface text.
- Caladea Bold: page titles and section headings. A deliberate choice for a printed-register voice; it is the plainest of the three, so it is judged on screenshots and can be dropped for Inter if it looks weak.
- IBM Plex Mono with tabular figures: every money and quantity value.
- Scale of 8 steps, body at least 1rem on phones. Section labels are sentence case, not tracked uppercase.

### Shape and space

- Three radii: 4, 8, 14px. Two surface levels: flat panel (rule only) and raised card (one shadow).
- 4px spacing grid. Three breakpoints: 640, 900 and 1200px.

### Components

Page header (title, one context line, primary action), panel and card, stat (figure, label, change with a symbol), ledger table, status tag (word plus coloured edge), field and form layout with a sticky action bar on phones, empty state, dialog and bottom sheet, segmented tabs, list row. Each is documented in `docs/modules/DESIGN_SYSTEM.md` with its class names, which the collision test protects.

### Theme

`Light`, `Dark`, `System` setting, saved in the user's preferences (`js/core/prefs.js`) and applied as `data-theme` on `<html>` before first paint to avoid a flash. System follows the phone. Charts read their colours from the tokens.

## Navigation (owner to correct)

Current sidebar: 14 items in one flat list under "WORKSPACE", two extra links (Attendance, Team), and Inbox reached from the bell. Closing and Manager share the same order number.

Proposed groups (all permission-aware, so a person sees only the modules and tabs they may open):

| Group          | Contents                                                          |
| -------------- | ----------------------------------------------------------------- |
| Today          | Home, Tasks (My Tasks, Team), Inbox (bell)                        |
| Sell           | Sales, Candela Sales, Emergency Billing, Invoice Desk             |
| Stock          | Inventory, STR, Audit                                             |
| Money & People | Closing, Manager (Staff, Attendance, Credit, Salary, Petty Cash)  |
| Admin & Tools  | Dua Workspace, Users & Access, Tools                              |

Android bottom bar: four slots plus "More" (opens a sheet with all groups). Proposed slots in priority order: Home, Sales, Closing, Inventory. Each slot appears only if the person may open that module; a slot that is hidden is replaced by the next module they may open.

Proposed sub-tab grouping (labels only; routes and permissions unchanged):

- Sales: Daily (Dashboard, Add Entry, Daily Check List, Cash to Deposit) · Reports (Index, Sale Report, Sale Book, Diff Report, Daily Data, Last Day) · Setup (Targets, Manage Fields)
- Closing: Shift (Closing, Closing Ledger, Saved closing, Bill Number Sheet) · Books (Credit Ledger, Misc Ledger, Closing Book, CC / RBD / MEDIQ history) · Control (Review, Closing settings)
- Manager: People (Overview, Staff Registry, Attendance) · Pay (Salary, Generic Sheet, Incentive, Petty Cash) · Ledgers (Staff Credit, Credit Inbox, Expenses, Jazz Cash, Misc Sections, Reports)
- Inventory: Look up (Overview, Stock Ledger) · Decide (Reorder, Excess Working, Health) · Maintain (Deactivated, Sync)
- Audit: Do (Counting, Individual Audit, Barcodes, Expiry tracking) · Manage (Audits, Individual audits, Templates, Tools, Team access) · Results (Reports). Overview stays first and ungrouped.

Implementation: an optional `group` label on a route in the manifest, read by `js/core/shell.js`. A route without it behaves as today.

### Customisable menu layout (Tools page)

The groups, group names, sub-tab groups and bottom-bar slots above are only the defaults, kept in code (`js/shared/navLayout.js`). The owner changes them in a new "Menu layout" section on the Tools page.

- Can change: rename a group; add a group (up to 8); move a module to another group and reorder; add, rename and reorder sub-tab groups inside a module and move tabs between them; choose the four bottom-bar slots; reset everything to the defaults. One layout applies to everyone; per-role layouts are not included.
- Cannot change: what a person may open. Permissions are applied after the layout, so a tab without permission stays hidden whatever the layout says, and a layout cannot create a route. Module and tab titles are not renamed here.
- Storage: one new row, `nav_layout`, in the existing `settings` table. It is versioned JSON, readable by all signed-in staff (`staff_visible`), and changed only by people with `settings.manage` through the existing `settings_set` function, which already records who, when, old value, new value and a reason. This needs one new migration that only inserts the row. No table, function or policy changes. The live site currently uses the staging database, so the migration is written and tested here and applied by the owner when ready. Until it is applied the app uses the defaults.
- Loading: the shell reads the setting once after sign-in and keeps a copy on the device, so the menu draws at once and still works offline (Emergency Billing). A saved layout that fails validation is ignored in favour of the defaults.
- Safety: names are trimmed plain text, at most 24 characters. Unknown module ids and tab paths are dropped. Anything the layout leaves out (for example a module added in a later release) appears in a "More" group, or, for a tab, first among the tabs without a group label, so nothing can disappear.
- Editor: works on a phone, with up, down and "Move to" buttons as well as drag, and a live preview of the sidebar and the bottom bar. Saving asks for a short reason (pre-filled with "Menu layout changed"), because `settings_set` requires one.

## Order of work

1. Screenshot harness and baselines (kept outside the repo): every route, phone and desktop, light and dark, with stubbed network and a fake signed-in owner.
2. Foundation: tokens with aliases, base, components, theme setting, shell, grouped navigation, bottom bar, design system doc.
3. Home and Sales, then Closing, then Emergency Billing and Invoice Desk (the counter workflows).
4. Inventory, STR, Audit.
5. Manager, Candela Sales, Workspace, Tasks, Inbox, Tools, Access.
6. Remove the alias layer and the patch stylesheets; dark and print pass; final full check.

## Verification

- `npm run verify` on every branch.
- Screenshots compared with the baselines for every route after each module, in four combinations (phone or desktop, light or dark), plus a check that nothing scrolls sideways at 360px.
- A script that lists any hex colour left in a migrated module stylesheet outside the token files.
- Manual checks the owner does on a real Android phone are listed at the end of each module branch.

## Risks

- Rewriting about 12,000 lines of CSS with no existing visual tests. Mitigation: harness first, alias layer, one module per branch.
- The fake-session harness depends on the shape of `my_context` and RPC replies; pages that need richer data show empty states until fixtures are added.
- The bottom bar and grouped sidebar change where things are. Mitigation: the owner approves the groups before the shell changes.
- Caladea may look plain. Mitigation: judged on screenshots.

## Left to the builder

File-level decomposition of the stylesheets, exact class names (checked by the collision test), the contrast script, animation details (one short motion for a bottom sheet opening; nothing on page load), and the fixture data for the harness.

## Calls made by the builder (owner to check)

- Theme: `tokens.css` already follows the phone's dark setting and honours `data-theme`, and `tests/unit/theme-system.test.js` pins that. Nothing sets `data-theme` yet and `js/core/prefs.js` stores preferences on the server only. So the choice is also kept in `localStorage` (`dua.theme`), read by a small file `js/theme-boot.js` loaded in `<head>` (CSP allows scripts from `'self'` only) and added to the service worker precache. The key is added to `KEEP_ON_SIGN_OUT` so the sign-in screen uses it. The saved server preference wins after sign-in. The `theme-color` meta tag and the Android status bar follow the choice.
- Tests that pin the old look (teal gradient tokens, the Home hero, `--navy-*` aliases) may be updated or replaced when the new design intentionally changes them. Each such change is listed in the commit message. No test that pins behaviour, permissions or data is weakened or deleted.
- The `(1,200) ▼` format applies to figures on screen, through one shared formatter in `js/shared/format.js`. CSV, XLSX, PDF, email, print and stored data keep their current format, because people reconcile against them. The `▼` shows in tables and stat figures, not in inputs, chart axes or tooltips.
- Print and customer-facing paper (the Invoice Desk paper, the Emergency Billing 80mm slip, PDF and XLSX exports) keep their current look. They are checked only to confirm the new tokens, fonts and dark theme do not reach them.
- The bottom bar shows at 640px wide and below, on any phone browser, installed web app or Android app. From 640px to 900px the sidebar is a slim icon rail. Above 900px it is the full grouped sidebar. No native detection is needed.
- Screenshots are judged by the owner and me reading side-by-side sheets (old and new) per module, plus automated checks for sideways scroll, page errors, empty pages and contrast. The harness uses the Playwright already installed in this workspace and adds nothing to the repo.
- If a bottom-bar slot is hidden for a person, the next module they may open takes its place.

## Open questions for the owner

Decided by the owner on 2026-12-03:

- **Release:** a long-lived branch `redesign/dispensary-register`. Every foundation and module branch merges into it. It goes to `main` in two steps: first the shell with the counter modules (Home, Sales, Closing, Emergency Billing, Invoice Desk), then the rest.
- **Menu layout** is customisable from the Tools page, as described above.

Still open:

1. Are the default groups right? Because the owner can change them later, they only need to be a good start. Which modules belong elsewhere?
2. Are the four default bottom-bar slots (Home, Sales, Closing, Inventory) right for the people who use phones?
3. Should the editor also let the owner hide a module or tab from the menu for everyone, or only arrange and rename? (Hiding is the existing `modules_disabled` setting; the proposal is arrange and rename only.)
4. May I add the `nav_layout` migration file to the repo now, without applying it to the live database?
