# Users & Access redesign: design note (14 Dec 2026)

Branch `redesign/access`, from `origin/main` at `27b28ad` (Candela Sales and STR already merged). Look and layout only. Nothing under `data/`, `supabase/`, `manifest.js` or the logic of `permissionGroups.js` changes. Not merged; the owner merges.

**Approved 14 Dec 2026:** approach A, with all four calls taken as recommended (Disable keeps its one-tap behaviour; locked people float to the top; Set PIN is a real dialog; By permission shows at most 6 holders). Approach B was considered and dropped: the hash router (`js/core/router.js`) re-mounts the page on every address change, so a detail screen needs a second route (a `manifest.js` change) or makes Android Back leave the module.

## Intent

The owner opens `/access` in a hurry on a phone (a cashier is locked out at the counter) and calmly at a desk (who may do what). The page must answer two questions at a glance: **who is blocked right now, and what do I press**, and **who holds this permission**. Everything else stays quiet.

## What is wrong now

Measured on the stub harness (390 and 1280 px, light and dark, 7 and 30 people), not on a phone.

1. **Forms open far from the tap.** Set PIN and Permissions open as cards after the whole list. With 30 people the PIN form lands 2,315 px below the Set PIN button on a phone (1,364 px on desktop). A server refusal ("Choose a PIN that is not a year.") appears at the top of the page while the empty form is at the bottom. Nothing visible happens where the finger is.
2. **State is a grey scrap.** "· locked" and "· disabled" trail the small grey line `username · role`. No mark, no weight, no colour. Among 30 rows a locked person is found only by spotting a filled Unlock button.
3. **Equal buttons wrap.** Permissions, Set PIN, Unlock and Disable sit in one wrapping row; on a locked row Disable drops alone to a second line.
4. **The panel's pinned bar is 217 px on a phone** (26% of an 844 px screen: role, search, three chips, reset, status), and its `top` is a hard-coded 70 px instead of the shell's `--stick-top`.
5. **Targets under 44 px:** the By person | By permission toggle 40, search 40, role select 40, filter chips 34, group buttons 36, Reset to role 34 and 36, checkbox 26.
6. **By permission:** a permission held by 20 people prints 20 names as a 278 px bold paragraph. Disabled people appear in that paragraph and as "✓ Allowed", indistinguishable from active people, though they cannot sign in.
7. **Stylesheet:** `css/permissions.css` has 4 pill radii, 11 `rem` font sizes, an all-caps tracked column head and a legacy `--blue-50`. No shared `.status-word`, `.note-info` or ruled rows on the page. No look test, no page test.

Good already and kept: the hero with its double rule, the By person | By permission toggle, the final-result checkbox, the per-change save and rollback, the "Tap again" confirmations in the panel, the numeric PIN fields.

## Approaches

**A. Register rows, state-led, in place (recommended).** Each person is a ruled line in the staff register. The state word is the loudest thing on the line and decides which button leads. Permissions open inside the person's own row. Set PIN opens as the shared modal dialog. No change to routes, data or behaviour.

**B. Master and detail.** Desktop: people on the left, one person's actions and permissions on the right. Phone: tap a person, get a full screen. Gives desktop more room, but adds navigation state, rewrites the page's redraw logic and is not a look-and-layout job. Not recommended.

A wins: it fixes problem 1 (the main hurry failure) without new navigation, and B's only extra benefit is on desktop where the panel already reads as a table.

## The design (A)

**Bold element.** *By person:* the state word plus the one action it calls for. A locked row has a 3 px red rule on its start edge, the word `! Locked`, and the only filled button on the page, `Unlock`, first in the row. *By permission:* the holders. Their names are the ink-black line; the description, role and non-holders go quiet.

**Marks.** Every state has a word and a mark, so none depends on colour: `✓ Active` (plain muted text, not a box, so the normal rows stay calm), `! Locked` (shared `.status-word.is-bad`), `✕ Disabled` (`is-bad`), `Owner account` (plain). In the panel: `✓ Custom: allowed` and `✕ Custom: blocked` (marks drawn by CSS `::before`, so the pinned tag texts stay exact), `✓ Allowed`, `– Not allowed`. Inherited is the row with no tag; its checkbox shows the result.

**By person, phone.** A ruled list in the existing card. Under the toggle one count line: `30 people · 2 locked · 3 disabled`. A row:

```
Bilal Ahmed                       ! Locked
bilal · senior
[        Unlock        ]            (filled, full width)
Permissions   Set PIN       Disable (quiet text, last)
```

Active rows have no filled button: `Permissions` and `Set PIN` are outlined, `Disable` is a quiet text button at the end, never red (red means something is wrong). Disabled rows lead with `Enable`, outlined. Names wrap (`overflow-wrap: anywhere`), so 60 characters never push the state or a button off the screen. Labels stay exactly as today (Permissions, Set PIN, Unlock, Disable, Enable).

**By person, desktop.** One line per person: name and meta, state, actions to the right; rows ruled; the sheet capped at a readable width.

**Permissions in place.** Tapping `Permissions` opens the shared panel inside that person's row (as the Audit team page already does). Same toggle, one person at a time, role change and per-change save unchanged. The panel's bar is split: the quiet header (role, filters, reset) scrolls away; a **single pinned find row** (search, save status, and the failed-save message) stays under the header using `--stick-top`. Target pinned height about 64 px instead of 217 (to be measured, not yet built). Group heads and rows keep their size; group buttons and chips become 44 px; checkboxes get an explicit 28 px size with the existing inset focus ring; the whole row stays the tap target.

**Set PIN as a dialog.** Today it is an inline card, not a dialog. It becomes the shared `openDialog` (native `<dialog>`: focus held inside, Escape closes, a stray backdrop tap does not discard typed digits). Same two fields (`type=password`, numeric `inputmode`, 4 digits, `autocomplete="new-password"` exactly as now), same note (now `.note-info`), Save PIN primary, Cancel quiet. A server refusal or a local check message appears **inside the dialog, as written**, both fields are cleared and focus goes to the first. Success closes the dialog. Closing removes the dialog and its fields from the page. Focus returns to the Set PIN button that opened it (found again after the redraw).

**Notices.** The success notice ("Unlocked. They can try their PIN again now.", "New PIN saved. …") is a `.note-info` with a green ✓ and the same Done button, pinned under the header so it is seen wherever the owner has scrolled. Errors stay `.note-error` with a `!`.

**By permission.** Same toggle, search and filters (44 px chips: hairline boxes, the chosen one in the teal edge and bold). Group heads are ruled with the count at the end. A collapsed row: name, description (quiet), then the holders, at most 6 names and `and 14 more`, a disabled person marked `(disabled)`; the figure `12/30` in the mono face at the end (a count, not a sum, so no `.ledger-total`). The expanded list is every person, holders first, each with the mark and word above. Nothing about the filters, counts or sorting logic changes.

**Parts and CSS.** Shared `hero()`, `.status-word`, `.note-info`, `.btn`, `.tabs-seg`. All in `css/permissions.css` (no new stylesheet, so no `index.html` change). Existing prefixes `pg-` (panel) and `pm-` (By permission) stay; new page classes use one new prefix `ax-` under an `.ax` root. Tokens only: no colour literals, no pill radii (`--r-1`), `--fs-*` sizes, sentence-case labels, `[hidden]` rule wherever `hidden` is toggled. There is no print rule in this file, so no paper fence.

## Not changing

Every action, message, confirmation, filter, the role change, the one-logged-save-per-tick and the rollback. `data/api.js`, `permissionGroups.js` logic, `supabase/`, the login screen, Foundation core. No PIN is ever shown, logged, put in a URL or kept after the dialog closes. The page's access calculation stays presentation only.

## Needs your call before I build

1. **Disable has no confirmation today.** It runs on one tap (and Enable undoes it). Your brief says it "keeps its confirmation", but there is none to keep. I propose to leave it as is, quiet and last in the row, since adding one changes behaviour. The alternative is the "Tap again: disable" pattern the panel already uses.
2. **Float locked people to the top** (rest stay in today's order)? It is the real fix for 30 people and a cashier at the counter; the row then moves when unlocked. I recommend yes. Otherwise the order stays untouched and only the marks help.
3. **Set PIN as a real dialog** (it is a card today). I recommend yes; it is the only way the refusal and the fields stay together.
4. **Holders capped at 6 names** in the collapsed By permission line. Everyone is still listed one tap away.

## Guards and tests (first task)

`tests/unit/access-look.test.js`: token guard on `css/permissions.css` with an `ALLOWED` list that the sweep empties (copying `closing-look`). `tests/unit/access-page.test.js` (new; the module has none): state words and marks, the primary button per state, no PIN left in the page after the dialog closes, refusal shown as written, focus return, 60-character name and 30 people. All existing tests untouched, in particular `permission-groups`, `permission-panel`, `audit-team-access`, `audit-look`, `edge-admin-users`, `edge-staff-login`, `manager-staff-login`. Both pages (Access and Audit team) are screenshotted after every change to `permissions.css` or the panel.

## Risks

- The marks `✓ ✕ ! –` are text glyphs; a phone font may substitute shapes. Only a real phone proves them.
- Splitting the panel bar touches shared markup. Selectors the tests read (`.pg-search`, `[data-pg-meta]`, `[data-pg-msg]`) are kept.
- Screenshots are stub-data harness shots in desktop Chrome, not a real phone, and no live account is touched.
