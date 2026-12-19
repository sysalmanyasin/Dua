# Counter Counselling redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redraw the five Counter Counselling screens (Upcoming, Calendar, Monthly Schedule, Companies, Reports) for phone first and desktop second, with no change to any rule, permission, reminder, RPC or the database.

**Architecture:** One new pure view-model file (`ui/view.js`) holds state derivation, state words, shift marks and week grouping, so the five screens share one vocabulary and the logic is testable in node. Each screen keeps its own state and `render(el, …)` loop (they do not use `mountScreen`). One stylesheet, `css/counter-counselling.css`, is rewritten region by region on shared tokens, with a fenced frozen legacy region that shrinks to nothing as each screen is converted. A look-guard test pins the stylesheet.

**Tech Stack:** Plain JS ES modules, `html`/`render` from `js/shared/html.js`, shared `hero()`, `openDialog`, `.status-word`, `.tabs-seg`; vitest (node, and jsdom per file with `// @vitest-environment jsdom`); Playwright rig outside the repo for visual QA.

**Spec:** `docs/superpowers/specs/2026-12-19-counter-counselling-redesign-design.md` (approved 19 Dec 2026, all proposals and the four answers).

## Global Constraints

- Look and layout only. Do not edit `js/modules/counter-counselling/domain/*`, `data/api.js`, `manifest.js`, `supabase/`, `js/modules/index.js`, `js/shared/navLayout.js`, `js/shared/alerts.js`, `supabase/functions/_shared/fcm.ts` or `ntfy.ts`.
- Keep every `data-act` name, every `id="cc-…"` field id, the `cc-` class prefix, the `busy` guard, `newKey()` idempotency keys, `friendlyError`, `role="alert"` on errors, and `ctx.permissions` checks (`counter_counselling.view`, `counter_counselling.manage`).
- Attendance stays checked-in ÷ all scheduled, **cancelled included** (4/6). Do not touch `domain/reporting.js`.
- Sunday column stays; a Sunday visit shows like any other. No Sunday rule. No screen is hidden from view-only staff.
- WhatsApp stays manual: "Open WhatsApp" then "I sent it". `getWhatsAppProvider`, `scheduleMessage`, `shareState`, `SHARE_LABEL` unchanged; the screens map the three states to status words.
- Shared tokens only: sizes from `--fs-*` (smallest `--fs-0`, 12 px), spacing `--space-*`, radii `--r-1/2/3`, colours from tokens. No colour literals, no gradients, no all-caps (`text-transform`), no `opacity`, no `rem`/`px` font sizes, no inline `style` attribute (production CSP), no `innerHTML`, no `text-overflow: ellipsis` on names.
- A state is always a word or mark plus colour, never colour alone. Tap targets at least 44 px. Light and Dark.
- Wording: "Checked in" (was "Completed"), "Not checked in" (was "Pending"), "Upcoming", "Missed", "Cancelled"; share: "Sent", "Not sent", "Changed since sent".
- Git: work only on `redesign/counter-counselling`; fetch before starting and before pushing; `git merge-tree --write-tree HEAD origin/main` must be clean; never commit to or merge into `main`; no force-push; push only with `git push origin refs/heads/redesign/counter-counselling:refs/heads/redesign/counter-counselling`; no upstream tracking; verify with `git ls-remote`. Any token is used only as a one-off `-c http.extraHeader`, never stored.
- Tests use invented data only. Never call the real WhatsApp provider or touch real notifications or schedules; stub `setWhatsAppProvider`.
- Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_013V6hra5Xh5eD2mqawGERdy`.

## Review Focus

Failure modes the spec implies that no layout test would catch, most likely first. Each has a test in the task that owns it.

1. **Busy day:** three or more visits on one day (two in the same shift, different companies). The grid cell shows two marks plus "+1", the aria label names all of them, and the day sheet lists all of them. Owner: Task 5.
2. **Month edges:** a visit on 1 Jan appears in the December grid's trailing cell; 31 Aug appears in a 6-week August grid; year rollover Dec to Jan on prev/next. Owner: Task 5.
3. **Double tap:** a second tap on Save, Cancel visit, "I sent it", Check in or Mark sent while `busy` sends one RPC only. Owner: Tasks 2 and 6 to 8.
4. **Long and look-alike names:** a 70-character company name and three "Nutri-…" names stay whole in every list and the day sheet (no prefix, no ellipsis). Owner: Tasks 4 and 5.
5. **Late check-in and view-only:** a missed visit can still be checked in (CCS-5) from Upcoming and the day sheet; a view-only user sees no manage button and `prepareReminders` is not called. Owner: Tasks 2 and 7.

---

### Task 1: Sync, record the approval, commit the note and plan

**Files:**
- Modify: `docs/superpowers/specs/2026-12-19-counter-counselling-redesign-design.md`
- Create: this plan

- [ ] **Step 1:** `git fetch origin`; confirm `git merge-tree --write-tree HEAD origin/main` exits 0; `git merge --ff-only origin/main` if it moved. Record the head SHA in the spec header.
- [ ] **Step 2:** In the spec, change Status to `APPROVED 19 Dec 2026`; record the four answers (Sunday kept as is; Check-ins, Reminders and Timeline stay folds; no screen hidden; attendance stays 4/6, cancelled counts as absent) and "all proposals approved". Correct the spike paragraph: `--surface-2` is a listed surface token, not a legacy alias to avoid; the `opacity:1` rule still goes.
- [ ] **Step 3:** `npx prettier --check` the two docs; `git add -- <both paths> && git commit -m "counter counselling redesign: approved design note and plan" -- <both paths>`.

### Task 2: Characterisation tests for the five screens as they are

**Files:**
- Create: `tests/unit/counter-counselling-screens.test.js` (`// @vitest-environment jsdom`)

**Interfaces:**
- Consumes: each screen's `mount(el, { ctx })` from `js/modules/counter-counselling/ui/{upcoming,calendar,schedule,companies,profile}.js`; mock `../../js/modules/counter-counselling/data/api.js` with `vi.hoisted` state and a call log; `setWhatsAppProvider` from `domain/whatsapp.js` with a stub `{ prepare, deliver }`.
- Produces: a harness `open(screen, perms)` returning the mounted element, and `calls` (array of `[apiName, args]`). Later tasks reuse it by importing nothing: the file is extended, not split.

- [ ] **Step 1: Write the tests against the current code**, using only `data-act` / `cc-` id hooks and the api call log (no class names), with fake system time `2026-12-18T07:50:00Z` (`vi.useFakeTimers({ toFake: ['Date'] })`). Test names:
  - `upcoming: manage user triggers prepareReminders once on open; view-only user does not`
  - `upcoming: check in calls recordCheckin(id, key) and a second click while busy sends one call`
  - `upcoming: a missed visit can still be checked in late`
  - `upcoming: "I sent it" calls markReminderSent(id, kind, key); the staff alert has no sent button`
  - `calendar: prev and next change the month passed to listAppointments, including Dec to Jan`
  - `calendar: pick selects a day, today returns to the current month and day`
  - `schedule: add calls createAppointment(company, date, shift, key); reschedule and cancel call their RPCs; cancel asks confirm first and does nothing when declined`
  - `schedule: share-open delivers the message through the stubbed provider and share-sent then calls markScheduleShared(company, month, key); view-only user has neither button`
  - `companies: save calls saveCompany with the form values; view-only user has no save or edit`
  - `reports: attendance is checked-in over all scheduled, a cancelled visit stays in the denominator (4 checked in, 1 missed, 1 cancelled shows 66.7%)`
- [ ] **Step 2:** `npx vitest run tests/unit/counter-counselling-screens.test.js` — Expected: PASS on unmodified screens (these pin today's behaviour). Fix any test that is wrong about current behaviour, never the screen.
- [ ] **Step 3: Commit** the test file.

### Task 3: View model (`ui/view.js`)

**Files:**
- Create: `js/modules/counter-counselling/ui/view.js`, `tests/unit/counter-counselling-view.test.js` (node)

**Interfaces:**
- Produces:
  - `visitState(appt, checkin, today): 'cancelled'|'done'|'missed'|'due'|'upcoming'` — cancelled; `completed` or check-in `checked_in` is done; check-in `missed` is missed (migration 1602 marks the check-in); date <= today with no check-in is due; else upcoming.
  - `STATE`: `{ done: { word: 'Checked in', mark: '✓', tone: 'ok' }, upcoming: { 'Upcoming','○', '' }, due: { 'Not checked in','!','attention' }, missed: { 'Missed','▲','bad' }, cancelled: { 'Cancelled','✕','' } }`
  - `stateWord(state)`: `<span class="status-word is-{tone}"><span aria-hidden="true">{mark}</span> {word}</span>`; tone class omitted when empty.
  - `shiftMark(shift)`: `<span class="cc-mark cc-mark-{shift}" aria-hidden="true"></span>`.
  - `shortWeekday(iso): 'Mon'` (UTC-safe).
  - `groupByWeek(visits): { monday: string, rows: visit[] }[]`, Monday start like `buildMonthGrid`, rows sorted by date then Morning before Evening.
  - `dayLabel({ date, items, nameOf, stateOf }): string`, e.g. `Monday 21 December, 2 visits: Getz Pharma Morning, Not checked in; …` (zero visits: `Monday 21 December, no visits`).
  - `SHARE_WORD: { not_sent, sent, changed }` mapping to `{ word: 'Not sent'|'Sent'|'Changed since sent', mark, tone }`, rendered by `stateWord`-style helper `shareWord(state)`.

- [ ] **Step 1: Write failing tests** with exact values: each `visitState` branch (including cancelled even when a check-in exists, and missed beating due), every `STATE` word above, `groupByWeek` puts Sun 20 Dec in the week of Mon 14 Dec and Mon 21 Dec in the next, `dayLabel` for 0, 1 and 3 visits, `shortWeekday('2026-12-20') === 'Sun'`, `SHARE_WORD` words.
- [ ] **Step 2:** run, expect FAIL (module missing).
- [ ] **Step 3:** implement per the signatures; import `html` from `../../../shared/html.js`, `longDate`/`addDays` from `../domain/time.js`, `shiftLabel` from `../domain/shifts.js`.
- [ ] **Step 4:** run, expect PASS. Run `node tools/sw-precache.mjs --check`; if it reports the new file, add it the way the check says.
- [ ] **Step 5: Commit.**

### Task 4: Look guard and stylesheet scaffold

**Files:**
- Create: `tests/unit/counter-counselling-look.test.js`, `tests/fixtures/counter-counselling-legacy-blocks.css`
- Modify: `css/counter-counselling.css`

- [ ] **Step 1: Write the guard**, modelled on `tests/unit/tasks-look.test.js`: the CSS has `legacy:begin` / `legacy:end` fences and the fenced text equals the fixture; the region after `legacy:end` has no colour literal, no `text-transform`, no gradient, no `opacity:`, no `font-size` in rem/px/em, no `--blue-|--navy-|var(--radius)`, no `border-radius` of 99px, no `text-overflow`, every selector starts with `.cc`, no dead `cc-` class (each appears in `js/`), and every file in `js/modules/counter-counselling/ui` has no `style="` attribute and no `innerHTML`. Add a test `shift marks keep their shape rules` that `.cc-mark-morning` and `.cc-mark-evening` exist in the redesign region.
- [ ] **Step 2:** copy the whole current CSS to the fixture; wrap it in the CSS file between `/* legacy:begin … */` and `/* legacy:end */`; run the guard, expect it to PASS with an empty redesign region except the new shared rules below.
- [ ] **Step 3:** add the shared redesign rules after the fence (tokens only): `.cc` page wrapper, `.cc-head`, `.cc-sum` summary line, `.cc-mark` (Morning rounded square, Evening diamond, 12 px), `.cc-list-row`, `.cc-name` (wraps, never clips), `.cc-meta`, `.cc-actions`, `.cc-danger`, `.cc-fold` (for `<details>`), dialog form rules, all at 44 px minimum for controls.
- [ ] **Step 4:** run guard + `css-class-collisions`; **Commit.**

### Task 5: Calendar

**Files:** Modify `ui/calendar.js`; extend `tests/unit/counter-counselling-screens.test.js`; remove the Calendar rules from the legacy fence and fixture (the fence test follows).

**Interfaces:** Consumes `buildMonthGrid`, `shiftMonth`, `weekdayLabels`, `dayCounts`, `byShift`, `visitState`, `stateWord`, `shiftMark`, `dayLabel`. Reads the grid's neighbouring days with the existing `api.listAppointments({ from, to })` for the first and last grid cell (read only), merged into the month's list for display; the check-ins call covers all ids.

- [ ] **Step 1: Failing tests:** `calendar renders a table with th scope=col headers, one td per day holding one button.cc-day` (no `role="grid"`); `each day button has the dayLabel as aria-label`; `today has the "Today" word in the day sheet and is not the selected day unless picked`; `a Sunday visit shows marks`; `1 Jan visit shows in the December grid`; `three visits on one day show two marks and "+1", all named in the label and the sheet`; `70-character name appears whole in the sheet`; `summary line counts visits, Morning, Evening and not checked in`; `today button returns to the current month`; `view-only user sees the sheet but no check-in button`; `late check-in is offered for a missed visit` (CCS-5).
- [ ] **Step 2:** run, expect FAIL.
- [ ] **Step 3:** rewrite `draw()`: summary + prev/Today/next (44 px) above a `<table class="cc-cal">`; cells are `<td><button class="cc-day" data-act="pick" data-date>` with the date, up to two marks and a state glyph, "+N" beyond two; out-of-month in `--text-muted`, never opacity; selected = tint plus a bar; today = filled date circle plus bold. Day sheet under the grid on phones, `position: sticky` right column from 900 px. Tapping a day scrolls the sheet into view (`scrollIntoView({ block: 'nearest' })`). Keep `data-act` names `prev|next|today|pick`.
- [ ] **Step 4:** run tests; run the rig on this screen at 360, 390, 768, 1024, 1280, light and dark.
- [ ] **Step 5: Gate (A1, with A2 fallback).** At 390×844 the first visit row of the selected day must end at or below the viewport bottom (bottom ≤ 844) for both a 5-week (Dec 2026) and a 6-week (Aug 2026) month, and cells must be at least 44 px wide at 360. If A1 cannot meet this by compacting (cell about 56 px high, one-line summary, legend moved into the day sheet footer), implement A2 (week-first on phones: one week row plus the sheet, "Month" toggle) and record the measurement in the progress doc.
- [ ] **Step 6: Commit.**

### Task 6: Monthly Schedule

**Files:** Modify `ui/schedule.js`; extend the screens test; remove Schedule rules from the legacy fence.

**Interfaces:** Consumes `groupByWeek`, `visitState`, `stateWord`, `shiftMark`, `shortWeekday`, `shareWord`, `openDialog`, `getWhatsAppProvider`, `scheduleMessage`, `shareState`, all `api.*` calls exactly as today. `data-act` names kept: `add|move|cancel|share-open|share-sent`; ids `cc-month|cc-company|cc-date|cc-shift` kept inside the dialog and header; add `data-act="edit"` on a row that opens the dialog.

- [ ] **Step 1: Failing tests:** `month picker (id cc-month) is kept and changes the month and clears shareOpened`; `summary shows visits, Morning, Evening and companies without a date`; `Needs a date lists active companies with no live visit`; `visits are grouped by Monday week with a weekday on every row`; `editing opens a dialog with the date, weekday text, shift and Save; Save calls rescheduleAppointment(id, date, shift, key)`; `Cancel visit asks confirm and calls cancelAppointment(id, '', key); declined confirm does nothing`; `Add a visit validates company, date and shift and calls createAppointment`; `double tap on Save sends one call`; `share card sits after the visits, shows Sent / Not sent / Changed since sent, "I sent it" appears only after share-open, and share-sent calls markScheduleShared(company, month, key)`; `view-only user has no add, edit or share buttons`; `a past or missed visit has no edit`.
- [ ] **Step 2:** run, expect FAIL. **Step 3:** rewrite per spec (summary, daily-load strip with a text caption, Needs a date, weeks, dialog, share card last). **Step 4:** run tests; rig at all widths. **Step 5: Commit.**

### Task 7: Upcoming

**Files:** Modify `ui/upcoming.js`; extend tests; remove its legacy rules.

- [ ] **Step 1: Failing tests:** `Today first, then Missed, then Coming up grouped by date with a weekday`; `summary line counts today, not checked in, missed`; `reminder rows show only when due or already sent, and use the real times (4 PM, 9 AM) not the codes`; `the staff alert row never offers "I sent it"`; keep Task 2's behaviour tests green (prepareReminders gating, check in once under busy, late check-in, markReminderSent args).
- [ ] **Step 2:** run, expect FAIL. **Step 3:** rewrite markup; keep `data-act="checkin|open|sent"`. **Step 4:** run; rig. **Step 5: Commit.**

### Task 8: Companies

**Files:** Modify `ui/companies.js`; extend tests; remove its legacy rules.

- [ ] **Step 1: Failing tests:** `the list is the first thing and the form is closed until "Add a company" or Edit`; `Edit opens the form filled with that company; clear closes it`; `Active and Inactive are status words (word plus mark)`; `Save calls saveCompany(company, key) with ids cc-name, cc-rep, cc-phone, cc-active; double tap sends one call`; `view-only user has no add, edit or save`; `profile link (data-act="profile") stores SELECTED_COMPANY_KEY and still routes to Reports`.
- [ ] **Step 2:** run, expect FAIL. **Step 3:** rewrite; the active checkbox row is 44 px. **Step 4:** run; rig. **Step 5: Commit.**

### Task 9: Reports

**Files:** Modify `ui/profile.js`; extend tests; remove its legacy rules.

- [ ] **Step 1: Failing tests:** `figures lead: attendance headline, checked in, missed, cancelled, shift split, next and last visit`; `Check-ins, Reminders and Timeline are details elements closed by default`; `the date filter (cc-from, cc-to) exists only inside the Timeline fold`; `all-companies view shows the summary line`; `attendance for 4 checked in, 1 missed, 1 cancelled still reads 66.7%` (CCS-6 unchanged); `Timeline lists 45 events without making the page taller while closed`.
- [ ] **Step 2:** run, expect FAIL. **Step 3:** rewrite with native `<details class="cc-fold">`. **Step 4:** run; rig. **Step 5: Commit.**

### Task 10: Retire the legacy region and old wording

**Files:** Modify `css/counter-counselling.css`, `ui/common.js`, `tests/unit/counter-counselling-look.test.js`; delete `tests/fixtures/counter-counselling-legacy-blocks.css`.

- [ ] **Step 1:** change the guard to assert there is no `legacy:` fence and the whole file obeys the redesign rules; run, expect FAIL until the fence is gone.
- [ ] **Step 2:** delete the (now empty) fence and fixture; remove `statusWords` from `ui/common.js` if no screen imports it (grep `statusWords` across `js/` and `tests/`).
- [ ] **Step 3:** `npm run verify` — Expected: lint, format:check, full unit suite, secrets and vendor checks all pass. `node tools/sw-precache.mjs --check` passes. If `docs-consistency` is red, run it on `origin/main` in a clean checkout and show it fails the same without the branch.
- [ ] **Step 4: Commit.**

### Task 11: Visual QA and acceptance run

**Files:** none in the repo (rig outside it). Fix findings in the owning screen file.

- [ ] **Step 1:** run the rig on the five routes at 360, 390, 768, 1024, 1280, light and dark. Expected: no horizontal overflow, no console error, no text under 12 px, no control under 44 px, minimum text contrast 4.5:1, and the nine Calendar acceptance criteria (readable at 360; Today distinct from selected; shift readable without colour and both shown; states incl. cancelled struck through and "not checked in today"; quiet empty and out-of-month days, Sunday visit shows; day's visits visible at first paint per the Task 5 gate; summary and Today; desktop uses its width; valid semantics and 44 px targets).
- [ ] **Step 2:** keyboard walk: Tab reaches every control; dialog traps focus and Escape closes; focus ring visible. Screen-reader labels read.
- [ ] **Step 3:** save current-vs-final captures for the report. State plainly that a real Android phone has not been used.

### Task 12: Docs

**Files:** Modify `docs/modules/counter-counselling.md`, `docs/modules/counter-counselling.progress.md`, `docs/CHANGELOG.md`, `docs/MODULE_FACTS.md`, `docs/PROJECT_STATUS.md`, `docs/DECISIONS.md`, `docs/modules/DESIGN_SYSTEM.md` only if a shared rule is added.

- [ ] **Step 1:** `git fetch`; read the highest decision number on `origin/main` right now; add the next one (D-82 if unchanged) describing the redesign, the four answers and what did not change.
- [ ] **Step 2:** progress doc: five screens (correct the "four"), list migrations 1600 to 1605 including 1602 and 1605; module doc and CHANGELOG describe the new screens and wording; record that Reports' folds, Sunday, view-only access and 4/6 are as the owner decided.
- [ ] **Step 3:** `npx vitest run tests/unit/docs-consistency.test.js tests/unit/repo-consistency.test.js`; `npx prettier --check docs`. **Commit.**

### Task 13: Independent review, fixes, push

- [ ] **Step 1:** use superpowers:requesting-code-review: a **separate, read-only** reviewer (fresh subagent that has not seen the work) gets the diff `origin/main...HEAD`, the spec and the Global Constraints. If no separate reviewer can be started, say so plainly in the report.
- [ ] **Step 2:** fix confirmed findings test-first; re-run `npm run verify`.
- [ ] **Step 3:** `git fetch origin`; `git merge-tree --write-tree HEAD origin/main` clean, else `git rebase origin/main` (unpushed work only); `git branch --unset-upstream` if set; push with the explicit refspec; `git ls-remote origin refs/heads/redesign/counter-counselling` equals `git rev-parse HEAD`.
- [ ] **Step 4:** report: what changed, the measurements, what was not verified (real phone), and that the owner merges.
