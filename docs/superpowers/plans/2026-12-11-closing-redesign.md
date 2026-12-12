# Closing redesign implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline). Steps use checkbox syntax. Ledger: `.superpowers/sdd/2026-12-11-closing-redesign/progress.md` (`task-start`, `task-done`, `Ruling: … - cost if wrong` lines).

**Goal:** Redraw the twelve Closing screens in the Dispensary Register look with tokens only, keeping every figure, rule, permission, draft and sync behaviour.

**Architecture:** Same routes, markup bones, `cls-` hooks and `data-` attributes, with small markup changes. One stylesheet (`css/closing.css`) replaces `closing.css` + `closing-grid.css`. Shared parts (`.ledger-total`, `.status-word`, `.note-info`, bracket money from `js/shared/format.js`) are reused, not reinvented. The two printed papers are fenced and pinned by a fixture first.

**Tech Stack:** plain JS ES modules, CSS tokens, vitest + jsdom, Playwright + Chrome for screenshots (harness in the scratchpad, outside the repo).

**Spec:** `docs/superpowers/specs/2026-12-11-closing-redesign-design.md` (approved 12 Dec with all five recommendations).

## Global Constraints

- No new dependency, build step, inline `style=`, inline script or `innerHTML`. CSP `style-src 'self'`. New classes keep the `cls-` prefix.
- Do not touch `js/modules/closing/domain/`, `data/api.js`, `supabase/`, `manifest.js`, or the data shape Home (`closing-summary.js`, `domain/*`), Manager (`ledgerPanel.js`) and Sales (`sales/data/api.js`) read. `tests/fixtures/closing-cases.json` and every existing `closing-*` test stay green untouched.
- Paper is never restyled: thermal slip, A4 sheet, grid `@media print`, `domain/sheet.js`, `domain/pdf.js`, `ui/print.js`.
- Red = money wrong (a loss is bracketed and red), green = confirmed, amber = attention; status is never colour only. Cashier targets 44 px or more; keep safe-area padding.
- Variance strings stay as tests pin them (`250.00 (Less)`, `▼ Less`, `▲ Plus`, `✓ Variance`, `−1,777.00` on the Final card). Untouched tests also need `.cls .cls-trow.cls-trow-signed` with `grid-column: 1 / -1`, `.cls .btn-sm > span[aria-hidden='true'] { display: inline`, and the A4 `.cls-a4-nums` rule verbatim.
- Per task: `npm run verify` exit 0 (read the output; run `node tools/sw-precache.mjs` when a loaded file is added or removed); commit; `git fetch origin main:refs/remotes/origin/main`; `git -c push.negotiate=true push` (retry on 503, never force); `git ls-remote origin redesign/closing` equals `git rev-parse HEAD`. Push to `redesign/closing` only, never merge.
- Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_013V6hrbVBGQhFwk6ssBiN65`.
- After each page group: screenshots at 390 and 1280, light and dark, on the stress data too; overflow and target-size report; a "what would I remove?" critique. After any pause: re-check head, remote and the screenshot server (`harness/server.mjs`, port 8091; it is currently down).

## Review Focus

1. Progress, 14-section jump bar and the pinned strip sit under the shell bars (`top: var(--stick-top`); the Back/Next bar clears the phone bottom bar and stops being pinned while a box has focus. Tests: CSS text; harness stack measurement.
2. A 9-digit amount, a negative variance, paisa and a 60-character name do not clip or overflow at 390 px; number inputs keep `inputmode`. Tests: `is-long` helper cases; harness stress shots with the overflow detector, proven by an injected broken row.
3. Save-chip states and the submit gate read without colour (words and a glyph). Test: each state's text and class.
4. Paper byte-identical: fixture for the CSS, hashes for `sheet.js`, `pdf.js`, `print.js`.
5. Correction, submit, conflict and reopen dialogs, toasts and the reason box are token-only and legible in both themes. Home's closing summary and Manager's credit panel are unchanged (their tests green, `git diff --stat` empty for them).

---

### Task 1: Guards and the paper fence

**Files:** Create `tests/unit/closing-look.test.js`, `tests/fixtures/closing-paper-blocks.css`. Modify `css/closing.css`, `css/closing-grid.css` (fence comments only).

**Interfaces:** Produces local helpers `frozenSpans`/`outsideFrozen` (copy from `inventory-look.test.js`) and `ALLOWED = ['css/closing.css', 'css/closing-grid.css']`, emptied in Task 11.

- [ ] Test: the frozen parts of `css/closing.css` equal the fixture; `paper:begin` appears for the thermal block and the A4 block; `domain/sheet.js`, `domain/pdf.js` and `ui/print.js` match stored sha256 hashes; outside the frozen parts both CSS files have no uppercase transform, gradient, colour literal, `99px` radius or `rem`/`px` font-size (skipped via `ALLOWED`).
- [ ] Run it: the paper tests fail (no fence yet); the token tests are skipped via `ALLOWED`.
- [ ] Fence `#cls-print-root`, `@page cls-thermal` and its `@media print` as `/* paper:begin thermal */…`; fence every `.cls-a4*` rule, `#cls-a4-root`, `@page cls-a4`, the `@media screen and (max-width: 820px)` zoom and the A4 `@media print` as `/* paper:begin a4 */…`. Carry the grid file's `@media print` block (two print variables) into a fence verbatim, so paper is preserved even though nothing prints through it. Write the fixture from the fenced parts. Text unchanged.
- [ ] Run: paper tests pass. Verify, commit, push.

### Task 2: Blocked inline styles and the progress bar

**Files:** Modify `js/modules/closing/ui/ledger.js` (lines 970, 976, 1010, 1013, 1026, 1034, 1180), `ui/sections-late.js` (57, 58, 212, 215), `ui/parts.js`, `css/closing-grid.css`. Test: `tests/unit/closing-look.test.js`, `tests/unit/closing-ledger-markup.test.js`.

**Interfaces:** Produces in `parts.js`: `statusWord(text: string, tone?: 'ok' | 'attention' | 'bad' | 'open'): TemplateResult` (a `<span class="status-word is-{tone}">`), and `longFigure(text: string): '' | 'is-long'` (`is-long` above 12 characters). Rows carry `cls-cols-{n}` instead of `--cols`.

- [ ] Test: no `js/modules/closing/ui/*.js` contains `style=` (add to `closing-look.test.js`); mounting the ledger (copy the mount helper from `closing-pages.test.js`) on section 3 leaves no `[style]` attribute in the container; the progress element has 14 ticks and `section + 1` of them carry `is-on` (the position, as `pct` means today); `statusWord('▼ Less','bad')` has `status-word is-bad`; `longFigure('987,654,321.50')` is `is-long`, `longFigure('1,234.00')` is empty. Run: fails.
- [ ] Replace each `style="--cols: n"` with a `cls-cols-{n}` class (read `closing-grid.css` for the explicit column rules and key them to the class, not to `[style*=…]`). Replace the progress `<span style=width>` with 14 `<i>` ticks. Implement the two helpers. Run: passes; the `style=` guard goes green.
- [ ] Verify, commit, push. Ledger a ruling: the bar now shows the real position (a visible change, intended).

### Task 3: One stylesheet and the shift-mark tokens

**Files:** Modify `css/closing.css` (append the grid rules in their current cascade order), `css/tokens.css` (`--mark-night`, `--mark-morning`, `--mark-evening`, `--mark-handover`, light and dark), `index.html`, `sw.js`; delete `css/closing-grid.css`. Test: `tests/unit/closing-look.test.js`.

- [ ] Test: `css/closing-grid.css` does not exist; `index.html` and `sw.js` do not mention it; `tokens.css` defines the four marks in `:root` and in the dark blocks; the three selectors the untouched tests need are present in `closing.css`. Run: fails.
- [ ] Move the grid file's rules to the end of `closing.css` unchanged, drop the link and the precache line, delete the file, run `node tools/sw-precache.mjs`, add the four tokens (keep today's hues), point the shift-mark rules at them. `FILES` in the guard test becomes `['css/closing.css']`.
- [ ] Take screenshots of every page and compare with `before/`: only differences allowed are none (a pure move). Verify, commit, push.

### Task 4: Page chrome and shared parts

**Files:** Modify `css/closing.css`, `ui/view.js`, `ui/credit.js`, `ui/misc.js`, `ui/history.js`, `ui/book.js`, `ui/bills.js`, `ui/review.js`, `ui/settings.js` (header markup only). Test: `tests/unit/closing-look.test.js`.

- [ ] Test: no `.cls .hero` gradient rule; the page header uses the shared `hero()` with no label; card headings use `var(--font-display)` and no uppercase; `.cls .btn`, `.btn-sm`, inputs and selects have `min-height: 44px` at 640 px and below; a `[hidden]` rule exists for every styled grid or flex element that toggles `hidden`; `.cls` focus rings use `:focus-visible` and are inset (`outline-offset: -3px`) where a parent clips. Run: fails.
- [ ] Implement: plain `hero()` on the eight pages; `.cls` card, heading, button and field rules on tokens; dialogs and toasts on the shared `.dlg` look in both themes; checkboxes given an explicit size. Screenshots (all four combinations), critique, verify, commit, push.

### Task 5: Start and Saved closing

**Files:** Modify `ui/start.js`, `ui/view.js`, `css/closing.css`. Test: `tests/unit/closing-look.test.js`, `tests/unit/closing-start-look.test.js` (mount helper from `closing-pages.test.js`).

- [ ] Test: in the Start DOM the day card precedes the page-links list, which precedes the calendar, then Saved records and the opening card; all nine links are present and the list wraps (no `overflow-x: auto` row); the continue-draft card has a 44 px Continue button; draft rows are still listed in Saved records; on Saved closing a rule-off (`.ledger-total` Net sale, Net cash, variance `.status-word`) precedes the section cards and the final card is last, built from the stored `page.results` only. Run: fails.
- [ ] Implement the reorder and two columns from 1100 px; the quiet calendar; the rule-off on Saved closing. Keep every handler, `data-` key and the section list. Screenshots, critique, verify, commit, push.

### Task 6: Guided ledger frame

**Files:** Modify `ui/ledger.js` (header, save chip, bar, strip, action bar), `css/closing.css`. Test: `tests/unit/closing-ledger-frame.test.js`.

**Interfaces:** Consumes `statusWord`. Produces `.cls-strip` (inside `.cls-bar`), with `data-total` keys `bCash`, `bVarLabel`, `bVar` filled by the existing `paintTotals`.

- [ ] Test: `.cls-bar` uses `top: var(--stick-top, 0px)`; `.cls-nav` on 640 px and below uses `bottom: calc(64px + env(safe-area-inset-bottom` and is `position: static` under `.cls:has(input:focus, textarea:focus, select:focus)`; the strip exists only on sections 9 to 12 (index 8 to 11), stays hidden until a preview exists and until Audit (index 12) was opened this sitting (`S.seen`), then shows after `go(12)` then `go(9)`; a `bVar` loss paints `is-bad`, `✓ Variance` paints `is-ok`, Plus stays plain; each save-chip state (Saved, Saving…, Not saved yet, Offline, Fix the marked fields, Failed, Changed elsewhere) keeps its words and a status class and is a button with a 44 px hit area. Run: fails.
- [ ] Implement the two-line header, chip as `statusWord`, pinned bar, strip, pinned action bar. Ledger rulings: the bar un-pins rather than hides while typing; resuming a draft shows the strip only after Audit is opened again.
- [ ] Screenshots with the stack measurement (header, bar, strip, bottom bar, action bar), critique, verify, commit, push.

### Task 7: Ledger sections

**Files:** Modify `ui/ledger.js`, `ui/sections-late.js`, `css/closing.css`, `css/table-clarity.css` (delete the 14 `.cls` rules). Test: `tests/unit/closing-look.test.js`, `tests/unit/closing-sections-look.test.js`.

- [ ] Test: `table-clarity.css` has no `.cls` rule; a typed input is a box and a calculated figure is not (`.cls-fixed` and the computed cells have no background or border); the carried-forward box is the amber `--attention` tint and read-only; returns rows are not red; each section's sum is a `.ledger-total`, with `.cls-total` and `.cls-total-net` as solid blocks gone; the Audit reconciliation is one block with a `.ledger-total` Net cash and the variance `.status-word`; `.cls-table-strips .cls-fixed` has no fixed `rem` size; `longFigure` is applied to every figure cell, and a 9-digit figure plus paisa and a 60-character name render in the harness without clipping; section headings and 14 section emoji are not rendered (the `icon` fields in `domain/sections.js` stay). Run: fails.
- [ ] Implement: hairline rows, figure columns with `min-width: 0` and right alignment, `is-long` step-down, neutral returns, ruled totals, the reconciliation block, the previous-closing card with bracket money (`ledgerMoney`). Do not change any figure text a test pins. Screenshots of all 14 sections (390/1280, light/dark, stress), injected-broken-row detector proof, critique, verify, commit, push.

### Task 8: Credit, Misc and the histories

**Files:** Modify `ui/credit.js`, `ui/misc.js`, `ui/history.js`, `css/closing.css`. Test: `tests/unit/closing-look.test.js`.

- [ ] Test: each Credit snapshot's stored Total credit is a `.ledger-total`; a negative line is bracketed and red where no existing test pins the minus; Misc's amount column is mono and right-aligned with no total and no age colour; the three histories share a tab row with `aria-current="page"`; cards are ruled hairline sheets. Run: fails.
- [ ] Implement; screenshots, critique, verify, commit, push. Check Manager's `ledgerPanel` tests stay green.

### Task 9: Book and Bill Number Sheet chrome

**Files:** Modify `ui/book.js`, `ui/bills.js`, `css/closing.css` (outside the A4 fence). Test: `tests/unit/closing-look.test.js`.

- [ ] Test: Download PDF is the primary action with the range summary line; the date-range form, presets and first/last shift controls are unchanged; the A4 preview sits on a `--surface-2` backdrop and every `.cls-a4*` rule and the paper fixture are byte-identical; `bills.js` still has no `style=`. Run: fails.
- [ ] Implement chrome only; screenshots of the preview against `before/` (paper pixels must not move), verify, commit, push.

### Task 10: Review and Settings

**Files:** Modify `ui/review.js`, `ui/settings.js`, `css/closing.css`. Test: `tests/unit/closing-look.test.js`.

- [ ] Test: each Review row shows the variance as a `.status-word` (tone from `varianceTone`: ok, attention, bad; Plus never bad); long names wrap without pushing the figure; Settings headings share one style (including "Staff tier names"); the three numbers lead; every control is 44 px at 390 px. Run: fails.
- [ ] Implement; screenshots, critique, verify, commit, push.

### Task 11: The sweep

**Files:** Modify `css/closing.css`, `tests/unit/closing-look.test.js`.

- [ ] Empty `ALLOWED`; run: every remaining literal, uppercase, gradient, pill radius, `rem` size and legacy `--cls-*`/`--g-*` palette fails the guard. Remove them (shift marks use the Task 3 tokens). Confirm the dark theme is the register's teal-black, not navy.
- [ ] Verify, commit, push.

### Task 12: Matrix and review

**Files:** none new (fixes only).

- [ ] Full matrix: 12 routes × 390/1280 × light/dark × normal/stress; overflow, target-size and CSP-error report clean; keyboard focus rings checked after pressing Tab; Home and Manager tests green; `git diff --stat origin/main` shows no change under `domain/`, `data/`, `supabase/`, `home/`, `manager/`, `sales/`.
- [ ] Dispatch a fresh read-only `feature-dev:code-reviewer` over the whole branch with the files and the rules, not my conclusions. Check each finding against the code; fix Critical and Important red then green; ledger minors as deferred. If a rate limit cuts it off, ask it to hand back its report.

### Task 13: Close-out

**Files:** Modify `docs/modules/closing.progress.md`, `docs/CHANGELOG.md` (with an honest "Still rough", and that screenshots are harness shots on stub data, not a phone), `docs/modules/DESIGN_SYSTEM.md`, `docs/modules/closing.md` if a rule's wording changed. Write the handoff doc in this Project; add the memory line to `areas/dua.md`.

- [ ] Run `tests/unit/docs-consistency.test.js` after the docs edits. Delete `.superpowers/sdd/2026-12-11-closing-redesign/`. `npm run verify`, commit, push, confirm the remote head. Do not merge. Final message lists Rulings I made, Deferred minors, the branch and head.
