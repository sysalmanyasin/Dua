# Task Master redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redraw all seven Tasks screens in the Dispensary Register so staff see what to do next and the Owner sees what needs them, with no change to data, permissions or behaviour.

**Architecture:** New row, detail and page markup in `js/modules/tasks/ui/` built on one new shared-parts file; every new rule lives under a `.tk-app` root in `css/tasks.css`, so the old unscoped `tk-` rules (still used by Home and the Inbox) are fenced and frozen. Each screen keeps its loader and its `taskAct` wiring.

**Tech Stack:** Vanilla ES modules, the `html` template, `mountScreen`, Vitest with jsdom, shared tokens in `css/tokens.css`.

**Spec:** `docs/superpowers/specs/2026-12-16-tasks-redesign-design.md`

## Global Constraints

- Look and layout only. Do not edit `js/modules/tasks/domain/`, `data/`, `manifest.js`, `js/shared/screen.js`, `supabase/`, or any permission. Home imports only `tasks/domain/tasks.js`.
- Prefix `tk-` kept. New rules are scoped under `.tk-app` (or `.tk-page:has(.tk-app)`); the Inbox page uses the same `mountScreen`, so no unscoped rule may change.
- Tokens only in the new region: no colour literals, no gradients, no all-caps, no pill radii, no `rem`/`px` font sizes (use `--fs-*`), no `--blue-*`/`--navy-*`.
- No inline `style="…"` in markup (production CSP). The only HTML written is through the `html` template; never `innerHTML`.
- A state is a word (`.status-word`), never colour alone. Overdue is a 3 px `--danger` start rule plus `! Overdue by …`. Urgent is the plain-ink boxed word `! Urgent`.
- Tap targets at least 44 px. Contrast at least 4.5:1 in Light and Dark.
- Keep every `data-act`, `data-id`, field `name`, `data-decision` and `data-keep` key so form-state preservation and refresh are unchanged; new `data-keep` keys must be stable per task id.
- Database order and grouping are never re-sorted. "Do this first" marks the first open task in that order and adds no sort.
- New wording is exactly the spec's list ("Do this first", "At a glance", "Still with you", "Needs you", "Waiting for you", "Waiting for your decision", "Repeating tasks", "Check this work", "Hand to someone else", "New deadline", "Now", "Asked for").
- Work only on `redesign/tasks`. Never push to main; push with an explicit refspec.

## Review Focus

1. A 120-character title with no spaces, and a long person name, must wrap inside the row and never push a button off screen (test: `overflow-wrap` rule present; row markup holds the title in `.tk-name`).
2. `getTask` failing for a returned task must leave the list rendered, show no reason line for it, and show no error (test in Task 5).
3. A person with zero tasks, an Owner with no staff record (`null` list), a non-verifier, and an empty queue must each show their own plain sentence (tests in Tasks 5 to 8).
4. A refresh while someone types in any form (hand in, comment, new task, new schedule, a request note) must keep the text, including in the new panels (test per screen).
5. A team member with no task due must show "No tasks were due", never `NaN%` or `0%` (Task 10).

---

### Task 1: Fence the old CSS and add the Tasks look guard

**Files:** Modify `css/tasks.css`; Create `tests/fixtures/tasks-legacy-blocks.css`, `tests/unit/tasks-look.test.js`.

**Interfaces:** Produces the marker pair `/* legacy:begin … */` and `/* legacy:end */` around the whole current file, and the line `/* ═ Task Master screens` that opens the new region. Later tasks append inside the new region only.

- [ ] Step 1: Write `tasks-look.test.js` (copy the shape of `access-look.test.js`): the new region (after `legacy:end`) has no `text-transform`, no gradient, no colour literal, no pill radius, no `font-size:` with `rem|px|em`, no `--blue-|--navy-`, no `@media print`; the text between the fences equals `tests/fixtures/tasks-legacy-blocks.css`; every `tk-` class used under `.tk-app` in the new region appears in `js/modules/tasks/ui/*.js` (dead-class check, same helper as Access); no file in `js/modules/tasks/ui/` contains ` style="` or `innerHTML`; no unscoped selector in the new region (every rule starts with `.tk-app`, `.tk-mine`, `.tk-manage`, `.tk-guide`, `.tk-page:has(.tk-app)` or sits in a `@media`).
- [ ] Step 2: Run `npx vitest run tests/unit/tasks-look.test.js`. Expected: FAIL (no fences, no new region).
- [ ] Step 3: Wrap the existing file in the fences with a one-line note "Home and the Inbox only until they are redrawn"; copy the fenced text to the fixture; add the new-region header comment.
- [ ] Step 4: Run it. Expected: PASS. Run `npx vitest run tests/unit/tasks-pages.test.js` (still green; no markup changed yet).
- [ ] Step 5: Commit `test(tasks): fence the old Tasks CSS and guard the new region`.

### Task 2: Shared parts

**Files:** Create `js/modules/tasks/ui/parts.js`, `tests/unit/tasks-parts.test.js`; append base rules to the new CSS region (`.tk-app`, `.tk-head`, `.tk-fig`, `.tk-empty`, `.tk-sum*`, `.tk-hint`).

**Interfaces:** Produces `statusWord(status): html`, `urgentWord(): html`, `dueTone(task, today): '' | 'is-bad' | 'is-soon'`, `sectionHead(title, count?): html`, `empty(text): html`, `sumLine(label, n, {tone?, href?, act?, data?}): html`, `staffOptions(staff, blank?): html`.

- [ ] Step 1: Tests: `statusWord('completed')` carries `is-ok`, `returned` `is-bad`, `submitted` `is-attention`, `assigned` `is-open`, `created` no tone class; `dueTone` is `is-bad` when `overdue`, `is-soon` when due within two days and still with the person, `''` for `submitted`, `in_verification`, `completed`, `cancelled` and for no deadline; `sumLine` renders a link when `href`, a button with `data-act` when `act`, plain otherwise, and marks the figure `is-bad` only when `n > 0` and `tone` is `bad`; `staffOptions` puts the blank first and escapes a name containing `<b>`.
- [ ] Step 2: Run; expect FAIL (module missing). Step 3: implement. Step 4: run; expect PASS plus the Task 1 guard still green. Step 5: commit.

### Task 3: The task row and the opened task

**Files:** Modify `js/modules/tasks/ui/detail.js`; Create `tests/unit/tasks-detail.test.js`; append row and detail rules to the CSS.

**Interfaces:** Consumes Task 2. Produces `taskCard(t, {today, open, detailHtml, quick, showPerson, extra, primary, lead, preview})`, `detailView(d, {today, staff, taskId})`, `chip` (kept, equals `statusWord`).

- [ ] Step 1: Tests (render the returned html into jsdom): a row for an overdue task has `.tk-item.is-overdue` and a due word starting "Overdue by"; an urgent task shows `.tk-urgent-word` with text "Urgent"; `lead: true` shows "Do this first"; a row with no action has `.is-plain`; the toggle button has `aria-expanded`; an opened returned task shows the "Sent back" note before any form and includes the comment; a verifier (`can.verify`) sees the decision form with `[data-decision]` buttons before "The task"; an assignee in progress sees the hand-in form with the evidence field their rule needs; staff never get `assign`, `deadline`, `cancel` or `decide` forms; the Cancel button has `btn-danger`; a title of 120 characters without spaces sits inside `.tk-name`.
- [ ] Step 2: Run; expect FAIL. Step 3: rewrite `detail.js` to the spec's order (sent back, decision or action, the task, handed in, requests, ask for a change, Owner controls with three separated forms, comments, history), toggle gets `aria-controls` while open, detail headings are `h3`. Step 4: run, plus `tasks-pages.test.js` (some assertions change in Tasks 4 to 10; note which). Step 5: commit.

### Task 4: Danger button and pinned message

**Files:** CSS only, plus assertions in `tasks-look.test.js`.

- [ ] Step 1: Add tests that the new region defines `.btn-danger` under `.tk-app` with `--danger`, and a `.tk-page:has(.tk-app) .tk-message` sticky rule. Expect FAIL. Step 2: add the rules. Expect PASS. Commit with Task 3's CSS if split is not useful.

### Task 5: My Tasks

**Files:** Modify `ui/mine.js`; update `tests/unit/tasks-pages.test.js` (My Tasks block); append CSS (`.tk-mine`, `.tk-col`, `.tk-group`, `.tk-sheet`, `.tk-item`, `.tabs-seg` use).

**Interfaces:** Consumes `taskCard`, `detailView`, `sumLine`, `api.getTask`, `normaliseDetail`.

- [ ] Step 1: Update and add tests: groups use `.tk-head` and keep the agreed order and counts; the rail shows "Done in 30 days"; the tabs read "To do 10" and "Done 2" (counts from the snapshot) with `aria-pressed`; only the first open task has "Do this first"; a returned task's row shows "Sent back:" with the reason read through `getTask`; `getTask` rejecting leaves the list and no error (Review Focus 2); `.tk-item` count replaces `.tk-card`; the existing accept, refusal, hand-in, tick, change-request, no-owner-controls, comment, empty, not-set-up, refresh-keeps-typing and stale-warning tests still pass unchanged in behaviour.
- [ ] Step 2: Run; expect FAIL on the new and changed assertions only. Step 3: implement `mine.js`. Step 4: run; expect PASS. Step 5: commit.

### Task 6: To Verify

**Files:** Modify `ui/verify.js`; tests in `tasks-pages.test.js`; CSS for `.tk-quote`, `.tk-when`.

- [ ] Tests: rows show who handed in, "Handed in" time and the note or "Ticked as done"; the row button reads "Check this work"; opened, the decision form precedes "The task"; the existing approve, send-back-needs-reason and non-verifier tests pass; an empty queue says "Nothing is waiting for you to check." Red, implement, green, commit.

### Task 7: All Tasks

**Files:** Modify `ui/manage.js`; tests; CSS for `.tk-manage`, `.tk-rail`, `.tk-new`, `.tk-panel`, `.tk-filters`, `.tk-count-line`.

**Interfaces:** Consumes `api.pendingRequests` (read only), `normaliseRequests`, `normaliseTeam`.

- [ ] Tests: "Needs you" sums overdue, waiting and sent back across the team overview and shows the request count; Waiting links to `#/tasks/verify`, Change requests to `#/tasks/requests`, Sent back is a button that filters by status `returned`; a failing `pendingRequests` hides only that line; the inline "Owner guide" link is gone while the tab is untouched; "New task" is a `summary.btn` that opens the form; creation, past-deadline refusal, filter, assign, re-date and cancel tests pass; the form starts empty after creating; the count line reads "N tasks"; database order is the order rendered. Red, implement, green, commit.

### Task 8: Requests

**Files:** Modify `ui/requests.js`; tests; CSS for `.tk-req`, `.tk-ask`, `.tk-diff`, `.tk-decide`.

- [ ] Tests (replace the "asks:" sentence test): a deadline request shows Now and Asked for with both dates and the reason; a reassignment shows "Now with" and a "Give the task to" select; approve (deadline, reassign to a person, reassign to no one), refuse-needs-a-reason and empty-state tests pass. Keep the existing behaviour that Refuse sends the note typed in the same form. Red, implement, green, commit.

### Task 9: Schedules

**Files:** Modify `ui/schedules.js`; tests; CSS for `.tk-sched`, `.tk-bar`, `.tk-only-*`, `.tk-weekdays`.

- [ ] Tests: each schedule row has its repeat in words and an On or Paused word; a paused row has no opacity rule (look test); the form's kind-specific fields carry `tk-only-weekly`, `tk-only-monthly`, `tk-only-nth_week`, and the new CSS region contains the matching `:has(select[name='kind'] option[value=…]:checked)` rules; weekly with no weekday is refused; create, pause and generate tests pass; a refresh keeps a half-typed title and ticked weekdays. Red, implement, green, commit.

### Task 10: Team

**Files:** Modify `ui/team.js`; tests; CSS for `.tk-person`, `.tk-rate`, `.tk-cells`, `.tk-meter*`.

- [ ] Tests (replace the "75% (3 of 4 on time)" string): a person with due tasks shows `75%` and `3 of 4 on time`; a person with none shows "No tasks were due" and no `%` (Review Focus 5); the period buttons ask the database for 7, 30 or 90 days and show the period's dates; the meter is an SVG with no `style` attribute. Red, implement, green, commit.

### Task 11: Owner guide

**Files:** Modify `ui/guide.js`; Create `tests/unit/tasks-guide.test.js`; CSS for `.tk-guide`, `.tk-prose`, `.tk-life`.

- [ ] Tests (the route had none): the page mounts for the Owner; section titles have no leading numbers; the life of a task uses the real status words from `STATUS`; no section body is empty; every `<ul>` is a real list. Red, implement, green, commit.

### Task 12: Browser review and fixes

**Files:** none new in the repo (the stub harness stays outside it).

- [ ] Run the stub harness on the branch at 360, 390, 768, 1024 and 1280, Light and Dark, all seven routes, both personas: no horizontal overflow, no console error, no target under 44 px, contrast at least 4.5:1, keyboard reaches and shows focus on every control; also an empty list, a failed load, a 120-character title and 40 tasks. Exercise submit, send back, approve, request, schedule and refresh-while-typing. Fix what it finds (test first when it is behaviour). Capture the final screenshots. Commit.

### Task 13: Documentation

**Files:** Modify `docs/modules/tasks.progress.md`, `tasks.md`, `tasks.owner-manual.md` (only if a word the manual quotes changed), `DESIGN_SYSTEM.md` (one Tasks paragraph), `DECISIONS.md` (new decision), `MODULES.md`, `MODULE_FACTS.md` if generated facts change (run `node tools/gen-module-facts.mjs` only if the repo does), `PROJECT_STATUS.md`, `CHANGELOG.md`.

- [ ] Reconcile the progress file with migrations 1204 and 1206 (notifications shipped; "handed in" message is Owner-only since 1206, so D-68 (1) is stale) and with the Owner guide route; say plainly what was and was not verified; no claim of a test that was not run.

### Task 14: Verification and review

- [ ] Run lint, `format:check`, the whole unit suite (sharded if one run exceeds the tool limit), `check:secrets`, `check:vendor`, then `npm run verify` if it fits; record the real results. Ask for an independent read-only review of `git diff origin/main...HEAD`; verify each finding; fix every Critical and Important one with a test. Push only `redesign/tasks` by explicit refspec and confirm the remote head equals the local head.
