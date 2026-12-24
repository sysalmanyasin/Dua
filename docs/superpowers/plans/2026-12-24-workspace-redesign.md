# Workspace Redesign Implementation Plan

> Executed natively in one session (superpowers:executing-plans), then one reviewer over the branch.

**Goal:** Redesign Workspace; workbooks open full screen.
**Architecture:** Look and layout only. A route flag `fullScreen` lets the shell hide its chrome; one new pure function gives selection totals.
**Spec:** `docs/superpowers/specs/2026-12-24-workspace-redesign-design.md`

## Global Constraints
- No database, permission, sharing, saving, formula, CSV/Excel or print change. No new third-party code.
- Tokens from `css/tokens.css`; smallest text 12 px; touch targets 40 px or more; 390 px and 1280 px, light and dark.
- `npm run verify` passes after every task.

## Review Focus
1. Leaving a sheet (Back, browser back, sign out) restores the app's menus and leaves browser full screen.
2. A whole-column selection on a large sheet must not freeze the page (totals walk stored cells, not the rectangle).
3. Toolbar menus opened from the bottom of a phone must stay on screen.
4. The keyboard on a phone must not leave the typed cell hidden.
5. A viewer (read only) sees no edit controls that look usable.

## Tasks
- [ ] **1. Selection totals.** `domain/selectionStats.js`: `selectionStats(sheet, range, calc, hiddenRows?) -> { count, numbers, sum, average }`; `range` is the grid's `{ rowIds, colIds }`; rows/columns of size 0 and filtered rows are left out; errors count but do not add. Test `tests/unit/workspace-selection-stats.test.js`.
- [ ] **2. Full screen shell.** `fullScreen: true` on `/workspace/sheet`; shell toggles `.app-shell.full-page`; CSS hides header, sidebar, crumb, sub-tabs, bottom bar. Test in `tests/unit/shell.test.js`.
- [ ] **3. Sheet screen.** New head (save state, Full screen, More), flex layout filling `100dvh`, totals in the tabs row, phone toolbar at the bottom, menus flip upward. Test `tests/unit/workspace-fullscreen-ui.test.js`.
- [ ] **4. Document list.** Ruled rows with a type word and a "More" menu; New workbook primary; stale sentence removed. Tests: `workspace-home-actions.test.js` updated.
- [ ] **5. Note page and dialogs.** Writing column, sticky toolbar, Archive/Delete under More; panel restyle.
- [ ] **6. Proof.** CSS token test, screenshots, docs, review, verify.
