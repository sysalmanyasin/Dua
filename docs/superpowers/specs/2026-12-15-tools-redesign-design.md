# Tools redesign: operational control centre (design, 15 Dec 2026)

Branch `redesign/tools`, from `origin/main` at `69a4985`. Look, layout and interaction only. **Approved 15 Dec 2026:** approach A, all three calls as recommended, including the restore-test rule change in `domain/tools.js`.

Tightened at approval, to match the Dispensary Register: dates, sizes, ages and counts use `--mono`; the verdict rule is 3 px (as on Users & Access); Delivered and Acknowledged use the plain `.status-word`.

## 0. The job

The owner opens `/tools` to answer one question: **is the app's infrastructure healthy, and does anything need me?** Often on a phone. Configuration (menu) and account (password) are occasional jobs that must stay usable but must not compete with a failed backup.

## 1. What exists today

| Area | What it does |
|---|---|
| Page (`ui/page.js`) | `hero()`, then Backups, Inventory feed, Alerts, Menu layout, Account. Reads `tools_overview()`. Redraws the whole page after Acknowledge. |
| Backups | A backup line, a restore-test line, up to 10 records (date, size, error). Late after 30 h, restore overdue after 100 days. |
| Feed | One line. Stale after 3 h. |
| Alerts | Counts of failed and unsent, 3 newest, the rest folded. Show message (message and failure reason). Acknowledge on failed or pending. Up to 20 records. |
| Menu layout (`ui/menuLayout.js`) | Full editor: groups, module order and group, 4 phone slots, page groups, preview, reason, save, discard, reset. Only with `settings.manage`. |
| Account | Current and new password (10+), server messages shown as written. |

**Reused parts:** `hero()`, `sectionLabel()`, `.card`, `.row`, `.btn`, `.field`, `.note`, `toast()`, the focus-keeping `render()`.
**CSS:** `css/tools.css` (only the `tl-` editor); `.alert-body` and `.alerts-older` sit in the shared `components.css`; `.kchip` is borrowed from `sales.css`.
**Tests:** `tools.test.js` (rules and page basics), `tools-menu-layout.test.js`, `tools-menu-layout-ui.test.js`. Baseline `npm run verify` at `4ac9c07`: exit 0, 6087 passed, 6 skipped.
**Not covered:** no look or CSS guard, no overflow guard, no password-form test, no acknowledge-failure test, nothing on warn or never-reported rendering, nothing on what survives a redraw.

## 2. Problems found

Measured in the real app served from disk with a fake Supabase (all other hosts blocked), at 390 and 1280 px, light and dark. Not a phone.

| # | Problem | Evidence |
|---|---|---|
| 1 | **A long backup error pushes the whole phone page sideways.** | 531 px horizontal overflow at 390 px. |
| 2 | **Amber states look neutral.** "Never recorded", "overdue", "no sync recorded" are plain grey: `chip()` has no warn class. No state has a mark. | `page.js:21`, screenshots. |
| 3 | **No overall answer.** Four facts are spread over three cards; feed and alerts are below the first screen on a phone. | 390 px fold shows backups only. |
| 4 | **Buttons under 44 px.** All `.btn-sm` in the editor are 36 px. | 189 buttons with a full owner's menu. |
| 5 | **Acknowledge redraws away the owner's place.** A half-typed password is wiped, an open message closes, and focus drops to the page body when the button goes. | Probed. |
| 6 | **A failed acknowledge reports off screen,** at the top of the page. | Error at y=275 while scrolled to 1156. |
| 7 | **The menu editor buries everything.** It is always open and is more than half of the phone page; Change password is 5,681 px down. | 6,026 px page. |
| 8 | **Ten full backup rows** take a whole screen or more; the one that matters looks like the rest. | Screenshots. |
| 9 | Tools depends on another module's stylesheet (`.kchip`). | `sales.css:752`. |

## 3. Two approaches

### A. Status register, then detail (recommended)

One verdict, four fixed ruled lines (one per subsystem), then the detail. The order never moves, so the owner learns where each line is.

```
390 px                                  1280 px
Tools ═══════════════                   Tools ══════════════════════════════════════
! The latest backup attempt failed      ! The latest backup attempt failed      checked 08:12
  A good backup from 20 h ago exists.   ───────────────────────────────────────────────
───────────────────────                 Backup        ✕ Failed       …
Backup        ✕ Failed          ›       Restore test  ! Never        …
Restore test  ! Never           ›       Inventory     ✕ Late         …
Inventory     ✕ Late            ›       Alerts        ✕ 2 failed     …
Alerts        ✕ 2 failed        ›       ┌ Backups ───────────┐ ┌ Alerts ─────────────┐
[ Backups ]                             │ facts, history     │ │ ledger, acknowledge │
[ Inventory feed ]                      ├ Inventory feed ────┤ │                     │
[ Alerts ]                              └────────────────────┘ └─────────────────────┘
▸ Menu layout                           ▸ Menu layout
▸ Change password                       ▸ Change password
```

For: answers the question on the first screen; healthy, failed and never-reported are visibly different; stable positions. Against: a fact appears twice (line and detail).

### B. Triage queue

One list of only what needs attention, most urgent first, with Acknowledge inline. Everything healthy is folded under "All systems".

```
3 things need you
✕ Latest backup failed      [See]
✕ Inventory feed 5 h old    [See]
✕ Backup alert not sent     [Acknowledge]
▸ All systems (backups, restore test, feed, alerts)
▸ Menu layout   ▸ Change password
```

For: shortest on a bad day; nothing repeated on screen. Against: an empty queue looks the same whether things are healthy or silent unless more is added; alerts appear both in the queue and in their list; rows move as states change; on desktop it wastes width. It also needs new ranking rules to be the page's structure.

**Recommendation: A.** The owner's question includes "is it healthy?", and only A shows the evidence for "yes".

**Strongest emphasis, phone and desktop:** the verdict sentence, in the serif at `--fs-5`/`--fs-6`, with a mark and a 3 px status rule at its start edge. It names the worst item, so on a phone the worst warning is visible without scrolling. On desktop the four lines under it give the overview, also above the fold.

## 4. Recommended design

### 4.1 Page hierarchy

1. `hero({ title: 'Tools', sub: 'Operational health, backups and system alerts.' })`. The "Owner" label goes.
2. **Verdict**, with "Checked at 08:12" (the page does not refresh itself).
3. **Status register**: Backup, Restore test, Inventory feed, Alerts. Each line: name, status word, one sentence. The line is a button that scrolls to its section and focuses its heading (not a `#` link: the hash router would treat that as navigation).
4. **Backups**, **Inventory feed**, **Alerts**.
5. **Menu layout** (closed disclosure), **Change password** (closed disclosure).

### 4.2 Verdict rules

Built only from the existing domain results and the server's counts. No score, no new thresholds.

| Verdict | When | Look |
|---|---|---|
| Failure | backup or feed tone `bad`, or `failed > 0` | red, `✕` |
| Needs attention | restore test overdue or never recorded, `unsent > 0`, or no backup / no sync ever recorded | amber, `!` |
| Healthy | backup, restore test and feed all `good`, `failed = 0`, `unsent = 0` | calm green `✓`, "Nothing needs your attention" |

Healthy is only possible when every subsystem has reported. A missing record reads **Not recorded** in its line, never green. Worst item order: backup, feed, alerts, restore test, unsent.

When the latest attempt failed but a good backup is under 30 h old, the page says both: the failure, and "A good backup from 20 h ago exists."

### 4.3 Backup and restore

Two ruled facts, then history.

- **Last good backup**: age, date, size. Wording is "uploaded and checked", never "verified" or "restorable".
- **Latest attempt** (only when it failed after the last good one): time and reason, wrapping anywhere.
- **Restore test**: separate block with its own status word. Fixed line under it: "An upload check does not prove a backup can be restored." No restore or run button.
- **History**: a ruled list, newest 3 shown, "Older records (7)" folded. All 10 stay reachable. Failed rows carry `✕ Failed`.

### 4.4 Inventory feed

One block: status word, "Last successful sync", exact time and age. States: Up to date, Late, Not recorded. No chart, no sync button.

### 4.5 Alerts

A ruled ledger, same order and same "3 newest, older folded" rule.

- Each row: title, status word (`Waiting to send`, `Retrying`, `Could not be delivered`, `Delivered`, `Acknowledged`), age, Acknowledge where `canAck` allows.
- Delivered and Acknowledged use the plain grey `.status-word`; the other three take amber or red with a mark. Unacknowledged failed or pending rows carry a start-edge rule.
- The older summary says when something inside needs the owner: "Older alerts (5), 1 to acknowledge".
- If the server counts more failed alerts than the 20 listed can show, a note says so.
- Titles and messages wrap anywhere; an open message scrolls inside its own box past about half a screen.

### 4.6 Menu layout

The same editor, unchanged in what it does, inside a closed disclosure whose heading says "Unsaved changes" when there are any. Editor state already survives redraws. Phone: each module is its name with ↑ ↓ on one line and the group list full width below. Desktop: groups in two columns. All controls 44 px. Save, discard and reset stay together at the end with their messages. Focus lands somewhere sensible after deleting a group.

### 4.7 Account security

Closed disclosure at the bottom. Same form, attributes, flow and messages. Success gets a `✓`, refusal a `!`. Nothing stored.

### 4.8 Phone and desktop

- **390 px:** one column; verdict and four lines on the first screen; safe-area padding from the shell; no sideways scroll.
- **1280 px:** verdict and register full width; from 900 px, Backups and Inventory feed on the left, Alerts on the right; configuration and account full width below.

### 4.9 Light and dark

Shared tokens only, so both themes follow. Amber text uses `--attention-text`. No colour literals, gradients, tints or pill radii.

### 4.10 Interaction states

| State | Behaviour |
|---|---|
| Loading | Shell's "Loading…" (unchanged). |
| Load failed | Current message plus a **Try again** button (re-reads only). |
| Not allowed | Current second-factor message. |
| Acknowledging | That button disabled, reads "Acknowledging…". |
| Acknowledge failed | Message on that row, announced. Nothing else moves. |
| Acknowledged | Row updates; open messages, folds and typed text are kept; focus goes to the row. |
| Empty | No backup yet, no alerts yet: current wording. |
| Save / password | As today, with marks. |

### 4.11 Accessibility

Every state is a word and a mark. 44 px targets. The shared focus ring, checked by real Tab presses. Verdict is a heading; register lines are buttons with the whole sentence as their name; each Acknowledge button names its alert for screen readers. Disclosures are native `<details>`. Reduced motion: scrolling uses `scrollBehavior()`.

## 5. Components, CSS and scope

**Reuse:** `hero()`, `sectionLabel()`, `.status-word`, `.note-info`, `.note-error`, `.card`, `.btn`, `.field`, `toast()`. No `.ledger-total`: this page has no true sum.

**CSS (ruling):** new page classes use `tc-` under a `.tc` root; `tl-` stays for the editor. All in `css/tools.css`. `.alert-body` and `.alerts-older` move from `components.css` to `tools.css` (only Tools uses them). Tools stops using `.kchip`. No other shared CSS changes.

**Files in scope:**
- `js/modules/tools/ui/page.js`, `ui/menuLayout.js` (markup, focus, unsaved flag)
- `js/modules/tools/ui/overview.js` (new: pure presentation helper that combines the existing results into the verdict)
- `css/tools.css`, `css/components.css` (removal only)
- `tests/unit/tools-look.test.js` (new), tests added to the Tools page tests
- `sw.js` (regenerated), docs

**One approved rule change:** `domain/tools.js` `drillStatus` reports a failed restore test newer than the last good one. It can only see the 10 records the server sends, so after about 10 days of daily backups an old failure drops out of view. A complete fix needs a `tools_overview()` database change, which is not in scope.

**Not touched:** the rest of `domain/`, `data/`, `manifest.js`, `navLayout*.js`, `core/`, anything under `supabase/`, backup, notification and sync workflows.

**Security and rules preserved:** `tools.view` and owner-only unchanged; editor still needs `settings.manage` and the module registry; the database remains the authority; all current thresholds, acknowledgement rules, messages and the password flow are as before. Existing tests stay unchanged unless a test pins old markup, and any such edit is listed.

## 6. Known limitations (not fixed by this design)

1. **A failed restore test can sit under a green "Restore tested".** `drillStatus` reads only the last *successful* drill. Fixing it means changing `domain/tools.js`: see call 1.
2. The feed is judged by its last success only; a failing latest run shows nothing for up to 3 hours.
3. Ages are as of "Checked at"; the page does not refresh itself.
4. Only the 20 newest alerts and 10 newest backup records are sent to the page.
5. Unsaved menu edits are lost on leaving the page. They survive redraws, not navigation. (The brief says they are kept until saved or discarded; that is only true while the page is open.)
6. A record of kind `weekly` would be labelled "Daily backup". The backup workflow sends only `daily` today.
7. No restore into a separate project has been recorded (KI-5), so as of the last documented live read the page will say **Needs attention** until a drill is done and recorded. This is intended.

## 7. Calls for the owner

1. **Failed restore test** (limitation 1). Recommended: a small separate change to `domain/tools.js`, test first, so a failed drill newer than the last good one shows red. Or leave the rule alone and only mark the failed row in history.
2. **Change password and Menu layout closed by default?** Recommended: yes, both.
3. **Show 3 backup records and fold the other 7?** Recommended: yes.

## 8. Notes on process

- The brief names two handoff files under `claude/` and `areas/dua.md`; none is in the repository. Lessons were taken from the committed specs, plans, changelog and design system instead.
- The Superpowers skills and `feature-dev:code-reviewer` are not available in this session. The same stages are followed by hand (design, plan, test-first build, verification, a fresh read-only reviewer).
