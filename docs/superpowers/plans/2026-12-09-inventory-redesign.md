# Inventory redesign implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline). Steps use checkbox syntax. Ledger: `.superpowers/sdd/2026-12-09-inventory-redesign/progress.md`.

**Goal:** Redraw the seven Inventory screens in the Dispensary Register look with tokens only, keeping every figure, rule, permission and export.

**Architecture:** Same markup hooks (`inv-` classes, ids, `data-` attributes) with small markup changes for the new look. Two shared classes (`.ledger-total`,
`.status-word`) and the `.note-info` rule move to `components.css`. Screen figures get one formatter module (`ui/fmt.js`). Printed paper is fenced in
`css/inventory.css` and pinned by a fixture.

**Tech Stack:** plain JS ES modules, CSS tokens, vitest + jsdom, Playwright and Chrome for screenshots (harness outside the repo).

**Spec:** `docs/superpowers/specs/2026-12-09-inventory-redesign-design.md`

## Global Constraints

- No new dependency, build step, inline style attribute, inline script or `innerHTML`. CSP `style-src 'self'`.
- No change under `js/modules/inventory/data/` or `domain/`, to `ui/print.js`, `ui/export.js`, the manifest or any export column.
- Classes keep the `inv-` prefix; shared classes are named in `components.css` only.
- Per task: `npm run verify` exit 0, commit, `git -c push.negotiate=true push` (retry on 503), `git ls-remote origin redesign/dispensary-register` equals `git rev-parse HEAD`.
- Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_013V6hrc5cU9uTcJ3Z6Nze5h`.
- Run `node tools/sw-precache.mjs` whenever a loaded file is added or removed (the service-worker test fails otherwise).

## Review Focus

1. Pinned search (Overview) sits under the shell's status bar and tabs at 390 and 1280 px; nothing else on a report page is pinned. Test: CSS text of `.inv-top` uses `var(--stick-top`.
2. A 9-digit quantity, a 10-digit value and a 70-character product name do not overflow the row at 390 px. Test: fmt cases plus harness overflow check.
3. Fractional quantities (0.125, 2.7) and prices (12.5) show their decimals; a negative value shows `(₨ 1,234)` in red. Test: `inventory-fmt.test.js`, screen assertions.
4. Printed paper, `data/`, `domain/`, `print.js`, `export.js` unchanged. Test: paper fixture; `git diff --stat` empty for the others at close-out.
5. Emergency Billing keeps its `.note-info` look. Test: `components.css` holds the rule and `inventory.css` does not.

---

### Task 1: Guards and the paper fence

**Files:** Create `tests/unit/inventory-look.test.js`, `tests/fixtures/inventory-paper-blocks.css`. Modify `css/inventory.css` (fence comments only).

**Interfaces:** Produces the test helpers `frozenSpans`/`outsideFrozen` (copied from `audit-look.test.js`, kept local) and an `ALLOWED` list holding `css/inventory.css` until Task 8.

- [ ] Write the test: paper blocks of `css/inventory.css` equal the fixture; one `paper:begin` region; outside the frozen parts no `text-transform: uppercase`, no gradient, no colour literal, no `999px` radius, no `font-size` in `rem` or `px` (tokens only); no inline `style=` in any `js/modules/inventory/ui/*.js`.
- [ ] Run it: the paper tests fail (no fence yet), the token rules are skipped via `ALLOWED`.
- [ ] Wrap the `#inv-print-root { display: none }` rule and the `@media print` block in `/* paper:begin inventory print */ … /* paper:end */`; write the fixture from those parts. Do not alter their text.
- [ ] Run again: paper tests pass. Verify, commit, push.

### Task 2: Shared parts in `components.css`

**Files:** Modify `css/components.css`, `css/inventory.css` (remove `.note-info`). Test: `tests/unit/shared-register-parts.test.js`.

**Interfaces:** Produces classes `.ledger-total`, `.ledger-total-label`, `.ledger-total.neg`, `.status-word`, `.status-word.is-open|is-ok|is-attention|is-bad`, and `.note-info` (same declarations as today).

- [ ] Test: `components.css` defines `.ledger-total` with `border-top: 1px solid var(--control-border)` and `border-bottom: 4px double var(--control-border)`; each `.status-word` state defines colour and border colour from tokens; `.note-info` is in `components.css` and not in `inventory.css`; none of these rules has a colour literal.
- [ ] Run: fails. Implement by copying Audit's `aud-total` and `aud-badge` rules with the shared names; move `.note-info` verbatim. Run: passes. Verify, commit, push.

### Task 3: Figures

**Files:** Modify `js/modules/inventory/ui/fmt.js`, `ui/overview.js` (use the shared `qty`). Test: `tests/unit/inventory-fmt.test.js`.

**Interfaces:** `rs(n): string`, `rsClass(n): '' | 'neg'`, `unitPrice(n): string`, `qty(n): string`, `days(n)` and `dayTime`/`clock` unchanged.

- [ ] Test names and assertions: `rs(1234)` is `₨ 1,234`; `rs(-1234)` is `(₨ 1,234)`; `rs(-0.4)` is `₨ 0` (no minus on a part of a rupee); `rs('x')` is `₨ 0`; `rs(1234567890)` is `₨ 1,234,567,890`; `rsClass(-1)` is `neg`, `rsClass(0)` is empty; `unitPrice(12.5)` is `₨ 12.50`, `unitPrice(12)` is `₨ 12`; `qty(0.125)` is `0.125`, `qty(2.6999999999999993)` is `2.7`, `qty(123456789)` is `123,456,789`, `qty(-4)` is `-4`.
- [ ] Run: fails. Implement with `Intl.NumberFormat` (rupee sign and a space, brackets for a loss, thousandths rounding for quantities). Remove the local `qty` in `overview.js`.
- [ ] Run the existing inventory tests; update only the assertions that spelled the old money form. Verify, commit, push.

### Task 4: Page furniture, frame and Overview

**Files:** Modify `css/inventory.css` (sheet, row, facts, total, chips, controls, status, menu, pinned search), `ui/frame.js`, `ui/overview.js`, `ui/parts.js` as needed. Tests: extend `inventory-overview.test.js`, `inventory-look.test.js`.

**Interfaces:** Produces markup hooks used by Tasks 5 to 8: `ul.inv-list` > `li.inv-row` with `.inv-main`, `.inv-name`, `.inv-meta`, `.inv-facts > .inv-fact`, `.inv-side` (status word and action) and `.inv-qty > b + span`; `section.inv-total` with `.ledger-total`; `.inv-chip` (`aria-selected`); `.inv-controls`.

- [ ] Tests: hero renders no `.hlabel`; Overview shows the ledger total `₨ …` for stock worth for a person with `inventory.view` and not for one without; the search card, not the status card, carries `.inv-top`; `.inv-top` CSS uses `var(--stick-top`; the links list is still `.inv-menu a` with the same hrefs; a fractional quantity (0.125) and price (12.5) render with decimals; "Show more" still works.
- [ ] Run: fail. Build the shared CSS and markup, hero without label, Overview register header. Run: pass.
- [ ] Harness: screenshots of Overview at 390 and 1280, light and dark, overflow check at 390; critique ("what would I remove?"); fix what the picture shows.
- [ ] Verify, commit, push.

### Task 5: Ledger and Reorder

**Files:** Modify `ui/ledger.js`, `ui/reorder.js`, `css/inventory.css`. Tests: extend `inventory-screens.test.js`.

- [ ] Tests: tabs on both screens have `aria-selected` that follows the selection; the total is a `.ledger-total`; facts render as separate `.inv-fact` items; Reorder groups still show count and value; export buttons still produce the same CSV; Reorder's "Other windows" still opens.
- [ ] Run: fail. Implement; run: pass. Harness screenshots, critique, fix. Verify, commit, push.

### Task 6: Excess and Deactivated

**Files:** Modify `ui/excess.js`, `ui/deactivated.js`, `css/inventory.css`. Tests: extend `inventory-screens.test.js`, `inventory-deactivated.test.js`.

- [ ] Tests: the headline is a ledger total and the other summary figures are ruled lines (`.inv-kpi b` still holds the figure, so existing assertions keep working); status words `is-attention`, `is-open`; a negative variance reads in brackets and red; retain, misc save, error paths unchanged; deactivated quantity keeps `neg` and `zero` classes and shows fractional quantities.
- [ ] Run: fail. Implement; run: pass. Screenshots, critique, fix. Verify, commit, push.

### Task 7: Health

**Files:** Modify `ui/health.js`, `css/inventory.css`. Tests: update the Health tests in `inventory-screens.test.js`.

- [ ] Tests: no doughnut canvas, two bar charts drawn; bar colour is read from the theme (`chartTheme().primary`), not a literal; no `style` attribute anywhere in the rendered page; class words are `status-word` with the states in the spec; chips have `aria-selected`; the Negative stock button still lists only negative products, most negative first.
- [ ] Run: fail. Implement; remove `FLAG_COLOR`; run: pass. Screenshots (charts in dark), critique, fix. Verify, commit, push.

### Task 8: Sync, sweep and guard switch-on

**Files:** Modify `ui/sync.js`, `css/inventory.css`, `tests/unit/inventory-look.test.js` (empty `ALLOWED`).

- [ ] Tests: sync history shows a status word per result with the right state; a refused removal still needs the explicit confirm; no hero label.
- [ ] Run: fail. Implement. Remove every remaining literal, pill radius and `rem` size from `css/inventory.css`; empty `ALLOWED`; run the whole look test: pass.
- [ ] Verify, commit, push.

### Task 9: Full matrix and focus

**Files:** whatever the pictures show.

- [ ] Screenshots of all seven screens at 390 and 1280, light and dark; overflow check at 390 for each; keyboard focus ring visible on selected chip, filled button and search in both themes; a 9-digit quantity, a 10-digit value and a 70-character name fixture row on every list screen.
- [ ] Fix what shows (RED test where a test is possible), verify, commit, push.

### Task 10: Close-out

- [ ] `docs/modules/inventory.progress.md`, `docs/CHANGELOG.md` (with Still rough), `docs/modules/DESIGN_SYSTEM.md` (ledger total, status word, `.note-info`), project memory. `git diff --stat` for `data/`, `domain/`, `print.js`, `export.js` is empty. Review (fresh reviewer), fix Critical and Important RED then GREEN, delete `.superpowers/sdd/2026-12-09-inventory-redesign`, finish the branch without merging to main.

## Self-review

- Spec coverage: problems 1 to 10 map to Tasks 1 (guards), 2 (note-info), 3 (3, 4, 10), 4 (7, 8, pinned), 5 to 8 (screens, chips, badges), 9 (focus, overflow).
- Names are consistent: `.inv-fact`, `.inv-side`, `.ledger-total`, `.status-word.is-*`, `rs`, `rsClass`, `unitPrice`, `qty`.
