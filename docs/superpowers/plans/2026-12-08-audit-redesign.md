# Audit redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redraw every Audit page in the Dispensary Register look (tokens only, no crimson), fix money and red-for-nothing, and keep every figure, permission, offline path and printed paper unchanged.

**Architecture:** Markup and routes stay. `css/audit.css` is rewritten section by section (one page group per task) on the shared tokens; a small pure helper (`domain/figures.js`) gives screens one way to write money and quantities; a test guard pins token-only CSS (with an allow-list emptied by the last task) and the frozen paper.

**Tech Stack:** Plain JS ES modules, Supabase (untouched), Vitest, CSS.

**Spec:** `docs/superpowers/specs/2026-12-08-audit-redesign-design.md`

## Global Constraints

- No framework, build step or dependency. CSP `script-src 'self'`: no inline `style` attributes.
- Classes keep the `aud-` prefix (stylesheet loads on every page).
- Red = money wrong, green = confirmed, amber = attention. Mobile 390 px and desktop 1280 px, light and dark equally.
- Paper is frozen: `#aud-print-root` and every `@media print` rule in `css/audit.css`, and the files `ui/print.js`, `ui/exports.js`, `domain/export.js`, `domain/report.js`, `domain/xlsx.js` are not edited (the CSV, PDF and print output stay byte-identical). `rupees`/`toPaisa` in `domain/count.js` stay as they are (export.js uses them).
- Rulings from the spec: crimson retired; uncounted item figures muted not red; screen money `(₨ 301.50)` with thousands separators on counts; the small "Audit" label above page titles dropped (no `label:` passed to `hero()` on Audit pages).
- Commit trailers: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_013V6hrb6Tno9zX3UqUab1ER`. Per task: `npm run verify` exit 0 (run `node tools/sw-precache.mjs` if files were added), commit, push to `origin redesign/dispensary-register`, confirm `git ls-remote` head equals local head.

## Review Focus

- Pinned totals/sticky bars stay visible under the two rows of tabs at 390 and 1280 (counting header total and "n left" bar, Review jump bar). Test: `--stick-top` used by every `position: sticky` in `css/audit.css`.
- A 9-digit count (`123,456,789`), a 10-digit value and a 70-character product name do not overlap or overflow at 390 (Review rows, counting rows, Final lines). Test: figures helper cases and the screenshot overflow check.
- Dark: status words and the ledger total readable without colour (brackets, words); popups, dialogs and toasts fine in both themes.
- Paper byte-identical: fixture of every paper region and `@media print` block; `git diff` of the five paper JS files is empty at close-out.
- Offline "n left" bar, Submit and the sign-out guard behave exactly as before (existing `audit-count-*`, `audit-outbox`, `audit-a11y` tests stay green unchanged).

---

### Task 1: Guards

**Files:** Create `tests/unit/audit-look.test.js`, `tests/fixtures/audit-paper-blocks.css`. Modify `css/audit.css` (add `/* paper:begin … */` fence around the `#aud-print-root` screen and print rules only).

**Interfaces:** Produces `frozenParts(css)` / `outsideFrozen(css)` copied from `tests/unit/sales-css-tokens.test.js`, and `ALLOWED = ['css/audit.css']` (emptied by Task 9).

- [ ] **Step 1:** Write the fixture from the current file (all `@media print` blocks, `@page`, and the `paper:begin…paper:end` region) and the test: "keeps every print rule and paper region exactly", "has no `--aud-` variables" (skipped until Task 3), and the three token checks (no all-caps, no gradients, no colour literals) outside frozen spans, skipped while `css/audit.css` is in `ALLOWED`.
- [ ] **Step 2:** Run `npx vitest run tests/unit/audit-look.test.js`. Expected: paper tests PASS, token tests skipped.
- [ ] **Step 3:** `npm run verify`, commit, push.

### Task 2: Figures helper

**Files:** Create `js/modules/audit/domain/figures.js`, `tests/unit/audit-figures.test.js`.

**Interfaces:** Produces `auditMoney(v: number|string|null): string` (`₨ 1,234,567.50`, `(₨ 301.50)`, paisa only when not zero, `–` when null), `auditMoneyClass(v): 'neg'|''` (negative after rounding to paisa), `qty(n): string` (thousands separators, `–` for null), `diffQty(n): string` (`+1,234`, `(3)`, `0`), `diffClass(n): 'neg'|'pos'|''`.

- [ ] **Step 1:** Write failing tests: `auditMoney(-301.5)` is `(₨ 301.50)`; `auditMoney(12400000000)` is `₨ 12,400,000,000`; `auditMoney(1234567.5)` is `₨ 1,234,567.50`; `auditMoney(0.004)` is `₨ 0` and its class is empty; `qty(123456789)` is `123,456,789`; `diffQty(123456700)` is `+123,456,700`; `diffQty(-3)` is `(3)`; `diffQty(0)` is `0`; null gives `–`.
- [ ] **Step 2:** Run it; Expected: FAIL (module missing).
- [ ] **Step 3:** Implement the module (use `Intl.NumberFormat('en-US')`).
- [ ] **Step 4:** Run it; Expected: PASS. Commit, push.

### Task 3: Shell and shared parts

**Files:** Modify `css/audit.css` (head, `.aud`, frame tabs `aud-wtabs`/`aud-screens`/`aud-context`, crumbs, pipeline, step rows, chips/badges/status words, forms, buttons, ruled lists, tables, empty/error cards, notices, dialog/popup shells, `aud-sticky`); `js/modules/audit/ui/parts.js`, `frame.js`; every Audit page's `hero({ label … })` call (drop `label`); tests `tests/unit/audit-look.test.js`.

**Interfaces:** Consumes Task 1 guards. Produces the shared classes later tasks use: `.aud-sheet` (ruled white sheet), `.aud-status` + `.is-ok|.is-warn|.is-bad` (plain status word), `.aud-total` (ledger total: hairline above, `4px double var(--control-border)` below, mono `--fs-6`), `.aud-rows` (ruled list).

- [ ] **Step 1:** Add failing tests in `audit-look.test.js`: no `--aud-crimson|--aud-ok|--aud-warn` anywhere; each of `.aud .aud-wtabs`, `.aud .aud-screens`, `.aud .aud-sheet`, `.aud .aud-total`, `.aud .aud-status` is defined once at top level (`ruleCount`); `.aud-total` has `border-top: 1px solid var(--control-border)` and `border-bottom: 4px double var(--control-border)`; `.aud-sticky` uses `top: var(--stick-top`; no `label:` key in any `hero({` call under `js/modules/audit/ui`.
- [ ] **Step 2:** Run; Expected: FAIL.
- [ ] **Step 3:** Rewrite the shared sections of the stylesheet on tokens; delete the crimson variables and the `.aud-card h2` crimson bar; remove `label:` from the `hero()` calls; make `loadingCard`/`errorCard` use `.aud-sheet`.
- [ ] **Step 4:** Run the new tests and `npx vitest run tests/unit/audit-*.test.js`; Expected: PASS. Fix any existing test that pinned the dropped label text. Screenshot Overview, Audits, Review at 390 and 1280, light and dark; check overflow.
- [ ] **Step 5:** `npm run verify`, commit, push.

### Task 4: Overview and Tools

**Files:** Modify `ui/hub.js`, `ui/tools.js` (if present), `css/audit.css` (`aud-dashboard`, `aud-action*`, `aud-quick`, `aud-pending`, `aud-start`, `aud-metric*`, `aud-nav-*`), tests `audit-overview.test.js` only where they pin removed markup.

**Interfaces:** Consumes `.aud-sheet`, `.aud-rows`, `.aud-status` (Task 3). Keeps every `data-section`, `data-chip`, `data-search-host` hook and href.

- [ ] **Step 1:** Add failing tests: the CSS has no `.aud-action-individual|-count|-expiry` colour rules; `.aud-action` has no `background:` gradient; the "Continue" buttons use `btn btn-primary` and no rule sets a `color` on `.aud-start .btn`; section titles have no `.aud-eyebrow`/dot class in `hub.js` output (DOM test with the mocked API as in `audit-overview.test.js`).
- [ ] **Step 2:** Run; Expected: FAIL. **Step 3:** Redraw: one teal primary action (Continue counting or Individual audit), the other two as ruled links; needs-you list as `.aud-rows`; month and active audit as one sheet each; progress bar uses `--primary`. **Step 4:** Run `audit-overview` and `audit-progress-pages`; PASS; screenshots. **Step 5:** verify, commit, push.

### Task 5: Audits, one audit, one round

**Files:** Modify `ui/engagements.js`, `ui/engagement.js`, `ui/round.js`, `ui/wizard.js`, `ui/individuals.js` (only the shared row markup if needed), `css/audit.css` sections `aud-wiz-*`, `aud-form`, `aud-group*`, `aud-pipe*`, `aud-person`, `aud-check*`.

- [ ] **Step 1:** Failing tests: engagement status is a `.aud-status` word with a state class (no `.aud-chip` pink pill) in `engagements.js` and `engagement.js` DOM; the pipeline step marks keep `aria-current="step"` and the `sr-only` state text. **Step 2:** Run; FAIL. **Step 3:** Redraw rows, form, step row, split preview. **Step 4:** run `audit-pages`, `audit-engagement-page`, `audit-pipeline`; PASS; screenshots. **Step 5:** verify, commit, push.

### Task 6: Counting and its panels

**Files:** Modify `ui/count.js`, `ui/roundLive*.js`, `ui/scanner.js` styles, calculator, `css/audit.css` sections `aud-grid`, `aud-row*`, `aud-cols`, `aud-sys`, `aud-diff*`, `aud-mini`, `aud-group-impact`, `aud-scan*`, `aud-calc*`, `aud-pop*`.

**Interfaces:** Consumes `figures.js` (Task 2). Keeps all `data-*` hooks used by `audit-count-*` tests; counting maths, outbox and sign-out guard untouched.

- [ ] **Step 1:** Failing tests: a row with no count typed has `aud-diff` without `neg` (muted) and still shows its figure and the word "assumed"; once a count is typed and differs the figure has `neg` (shortfall) and no `neg` for a surplus; money in the row meta uses `auditMoney`; a 9-digit quantity is shown with separators; `.aud-sticky` and the group header use `top: var(--stick-top`. **Step 2:** FAIL. **Step 3:** Redraw the rows, group headers, header total (`.aud-total`), calculator, scanner and live popup on tokens (all `rgba()` shadows become `--shadow`). **Step 4:** run all `audit-count*`, `audit-outbox*`, `audit-barcode-pages`, `audit-round-live`, `audit-a11y`; PASS; screenshots including the long product name and 9-digit count. **Step 5:** verify, commit, push.

### Task 7: Review, Corrections, Final, Reports

**Files:** Modify `ui/compile.js`, `ui/final.js`, `ui/reports.js`, `ui/combinedReport.js`, `ui/roundProgress.js`, `ui/productSearch.js`, `css/audit.css` sections for those pages (`aud-table*`, `aud-prog*`, `aud-hist*`, `aud-attn*`).

**Interfaces:** Consumes `figures.js`. Local `money` consts in `compile.js`, `final.js`, `reports.js` become `auditMoney`; print and CSV code paths do not import them.

- [ ] **Step 1:** Failing tests: Review result line renders `.aud-total` with `(₨ 1,234,567.50)` and class `neg`; no text matches `/-Rs|\bRS\b/` in Review, Final or Reports DOM; item rows show `+123,456,700` and `(₨ 12,400,000,000)`; under 520 px the Final lines and Reports tables use stacked rows (a `.aud-stack` rule in a `@media (max-width: 520px)` block). **Step 2:** FAIL. **Step 3:** Redraw; keep Print/CSV buttons and the `#aud-print-root` flow untouched. **Step 4:** run `audit-compile-page`, `audit-final-pages`, `audit-final-checks`, `audit-export-pages`, `audit-reports-combined`, `audit-correction-live`, `audit-history-pages`; PASS; screenshots; confirm the paper fixture test still passes. **Step 5:** verify, commit, push.

### Task 8: Individual audit pages, Templates, Expiry, Racks, Barcode, Team access

**Files:** Modify `ui/individual.js`, `ui/individuals.js`, `ui/individualReports.js`, `ui/templates.js`, `ui/expiry.js`, `ui/racks.js`, `ui/barcode.js`, `ui/barcodeAdmin.js`, `ui/team.js`, `css/audit.css` remaining sections (`aud-picker*`, `aud-badge-*`, `aud-prev`, `aud-edit`, `aud-keys`, `aud-seg`).

- [ ] **Step 1:** Failing tests: expiry status and barcode status render as `.aud-status` words with state class; Team access status words `✓ has all`/`◐ has some`/`— none` keep their text but sit in `.aud-status`; individual row money uses `auditMoney`; no `.aud-chip` remains in any ui file. **Step 2:** FAIL. **Step 3:** Redraw. **Step 4:** run `audit-expiry*`, `audit-barcode*`, `audit-companies`, `audit-quick-wins`, `audit-individual*`, `audit-history*`; PASS; screenshots of every page. **Step 5:** verify, commit, push.

### Task 9: Close-out

**Files:** Modify `tests/unit/audit-look.test.js` (empty `ALLOWED`), `css/audit.css` (remove anything left: hex, gradients, uppercase, `rgba`, duplicate selector rules), `docs/modules/audit.progress.md`, `docs/CHANGELOG.md`, `docs/modules/DESIGN_SYSTEM.md`, `docs/MODULES.md` if it names the crimson accent.

- [ ] **Step 1:** Empty `ALLOWED`; run `npx vitest run tests/unit/audit-look.test.js`; Expected: FAIL until leftovers are removed. **Step 2:** Fix leftovers; PASS. **Step 3:** Full `npm run verify`; `git diff 3d70066 --stat -- js/modules/audit/ui/print.js js/modules/audit/ui/exports.js js/modules/audit/domain/export.js js/modules/audit/domain/report.js js/modules/audit/domain/xlsx.js` is empty. **Step 4:** Full screenshot pass of all 20 routes in four combinations, overflow check at 390. **Step 5:** Write the docs; commit, push.
