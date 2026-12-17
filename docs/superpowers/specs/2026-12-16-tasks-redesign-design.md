# Task Master redesign: design note (16 Dec 2026)

**Status: APPROVED 16 Dec 2026, all seven decisions answered yes (recommendations adopted).** Branch `redesign/tasks`, created from `origin/main` at `8d8f247` and rebased onto `5c8fbf8` before it was pushed (main had moved on by 30 commits: other modules' redesigns, Counter Counselling and restore-test docs; none touched Tasks, `screen.js`, the tokens or any shared part Tasks uses). The audit was made on `main` at `4ac9c07`; main then gained the Access and Tools redesigns and a Manager salary fix. None of it touches Tasks, `screen.js`, the tokens, or any shared part Tasks uses (checked by diff: `components.css` only lost Tools' alert rules).

Look and layout only. Nothing under `js/modules/tasks/domain/`, `data/`, `manifest.js`, `js/shared/screen.js`, `supabase/` or the permission system changes. Not merged; the owner merges.

## Intent

Two people open Task Master. **Staff** open `/tasks` on a phone between customers and need one answer: *what do I do next, and is anything late or sent back?* The **Owner** opens `/tasks/manage` at a desk or on a phone and needs: *what is late, what waits for me, who has what.* The other five screens (`/tasks/verify`, `/requests`, `/schedules`, `/team`, `/guide`) are the Owner's and a named verifier's working surfaces and must read as the same application.

## What is wrong now

Measured on a stub harness (invented people and tasks, no production data), 390 and 1280 px, light and dark. Not seen on a real phone.

1. **The reason a task was sent back is not in the list.** It is inside the opened task, under "Attempt 1". The list payload (`task_list_mine`) does not carry it.
2. **Six count boxes repeat the group headings** below them, and almost every row carries two equal buttons (filled "Accept task" plus outlined "Details"). The first thing to do is not marked.
3. **Confirmations are off-screen.** After acting low on a page the message ("Task accepted.", "Request approved.") renders 1,052 px and 171 px above the viewport. Only the screen-reader live region announces it.
4. **Contrast fails the system's own 4.5:1 rule.** Urgent label, white on `--danger`: **2.42:1** in dark. Paused schedule card (`opacity: .7`): **3.32:1** in light. (The Inbox "New" label is 1.82:1 in dark; it belongs to Inbox and is flagged, not changed.)
5. **`btn-danger` has no CSS rule anywhere.** "Cancel this task" looks like any other button.
6. **The Owner has no summary of outstanding work** on All Tasks. Overdue, waiting and requests live on three other pages. Done tasks sit among open ones because the database orders by due date.
7. **Team on a phone** is a 7-column table in a scroll box; the completion rate, the main figure, is off-screen.
8. **New schedule** shows all four repeat types' fields at once, captioned "(for 'chosen weekdays')".
9. **Stylesheet:** `css/tasks.css` is 297 lines with 4 colour literals (`#b7791f`, `#fff`), 2 all-caps rules, 1 pill radius, 13 `rem` font sizes and 4 uses of the `--radius` alias. No look test exists for it.
10. **Coupling.** The Inbox page is built from the same `mountScreen` and the same `tk-row/card/main/title/sub/tabs/buttons` classes; Home restyles them under `#home-*` ids; both rely on Home's `.ops-status` / `.home-empty`. Home imports only `tasks/domain/tasks.js`.
11. **No test covers `/tasks/guide`.**

Good already and kept: the shared hero with its double rule, the module's page tabs, the database-defined order and grouping, the `data-keep` form-state preservation, every action, message and refusal, the guide's content.

## Approaches

**A. Register rows, state-led, in place (recommended).** Each task is a ruled row in one sheet: due column, title, one state word, one main action. The task opens in place (no route, as D-67 (2) requires). Counts move into group headings and a quiet desktop rail. Same row, sheet, state word and rail on every route.

**B. Board and sheet.** Lanes by status, task detail in a dialog. Not recommended: lanes are the generic dashboard look the brief asks to avoid; they fight the database order; a dialog lives outside `mountScreen`'s submit handling and form-state preservation, so refresh and failed-request behaviour would need new wiring; and a detail route needs a `manifest.js` change (the same finding as Access, approach B).

A wins because it fixes the actual failures (1 to 8) with no new navigation or data flow, and keeps the existing action wiring.

## The design (A)

**Bold element.** *My Tasks:* the first open task is marked "Do this first": tinted row, larger title, two lines of its instructions, its action full width on a phone. *All Tasks:* "Needs you", a ruled rail of counts that are also the way into the other screens.

**State.** Every state is a word, never colour alone. Task status uses the shared `.status-word` with the domain's own tone (ok, attention, open, bad, plain). **Overdue** is a 3 px red rule on the row's start edge plus `! Overdue by 2 days`. **Urgent** is a plain-ink boxed word `! Urgent` (not red, so it never competes with overdue). Closed work (Done, Cancelled) is quieter in the same order. Paused is muted by colour, not opacity.

**The row.** Phone: `due · state` on one line, title, then one full-width main action and a quiet `Details` beside it. Desktop: an 8 rem due column, then title and actions, state at the end. A row with no main action (the Owner's list) puts the quiet button beside the state. Title wraps (`overflow-wrap: anywhere`), so 120 characters never push a button off.

**Opened task, in this order:** what was sent back and why (red-ruled note) → the action for this person (hand in / start / check this work) → the task (instructions, what to hand in, who, deadline) → what was handed in → requests → ask for a change → Owner controls → comments → history. Owner controls are three separated forms (Who holds it, Deadline, Cancel); Cancel is outlined in `--danger` and has a defined `.btn-danger`.

**My Tasks.** `To do 10 | Done 2` is the shared `.tabs-seg`. Group headings are serif over a rule with the count at the end; Overdue and Returned carry `!`. Desktop adds a 17 rem rail, "At a glance" (Overdue, Due in two days, Still with you, Returned, Being checked, Done in 30 days), hidden on a phone because the headings already show the counts. Sent-back rows show the reason in the row.

**All Tasks.** "Needs you": Overdue, Waiting to be checked (links to To Verify), Sent back (filters the list), Change requests (links to Requests). A phone shows it as a 2 by 2 block above the list; desktop as a sticky rail. `New task` is a real primary button that opens an inline form panel (two columns on desktop). Filters stay two selects and Show. A count line sits above the list. Database order is unchanged.

**To Verify.** Each row says who handed in, when, and what they wrote or ticked; the action is `Check this work`. Opened, the decision comes first (Approve, Send back with a reason). The screen says plainly that Start checking is optional: the database lets a verifier decide straight from "Handed in".

**Requests.** Left: task, who asked, what kind, **Now** and **Asked for** in the mono face, their reason. Right: the decision (assign-to for a reassignment, note, Approve, Refuse). One column on a phone.

**Schedules.** A register: title and person, repeat in words, On or Paused, one quiet button. The form shows only the fields for the chosen repeat (CSS `:has()`); the form's values and `data-keep` behave as today. The explanation of "Make today's tasks now" is moved beside the button.

**Team.** One ruled line per person: the completion rate first (large figure, a thin bar, "11 of 14 on time"), then Open, Overdue, To verify, Returned, Done. A phone shows five cells under the rate; no horizontal scroll. The period selector is `.tabs-seg`; the period's dates stay beside the figure (D-65 (7)).

**Owner guide.** Same words. Real bullets, plain section titles in serif, the life of a task shown with the real status words.

**Messages.** The result of an action is pinned under the header on Task pages, with `✓` or `!`, so it is seen where the finger was.

**Parts and CSS.** Shared: `hero()`, `.status-word`, `.tabs-seg`, `.btn`, `.field`, `.note-info`. New in `js/modules/tasks/ui/parts.js`: `statusWord`, `dueTone`, `sectionHead`, `sumLine`, `staffOptions`, `empty`. All new rules are under a `.tk-app` root in `css/tasks.css`, `tk-` prefix kept; the old unscoped `tk-` rules stay, marked "Home and Inbox only", until those are redesigned. Tokens only: no colour literals, no gradients, no all-caps, no pill radii, `--fs-*` sizes, `[hidden]` rule wherever `hidden` is toggled. No inline `style` (the CSP forbids it; the team bar is an SVG). No print rule exists in this file, so no paper fence.

## Spike evidence (throwaway, not the implementation)

A separate copy of the repo was restyled to test the design (`/home/claude/spike`, outside the repo, no tests, discarded after approval). On the same mock data:

- All 28 captures (7 routes, 390 and 1280, light and dark): no horizontal overflow, no console errors, **0 targets under 44 px** (the current screens have 4 across their 28).
- Contrast of every new element measured in the browser, light and dark: **lowest 4.78:1**. Urgent 14 to 15:1; paused 6.46:1.
- Keyboard: the global focus ring (3 px) reaches the first control inside a task row.
- Phone page height: All Tasks 3,752 to 3,335 px; My Tasks 2,511 to 2,444 px. Team, Guide and Requests grow on a phone (1,254 vs 921; 1,584 vs 1,256; 1,503 vs 1,410) because they now show what was previously cut off or hidden.
- The new CSS block has 0 colour literals, 0 `rem` font sizes, 0 all-caps rules.

Not shown by the spike: real phone, real data volumes beyond 20 tasks, Home's task sections, the Inbox, slow or failed networks, form-state preservation under refresh. Those are Phase Two tests.

## Not changing

Every action, message, refusal, permission, status, route, tab, grouping and ordering rule; `data/api.js`, the domain layer, `supabase/`, notifications and reminders; Home's and Inbox's markup and look; Foundation core. No task id is put in an address (D-67 (2)).

## New wording to approve

"Do this first", "At a glance", "Still with you", "Needs you", "Waiting for you", "Waiting for your decision", "Repeating tasks", "Check this work" (row button), "Hand to someone else" and "New deadline" (request tags; the existing `REQUEST_KINDS` words are "Give this to someone else" and "Change the deadline"), "Now / Asked for". Copy taken from the docs and not re-verified: "00:05" for the daily job (D-65 (8)).

## Decisions (all approved: yes)

1. **"Needs you" counts.** Overdue, waiting and sent back are summed from the team overview already loaded on All Tasks; Change requests uses the existing `pendingRequests`. One extra read, no write, no domain change. Recommend yes.
2. **Sent-back reason in the list.** The list does not carry it, so the screen reads each returned task's detail (at most five, run with the list, failing quietly to "open the task"). Recommend yes. Alternative: show it only inside the opened task.
3. **CSS `:has()`** for the schedule form's fields and the pinned message. A browser without it keeps today's look for those two parts. I have not confirmed what the Android shell's WebView supports; I will check before building.
4. **Remove the inline "Owner guide" link** at the top of All Tasks (the tab stays). Recommend yes.
5. **Style `btn-danger`** and keep Cancel as it is (reason required, no extra confirmation). Recommend yes.
6. **My Tasks "do this first"** marks the first open task in the database's order. It adds no sort. Recommend yes.
7. **Docs.** Reconcile `tasks.progress.md` and `MODULES.md` (notifications shipped in 1204/1206; the "handed in" message is Owner-only since 1206, so D-68 (1) is out of date) as part of this branch. Recommend yes.

## Phase Two outline (after approval)

Plan in `docs/superpowers/plans/`. Order: shared parts and CSS guard test first; then My Tasks, To Verify, All Tasks, Requests, Schedules, Team, Guide, each with its failing test first. The 48 existing Tasks tests keep their markup contracts (`data-act`, `data-id`, field `name`s, `data-keep` keys). New tests: a Tasks CSS look test (new region tokens-only; the old region frozen so Home and Inbox cannot change); parts; returned-reason fail-soft; needs-you counts; the guide route; heading order and labels. Then the browser matrix (360, 390, 768, 1024, 1280, both themes), `npm run verify`, an independent read-only review, docs and changelog.
