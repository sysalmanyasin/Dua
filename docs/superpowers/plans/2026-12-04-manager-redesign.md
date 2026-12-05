# Manager Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring all 12 Manager pages onto the Dispensary Register foundation without changing any money rule, permission or behaviour.

**Architecture:** Restyle in place. `css/manager.css` and `css/manager-dashboard.css` are rewritten onto the shared tokens; Manager UI files get small markup edits only; one shared formatter is added for parenthesised negatives. A scratch harness (outside the repo) renders the real pages with fixture data for visual checks.

**Tech Stack:** Plain JS ES modules, CSS tokens, vitest + jsdom, Playwright (screenshots only).

**Spec:** `docs/superpowers/specs/2026-12-04-manager-redesign-design.md`

## Global Constraints

- No change to `js/modules/manager/domain/**`, `data/**`, migrations, permissions, rates or rounding.
- Module CSS: tokens only. No hex colours, no `text-transform: uppercase`, no gradients (`color-mix` of tokens is allowed).
- Keep class names `mg-*`, `md-*`, `at-*`, `rpt-*`; add new ones with the same prefixes.
- Printed output (`@media print` blocks, `.payslip-*`, `.rpt-*` print rules) is frozen.
- Sheet grids stay grids on phones (owner decision 4 Dec): pinned `#` and name columns, horizontal scroll.
- Negative money on screen: `(1,200)` in `--danger`. Typed input values are not reformatted.
- Every task ends with `npm run verify` green and a commit; screenshots checked in Light and Dark at 390 and 1280 px.

## Review Focus

- A negative amount must never show a minus sign on screen outside an input; zero shows `0` in normal colour.
- Last-column input focused inside a scrolled grid on a 390 px phone: ring fully visible, not hidden under the sticky name column.
- Dark theme: disabled and read-only grid cells keep 4.5:1; red and green stay readable on the card surface.
- Print: payslip and report print rules are byte-for-byte unchanged (pinned by a test).
- 40 staff rows with a 45-character name and `99,999,999` amounts: no overlap, no clipped totals.

---

### Task 1: Fixture harness for real Manager pages (outside the repo)

**Files:** scratch folder `<scratchpad>/harness/` only (`manager.html`, `manager.js`, `fixtures/managerApi.js`, `fixtures/attendanceApi.js`, `shot-manager.mjs`). Nothing in the repo.

**Interfaces:**
- Produces: `http://127.0.0.1:8765/manager.html?page=<route>&theme=<light|dark>` mounts the real page module from `js/modules/manager/ui/<page>.js` with `ctx.permissions` = all Manager keys; `shot-manager.mjs <outDir> <label>` writes `<label>-<page>-<phone|desk>-<light|dark>.png` for every Manager page.

- [ ] **Step 1:** Add an import map to `manager.html` that maps the resolved URLs `/js/modules/manager/data/api.js` and `/js/modules/manager/data/attendanceApi.js` to the fixture modules. Fixtures export every name the real files export (read the real files to list them) and return made-up data: 40 staff (one with a 45-character name), months with positive and negative nets, amounts up to 99,999,999, one reversed entry, an empty ledger.
- [ ] **Step 2:** `manager.js` loads the real manifest, finds the route, calls `(await route.load()).mount(el, { ctx, route, modules })` inside the real shell (`startShell`) with the page's `load` replaced to return the real module. No session, no network stubbing.
- [ ] **Step 3:** Run `shot-manager.mjs` for all 12 pages; view at least Dashboard, Salary, Credit and Attendance. Expected: pages render with fixture figures, no console errors.
- [ ] **Step 4:** Save the "before" set as label `m0`. No commit (nothing in the repo).

### Task 2: Parenthesised negatives and a CSS token guard

**Files:**
- Modify: `js/shared/format.js`
- Create: `tests/unit/manager-css-tokens.test.js`, `tests/unit/format-ledger.test.js`

**Interfaces:**
- Produces: `ledgerMoney(v: number | string, { symbol?: boolean } = {}): string` in `js/shared/format.js`. `ledgerMoney(-1200)` returns `(1,200)`; `ledgerMoney(1200)` returns `1,200`; `ledgerMoney(0)` returns `0`; `ledgerMoney('x')` returns `0`; with `symbol: true` the value is prefixed `₨` inside the parentheses: `(₨1,200)`.
- Produces: `moneyClass(v): 'neg' | ''` returns `neg` for a negative number.

- [ ] **Step 1:** Write `format-ledger.test.js` with the five cases above plus `-0.4` (rounds to `0`, no parentheses) and `1234567.6` (rounds to `1,234,568`).
- [ ] **Step 2:** Run `npx vitest run tests/unit/format-ledger.test.js`; expected FAIL (not defined).
- [ ] **Step 3:** Implement both functions on top of the existing `money()`; whole rupees, same rounding as `money`.
- [ ] **Step 4:** Write `manager-css-tokens.test.js`: for `css/manager.css` and `css/manager-dashboard.css` (outside `@media print` blocks) assert there is no `text-transform: uppercase`, no `linear-gradient` and no `#rgb` / `#rrggbb` literal. Both files fail today, so the test holds an `ALLOWED` list naming the files not yet converted (initially both); a file in the list is skipped. Tasks 3 to 10 remove a file from the list when its CSS is clean (`css/manager-dashboard.css` in Task 3, `css/manager.css` in Task 10).
- [ ] **Step 5:** Run both tests; expected: format test PASS, token test PASS (both files still allowed). Commit `feat(format): parenthesised negatives; guard Manager CSS tokens`.

### Task 3: Dashboard

**Files:**
- Modify: `css/manager-dashboard.css` (rewrite), `js/modules/manager/ui/dashboard.js` (`signedMoney` uses `ledgerMoney`; labels in sentence case)
- Test: `tests/unit/dashboard-page.test.js` (update expected text only where it changes)

**Interfaces:**
- Consumes: `ledgerMoney`, `moneyClass` from Task 2.

- [ ] **Step 1:** Update `dashboard-page.test.js` to the new visible text: "Open" for "OPEN ↗", negatives as `(1,200)`; add a test that a negative ledger total has class `neg` and no `−` character. Run; expected FAIL.
- [ ] **Step 2:** Rewrite `manager-dashboard.css`: one `.md-ledger-card` look (surface, hairline border, `--r-2`, no coloured border or background, the `md-staff/md-jazz/md-expense/md-misc` tone classes remain but set nothing); Caladea card titles; `.md-ledger-total` in `--mono`, `.neg` in `--danger`; section titles sentence case Caladea; chips and the date filter on tokens; month picker aligned with the page header; phone: one column, 44 px touch targets.
- [ ] **Step 3:** Update `dashboard.js` for the formatter and the label text.
- [ ] **Step 4:** Remove `css/manager-dashboard.css` from the `ALLOWED` list in the token test; run `npx vitest run tests/unit/dashboard-page.test.js tests/unit/manager-css-tokens.test.js`; expected PASS.
- [ ] **Step 5:** Screenshot Dashboard Light/Dark at 390 and 1280; critique against the spec (colour used only for sign, nothing clipped); fix; `npm run verify`; commit `style(manager): dashboard on the register foundation`.

### Task 4: Sheet grids (Staff Credit, Salary, Generic)

**Files:**
- Modify: `css/manager.css` (the `.mg-*` block), `js/modules/manager/ui/credit.js`, `salary.js`, `generic.js` (formatter on read-only figures only)
- Test: `tests/unit/manager-tables.test.js`, `tests/unit/manager-salary-pages.test.js`, `tests/unit/manager-credit.test.js`

- [ ] **Step 1:** Add a test to `manager-tables.test.js`: a read-only negative net renders `(1,200)` with class `neg`; an `<input>` keeps its typed text including `-500`. Run; expected FAIL.
- [ ] **Step 2:** Restyle `.mg-grid`: heading row on `--surface` with `--control-border` bottom rule and sentence-case 600-weight heading; cell lines `--border`; pinned `.idx` and `.name` columns with a right edge shadow only while scrolled (opaque `--surface` background so scrolled cells never show through); inputs mono, right-aligned, `--control-border`; disabled inputs borderless and `--text`; totals row on `--surface-2` with a double rule above; `:focus-within` row gets a left edge in `--primary`; `scroll-padding-left` equals the pinned width so focus never hides under it.
- [ ] **Step 3:** Apply the formatter to read-only net/total cells in the three pages.
- [ ] **Step 4:** Run the three test files; expected PASS.
- [ ] **Step 5:** Screenshot the three pages Light/Dark at 390 and 1280, plus a Salary shot with the last-column input focused after scrolling right; fix what the Review Focus list catches; `npm run verify`; commit `style(manager): ledger grids`.

### Task 5: Incentive and Payslip (screen)

**Files:** `css/manager.css` (incentive and payslip screen rules), `js/modules/manager/ui/incentive.js`, `payslip.js`; Test: `tests/unit/manager-incentive.test.js`.

- [ ] **Step 1:** Add `tests/unit/manager-print-frozen.test.js`: reads `css/manager.css`, extracts every `@media print` block and compares it with a stored copy in the test (copy them from the file as it is now, before any edit). Run; expected PASS (guard in place before styling).
- [ ] **Step 2:** Restyle the incentive statement as a ruled statement: label left, mono figure right, subtotal rules, final owner's share with a double rule; negative figures parenthesised in `neg`. Payslip dialog on screen: Caladea heading, ruled lines.
- [ ] **Step 3:** Run `manager-incentive`, `manager-print-frozen`; expected PASS. Screenshots; fix; verify; commit `style(manager): incentive statement and payslip`.

### Task 6: Staff Registry and notes

**Files:** `css/manager.css`, `js/modules/manager/ui/staff.js`; Test: `tests/unit/manager-staff-login.test.js`, `manager-pages.test.js`.

- [ ] **Step 1:** Restyle staff list rows, the staff card dialog and the notes log (timestamp in `--text-muted`, body text, soft-deleted note struck). Status chips use `kchip` with `pos`/`neg` only for active / inactive.
- [ ] **Step 2:** Run the two test files; expected PASS. Screenshots; fix; verify; commit `style(manager): staff registry`.

### Task 7: Petty Cash

**Files:** `css/manager.css`, `js/modules/manager/ui/petty.js`; Test: `tests/unit/manager-petty.test.js`.

- [ ] **Step 1:** Voucher groups as ruled vouchers (period text as the Caladea title, lines as a ledger, total with double rule). Print rules untouched (guard from Task 5).
- [ ] **Step 2:** Run tests; screenshots; fix; verify; commit `style(manager): petty cash vouchers`.

### Task 8: Ledgers (Expenses, Jazz Cash, Misc Sections, Balance Tally)

**Files:** `css/manager.css`, `js/modules/manager/ui/ledgerPanel.js`, `tally.js`, `misc.js`; Test: `tests/unit/manager-ledgers.test.js`, `manager-ledger-ranges.test.js`.

- [ ] **Step 1:** One ledger look for all three: entries as ruled rows with a signed amount column (parentheses and `neg` for outflow), reversed rows struck through at `--text-muted`, category totals as a footer. Tally: result tag uses `--ok` Balanced, `--danger` Short, `--attention` Extra Cash.
- [ ] **Step 2:** Run tests; screenshots (include the empty ledger); fix; verify; commit `style(manager): ledgers and balance tally`.

### Task 9: Credit Inbox and Reports (screen)

**Files:** `css/manager.css`, `js/modules/manager/ui/inbox.js`, `reports.js`; Test: `tests/unit/manager-inbox.test.js`, `manager-inbox-month.test.js`, `manager-reports.test.js`, `manager-reports-reversals.test.js`.

- [ ] **Step 1:** Inbox lines as a worklist (date, who, amount, state tag using `--attention` for waiting, `--ok` for filed). Reports screen: month picker and print buttons in the page header row; report preview table on the ledger table style. Print rules untouched.
- [ ] **Step 2:** Run the four test files plus `manager-print-frozen`; screenshots; fix; verify; commit `style(manager): credit inbox and reports`.

### Task 10: Attendance

**Files:** `css/manager.css` (`.at-*` block), `js/modules/manager/ui/attendance.js`, `attendanceIphone.js`; Test: `tests/unit/manager-attendance.test.js`, `manager-attendance-iphone.test.js`.

- [ ] **Step 1:** Check-in screen for staff on phones: large primary "Check in" button (min 56 px), clear status tag (`--ok` checked in, `--attention` outside place, `--danger` blocked), day list as a ledger. Owner records table on the ledger style. Keep every control and message as is.
- [ ] **Step 2:** Run both test files; screenshots at 390 px Light and Dark; fix; verify; commit `style(manager): attendance`.

### Task 11: Close-out

**Files:** `docs/modules/manager.md` (one line: visual pass done, date), `docs/CHANGELOG.md`, `docs/modules/DESIGN_SYSTEM.md` (add `ledgerMoney`), `manager-css-tokens` allow list must now be empty.

- [ ] **Step 1:** Allow list empty; run `npm run verify`; expected exit 0.
- [ ] **Step 2:** Final screenshots of all 12 pages Light/Dark at 390 and 1280; list anything still rough in the CHANGELOG entry.
- [ ] **Step 3:** Commit `docs(manager): redesign close-out`; push; confirm the remote head equals the local head.

## Self-review

- Spec coverage: goal 1 (Tasks 3 to 10), goal 2 (Task 4), goal 3 (Tasks 2 to 9), goal 4 (screenshots in every task), goal 5 (Task 3); non-goal "printed output frozen" is pinned by Task 5 Step 1.
- Types: `ledgerMoney` and `moneyClass` are defined in Task 2 and used in Tasks 3 to 9 with the same names.
- Proportion: CSS-heavy tasks list decisions, not stylesheets; the stylesheet text is the implementer's to write against the spec.
