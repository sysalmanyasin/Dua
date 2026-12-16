# Users & Access redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redraw `/access` (By person, By permission, Set PIN, the shared permission panel) in the Dispensary Register look with no change in behaviour.

**Architecture:** Approach A of the design note. Pure helpers and row markup in a new `js/modules/access/ui/parts.js`; the Set PIN dialog in a new `ui/pinDialog.js` on the shared `openDialog`; `page.js` keeps the state and events. The shared panel's bar splits into a scrolling head and one pinned find row. All styling in `css/permissions.css` (existing prefixes `pg-` panel and `pm-` By permission; one new prefix `ax-` under an `.ax` root).

**Tech Stack:** Plain JS ES modules, Supabase (untouched), vitest 2 with jsdom 25, Playwright and Chrome for the stub-data harness (kept outside the repo).

**Spec:** `docs/superpowers/specs/2026-12-14-access-redesign-design.md`. Approved 14 Dec 2026: approach A and all four recommendations (Disable keeps today's one-tap behaviour; locked people float first; Set PIN is a real dialog; By permission shows at most 6 holders).

## Global Constraints

- Plain JS ES modules and Supabase. No framework, no build step, no new dependencies.
- Do not touch: `js/modules/access/data/api.js`, the logic of `js/shared/permissionGroups.js`, anything under `supabase/`, the login screen, Foundation core files (`js/core/*`), `manifest.js`. Every existing test stays green and unedited, in particular `permission-groups`, `permission-panel`, `audit-team-access`, `audit-look`, `edge-admin-users`, `edge-staff-login`, `manager-staff-login`.
- Security as is: a PIN is never shown, logged, put in a URL or kept after the dialog closes. PIN fields stay `type=password`, `inputmode=numeric`, `pattern=[0-9]{4}`, `maxlength=4`, `autocomplete="new-password"` (the brief says "off"; the code's value is kept). Server messages shown as written. UI access calculation is presentation only.
- Keep every action, confirmation, message, filter, role change, per-change logged save and rollback. Disable and Enable stay one tap, labels unchanged (Permissions, Set PIN, Unlock, Disable, Enable).
- CSP: no inline style attributes, no inline scripts, no `innerHTML`. Tokens only in CSS: no colour literals, gradients, pill radii (`--r-1`), sizes from `--fs-*`, sentence-case labels. A `[hidden]` rule wherever `hidden` is toggled. Checkboxes get an explicit size; focus rings visible and never clipped; touch targets 44 px or more; safe-area padding kept.
- Red = wrong or blocked, green = confirmed, amber = attention. Every state has a word and a mark. Shared parts: `hero()`, `.status-word`, `.note-info`, `.btn`, `.tabs-seg`, `openDialog`.
- `css/permissions.css` and `permissionPanel.js` are shared with the Audit team page: after every change to either, run `permission-panel` and `audit-team-access` tests and screenshot both pages.
- Stub data only. Never create, disable, unlock or change a PIN or permission on the live database.
- **Every task ends with:** `npm run verify` exit 0 (the pre-commit hook runs `node tools/sw-precache.mjs`); `git fetch origin main:refs/remotes/origin/main`; commit with `git add -A . ':!.superpowers'`; push with `git -c push.negotiate=true push` (retry on 503, never force); `git ls-remote origin refs/heads/redesign/access` equals `git rev-parse HEAD`. Every commit message ends with the two lines `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_013V6hragfYrf7GZ4M3zvsbc`. Ledger lines (`task-start`, `task-done`, `Ruling: ... - cost if wrong`) go in `.superpowers/sdd/2026-12-14-access-redesign/progress.md`.

## Review Focus

Each line is pinned by a test in the task named after it.

- (a) Locked, disabled, active, allowed, denied and inherited each read without colour: the word is in the text and the mark is a separate `aria-hidden` glyph. T3, T6.
- (b) After the PIN dialog closes no PIN field or PIN text is left in the page; the numeric keyboard attributes stay; a server refusal ("Choose a PIN that is not a year.") shows as written inside the dialog and clears both fields. T4.
- (c) A failed permission save puts the row back and the message shows in the pinned find row. T1 (as today), T5 (new place).
- (d) A 60-character unbroken name and 30 people do not overflow or clip at 390 px. T3 (CSS), T8 (harness overflow check with a proven detector).
- (e) The Audit team page still works and looks right. T5, T7, T8.
- (f) Disable and Set PIN are never the filled button on a row; Disable has no new confirmation and Set PIN's confirmation is the repeat field. T1, T3, T4.
- (g) Focus rings show on checkboxes, the toggle and the dialog buttons; focus returns to the Set PIN button when the dialog closes (cancel, Escape, success). T4, T8.

## File map

- Create `js/modules/access/ui/parts.js`: `orderPeople`, `summaryLine`, `personStates`, `holderList` (pure); `stateWords`, `personRow`, `notice` (markup).
- Create `js/modules/access/ui/pinDialog.js`: `openPinDialog`.
- Modify `js/modules/access/ui/page.js` (markup, events, state), `js/shared/permissionPanel.js` (bar split only), `css/permissions.css`.
- Create tests: `access-look`, `access-page`, `access-parts`, `access-rows`, `access-pin`, `access-bypermission`, `permission-panel-layout` (all `tests/unit/*.test.js`).
- Docs at close-out: `docs/modules/access.progress.md`, `docs/CHANGELOG.md`, `docs/modules/DESIGN_SYSTEM.md`, `docs/modules/access.md`, `docs/MODULE_FACTS.md` (generated), a handoff doc in the Project, the memory line.

---

### Task 0: Workspace and baseline

- [ ] Dependencies are installed (`npm ci`) and `npm run verify` on the untouched branch exits 0; record the test count in the ledger. If it does not, stop and report.
- [ ] Create the ledger with `task-start T0`, then these opening rulings, each `- cost if wrong`: no wait for plan approval (the brief approves only the design; same as Closing); `autocomplete="new-password"` kept; `.ledger-total` not used (no money sum on this page); Active is plain muted text, not a box; the owner account is left out of the people count; all CSS stays in `css/permissions.css`.
- [ ] Start the harness server (`<scratchpad>/harness/server.py`, port 8099) and confirm `http://127.0.0.1:8099/__h/access.html?scenario=stress` draws. Baseline shots exist as `before-*` in `<scratchpad>/shots`.

### Task 1: Guards and a behaviour record

**Files:** Create `tests/unit/access-look.test.js`, `tests/unit/access-page.test.js`.

**Interfaces:** Produces the `ALLOWED` list (`['css/permissions.css']`, emptied in T7) and the selector hooks every later task keeps: `[data-act="perms|setpin|unlock|disable|enable|dismiss|role"]` with `data-id`, `form[data-form="setpin"]`, `input[name="pin"|"pin2"]`, `[data-view]`, `[data-pm="search|filter|group|perm"]`.

- [ ] **Step 1: Write the tests.** `access-look.test.js` copies `closing-look.test.js` (frozen-span splitter, token guard: no all-caps labels, gradients, colour literals, pill radius, `font-size` in rem/px) for `css/permissions.css`, plus: no `@media print`, `@page` or `paper:begin` in it; and for `js/modules/access/ui/*.js` and `js/shared/permissionPanel.js`: no `\sstyle="` and no `innerHTML`. `access-page.test.js` (`// @vitest-environment jsdom`, `vi.mock` of `js/modules/access/data/api.js`, `showModal` and `close` stubs as in `sales-lists.test.js`) records today's behaviour with 3 people (owner, one locked senior, one active junior): Unlock calls `api.unlock('u2')` and shows "Unlocked. They can try their PIN again now."; Disable then Enable call `api.setDisabled('u3', true)` then `false` with no extra step; Set PIN: year refusal shows "Choose a PIN that is not a year." and both fields end empty, mismatch shows "The two PINs do not match." and `api.setPin` is not called, 3 digits shows "The PIN must be exactly 4 digits.", success calls `api.setPin('u3','1357')` and shows "New PIN saved. The old one no longer works." (find the form with `document.querySelector`, submit with a bubbling `submit` event); role select calls `api.setRole('u3','senior')`; a panel tick calls `api.setPermission('u3', key, 'grant')` and a failing save (`{error}`) puts the box back and shows "That did not save. Please try again."; By permission: chip counts, search narrows, a row expands to "Not allowed" and "Custom: blocked".
- [ ] **Step 2: Run.** `npx vitest run tests/unit/access-look.test.js tests/unit/access-page.test.js` → PASS (the look token tests are skipped through `ALLOWED`; the page tests describe today's code).
- [ ] **Step 3: See the guards bite.** Set `ALLOWED = []` once: expect FAIL on pill radius (4), font sizes (11) and all-caps (1); restore. Mutate `page.js` (`act === 'disable'` to `!==` in the `setDisabled` call) and expect the disable test red; revert.
- [ ] **Step 4: verify, commit ("test(access): look guard and behaviour record"), push.**

### Task 2: Pure helpers

**Files:** Create `js/modules/access/ui/parts.js`, `tests/unit/access-parts.test.js` (node environment).

**Interfaces:** Produces `orderPeople(people, isLocked) -> person[]` (people who are locked and not disabled first, everyone else in the given order, stable); `summaryLine(people, isLocked) -> string` (owner left out; `30 people · 2 locked · 3 disabled`, `1 person`, zero parts dropped, `''` when there are no staff); `personStates(p, locked) -> string[]` (`['owner']` for role `admin`; `['active']`; `['locked']`; `['disabled']`; `['disabled','locked']`); `holderList(item, cap = 6) -> { shown: {name, disabled}[], more: number }` from a `buildPermissionRows` item.

- [ ] **Step 1:** Write tests with these assertions: locked floats, a disabled-and-locked person does not, owner stays put, order stable; the three summary strings above; the five state arrays; 20 holders give `shown.length === 6` and `more === 14`; exactly 6 give `more === 0`; none give `shown: []`; a disabled holder has `disabled: true`.
- [ ] **Step 2:** Run → FAIL (module missing). **Step 3:** Implement. **Step 4:** Run → PASS. **Step 5:** verify, commit, push.

### Task 3: Person rows, state words, notices

**Files:** Modify `ui/parts.js`, `ui/page.js`, `css/permissions.css`; Create `tests/unit/access-rows.test.js` (jsdom).

**Interfaces:** Consumes T2. Produces `stateWords(states) -> SafeHtml`, `personRow(p, { locked, open }) -> SafeHtml` (an `li.ax-row` with `.ax-name`, `.ax-meta`, state words, `.ax-actions`; modifier `is-locked` or `is-disabled`; keeps the `data-act`/`data-id` hooks; when `open`, contains `<div class="ax-panel" data-pg-mount>`), `notice({ kind: 'ok'|'error', text, dismissible }) -> SafeHtml`.

- [ ] **Step 1: Tests (red).** Locked row: text has "Locked", contains `.status-word.is-bad`, the mark `!` sits in an `aria-hidden` span, `[data-act="unlock"]` is `.btn-primary` and the first button, and it is the only `.btn-primary` in the row. Active row: "Active" with `✓`, no `.btn-primary`, Disable is the last button and has `.btn-ghost`, never `.btn-primary`, never `.is-bad`. Disabled row: "Disabled" with `✕`, `[data-act="enable"]` first and not filled. Owner row: "Owner account", no buttons. Page: the locked person is the first `.ax-row`; the line `2 locked` shows; Done dismisses the notice. CSS text (regex): `.ax-name` has `overflow-wrap: anywhere` and `min-width: 0`; `.ax-notice` is `position: sticky` with `top: var(--stick-top`; `.ax .tabs-seg .tab` has `min-height: 44px`; `.ax-row.is-locked` draws a 3 px `var(--danger)` rule on the start edge.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. Page root becomes `<div class="ax">` around the unchanged hero (same label, title, sub). The card holds the toggle, the summary line and `ul.ax-sheet` of rows from `orderPeople`. Phone: Unlock is full width and first, other buttons wrap beneath, Disable last; from 760 px a row is one line (name block, state, actions), sheet capped at `64rem`. Notices use `.note-info` (green `✓`) or `.note-error` (`!`), sticky under the header. **Step 4:** Run the new file plus `access-page` → PASS.
- [ ] **Step 5:** Harness shots, 390 and 1280, light and dark, normal and stress; overflow check; critique "what would I remove?". **Step 6:** verify, commit, push.

### Task 4: Set PIN dialog

**Files:** Create `ui/pinDialog.js`, `tests/unit/access-pin.test.js` (jsdom); Modify `ui/page.js`, `css/permissions.css`.

**Interfaces:** Produces `openPinDialog({ id, name, submit, onClose }) -> HTMLDialogElement`, where `submit(pin, pin2): Promise<void>` throws an error with `.userMessage` on refusal and `onClose()` runs after the dialog is gone. Consumes `openDialog` from `js/shared/dialog.js`. `state.pinFor` is removed; `page.js` focuses `[data-act="setpin"][data-id=<id>]` after `onClose` and after the redraw.

- [ ] **Step 1: Tests (red).** Opens as `dialog.dlg` named by its `h2` "Set PIN: Ayesha Khan" with fields `pin` and `pin2` carrying the five attributes above and the old-PIN note as `.note-info`; Save PIN is `.btn-primary`, Cancel is not. A refusal (year): the message sits inside the dialog in a `role="alert"` element exactly as written, both fields are empty, the dialog is still open, focus is on `pin`. Local checks use the two messages of T1 and do not call the server. Success: `api.setPin('u3','1357')` called once, dialog closed, `document.querySelector('input[name="pin"]')` is `null`, `'1357'` is not in `document.body.textContent` or `location.href`, and `console.log|info|warn|error` spies never receive it. Cancel, a `close` event (Escape) and success each leave `document.activeElement` on the Set PIN button of that person.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; the form is `form[data-form="setpin"]`, Cancel carries `data-close`, the fields are reset on every refusal and before removal. Remove the inline card from `page.js`; success still sets the notice "New PIN saved. The old one no longer works.". **Step 4:** Run `access-pin`, `access-page` → PASS.
- [ ] **Step 5:** Mutation: remove the `form.reset()` after a refusal and confirm the fields test goes red; restore. **Step 6:** Harness shots of the dialog open (390 and 1280, both themes) and after the refusal; focus ring visible on both fields and both buttons. **Step 7:** verify, commit, push.

### Task 5: Permissions in the row, and the shared panel bar

**Files:** Modify `js/shared/permissionPanel.js`, `ui/page.js`, `css/permissions.css`; Create `tests/unit/permission-panel-layout.test.js` (jsdom).

**Interfaces:** Panel DOM becomes `.pg > .pg-head (o.bar, [data-pg-meta]) + .pg-find (.pg-search, .pg-status[role=status], [data-pg-msg]) + [data-pg-list]`. The public function, its options and every class the existing tests read stay; only the nesting changes. The status text is written by `draw()` into `.pg-status`; `drawMeta` no longer renders it.

- [ ] **Step 1: Tests (red).** `.pg-find` contains `.pg-search`, `.pg-status` and `[data-pg-msg]` and is not inside `.pg-head`; `.pg-head` contains `[data-pg-meta]` and the `bar`; a failing save leaves the box unchecked again and the message inside `.pg-find`. CSS regex: `.pg-find` is sticky with `top: var(--stick-top, 70px)`; `.pg-search`, `.pg .pg-chip`, `.pg .btn-sm`, `.pg-top select` have `min-height: 44px`; checkbox `width: 28px; height: 28px`; a `[hidden]` rule exists for `.pg`. Page: tapping Permissions on a person puts `[data-pg-mount]` inside that person's `li.ax-row`; a second person closes the first; the role change keeps the same person open.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. `page.js` mounts the panel into the row's `.ax-panel`; the card below the list is gone. **Step 4:** Run the new file, `permission-panel`, `audit-team-access`, `access-page` → PASS.
- [ ] **Step 5:** Harness: scroll 600 px into an open panel and assert the find row's top equals `--stick-top` and its height is about 64 px; screenshot Access (stress, panel open, and failed save) and the Audit team page (normal and stress, panel open) at 390 and 1280 in light and dark. **Step 6:** verify, commit, push.

### Task 6: By permission

**Files:** Modify `ui/parts.js`, `ui/page.js` (`drawMatrix`), `css/permissions.css`; Create `tests/unit/access-bypermission.test.js` (jsdom).

**Interfaces:** Consumes `holderList`. Produces `holdersLine(item) -> SafeHtml` and `permState(w) -> SafeHtml` (`✓ Allowed`, `– Not allowed`; custom tags keep their texts "Custom: allowed" and "Custom: blocked", their marks drawn by CSS `::before`).

- [ ] **Step 1: Tests (red).** A permission held by 20: the collapsed row names 6 people, then "and 14 more", and the figure reads `20/30` (the `aria-label` stays "20 of 30 allowed"). A disabled holder reads "(disabled)". No holder reads "Nobody". Expanded: every person has a word, `✓ Allowed` or `– Not allowed`, the mark in an `aria-hidden` span; blocked people carry "Custom: blocked". Chips keep `aria-pressed` and 44 px (regex); the figure uses `var(--mono)`; no `999px`. T1's By permission test stays green.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. Holders are the bold line; description, role and non-holders are muted; chips are hairline boxes, the chosen one bold with the teal edge. **Step 4:** Run → PASS. **Step 5:** Harness shots (stress: the 20-holder permission, the 60-character name), critique. **Step 6:** verify, commit, push.

### Task 7: Sweep

**Files:** Modify `css/permissions.css`, `tests/unit/access-look.test.js`.

- [ ] **Step 1:** Run the look test with `ALLOWED = []` and list what is left (expected: remaining pills, `rem` sizes, the all-caps column head, `--blue-50`). Add a dead-class guard to the look test: every `pg-`, `pm-` and `ax-` class in the stylesheet appears in `js/` markup; prove it by adding a fake `.ax-dead` rule and seeing it red.
- [ ] **Step 2:** Convert: pills to `--r-1`, sizes to `--fs-*`, column head to sentence case, `.pg-custom-n` to the shared status-word look (class and text stay: `permission-panel` reads them), `.pg-tag-*` as boxed words. Grep the markup before deleting any class (Closing lesson). **Step 3:** Empty `ALLOWED`; run the whole suite → PASS. **Step 4:** Re-shoot the Audit team page (the panel changed). **Step 5:** verify, commit, push.

### Task 8: Verification matrix

- [ ] **Step 1:** Run the harness: every view and state (By person, By permission, panel open, dialog open and refused, failed save, Audit team) at 390 and 1280, light and dark, normal and stress data. Record page scroll width, off-screen elements, targets under 44 px, console errors. **Step 2:** Prove the detectors: inject a 400 px wide element and an unwrapped long name and see the overflow check flag both; remove them.
- [ ] **Step 3:** Real keyboard check in Chrome: press Tab, then read the focused element's outline on a checkbox row, the By person | By permission toggle, a chip, and the dialog's fields, Save PIN and Cancel; each must have a non-zero outline inside the viewport. Open the dialog with the keyboard, close with Escape, and see focus back on Set PIN.
- [ ] **Step 4:** Critique each view ("what would I remove?") and fix what it finds test-first. **Step 5:** `superpowers:verification-before-completion`: full `npm run verify`, read the output. Commit, push.

### Task 9: Whole-branch review

- [ ] Give a fresh read-only `feature-dev:code-reviewer` the branch diff, the spec and the Global Constraints, not my conclusions; ask it to hand its report back through the hand-back tool (resume it by message if a rate limit cuts it off). Verify each finding against the code, fix Critical and Important red then green, ledger minors as deferred, and weigh the Ruling lines too.

### Task 10: Close-out

- [ ] Update `docs/modules/access.progress.md`, `docs/CHANGELOG.md` (with an honest "Still rough" list and the stub-data note), `docs/modules/DESIGN_SYSTEM.md` (the Access paragraph and the shared panel), `docs/modules/access.md` (the module now has a look test and page tests). Run `node tools/gen-module-facts.mjs` and `npx vitest run tests/unit/docs-consistency.test.js`.
- [ ] Write the handoff doc to the Project and the memory line to `areas/dua.md`. Delete `.superpowers/sdd/2026-12-14-access-redesign/`. Final `npm run verify`, push, confirm the remote head. Do not merge.
