# Candela Sales Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Candela Sales in the Dispensary Register look, plus the faults the owner approved for fixing (old Ask answer, late History/Credit reply).

**Architecture:** One stylesheet (`css/candela.css`) with all screen rules inside `@media screen` and the print block fenced and pinned. Pages keep their logic; markup changes only. Three small pieces in `ui/parts.js`.

**Tech Stack:** plain ES modules, `html`/`render` helpers, vitest + jsdom.

**Spec:** `docs/superpowers/specs/2026-12-13-candela-sales-redesign-design.md` (approved 13 Dec 2026: "Approved all. Also fix all faults.")

## Global Constraints

- No change to `domain/`, `data/api.js`, `status.js`, `manifest.js`, `supabase/`, Sales rules in `css/sales.css`, `css/closing.css`, `js/modules/closing/`.
- Existing `candela-*` and `gateway-guide` tests stay untouched and green.
- Keep every figure, label, message, permission, polling interval (2000 ms) and give-up time. Guide wording word for word.
- CSP: no `style=`, no inline script, no `innerHTML`. New classes start `candela-`.
- Paper unchanged: Reports printout and guide sheet. A negative keeps `−` on paper, brackets + red on screen.
- Touch targets 44 px; the page never scrolls sideways at 390 px.
- Commit with `git add -A . ':!.superpowers'`, attribution lines, push each task, confirm `ls-remote`.

## Review Focus

1. 9-digit totals, a negative return, a 60-character name at 390 px: nothing overflows or clips.
2. Every Ask and Gateway state reads without colour (word + mark).
3. A `candela.today_total`-only person gets one number; other routes still need `candela.view` / `gateway.manage`.
4. Paper identical; Reports print still hides the app chrome.
5. No old data shown as current: "read at", "last update", late replies, idle screens.
6. Ask polling/timeout unchanged; timers cleared on leaving the page.
7. Other modules using shared Sales / component classes unaffected.

---

### Task 1: Guards and shared pieces

**Files:** Create `tests/unit/candela-look.test.js`, `tests/fixtures/candela-paper-blocks.css`. Modify `css/candela.css`, `css/components.css` (fence comments only), `js/modules/candela-sales/ui/parts.js`.

**Produces:** `statusWord(tone: 'ok'|'attention'|'bad', mark, word) -> html`; `signedAmount(v) -> html|string` (screen only: negative is `<span class="neg">(…)</span>`, else `m(v)`); `printAmount(v)` (negative is `.candela-scr.neg` bracketed + `.candela-ppr` with `m(v)`); `scrollBox(label, table, extra='') -> html` (`div.candela-scroll[tabindex=0][role=region][aria-label]`); `dayParts(iso) -> html` (weekday, day, month, year in `.candela-day` / `.candela-year`).

- [ ] Write tests: paper blocks of both CSS files equal the fixture; fences appear once each; outside paper, `css/candela.css` has only `@media screen` blocks, no hex/rgb/gradient/uppercase/999px/raw font-size; UI files not in `ALLOWED` use no class `kpis|kpi|kl|kv|ks|kchip|chip`; no `style=`; `signedAmount(-12500)` text `(12,500)`, `printAmount(-450)` has `.candela-ppr` `−450` and `.candela-scr` `(450)`; `signedAmount(null)` is `–`; `statusWord` has class `is-ok`, hidden mark, word.
- [ ] Run, see FAIL; implement; run, PASS; break a fixture line once, see red, restore.
- [ ] Commit.

### Task 2: Stylesheet

**Files:** Modify `css/candela.css`; test in `candela-look.test.js`.

- [ ] Tests (regex on stylesheet): `.candela-scroll { overflow-x: auto`; first column `position: sticky`; `.candela-page .hlabel { display: none`; `.candela-ppr { display: none` inside screen; `.candela-scr { display: none` inside the print block is NOT allowed (print block frozen), so `.candela-scr` hidden via `@media print` placed in a second, unfrozen print rule: allow exactly one rule `@media print { .candela-scr { display: none } }`; `min-height: 44px` for `.candela-name` and buttons; `:focus-visible` inset in scroll box.
- [ ] FAIL, write CSS, PASS, commit.

### Task 3: Overview

**Files:** Modify `ui/overview.js`; new tests in `tests/unit/candela-redesign.test.js`.

- [ ] Tests: `.ledger-total` contains `Today` and `₨ 54,000`; last-update text sits in the same card as today's figure; a fall renders `(₨ 12,787)` and `(19%)`, no `▲▼−`; payment table keeps a `tr.sum`; no figure shows `—` and `Nothing has arrived`; wrapper `.candela-page`.
- [ ] FAIL, implement, PASS, screenshots, commit. `status.js` not touched.

### Task 4: Daily History (with late-reply fix)

**Files:** Modify `ui/history.js`.

- [ ] Tests: header order `Day, Total, Cash, Card, Credit`; corrected day has `.status-word.is-attention` "Corrected"; table inside `.candela-scroll`; negative `(…)`; a slow first load resolving after a second does not replace the second's rows; a late failure does not show "Could not load" over newer rows.
- [ ] FAIL, implement (`let draw = 0; const mine = ++draw; … if (mine !== draw) return;`), PASS, screenshots, commit.

### Task 5: Credit by Customer (late-reply fix, keyboard)

**Files:** Modify `ui/credit.js`, `ui/parts.js` (`notIncome` becomes `.note-info`).

- [ ] Tests: `.note-info` with "not an outstanding balance" outside the filter card, before the table; name is `button.candela-name[aria-expanded]`, clicking opens days and focus returns to it; late reply ignored; negative credit bracketed.
- [ ] FAIL, implement, PASS, screenshots, commit.

### Task 6: Reports

**Files:** Modify `ui/reports.js`.

- [ ] Tests: both tables in `.candela-scroll`; negative correction uses `printAmount`; `.candela-print` still wraps the monthly card; header order unchanged.
- [ ] FAIL, implement, PASS, screenshots, PDF compare with `shots/reports-before.pdf`, commit.

### Task 7: Ask Candela (states, old answer)

**Files:** Modify `ui/ask.js`.

- [ ] Tests (fake timers): words `Waiting`, `Reading`, `Read`, `Old`, `Failed`, `Timed out`, `Offline` with marks; after done, advance 6 min → `Old answer` and `6 min ago`; the form's input element is the same node after a tick (no whole-page repaint); leaving the page leaves no timer (`vi.getTimerCount() === 0`); a new request stops the old tick; negative qty and money bracketed; table in `.candela-scroll.gw-scroll`.
- [ ] FAIL. Implement: `stampLine(job)` used by `answer()` and by a `tick(job)` that re-renders only `[data-stamp]` and reschedules every 60 000 ms. Polling constants untouched. PASS, screenshots, commit.

### Task 8: Gateway and Gateway guide

**Files:** Modify `ui/gateway.js`, `ui/guide.js`.

- [ ] Tests: device words `Online`/`Offline`/`Never heard`/`Disabled`, keeping one `p.note` with `note-ok|note-error`; "Read at <time>" line under Shop computer (not a `.note`); feed words `OK`/`Stale`/`Never`/`Error`; switch cells are not `.num`; guide step number in `.candela-stepno`, golden and never have `.candela-caution`, tables in `.candela-scroll`, print sheet has the same text as before.
- [ ] FAIL, implement, PASS, screenshots, guide PDF compare, commit.

### Task 9: Sweep, matrix, close-out

- [ ] Empty `ALLOWED`. Full screenshot matrix, overflow check against 390 (prove it flags an injected wide row), keyboard focus after Tab, console/CSP errors none.
- [ ] Docs: progress, CHANGELOG (with "Still rough"), DESIGN_SYSTEM, candela-sales.md if wording changed, `docs-consistency` test. `npm run verify`.
