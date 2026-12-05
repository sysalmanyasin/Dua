# Sales Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring all 12 Sales pages onto the Dispensary Register foundation, make Add Entry easy on a phone, and fix the hidden pinned total, without changing any Sales rule, permission or paper.

**Architecture:** Restyle in place. `css/sales.css` and `css/checklist.css` move onto tokens; paper blocks are fenced with markers and pinned by a test; the shell publishes `--stick-top` so a pinned bar sits under the page tabs; Sales UI files get small markup edits. A scratch harness outside the repo (`<scratchpad>/harness/sales.html`, `shot-sales.mjs`) renders the real pages with fixture data.

**Tech Stack:** Plain JS ES modules, CSS tokens, vitest + jsdom, Playwright (screenshots only).

**Spec:** `docs/superpowers/specs/2026-12-05-sales-redesign-design.md`

## Global Constraints

- No change to `js/modules/sales/domain/**`, `data/**`, migrations, permissions or rounding.
- Outside paper: tokens only. No hex colours, no `text-transform: uppercase`, no gradients (`color-mix` of tokens is allowed).
- Paper is frozen: every `@media print` block of `css/sales.css` and `css/checklist.css`, the `/* paper:begin */ ... /* paper:end */` regions of `css/sales.css` (the Sale Report card `.sr*`, the Sale Book `.bk-*`), and the thermal slip.
- New classes use the prefix `sl-` (Sales) or `cl-` (Check List); bare class names are global (css-class-collisions test).
- On screen a negative figure is `(1,200)` in `--danger`, a gain in a diff is `+64,792` in `--ok`; no `−` outside inputs and paper.
- Every task ends with `npm run verify` green and a commit; screenshots checked in Light and Dark at 390 and 1280 px.

## Review Focus

- The pinned Add Entry total is fully visible under the page tabs on a 390 px phone and on a 1280 px desktop where the tabs wrap to two rows.
- A day with a 9-digit total, a negative diff and a 45-character low-sale reason: no overlap or clipped figure on any Sales page.
- Dark theme: pill, chip and chart colours keep 4.5:1 on the card surface; chart series are told apart without colour alone (legend text, line dash or label).
- Sale Report paper, Sale Book preview and the thermal slip are byte-identical (pinned by test).
- Dialog and toast (shared with Manager, Closing and others) still read correctly in both themes.

---

### Task 1: Guards and `ledgerSigned`

**Files:** Modify `js/shared/format.js`, `css/sales.css` (markers only). Create `tests/unit/sales-css-tokens.test.js`, `tests/fixtures/sales-paper-blocks.css`. Extend `tests/unit/format-ledger.test.js`.

**Interfaces:** Produces `ledgerSigned(v: number | string): string`: `ledgerSigned(64792)` is `+64,792`, `ledgerSigned(-1287)` is `(1,287)`, `ledgerSigned(0)` and `ledgerSigned('x')` are `0`, `ledgerSigned(-0.4)` is `0`.

- [ ] **Step 1:** Add the `ledgerSigned` cases to `format-ledger.test.js`; run; expected FAIL (not defined). Implement on top of `settle()`; run; PASS.
- [ ] **Step 2:** Wrap the Sale Report card rules (`.sr-card` to `.sr-misc.t-zero`) and the Sale Book rules (`.bk-preview` to `.bk-foot`) in `/* paper:begin */` / `/* paper:end */` comments. Copy the regions plus all `@media print` and `@page` blocks, in file order, to `tests/fixtures/sales-paper-blocks.css`.
- [ ] **Step 3:** Write `sales-css-tokens.test.js`: (a) the extracted regions and print blocks of `css/sales.css` equal the fixture; (b) for `css/sales.css` and `css/checklist.css`, outside paper and print, no `text-transform: uppercase`, no gradient, no colour literal. An `ALLOWED` list holds both files now (their checks are skipped); Tasks 3 and 8 remove them.
- [ ] **Step 4:** `npx vitest run tests/unit/format-ledger.test.js tests/unit/sales-css-tokens.test.js` PASS. Commit `feat(format): ledgerSigned; fence Sales paper and guard Sales CSS tokens`.

### Task 2: Pinned bars sit under the page tabs (`--stick-top`)

**Files:** Modify `js/core/shell.js`, `css/shell.css`. Create `js/core/stickTop.js`, `tests/unit/stick-top.test.js`.

**Interfaces:** Produces `stickOffset({ headerHeight: number, tabsHeight: number, tabsHidden: boolean, gap?: number }): number` (header + tabs + gap when tabs are shown, else header + gap; default gap 8). The shell sets `--stick-top: <n>px` on `document.documentElement` after every route render and when the tab strip resizes (`ResizeObserver`, guarded when absent).

- [ ] **Step 1:** Test `stickOffset`: `{70, 46, false}` is 124, `{70, 90, false}` is 168, `{70, 46, true}` is 78, custom gap respected. Run; FAIL. Implement; PASS.
- [ ] **Step 2:** Shell wiring: read `.app-header` and `#subtabs` heights; set the variable; update on resize. Test with stubbed `offsetHeight` that the variable is set after a route renders (add to the existing shell test file that mounts the shell, or a new `tests/unit/shell-stick-top.test.js`).
- [ ] **Step 3:** `.card.total-card` and `.sticky-sum` use `top: var(--stick-top, 0)`; Manager's `.mg-total` inherits it. Screenshot Add Entry and Manager Petty scrolled by 900 px at 390 px: total visible under the tabs. Commit `fix(shell): pinned totals sit under the page tabs`.

### Task 3: Shared widgets on tokens

**Files:** Modify `css/sales.css` (non-paper), `js/modules/sales/ui/parts.js`. Test: `tests/unit/sales-css-tokens.test.js` (remove `css/sales.css` from `ALLOWED` at the end of Task 8, when every page is converted; until then run the guard manually).

- [ ] **Step 1:** Convert `.total-card` (and `.card.total-card`) to a ruled register total: surface background, `--border`, a double rule under, serif label in sentence case, mono tabular figure, `.pos`/`.neg` from tokens. Convert `.chip`, `.chip-warn`, `.table` (hairline rows, heavier rule under the head, sentence-case headers), `details.month/year` and `summary`, `.month-card`/`.mc-*` (sentence-case month name), `.dlg`, `.toast`, `.sticky-sum`, `.actions-bar`.
- [ ] **Step 2:** Screenshots of Index, Daily Data and a dialog in both themes at both sizes, plus Manager Petty and Closing dialogs (shared classes): no regressions.
- [ ] **Step 3:** `npm run verify`; commit `style(sales): shared widgets on the register tokens`.

### Task 4: Add Entry

**Files:** Modify `js/modules/sales/ui/entry.js`, `css/sales.css`. Test: `tests/unit/sales-entry-page.test.js`.

- [ ] **Step 1:** Failing tests: the total bar labels read "Total sale" and "Diff" (sentence case); `#pv-diff` shows `+14,803` for a gain and `(1,287)` with class `neg` for a loss, updating while typing; money fields sit in a `.fields.sl-fields` grid.
- [ ] **Step 2:** Implement: `ledgerSigned` for the diff; the date card, pull card, section cards and Summary on tokens; `.sl-fields` is two columns from 340 px up with labels above and right-aligned mono inputs (40 px minimum height, 16 px font so iOS does not zoom); "(deducts)" hint in `--attention-text`; recent entries as ruled rows.
- [ ] **Step 3:** Screenshots at 390 px scrolled mid-page in both themes; run the tests; commit `style(sales): Add Entry two-column fields and readable pinned total`.

### Task 5: Dashboard

**Files:** Modify `js/modules/sales/ui/dashboard.js`, `css/sales.css` (Cover and Dashboard sections), `tests/unit/dashboard-page.test.js`.

- [ ] **Step 1:** Failing tests: no `▲`/`▼` glyph in the page; a negative change is written `(4.6%)` in `neg`; labels such as "December 2026 so far" are sentence case in markup; the cumulative banner has class `sl-lifetime` and no `home-lifetime-orbit` elements.
- [ ] **Step 2:** Implement: the banner flat (surface, double rule, serif line, mono figure; no glow, no orbits, no gradient); KPI cards as ruled ledger tiles (label above in muted sentence case, figure in mono); insights with one left rule colour per meaning (teal info, amber attention, red short); race bar flat; tables ruled; heat map from `color-mix` of `--primary`. Chart colours read the tokens at draw time (`getComputedStyle`): primary for the main series, `--text-muted` and `--border` for the rest, `--attention` and `--danger` only for target and shortfall; line series differ by dash too; redraw on theme change.
- [ ] **Step 3:** Screenshots in both themes at both sizes; run `tests/unit/dashboard-page.test.js`; commit `style(sales): dashboard in the register look`.

### Task 6: Index, Daily Data, Diff Report, Cash to Deposit, Last Day

**Files:** Modify `js/modules/sales/ui/{index,data,diff,deposit,yesterday}.js`, `css/sales.css`. Tests: add `tests/unit/sales-lists.test.js`.

- [ ] **Step 1:** Failing tests: Index month card shows the month name in sentence case, "Diff" with `ledgerSigned`, growth as `+15.4%` or `(7.8%)` without arrows, and "On target" only where the target is missed or met (no "100% of target" repeated on every card); Daily Data month row puts the day count beside the name; Deposit shows the selection total as a pinned ruled bar under the tabs with a Breakdown button; Last Day uses the register total.
- [ ] **Step 2:** Implement; two-line month cards on a phone (name and total, then diff and growth); Deposit as ruled rows with a 44 px check target.
- [ ] **Step 3:** Screenshots; tests; commit `style(sales): index, daily data, diff, deposit, last day`.

### Task 7: Sale Report screen, Sale Book controls, Targets, Manage Fields

**Files:** Modify `js/modules/sales/ui/{saleReport,reports,targets,fields}.js`, `css/sales.css` (outside paper). Tests: `sale-report-page`, `sales-reports-page`, `fields-targets`.

- [ ] **Step 1:** Failing tests: the target box (`.kpbar`, `.tg-*`) reads "13% achieved" with a flat bar in `--danger`, `--attention` or `--ok` by meaning; the Sale Report paper markup (`#sr-card`) is unchanged (existing tests stay green, plus a snapshot of its text); Manage Fields rows on tokens.
- [ ] **Step 2:** Implement; Print/Copy/Send as one primary and two secondary buttons that do not wrap awkwardly at 390 px.
- [ ] **Step 3:** Screenshots; tests; commit `style(sales): sale report screen, sale book controls, targets, fields`.

### Task 8: Daily Check List

**Files:** Modify `js/modules/sales/ui/checklist.js`, `css/checklist.css` (outside print). Tests: `checklist-page`.

- [ ] **Step 1:** Failing tests: section headings and labels in sentence case in markup; progress shows "7 of 10 sections complete" with a flat bar; the snapshot bar at the bottom stays reachable.
- [ ] **Step 2:** Implement: section cards as ruled ledger cards with a numbered rail only where the sections are a sequence (they are); computed fields read as read-only figures; `css/checklist.css` converted to tokens; remove `css/sales.css` and `css/checklist.css` from `ALLOWED`.
- [ ] **Step 3:** `npm run verify`; screenshots; commit `style(sales): daily check list; Sales CSS fully on tokens`.

### Task 9: Close-out

**Files:** Modify `docs/modules/sales.progress.md`, `docs/CHANGELOG.md`, `docs/modules/DESIGN_SYSTEM.md` (`ledgerSigned`, `--stick-top`).

- [ ] **Step 1:** `ALLOWED` is empty; `npm run verify` exit 0.
- [ ] **Step 2:** Final screenshots of all 12 pages, Light and Dark, 390 and 1280 px; list anything still rough in the CHANGELOG entry.
- [ ] **Step 3:** Commit `docs(sales): redesign close-out`; push; confirm the remote head equals the local head.
