# Emergency Billing redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (inline; the owner chose Superpowers for the whole job). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redraw Emergency Billing (billing screen, popups, History, report window, Settings, Settings > Receipt) so the cashier sees Net payable, Cash, Change and Save without scrolling, and the owner sees status word and amount first, with no change in behaviour and no change on paper.

**Architecture:** Look-and-layout only, in `css/ebill.css` (edited in place, `eb-`/`ebs-` prefixes, tokens only) plus small markup changes in `js/modules/ebill/ui/*.js` (moves and wrappers, ids and `data-*` hooks kept). The billing screen becomes a flex column whose grid scrolls inside itself; Save moves into the totals column. Paper rules are fenced and pinned first, so every later task is checked against them.

**Tech Stack:** Plain JS ES modules, one global stylesheet, Vitest + jsdom page tests, stub-data screenshot harness (real shell and real pages, stubbed `data/api.js`, `data/products.js`, `data/offline.js`; real Chrome via `playwright-core`, `--no-sandbox`) kept outside the repo.

**Spec:** `docs/superpowers/specs/2026-12-16-ebill-redesign-design.md` (approved 16 Dec 2026, all recommendations taken). Harness: `/tmp/claude-0/-home-claude/96e97c1e-346d-56f9-8bbf-c198bde68e12/scratchpad/harness` (`node server.mjs` on 8099, `OUT=shots/after-tN node shots.mjs <view-prefix>`; `SZ=desk,phone,small,mid TH=light,dark`).

## Global Constraints

- Behaviour must not change at all. One invoice id per bill (made at first save attempt, reused on retries); Save always asks for the PIN; the bill stays open on any failure and clears only after the server confirms; invoice or hold written to the device first; the server decides totals, limits and PIN; six held bills on screen; Search receipt; Product Help with three filters; stock always labelled "saved on this device, not live"; no batch, expiry, barcode or cost column (EB-1); emergency invoices never posted to Sales or Candela.
- Never create, hold, refund, correct or save an invoice, set a PIN, change a limit, register or switch off a device, change receipt settings, or grant a permission on the live database while testing. Everything is checked against stub data in the harness. Never touch Supabase.
- Do not touch: `js/modules/ebill/data/*`, `js/modules/ebill/domain/*`, `js/core/*`, `js/core/offlineContext.js`, Inventory product helpers, `supabase/`, any Foundation core file, `sw.js` (built at deploy, never staged).
- Paper is frozen: `#eb-print-root`, `.eb-rc*`, `@page eb58/eb80`, the `@media print` block, the Settings preview (`.eb-rc-preview`), CSV/Excel/PDF exports, slip wording. Colour literals (`#000`, `#fff`) only inside the paper fence.
- Keep the keyboard exactly: F2 and F5 open Product Help from anywhere (F5 never reloads); Escape is never swallowed, never leaves full screen, closes whichever popup is open; full screen stays until Exit full screen (`html.eb-full` hides header, tabs, status bar); Enter in the code box adds the line; Ctrl/Cmd+S saves; F9 focuses qty; F11 toggles unit.
- `.eb-desk` height stays `100dvh` minus `--eb-top` (measured in `pos.js` by `el.style.setProperty`); pinned parts must not cover Net payable or Save at 1366x768 or 1280x720.
- Security: the PIN is never shown, logged, in a URL, or kept after its dialog closes; PIN fields are `type=password`, numeric `inputmode`, `autocomplete` off, `maxlength` 6 (as now); a server refusal is shown as written inside `role="alert"`, marks outside it; closing a dialog clears its fields. Refund and Correct stay manager-only, need a reason, keep their confirmations, and are never the filled button on a row.
- Keep every action, message, confirmation, filter, status, "not included in the server totals" and `-INCOMPLETE` warning, word for word.
- CSP: no inline `style=`, no inline scripts, no `innerHTML`; `html` tagged template only; `render()` takes `html` output only and drops bare `<tr>`/`<td>` (render whole tables); `el.style.setProperty` is allowed.
- Class names: `eb-` (`ebs-` in Settings); no bare names (`.field`, `.btn`, `.note`, `.sr`, `.hdr` belong to shared files); run `tests/unit/css-class-collisions.test.js` after every stylesheet change. No new stylesheet (so no `index.html`, service-worker list or `tools/sw-precache.mjs` change).
- Colour: red = wrong or blocked, green = confirmed, amber = attention (pending, offline, stock). Status is never colour only (word and mark). Touch targets at least 44 px on a phone; Save, Hold and quantity easy to hit on the counter PC (at least 32 px). Visible focus rings, never clipped (`outline-offset:-3px` where `overflow:hidden`). Safe-area padding kept. No sideways page scroll at 390 px outside tables that scroll by design.
- Sizes and modes, equally: 1366x768, 1280x720, 760 to 1100 px (POS breakpoints 1100 and 1000), 390 px phone; light and dark.
- Data limits to test: 300-line bill, 60-character product name, 30,000-product copy (Product Help pages 50 rows), 5,000 invoices in a report, six held bills, many pending or failed invoices, a refund dialog with many lines, a long customer name, a long shop name.
- After adding or removing a test file run `node tools/gen-module-facts.mjs`. Every task: `npm run verify` exits 0, commit with `git add -A . ':!.superpowers'`, `git fetch origin` then `git -c push.negotiate=true push` (retry on 503, never force), `git ls-remote origin redesign/ebill` equals the local head. Every commit message ends with the two attribution lines (`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_013V6hrbaLaHgeDtL6vaXczP`). Push to `redesign/ebill` only; never merge to `main`. After a long pause re-check the repo head, the remote and `main`, and that the harness server runs.

## Rulings made while planning (recorded in the ledger as `Ruling: ... - cost if wrong`)

- **Boxes removed ("remove unneeded boxes", owner, 16 Dec).** Only boxes that change nothing saved, printed or counted: the **U.Dist** column and its Σ cell (a derived display figure, not in the payload or the slip) and the **"Sale and Return"** label (there is no Return button). Kept, because each feeds the saved bill or the slip: Receipt disc tick and its Rs/% box, VAT / sales tax %, Adjustment, Additional comments (joined into the invoice comments), Receipt type. Cost if wrong: the owner names more boxes and each goes in one small task; U.Dist comes back with one revert.
- **Popups keep `.eb-modal`** (question 1, recommendation taken); no move to native `<dialog>`. Cost if wrong: Tab is not trapped in popups, as today.
- **"Workspace / Emergency POS" line hidden on the billing screen only**, by `.workspace-main:has(.eb-desk) .workspace-crumb { display: none }` in `css/ebill.css`.
- **Markup moves** needing tests to move with them: `#eb-save` and `#eb-new` into `aside.eb-side`; History columns reordered; wrappers for the strip and the phone bar. Ids, `data-act` and `data-*` hooks unchanged.

## Review Focus

Failure modes the spec implies that no single task's ordinary tests would catch, most likely first. Each has a test in the owning task (marked).

- (a) Status never by colour alone: every `.status-word` and sync word carries a mark and a word (T3, T9).
- (b) Failed save leaves the bill open, the same invoice id on retry, the PIN cleared and the refusal word for word in `role="alert"` (T8, with `ebill-page.test.js`).
- (c) 300-line bill, 60-character name, six held bills, many pending rows: Net payable and Save stay on screen at 1366x768 and 1280x720 without page scroll (T4, T5, T15 harness check).
- (d) F2, F5, Enter and Escape in normal and full-screen mode, run with real keys in Chrome (T14).
- (e) Printed slip byte-identical and the Settings preview matches it (T1 pins, T13 re-checks).
- (f) History keeps "not included in the server totals" and `-INCOMPLETE`; the report warning keeps every word (T9, T11).
- (g) Refund and Correct manager-only with a reason, never filled on a row (T10).
- (h) Focus rings visible everywhere, including inside scroll containers (T1 test, T15 real Tab check).
- (i) 760 to 1100 px and 390 px in light and dark: no crushed name column, no sideways page scroll (T15).
- (j) Popup tops are not under the app header and Close is mouse-reachable (T2).

## File Structure

- `css/ebill.css`: the only stylesheet changed; paper rules fenced and untouched.
- `js/modules/ebill/ui/pos.js`, `history.js`, `productHelp.js`, `heldBills.js`, `receiptSearch.js`, `reportDialog.js`, `dialog.js`, `settings.js`, `receiptForm.js`: markup only. `receiptPrint.js` is paper and is not edited.
- `tests/unit/ebill-look.test.js` (new): paper fence, paper hashes, token guard, dead-class guard, focus and `[hidden]` guards, new-markup tests. Modelled on `tests/unit/str-look.test.js` (helpers `frozenSpans`, `outsideFrozen`, `frozenParts`, `balanced`) and `access-look.test.js`.
- `tests/fixtures/ebill-paper-blocks.css` (new): byte copy of the fenced paper rules.
- Docs at close-out only.

## Task recipe (applies to every task from T2)

1. Write the new-markup or CSS test first; run `npx vitest run tests/unit/<file>`; **see it fail** for the right reason.
2. Implement; run the same test green.
3. Run every page test that reads the touched markup (`ebill-page`, `ebill-held-page`, `ebill-history-page`, `ebill-offline-page`, `ebill-pos-cleanup`, `ebill-settings`) and `css-class-collisions`.
4. Screenshots with the harness for the task's views (1366x768, 1280x720 where listed, 390, light and dark; normal and stress data); overflow check on every shot; ask "what would I remove?" and remove it.
5. CSS-only fixes get a regex test in `ebill-look.test.js`. A guard only counts once proved with a fake rule (inject a broken row, a 400 px element, an unwrapped 80-character name, a colour literal; see it go red; remove it).
6. `npm run verify` (read the output), ledger line `task-done`, commit, push, confirm the remote head.

Ledger: `.superpowers/sdd/2026-12-16-ebill-redesign/progress.md` (`task-start TN`, `task-done TN`, `Ruling: ...`; never staged).

---

### Task 1: Guards and the paper fence

**Files:**
- Modify: `css/ebill.css` (add `/* paper:begin print */` before and `/* paper:end */` after each paper region: `#eb-print-root`, `.eb-rc*`, `@page eb58/eb80`, `@media print`, `.eb-rc-preview`; comments only)
- Create: `tests/fixtures/ebill-paper-blocks.css`, `tests/unit/ebill-look.test.js`
- Modify: `docs/MODULE_FACTS.md` (generated)

**Interfaces:**
- Produces: in `ebill-look.test.js`: `const FILES = ['css/ebill.css']`, `const ALLOWED = [...]` (initially lists every guard category that currently fails, emptied in T15), `PAPER_JS = { 'js/modules/ebill/domain/receipt.js': <sha256>, 'js/modules/ebill/ui/receiptPrint.js': <sha256>, 'js/modules/ebill/domain/reportFile.js': <sha256> }` computed from the files as they are now.

- [ ] Add the fences; confirm `git diff css/ebill.css` shows only comment lines.
- [ ] Copy the fenced regions byte for byte into `tests/fixtures/ebill-paper-blocks.css` (as `str-paper-blocks.css` was made).
- [ ] Test `paper rules equal the pinned copy`: `frozenParts(css)` joined equals the fixture; **change a print rule by one character and see it go red**, then restore.
- [ ] Test `paper JS is pinned`: sha256 of each file in `PAPER_JS`.
- [ ] Test `no colour literal, gradient, pill radius (999px or 50%), uppercase or letter-spacing label, rem/em/px font-size or !important outside the fence` on `outsideFrozen(css)`, skipping `ALLOWED`; run to see which categories fail today and list them in `ALLOWED` with a comment "emptied in T15".
- [ ] Test `no dead eb- class`: every `.eb-*`/`.ebs-*` selector in the CSS appears in the source under `js/` (walk as `access-look.test.js` does); same `ALLOWED` rule.
- [ ] Tests `focus ring is not removed` (no `outline: none` without a `:focus-visible` replacement), `hidden wins on grid fields` (a `[hidden]` rule exists for each grid element that toggles `hidden`), `checkboxes have a size` (`input[type='checkbox']` rule with width and height).
- [ ] Prove each guard with a fake rule, then remove it. Run `node tools/gen-module-facts.mjs`, `npm run verify`, commit, push.

### Task 2: Foundations, popup layer, billing room

**Files:** Modify `css/ebill.css`. Test: `tests/unit/ebill-look.test.js`.

**Interfaces:** Produces the base look every later task uses: `.eb` surface on `--surface` (no mint panel), controls on `--surface`/`--text`/`--control-border` (fixes white inputs in dark), labels in sentence case, `--fs-*` sizes, 1 px ruled tables (`.eb-table`), plain table heads on `--surface-2`, `.eb-modal` above the shell header (z-index above 60 and `top:0`), `.workspace-main:has(.eb-desk) .workspace-crumb { display: none }`.

- [ ] Tests: `.eb-modal` z-index is greater than the header's (parse `css/shell.css` for `.hdr` z-index, currently 60); the crumb rule exists; no `--primary-soft-border` 3 px table borders; `.eb-lbl` has no `text-transform`.
- [ ] Implement. If `#content` makes its own stacking layer so the popup stays under the header, raise the layer only while a popup is open with `.workspace-main:has(.eb-modal)`; measure in the harness with `elementFromPoint` on `#ph-code` and the Close button (they must return the popup, not `header.hdr`) at 1366x768.
- [ ] Screenshots: `pos-empty`, `pos-help`, `hist-detail`, light and dark.

### Task 3: Billing strip and sync

**Files:** Modify `js/modules/ebill/ui/pos.js` (`drawSync`, the `.eb-bar`), `css/ebill.css`. Test: `tests/unit/ebill-look.test.js`, `ebill-offline-page.test.js` (read only).

**Interfaces:** Produces `.eb-bar` as one line: status, `#eb-sync`, `#eb-full`. Sync words use shared `.status-word` (`is-attention` Offline and Pending, `is-bad` Failed, `is-ok` Ready) each with a mark (`! Offline`, `! Failed 6`, `Pending 8`, `✓ Ready for offline billing`). The "Sale and Return" `<span class="eb-tab">` is removed (ruling). The two offline sentences stay in `#eb-note` as one quiet two-line row.

- [ ] Test `sync words carry a mark`: mount `pos.js` with stub invoices and read `#eb-sync` text for Offline, Pending, Failed, Ready (copy the harness-free mounting from `ebill-offline-page.test.js`); assert each state text starts with its mark and no state is a bare colour class.
- [ ] Test `Sale and Return label is gone`: no element with class `eb-tab` in the mounted page.
- [ ] Implement; keep `.eb-sync-list` (`details`) and its `.eb-st` words, restyled with marks.
- [ ] Screenshots: `pos-offline`, `pos-sync-many` at 1366x768, 1280x720, 390.

### Task 4: Invoice grid

**Files:** Modify `pos.js` (`drawLines`, `drawFoot`), `css/ebill.css`. Test: `ebill-look.test.js`, `ebill-page.test.js`.

**Interfaces:** Produces `.eb-grid` as a scroll container (`min-height:0; overflow:auto`) with sticky `thead` and sticky `tfoot` (Σ row). Ruled rows. Columns: Sr., Code, Name (generic and stock warning as quiet second line with `!` mark), Unit, Rate, Qty, Discount, Total, delete. **U.Dist column and its `data-udist` / `data-sum="udist"` removed**, along with the `udist` helper (ruling). Qty, discount and delete controls at least 32 px high on the counter, 44 px under 640 px.

- [ ] Tests: `grid has no U.Dist column` (headers equal the nine names above); `lines still total correctly` (existing assertions in `ebill-page.test.js`, edited only where they read `data-udist`, recorded as a ruling); `thead and tfoot are sticky` (regex on the CSS); `name wraps` (`overflow-wrap:anywhere` on the name cell, proved with an 80-character name).
- [ ] Implement. Filler rows stay in markup, styled as faint rules.
- [ ] Screenshots: `pos-few`, `pos-300`, `pos-longname`, `pos-stock-warning`; at 1366x768 and 1280x720 count visible lines (target about 11) and confirm the Σ row is not clipped.

### Task 5: Totals ladder, Save, bottom row, phone bar

**Files:** Modify `pos.js` (template only), `css/ebill.css`. Test: `ebill-look.test.js`, `ebill-page.test.js`, `ebill-pos-cleanup.test.js`.

**Interfaces:** `aside.eb-side` order: quiet ruled lines (Gross total, Customer discount %, Receipt disc tick with Rs/% and amount, Net gross total, Adjustment, VAT / sales tax %), then **Net payable** (`#eb-net`, large tabular figure, no coloured block, label as plain text above it), Receipt fieldset (`#eb-cash`, `#eb-cash-entry`, Change, Still due), then `#eb-save` and `#eb-new`. `.eb-bottom` keeps hold navigation (`[data-held-nav]`, `[0 / 6]`), payment mode, `#eb-comments`, `#eb-more`, print options, `#eb-rsearch`, `#eb-rtype`. Under 640 px, `.eb-actions` (Net payable and Save) is pinned to the bottom with `env(safe-area-inset-bottom)` and publishes its height as `--eb-bar` so the grid's last line is never covered.

- [ ] Tests: `Save and New live in the totals column` (`#eb-save.closest('.eb-side')`); `ids and handlers survive` (existing save, hold and cash tests pass unedited); `Net payable has no background block` (no `background` using `--primary` on `.eb-net`); `Change shows words with its colour` (Short by / Change text in the DOM); `pinned bar publishes --eb-bar`.
- [ ] Implement. Run the real-key check later in T14; here confirm Tab order is code box, grid, cash, Save.
- [ ] Screenshots: `pos-empty`, `pos-few`, `pos-300`, `pos-offline` at 1366x768 and 1280x720 (assert with `getBoundingClientRect` that `#eb-net`, `#eb-cash` and `#eb-save` are inside the viewport and the page does not scroll), and 390 (`pos-save-phone`).

### Task 6: Product Help

**Files:** Modify `productHelp.js`, `css/ebill.css`. Test: `ebill-look.test.js`, `ebill-filter.test.js` and `ebill-large-data.test.js` (read only).

**Interfaces:** Head on one line (`#ph-code`, `#ph-global`, online word, Clear, Refresh stock, Close); `#ph-note` keeps "saved on this device, not live"; chips quiet; table ruled with name and stock the heavier columns; `.eb-tag` for no stock with a mark; filter row quiet; foot keeps `#ph-nav` and key hints. Table keeps its own horizontal scroll under 1150 px.

- [ ] Tests: `Product Help head is one row`, `no-stock tag has a mark`, `table scrolls inside its wrapper` (overflow-x on `.eb-table-wrap`).
- [ ] Screenshots: `pos-help`, `pos-help-stress` (long name and supplier), 30,000-product copy (`scn=big`), at 1366x768 and 390; harness overflow check.

### Task 7: Held bills and Search receipt

**Files:** Modify `heldBills.js`, `receiptSearch.js`, `css/ebill.css`. Test: `ebill-look.test.js`, `ebill-held-page.test.js`.

**Interfaces:** Held table: Customer or label and Net total bold, Resume outlined, Delete quiet text, "on screen" tag with a mark, where-labels keep their words. Search receipt: invoice number and **Print** (outlined).

- [ ] Tests: `Resume is not the only filled button` (no `.btn-primary` in the held table); six rows and a 70-character label fit (`overflow-wrap:anywhere`).
- [ ] Screenshots: `pos-held6`, `pos-rsearch` at 1366x768, 390.

### Task 8: Question dialog and PIN

**Files:** Modify `dialog.js`, `css/ebill.css`. Test: `ebill-look.test.js`, `ebill-page.test.js`.

**Interfaces:** Same `ask(...)` signature and behaviour. Look: sentence-case labels, one filled button, refusal as `p.note.note-error[role=alert]` with the `!` mark drawn by CSS (text unchanged), PIN field as today. Focus returns to the opener.

- [ ] Tests (Review Focus b): wrong PIN shows the refusal text word for word inside `[role=alert]`, the field is empty and focused, the bill is still open and the second attempt sends the **same** `invoice_id` (the existing `ebill-page.test.js` case; add the assertion if missing); closing the dialog removes the PIN input from the document; the PIN input is `type=password`, `inputmode=numeric`, `maxlength=6`, `autocomplete` not `on`.
- [ ] Screenshots: `pos-pin`, `pos-pin-wrong` at 1366x768 and 390, light and dark.

### Task 9: History list and filters

**Files:** Modify `history.js`, `css/ebill.css`. Test: `ebill-look.test.js`, `ebill-history-page.test.js`.

**Interfaces:** Filters as a quiet row (ids `#hs-from #hs-to #hs-text #hs-status #hs-mode #hs-sync` unchanged). Summary line (`#hs-summary`) keeps its words. Warning as `.note-error` with `!`, every word and both buttons kept. Table columns in this order: Invoice, Date and time, Customer, **Net**, **Status**, Staff, Items, Gross, Discounts, Payment, Sync, Device, PIN. Status cell uses `.status-word`: `✓ Posted`, `Part refunded`, `Refunded`, `Corrected`, `! Failed`, `Pending`; a local row's Status cell now holds its own word (today empty). Refunded amount in red parentheses via `ledgerMoney`. Rows keep `tr.eb-click[data-key]`.

- [ ] Tests: `every status has a mark and a word`; `local rows have a status word`; `warning keeps its sentence` ("not included in the server totals" and `-INCOMPLETE` where shown); `Invoice number does not wrap mid-word` (`white-space:nowrap` on the first column); `Device cell shows the label`, not a clipped id.
- [ ] Screenshots: `hist`, `hist-stress`, `hist-offline`, `hist-cashier` at 1366x768, 900, 390.

### Task 10: History detail with Refund and Correct

**Files:** Modify `history.js`, `css/ebill.css`. Test: `ebill-look.test.js`, `ebill-history-page.test.js`, `ebill-refund.test.js` (read only).

**Interfaces:** Detail popup: head (title, status word, Print receipt filled, Close), lines table scrolls inside, totals as `dl.eb-totals` ruled, Changes list, manager actions **Correct** and **Refund...** outlined (not filled). Refund popup sits above the detail (own layer), header and reason box visible without page scroll, lines table scrolls inside, "Refund all remaining" quiet, error in `role="alert"`.

- [ ] Tests (Review Focus g): cashier sees neither Correct nor Refund; manager sees both and neither has `btn-primary`; refund and correct need a reason (existing cases stay green); the refund confirm still asks.
- [ ] Screenshots: `hist-detail`, `hist-detail-many`, `hist-refund` at 1366x768 and 390.

### Task 11: Report window

**Files:** Modify `reportDialog.js`, `css/ebill.css`. Test: `ebill-look.test.js`, `ebill-report-file.test.js` (read only; exports are paper).

**Interfaces:** Warnings keep every word and Upload now, with `!`. Six totals as a ruled line (`.ledger-total` where it fits), Net after refunds bold. Days table scrolls inside. Downloads unchanged, CSV/Excel/PDF files untouched.

- [ ] Tests: warning text equals today's, byte for byte (copy the strings from `reportDialog.js` into the test); four download buttons present.
- [ ] Screenshots: `hist-report` at 1366x768 and 390, with a 5,000-invoice report.

### Task 12: Settings (staff, shop, devices)

**Files:** Modify `settings.js`, `css/ebill.css`. Test: `ebill-look.test.js`, `ebill-settings.test.js`.

**Interfaces:** Sections are separate ruled blocks with `--space-5` between. Filled button only where needed: Set PIN on someone who may bill and has no PIN; Change on the shop defaults. Remove PIN and Switch off are quiet text buttons. A switched-off device reads `✕ Switched off` (red) with its reason. `window.confirm` on Remove PIN stays (behaviour unchanged).

- [ ] Tests: `no more than one filled button per section row`; `Remove PIN and Switch off are not filled`; `locked and disabled are marked with a word`; existing PIN and limit tests stay green.
- [ ] Screenshots: `settings` at 1366x768 and 390.

### Task 13: Settings > Receipt form and preview

**Files:** Modify `receiptForm.js` (form wrappers only), `css/ebill.css` (outside the fence). Test: `ebill-look.test.js`, `ebill-receipt.test.js` (read only).

**Interfaces:** Two-column form with the preview (`#rc-preview.eb-rc-preview`) sticky beside it on desktop, after the form on a phone. **Save receipt settings** filled; Print a test slip outlined; Back to plain defaults quiet. `receiptHtml` and the preview rules are untouched.

- [ ] Tests (Review Focus e): paper pins from T1 still green; the preview markup for a fixed settings object equals the slip markup from `receiptHtml` (existing check).
- [ ] Screenshots: `settings-receipt` at 1366x768 and 390; compare the preview region with the T0 shot, it must not move at all.

### Task 14: Full-screen mode and real keys

**Files:** Modify `css/ebill.css` only if a defect appears. Test: harness script `keys.mjs` (outside the repo), plus a regex test for the `html.eb-full` rules.

- [ ] In Chrome with real key presses in normal and full screen: F2 and F5 open Product Help and F5 does not reload; Escape closes the popup and does not leave full screen; Enter in the code box adds the line; Ctrl+S asks for the PIN; the header and tabs stay hidden in full screen.
- [ ] Confirm Net payable, Cash, Change and Save are inside the viewport in full screen at 1366x768 with a 300-line bill. Screenshot `pos-full`.

### Task 15: Sweep and matrix

**Files:** Modify `css/ebill.css`, `tests/unit/ebill-look.test.js` (empty `ALLOWED`).

- [ ] Convert whatever still fails a guard (colour literals, `rem` sizes, pill radii, `!important`); `ALLOWED` becomes empty; every guard green.
- [ ] Full matrix: every view in `shots.mjs` at desk, small, mid, phone, light and dark, normal and stress data; overflow check clean; real Tab pass proves focus rings on the code box, qty, Save, a History row, a Settings button; look at 760 to 1100 px.
- [ ] Prove the detectors once more (broken row, 400 px element, unwrapped 80-character name, print-rule change).
- [ ] `npm run verify` full.

### Task 16: Review and close-out

- [ ] Fresh read-only `feature-dev:code-reviewer` over the whole branch with the rules and file list (not my conclusions), asked specifically to confirm no `data/` or `domain/` file and no paper rule changed; verify each finding before acting; fix Critical and Important red then green; ledger the minors as deferred.
- [ ] Docs: `docs/modules/ebill.progress.md`, `docs/CHANGELOG.md` (with an honest "Still rough", and the line that screenshots are stub-data harness shots, not a real phone or printer), `docs/modules/DESIGN_SYSTEM.md` (Emergency Billing section), `docs/modules/ebill.md` (look test and paper fence), `docs/DEVICE_ACCEPTANCE_CHECKLIST.md` (short look-and-feel line; printer checks are a repeat); run `tests/unit/docs-consistency.test.js`.
- [ ] Handoff doc to this Project (`claude/ebill-redesign-handoff-2026-12-DD.md`) and a line in `areas/dua.md`; delete the plan workspace; finish the branch without merging.

---

## Self-review

- **Spec coverage:** problems 1 to 3 (T4, T5), 4 and 5 (T2, T5), 6 (T3), 7 (T2, T15), 8 (T5), 9 to 11 (T2, T6 to T11), 12 to 14 (T9), 15 (T12, T13); questions 1 to 3 are rulings above; paper freeze T1 and T13; full screen T14.
- **Types and names:** `--eb-bar` (T5) and `--eb-top` (existing) are the only published variables; ids unchanged; `ALLOWED` set in T1, emptied in T15.
- **Proportion:** tasks carry names, signatures, assertions and commands; no function bodies.
