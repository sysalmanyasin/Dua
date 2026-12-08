# Home redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (chosen by Kanwal; inline, no pause between tasks). Steps use checkbox (`- [ ]`) syntax. Per task: `superpowers:test-driven-development`, then `superpowers:verification-before-completion`.

**Goal:** Restyle Home (Owner and Staff views) into the Dispensary Register look with the day's total as a ledger total on one ruled sheet, keeping every figure, permission gate and refresh behaviour.

**Architecture:** `css/home.css` (layered 3.0 + 4.0 overrides, 1171 lines) is rewritten section by section into token-only rules, each selector defined once. `page.js` gains one `.home-sheet` wrapper around the money sections. Small pure helpers go in `js/modules/home/domain/`. No schema, permission or data-contract change.

**Tech Stack:** Plain JS ES modules, Supabase, vitest + jsdom. No new dependency, no build step. No new files are loaded by the app, so `node tools/sw-precache.mjs` is not needed unless a task adds one.

**Spec:** `docs/superpowers/specs/2026-12-06-home-redesign-design.md` (approved 6 Dec 2026). Rules and helpers: `docs/modules/DESIGN_SYSTEM.md`.

## Global Constraints

- CSP `script-src 'self'`: no inline `style` attributes; positions and widths are set from script (the target bar already does this).
- Home CSS uses tokens only: no colour literals, gradients, `rgb(`/`rgba(` literals or `text-transform: uppercase`. Existing prefixes `home-`, `ops-`, `bi-`, `cs-` stay; no new prefix. Tasks' `tk-` classes are restyled only through `#home-…` host selectors; `css/tasks.css` is not touched.
- Money: `₨ 614,758`; a negative is `(₨ 48,210)`, never a minus; a change is `+58.6%` or `(7.8%)`, never an arrow. Red = money wrong, green = confirmed, amber = attention.
- Labels are sentence case; no eyebrow labels above headings. "Staff & team" becomes "Staff and team".
- `rateText` in `js/modules/tasks/domain/tasks.js` is shared with the Tasks page and must not change.
- Every commit ends with the two trailer lines from the session reminder (`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_013V6hrb6Tno9zX3UqUab1ER`).
- After each task: `npm run verify` exit 0, commit, `git -c push.negotiate=true push origin redesign/dispensary-register`, confirm `git ls-remote origin redesign/dispensary-register` equals `git rev-parse HEAD`.
- Ledger at `.superpowers/sdd/home-redesign/progress.md`: one line per task (`task-start`, `task-done`), every decision as `Ruling: … - why - cost if wrong`. Delete `.superpowers/sdd/home-redesign/` at the end.
- Screenshot check after each page group (scratch, outside the repo): `python3 /tmp/claude-0/-home-claude/49cb927f-1735-59e0-99f2-e6e7ddec2742/scratchpad/harness/shoot.py owner after-tN` and the same with `staff`, then read the four 390/1280 × light/dark PNGs in `…/scratchpad/shots/` and the overflow report. If that harness is gone, rebuild it as in Step 0 of the handoff (real shell on `#/home`, fake `globalThis.supabase.createClient`, route repo files).

## Review Focus

1. **Long and negative figures:** a 9-digit amount, a negative amount and a long person name must not overlap or overflow at 390 px. Tests: `figureClass` step-down and `homeMoney(-123456789)` (T4); Staff and team grid at 390 (T8).
2. **Missing or zero data:** `vsLastYear` null, no target, `has_comp` false, a zero change. No stray `(0)`, `NaN%`, `+0%`, empty bordered box or lone heading. Tests in T4 and T5.
3. **Staff with few permissions:** a person with only `sales.view_last_day` sees a smaller sheet, never an empty frame; a failed summary shows the note and no sheet. Test in T4.
4. **A section failing on refresh:** it keeps its last good content, marked out of date; the sheet does not collapse. Existing refresh tests stay green; T6 and T7 re-run them.
5. **Dark theme and no-colour reading:** every figure, marker and bar legible in dark; trend bars carry a text alternative and a baseline, not colour alone. Checked in screenshots (T7, T9); T7 also asserts the trend element's text alternative is non-empty.

---

### Task 1: Guards and ledger

**Files:**
- Create: `tests/unit/home-css-tokens.test.js`, `tests/unit/home-look.test.js`
- Modify: `docs/superpowers/specs/2026-12-06-home-redesign-design.md` (already marked approved), create `.superpowers/sdd/home-redesign/progress.md`

**Interfaces:**
- Produces: in `home-look.test.js`, `ruleCount(css: string, selector: string): number` (counts top-level rules outside `@media` whose selector list contains exactly `selector`) and `css` (the text of `css/home.css`); later tasks add `describe` blocks to this file.

- [ ] **Step 1: Write `home-css-tokens.test.js`.** Same shape as `tests/unit/manager-css-tokens.test.js`: `FILES = ['css/home.css']`, `ALLOWED = ['css/home.css']`, and per file three tests (`has no all-caps labels`, `has no gradients`, `has no colour literals`, the last matching `#hex` and `rgb(`/`rgba(`), run with `it.skip` while the file is in `ALLOWED`.
- [ ] **Step 2: Write `home-look.test.js`** with `ruleCount` and one passing test: `ruleCount('.a{x:1}.a{y:2}@media (min-width:1px){.a{z:3}}', '.a')` is `2`.
- [ ] **Step 3: Run** `npx vitest run tests/unit/home-css-tokens.test.js tests/unit/home-look.test.js`. Expected: guard tests skipped, look test passes.
- [ ] **Step 4: Create the ledger** with `task-start T1` and the spec's seven rulings copied as `Ruling:` lines.
- [ ] **Step 5: `npm run verify`, commit** (`test: Home token guard and look test harness`), push, compare heads.

### Task 2: Shell notice

**Files:**
- Modify: `css/shell.css` (`#bell-notices`, `.bell-notice`, lines 382-403)
- Test: `tests/unit/shell-notice-position.test.js`

**Interfaces:** Consumes `--stick-top` (published by `js/core/stickTop.js`).

- [ ] **Step 1: Write the failing test.** Read `css/shell.css`; the `#bell-notices` rule contains `top: calc(var(--stick-top` (with a numeric fallback); the `.bell-notice` rule has no `#hex`, no `rgba(`, and uses `background: var(--text)` and `color: var(--bg)` (inverse of the page, like `.toast`).
- [ ] **Step 2: Run it; expect FAIL** (current `top: 76px`, `var(--teal-800)`, `#fff`, `rgba(`).
- [ ] **Step 3: Change the two rules.** `top: calc(var(--stick-top, 76px) + var(--space-2))`; the notice gets `border-radius: var(--r-2)`, token shadow `var(--shadow)`, and the inverse colours.
- [ ] **Step 4: Run it; expect PASS.** Screenshot the owner view at 1280 (toast no longer covers the header text).
- [ ] **Step 5: verify, commit** (`fix: new-message notice clears the header`), push, compare.

### Task 3: Page frame and shared Home pieces

**Files:**
- Modify: `css/home.css` (header, favourites chips, `.home-section-head`, `.home-count`, `.home-text-link`, `.home-empty`, `.home-clear`, skeletons, `.home-fold`), `js/modules/home/ui/ops.js` (remove the three `home-kicker` spans), `js/modules/home/ui/closing-summary.js` (remove one), `js/modules/home/ui/page.js` (refresh button text only if needed)
- Test: `tests/unit/home-look.test.js`

**Interfaces:** Produces the `.home-top` header with a `4px double var(--control-border)` bottom border (as `.hero` in `css/components.css`), a flat `.home-count` badge with variants `is-ok`, `is-warn`, `is-bad`, and `.home-skel` as an opacity pulse disabled under `prefers-reduced-motion`.

- [ ] **Step 1: Write the failing tests.** `ruleCount(css, '.home-top')`, `'.home-section-head'`, `'.home-count'`, `'.home-skel'` each equal `1`; `.home-top` contains `4px double`; `css` contains no `.home-kicker`; `@keyframes` for the skeleton animates `opacity` only and the file has a `prefers-reduced-motion` block for it; mounting the owner page (mock `data/api.js`) yields no `.home-kicker` element.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: In `home.css` replace every layer's rules for these selectors with one token-based rule each** (serif `--font-display` heading, hairline under section heads, `--r-1` badge). Delete the matching 4.0 override rules. Remove the four kicker spans.
- [ ] **Step 4: Run these tests plus all `tests/unit/home-*.test.js`; expect PASS.**
- [ ] **Step 5: Screenshots (owner and staff); verify, commit** (`style(home): page frame, headings, badges, skeletons`), push, compare.

### Task 4: The sheet and takings

**Files:**
- Modify: `js/modules/home/domain/cover.js`, `js/modules/home/ui/page.js` (`kpiBody`, `kpiCard`, `stockChip`, `ownerBody`, `staffBody`, delete `arrow` and `tone`), `css/home.css` (`.home-sheet`, `.home-kpis`, `.kpi`, `.kv`, `.ks`, `.kchip`, `.kpbar`, `.kpfill`)
- Test: `tests/unit/cover.test.js` (helpers), `tests/unit/home-sheet-page.test.js` (new, mounts `ui/page.js` with `data/api.js` mocked), `tests/unit/home-look.test.js`

**Interfaces:**
- Produces in `domain/cover.js`: `homeMoney(v: number | string | null | undefined): string` (whole rupees; `₨ 614,758`; `(₨ 48,210)`; unreadable gives `₨ 0`), `pctChange(v: number | null): string` (`+58.6%`, `(7.8%)`, `0%`, `''` for null), `figureClass(text: string): '' | 'is-long'` (`is-long` when longer than 10 characters).
- Consumes `ledgerSigned(v)` from `js/shared/format.js` for the change against COMP.
- Page contract: the money sections are inside `<div class="home-sheet">`; in the Owner view the order inside it is takings, `#home-closing-summary`, stock, `#home-ops-bi`. The sheet is not drawn when it would be empty.

- [ ] **Step 1: Write failing tests.** `cover.test.js`: `homeMoney(614758)` is `₨ 614,758`; `homeMoney(-48210)` is `(₨ 48,210)`; `homeMoney(-0.4)` is `₨ 0`; `homeMoney(null)` is `₨ 0`; `pctChange(58.56)` is `+58.6%`; `pctChange(-7.84)` is `(7.8%)`; `pctChange(null)` is `''`; `figureClass(homeMoney(98765432))` is `is-long` and `figureClass(homeMoney(614758))` is `''`. `home-sheet-page.test.js`: Owner mount has one `.home-sheet`, takings precede `#home-closing-summary` in document order; text contains `(24,977) vs COMP` for a loss and `+64,792 vs COMP` for a gain (via `ledgerSigned`) and has no `▲`, `▼` or `−`; no `.kchip` when `has_comp` is false; no `NaN` anywhere; a person with only `sales.view_last_day` has a sheet containing just the Latest sale; a failed `coverSummary` has no `.home-sheet`. `home-look.test.js`: `ruleCount` equals `1` for `.home-sheet`, `.kpi`, `.kv`, `.kpfill`; `.kpfill` rules contain no `#`/gradient and the file has no `.kpfill.r` or `.kpfill.a` colour distinction (see Ruling 3).
- [ ] **Step 2: Run; expect FAIL** for the right reasons (helpers undefined, arrows present).
- [ ] **Step 3: Implement** the three helpers; rewrite `kpiBody` so the Latest sale figure is the ledger total (a hairline above, a `4px double` rule under it, `figureClass` applied) and the month figure sits under its own heading with `pctChange` and the target bar (teal below 100%, `.kpfill.g` green at 100%; keep the three class names); `stockChip` uses `homeMoney`; add the `.home-sheet` wrapper and the Owner reorder; write the CSS once per selector (two columns from 720 px with a vertical hairline).
- [ ] **Step 4: Run all `home-*` and `cover` tests; expect PASS.**
- [ ] **Step 5: Screenshots; check a 9-digit amount** by temporarily editing the harness fixture only. verify, commit (`style(home): the sheet, takings as a ledger total`), push, compare.

### Task 5: Latest closing summary and stock row

**Files:**
- Modify: `js/modules/home/domain/closing-summary.js` (`rs`), `js/modules/home/ui/closing-summary.js`, `css/home.css` (`.cs-title`, `.cs-grid`, `.cs-cell`, `.cs-label`, `.cs-value`, `.home-stock`, `.home-stock-chip`)
- Test: `tests/unit/home-closing-summary.test.js`, `tests/unit/home-look.test.js`

**Interfaces:** `rs(v: unknown): string` keeps its signature; output becomes `₨ 19,872`, paisa only when present (`₨ 1,234.50`), negative `(₨ 250)`, unreadable `₨ 0`.

- [ ] **Step 1: Update the failing tests.** In `home-closing-summary.test.js` change every `Rs. ` expectation to `₨ ` (including the five cards), and `rs(-250)` to `(₨ 250)`. In `home-look.test.js`: `ruleCount` is `1` for `.cs-grid`, `.cs-cell`, `.cs-value`, `.home-stock`, `.home-stock-chip`; `.cs-value` rule uses `var(--mono)`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** `rs` and the CSS: five figures in one ledger row at 1280 (hairlines between), a two-column grid at 390 with an odd last cell spanning both; stock as one ruled row of two; negative stock red through `moneyClass`-style `neg` class.
- [ ] **Step 4: Run all `home-*` tests; expect PASS.**
- [ ] **Step 5: Screenshots; verify, commit** (`style(home): closing summary and stock row`), push, compare.

### Task 6: Needs attention and the Action Centre

**Files:**
- Modify: `css/home.css` (`.home-priority`, `.home-priority-body`, `.home-attention-list`, `.home-attention-row`, `.home-attention-dot`, `.ops-status`, `.ops-counts`, `.ops-filters`, `.ops-issue`, `.ops-badge`, `.ops-sev-*`, `.ops-when`), `js/modules/home/ui/ops.js` (markup only if a marker element is missing)
- Test: `tests/unit/home-look.test.js`, existing `home-ops-*.test.js`

- [ ] **Step 1: Write failing CSS-text tests.** `ruleCount` is `1` for each selector above; no rule of `.ops-issue` or `.home-attention-row` has `border-left`; no `.ops-sev-*` rule sets `background` (no tinted rows); `.ops-sev-critical` sets `color: var(--danger)` only on the severity label rule; the file never sets `--h-bad` or `--h-stock`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Rewrite the section.** Collapsed block with the badge (`is-bad` when any critical); open block is a ledger list: square marker and severity word in status colour, bold title, muted detail, Open button right-aligned; filter counts as plain text tabs.
- [ ] **Step 4: Run all `home-ops-*`, `home-bi*`, `home-sheet-page` tests; expect PASS** (this re-runs the stale-data and refresh tests from Review Focus 4).
- [ ] **Step 5: Screenshots with the Action Centre open and with `?empty=1`; verify, commit** (`style(home): needs attention and Action Centre`), push, compare.

### Task 7: Business intelligence

**Files:**
- Modify: `js/modules/home/domain/bi.js` (`compareAverages` wording), `js/modules/home/ui/ops.js` (`Rs` becomes `homeMoney`), `css/home.css` (`.bi-card`, `.bi-grid`, `.bi-periods`, `.bi-big`, `.bi-compare`, `.bi-small`, `.bi-trend`)
- Test: `tests/unit/home-bi.test.js`, `tests/unit/home-bi-page.test.js`, `tests/unit/home-look.test.js`

**Interfaces:** `compareAverages(...)` keeps its signature; `.text` loses the arrow glyph: `20% above the previous 30 days`, `20% below the previous 30 days` (the words carry the direction; see Ruling 8).

- [ ] **Step 1: Update failing tests.** `home-bi.test.js` lines 82-83 expect the arrow-free strings; `home-bi-page.test.js` expects `₨ ` where it expected `Rs `; `home-look.test.js`: `ruleCount` is `1` for each BI selector; `.bi-card` has no `border-top` colour accent; `.bi-trend` rule has a `border-bottom` baseline; in `home-bi-page.test.js` the rendered `.bi-trend` has a non-empty `aria-label` (its text alternative).
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** Three columns at 1280 and one column at 390; period choice styled like the page tabs (`--r-1`, selected state through `aria-pressed`); bars plain `var(--primary)` on a hairline baseline; the existing text alternative stays.
- [ ] **Step 4: Run all `home-bi*` and `home-ops-*`; expect PASS.**
- [ ] **Step 5: Screenshots (dark especially: bars readable); verify, commit** (`style(home): business intelligence`), push, compare.

### Task 8: Messages, work snapshot, My tasks, Staff and team

**Files:**
- Modify: `js/modules/home/domain/staff.js` (add `rateParts`), `js/modules/home/ui/tasks.js` (team table rate cell, heading "Staff and team"), `css/home.css` (`#home-messages`, `#home-staff-work`, `#home-team` scoped rules)
- Test: `tests/unit/home-staff.test.js`, `tests/unit/home-tasks-sections.test.js`, `tests/unit/home-messages.test.js`, `tests/unit/home-look.test.js`

**Interfaces:**
- Produces `rateParts(row: { rateDue: number, rateOnTime: number }): { pct: string, detail: string }`: `{ pct: '75%', detail: '3 of 4 on time' }`; for `rateDue` 0 `{ pct: '–', detail: 'No tasks were due' }`. Home's team cell renders `pct` over `detail`; `rateText` is untouched.

- [ ] **Step 1: Write failing tests.** `rateParts` cases above plus `rateOnTime` greater than `rateDue` is not clamped (shows what the database sent). `home-tasks-sections.test.js`: the team table cell text contains `75%` and `3 of 4 on time` in two elements; heading text is `Staff and team`; the table's wrapper keeps `tk-table-wrap`. `home-look.test.js`: all new rules are scoped by `#home-messages`, `#home-staff-work` or `#home-team` and none edits a bare `.tk-` selector; `#home-team .tk-table` has no `min-width` above 320px; unread message rows use a dot, no `border-left`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** `rateParts`, the two-line cell and the scoped CSS: work snapshot as one ruled strip (Overdue figure in `--danger` only when above zero), My tasks as ledger rows, messages with a teal unread dot and the time on the right, the team table a right-aligned mono grid that fits 390 px.
- [ ] **Step 4: Run all `home-*` tests and `tests/unit/tasks-*.test.js`; expect PASS** (Tasks' own team page unchanged).
- [ ] **Step 5: Screenshots (owner and staff, 390 overflow report empty); verify, commit** (`style(home): work snapshot, messages, staff and team`), push, compare.

### Task 9: Folds, favourites, quick search; the allow-list empties

**Files:**
- Modify: `css/home.css` (`.home-fold`, `.home-chips`, `.home-chip`, `.home-unpin`, quick-search rules from line ~1043, staff payroll and activity rules, the `--h-*` variables at the top, any leftover 4.0 override), `tests/unit/home-css-tokens.test.js` (`ALLOWED = []`)
- Test: `tests/unit/home-css-tokens.test.js`, `tests/unit/home-look.test.js`

- [ ] **Step 1: Empty the allow-list** (`ALLOWED = []`). **Run; expect FAIL** listing what is left (colour literals, gradients, caps).
- [ ] **Step 2: Add** `ruleCount` equals `1` assertions for the selectors above, and an assertion that `:root` no longer declares `--h-` variables.
- [ ] **Step 3: Rewrite the remaining rules** until the guard passes; flat serif-headed panels, chips with `--r-1`, quick search on tokens.
- [ ] **Step 4: Run the whole suite; expect PASS.** Screenshot owner and staff in all four combinations and the overflow report; critique each ("what would I remove?") and fix what the picture shows.
- [ ] **Step 5: verify, commit** (`style(home): folds, favourites, quick search; Home on tokens only`), push, compare.

### Task 10: Close-out

**Files:**
- Modify: `docs/modules/home.progress.md`, `docs/CHANGELOG.md`, `docs/modules/DESIGN_SYSTEM.md`, `docs/MODULES.md` only if it lists Home's look

- [ ] **Step 1:** Add a dated "Home restyle" section to `home.progress.md` (what changed, the tests, the rulings). Add a CHANGELOG entry with an honest "still rough" list, including anything seen in screenshots and not fixed. Add to `DESIGN_SYSTEM.md`: the ledger total (single rule above, `4px double` below), `homeMoney`, `pctChange`, `figureClass`, the `₨` spelling and "no arrows".
- [ ] **Step 2: `npm run verify`; commit** (`docs: Home redesign close-out`), push, compare.
- [ ] **Step 3: Then, outside this plan:** whole-branch review (fresh reviewer on the strongest model; fix Critical and Important with RED then GREEN tests), `superpowers:finishing-a-development-branch` without merging to main, delete `.superpowers/sdd/home-redesign/`, update the Project's memory (`areas/dua.md`).
