# Design system: "Dispensary Register"

The look of Dua. A pharmacy runs on registers (sales book, cash book, stock ledger), so the interface borrows from them: paper-coloured pages, white ruled cards, serif page titles, monospaced figures, one teal for action, and three status colours that each mean one thing.

All values live in `css/tokens.css`. Shared pieces are in `css/components.css`, `css/shell.css` and `css/table-clarity.css` (Foundation-owned). A module styles only itself and uses these tokens; it never hard-codes a colour or a radius.

## Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#edf1f0` Shelf | `#0b1617` | page |
| `--surface` | `#ffffff` Counter | `#122123` | cards, header |
| `--surface-2` | `#f4f7f6` | `#18302f` | fields, inset areas |
| `--text` / `--text-muted` | `#0f2a2b` / `#4a6361` | `#e6efee` / `#9db8b5` | text |
| `--border` | `#d5dedc` | `#26403f` | hairlines, ledger rules |
| `--control-border` | `#76908c` | `#4c7873` | edge of a field or button (3:1) |
| `--primary` | `#0a7279` | `#3dd6bf` | the one action colour |
| `--danger` | `#c0392b` | `#f97066` | money is wrong, destructive action |
| `--ok` | `#1e7b4f` | `#4cc38a` | confirmed, balanced |
| `--attention` / `--attention-text` | `#e8a317` / `#8a5a00` | `#f2b84b` | needs a look |

Status colours are never decoration. Every text and surface pair is at least 4.5:1; control borders are at least 3:1. The first teal (`#0b7f86`) failed 4.5:1 on the page colour, so it was darkened to `#0a7279`.

## Type

- Interface: Inter. Page and section titles: Caladea Bold (`--font-display`). Figures: IBM Plex Mono (`--mono`), tabular.
- Scale `--fs-0` to `--fs-7`: 12, 13, 14, 16, 18, 22, 28, 36 px.
- Labels are sentence case. No tracked all-caps labels.

## Shape

Three radii: `--r-1` 4 px (tags, tabs, table), `--r-2` 8 px (fields, buttons, cards), `--r-3` 14 px (dialogs, sheets). Two surface levels: a flat panel (a rule only) and the raised card (`--shadow`, one soft shadow; none in dark). Spacing is a 4 px grid (`--space-1` to `--space-7`).

## Signature

The page header (`hero()`) is a serif title with a single rule under it; the **double rule** is kept for totals. Every tab or view switch has one look: words in a row, the chosen one teal with a 3 px line under it. A card that holds only one line of text is drawn flat. Cards have a serif heading over a hairline. Tables use a hairline under each row and a heavier rule under the heading; no zebra, no vertical lines (the editable grid in Manager keeps its own; Closing's ledger rows are hairline rows with a typed box).

## Closing

Closing reads the shared tokens only, in one stylesheet (`css/closing.css`). Shift marks are four tokens in `css/tokens.css` (`--mark-night`, `--mark-morning`, `--mark-evening`, `--mark-handover`), each with its own shape so a mark is never colour alone. Money totals are the shared `.ledger-total`; a loss is bracketed and red; the saved state, variance and submit gate are `.status-word`. The pinned stack on a phone is the title bar, the section tabs and, on Till to Deposit, the Net cash strip; Back / Next sit above the bottom bar and un-pin while a box has focus. The 80 mm thermal slip and the A4 Bill Number Sheet are paper: fenced and pinned by `tests/fixtures/closing-paper-blocks.css` (`closing-look`).

## STR

STR reads the shared tokens only, in one stylesheet (`css/str.css`). The stage control leads Transfers: one full-width bar of segments (not pills), the chosen one underlined in teal, focus rings drawn inside because the bar clips its corners. Branch chips are quiet (hairline box, teal word and edge when chosen). A stage is the shared `.status-word` with its mark; notes are `.note-info`. Tables are ruled sheets that scroll inside their own box (nothing pinned); a table's grand total is ruled off with the ledger rules (a hairline above, a 4px double rule below) on the footer cells, since it has several figures. Difference keeps red short and green over (rule R5) with a mark and a word. Checkboxes are 24px in a 44px row. Every screen rule is scoped under `.str`, and `tests/unit/str-look.test.js` fails if a rule for a class the paper uses (`str-table`, `str-badge`, `str-fields` ...) reaches outside it. The printed pages keep their old look in the paper region at the end of the file, pinned by `tests/fixtures/str-paper-blocks.css`.

## Candela Sales

Candela reads the shared tokens only, in one stylesheet (`css/candela.css`). Today on Overview and the range totals are the register total. A state (computer, feed, Ask job, switch, corrected day) is a `.status-word` with a mark: green confirmed, amber waiting, old or off, red failed or offline. Wide tables sit in a focusable `.candela-scroll` box with the first column pinned; where that column is a product name it wraps within 45% of the screen (`.candela-pin-wrap`). Tables without a header row (the Gateway guide) stack on a phone (`.is-stack`). Screen rules sit inside `@media screen`; the printouts are pinned by `tests/fixtures/candela-paper-blocks.css`, so a screen-only mark-up (the guide's step numbers) is left out of the print sheet.

## Negative amounts

Show `(1,200)` in `--danger`, not `-1,200`, on screen. Printed and customer-facing paper (Invoice Desk paper, the Emergency Billing 80 mm slip, exports) is not changed by the redesign.

Helpers (all in `js/shared/format.js` unless noted):

- `ledgerMoney(value, { symbol, decimals })` returns the figure as text: whole rupees by default, paisa only with `decimals: true`, brackets for a negative, `₨` only with `symbol: true`.
- `moneyClass(value, { decimals })` returns `neg` when the figure shows as negative (after rounding, so `-0.4` shows `0` and is not red) and an empty string otherwise.
- `ledgerSigned(value)` writes a *change* between two figures: `+64,792` for a gain, `(1,287)` for a loss, `0` for none. Sales wraps it as `diffText(v)` in `js/modules/sales/ui/parts.js` (a dash when there is nothing to compare) and colours it with `diffClass(v)` (`pos` or `neg`). Percentages follow the same form: `+15.4%`, `(7.8%)`, never an arrow.
- Manager screens use the short forms in `js/modules/manager/ui/parts.js`, which show paisa only when the amount has them: `m(v)` is the figure text, `mc(v)` is its class (`neg` or empty), and `setFigure(node, v)` sets the text and the `neg` class together.

## The ledger total, and Home's figures

A day's total (Home takings) is written as a ledger total: a hairline above (`1px solid var(--control-border)`) and a double rule below (`4px double var(--control-border)`), the double rule that marks a total. One figure per total; do not add a second rule or a tint.

Home writes money one way, with three helpers in `js/modules/home/domain/cover.js`:

- `homeMoney(value)` returns `₨ 614,758` (whole rupees, `₨` before the figure) and `(₨ 48,210)` for a loss; unreadable input is `₨ 0`. Always spelled `₨`, never `Rs` or `Rs.`.
- `rupeeText(text)` rewrites `Rs 12,345` in text the database sends to `₨ 12,345`.
- `pctChange(value)` returns `+58.6%`, `(7.8%)`, `0%`, or an empty string when there is nothing to compare with.
- `figureClass(text)` returns `is-long` for a figure of more than 12 characters, which steps its font down one size so a 9-digit amount fits a 390 px phone.

No arrows (`▲ ▼`), no minus signs, no coloured dots beside money. A change is green for a gain and red for a loss; one that rounds to zero has no colour. Where Task Master's and the Inbox's classes are reused on Home, Home styles them only through its own ids (`#home-messages`, `#home-staff-work`, `#home-team`).

## Audit: ledger totals and status words

Audit follows the same register look with no accent of its own (crimson was retired on 8 Dec). `domain/figures.js` writes every screen figure: `auditMoney(v)` is `₨ 1,234,567.50`, a loss `(₨ 301.50)`, paisa only when there are some, `–` when unreadable; `diffQty(n)` is `+1,234`, `(3)` or `0`; `auditMoneyClass(v)` returns `neg` (red) for a loss. A sum is a ledger total, `.aud-total` (hairline above, `4px double` below, mono figure), with the words in `.aud-total-label`.

A status is `.aud-badge` plus a state class: a thin-boxed word coloured by what it means (green: compiled, final, submitted, verified, approved, sold, has all; amber: draft, locked, counting, unverified, near expiry, has some; red: conflict, rejected, disabled, discarded; teal: open; grey: anything else). Do not add a second status style. A wide table gets `aud-stack` and a `data-label` on each cell, so it becomes labelled lines under 520 px. Printed, CSV and PDF paper is never restyled.

## Shared register parts, and Inventory's rows

Three parts live in `css/components.css` so any module can use them (Inventory is the first to):

- **`.ledger-total`** (with `.ledger-total-label` above it): hairline above, `4px double` below, mono figure at `--fs-6`; add `neg` for a loss, which turns it red. One per card, a true sum only.
- **`.status-word`** plus one of `is-open` (teal), `is-ok` (green), `is-attention` (amber text, amber border), `is-bad` (red); with no state class it is plain grey. A thin-boxed word, never a filled pill.
- **`.note-info`**: the neutral note (offline, saved on this device). Emergency Billing uses it too, so do not move it back into a module stylesheet.

Inventory writes figures with `ui/fmt.js` (screen only; Excel, CSV and the printed page keep their own formatters): `rs(n)` is `₨ 1,234`, a loss `(₨ 1,234)`; `rsClass(n)` returns `neg` for a loss; `unitPrice(n)` shows paisa only when there are some; `qty(n)` keeps up to three decimals and drops float noise, so loose stock reads `0.125`.

A list of products is one ruled sheet: `ul.inv-list` of rows made by `productRow` in `ui/parts.js` (`.inv-id` name and meta, `.inv-facts` with one `.inv-fact` per phrase, `.inv-side` for a status word or button, `.inv-qty` for the figure). From 900 px a row built with an id block is a grid of name, facts and side. A list inside a card is hairline rows only (no second border). A summary line is `.inv-kpi`: label left, figure right, a hairline between lines. Charts read `chartTheme().primary` when drawn, never a literal colour.

## Pinned totals under the page tabs

The header and the module's page tabs are both sticky, so a total that pins itself to `top: 0` hides behind them. The shell publishes the height of the two as `--stick-top` (`js/core/stickTop.js`, wired in `js/core/shell.js`; it follows the tabs wrapping to two rows). Anything that sticks to the top of the content uses `top: var(--stick-top, 0)`: the register total (`.card.total-card`), the Deposit selection bar, the Check List rail. A bar that sticks to the bottom on a phone clears the fixed bottom bar with `bottom: calc(64px + env(safe-area-inset-bottom, 0px))`.

## Paper regions in a stylesheet

A stylesheet that also styles printed paper fences it with `/* paper:begin … */` and `/* paper:end */`; `@media print` and `@page` blocks are frozen too. A test copies those parts to `tests/fixtures/*-paper-blocks.css` and fails if they change (`sales-css-tokens` for `css/sales.css`, `checklist-look` for `css/checklist.css`). Everything outside them must use tokens only: no colour literals, gradients or all-caps labels.

## Emergency Billing

Emergency Billing reads the shared tokens only, in one stylesheet (`css/ebill.css`, classes `eb-` and `ebs-`). The counter screen is a flex column (`.eb.eb-desk`) whose height is `100dvh` minus `--eb-top`, measured in `pos.js`; the grid scrolls inside itself and ends in a totals ladder (Net total in the mono figure, Cash, Change, Still due, Save). On a phone `--eb-bar` is the height of the pinned Net total and Save bar. A status is a word plus a mark drawn by CSS (`.eb-m-ok` tick, `.eb-m-bang` "!", `.eb-m-x` cross, `.eb-st-*` for boxed states, `.eb-tag-bad` for no stock, disabled and locked); `.pill` is for the dark status bar only. Popups use `.eb-modal` at z-index 80 (above the app header at 60) with a dark scrim in both themes. A table that scrolls sideways keeps its action column in view (`position: sticky; right: 0`). One filled button per place; money and destructive actions are outlined or quiet. Paper (`.eb-rc*`, `@page`, `@media print`) is fenced and frozen. Rules are pinned in `tests/unit/ebill-look.test.js`.

## Paper that sits inside a themed page

Paper must look the same in light and dark. A shared stylesheet such as `table-clarity.css` paints every `table` from the theme tokens, so it reaches a slip inside the page. Fence the slip's rules as paper and add a fenced `isolation` block that pins on the paper root the tokens those stylesheets read (`--surface`, `--text`, `--text-muted`, `--control-border`, `--dua-grid-line`, `--dua-grid-head`, `--dua-grid-hover`) to their light values (see `.id-paper` in `css/invoice-desk.css`). Light stays pixel-identical and dark becomes equal to light. Test the pinned tokens, not only the fence.

## A button that can be pressed while unavailable

`render()` rebuilds the page and finds the focused control again by its tag, attributes and, for buttons, its text. A native `disabled` button cannot be refocused, and a label that changes while it works ("Saving…") is not found again, so keyboard focus falls to the page. Use `aria-disabled="true|false"` (interpolated as a quoted attribute, never a pre-built attribute string, which the template escapes), keep the label constant, show progress in a separate note, and guard the click handler. This covers Save, the pager's Previous and Next, and Remove on the only line.

## Theme

Light, Dark or System, chosen in the menu footer. A device setting, stored in `localStorage` as `dua.theme` and kept across sign-out. `js/theme-boot.js` applies it in `<head>` before first paint; `js/shared/theme.js` changes it. System follows `prefers-color-scheme`.

## Navigation

Side menu in groups, a four-slot bottom bar on phones (640 px and narrower), grouped page tabs. The owner arranges them in Tools → Menu layout (setting `nav_layout`). See `docs/superpowers/specs/2026-12-03-dispensary-register-design.md`.

## Old names

`--blue-*`, `--navy-*` and `--radius-lg` stay as aliases of the new tokens so modules not yet migrated keep working. They are removed when the last module is done.

## Verdict and status lines

A page that answers "is it healthy?" opens with one verdict sentence in the display face with a 3 px rule on its start edge, then fixed ruled lines (name, status word, one sentence). A part that has not reported reads "Not recorded", never healthy. Used by Tools.

## Task Master

Task Master reads the shared tokens only, in `css/tasks.css` under `.tk-app` (prefix `tk-` kept). The old unscoped `tk-` rules in the same file belong to Home and the Inbox, are fenced by `legacy:begin` and `legacy:end`, and are frozen by `tests/unit/tasks-look.test.js` until those modules are redrawn. A task is a ruled row in one sheet: a due column (red with `!` when overdue, amber text when due within two days, quiet once handed in), the title, one `.status-word` taken from the domain's own tone, and one main action with a quiet Details beside it. Urgent is a plain-ink boxed word with a `!`, never a red one, so it does not compete with overdue. A closed task is quieter, in the same order. A count is a ruled line with the label left and the figure in the mono face right (`.tk-sum`), in a rail on a wide screen. Section titles are serif over a rule with the count at the far end. A task opens in place and the first thing in it is why it was sent back or what to do now. Nothing fades with `opacity` (it lowers contrast). The result of an action is pinned under the header on Task pages.

## Checking a change

Run `npm run verify`. Look at the page in Light and Dark at 390 px and 1280 px wide.

## Users & Access and the shared permission panel

Users & Access reads the shared tokens only, in `css/permissions.css` under one new prefix, `ax-` (the shared panel keeps `pg-`, the By permission view `pm-`). A person is a ruled row: the state is a word with its own `aria-hidden` mark (`✓ Active` plain and quiet, `! Locked` and `✕ Disabled` as `.status-word.is-bad`, `Owner account`), a locked row has a 3 px red rule on its start edge, and the one filled button is the one the state calls for; Disable is `.btn-ghost`, last, never red. Notices are pinned under the shell header (`.ax-notice`, success is `.note-info` with a Done button). The page publishes the notice's height as `--ax-notice-h` so the panel's pinned find row sits just below it. Set PIN is the shared `openDialog`, with its refusal inside it.

The shared panel (`js/shared/permissionPanel.js`, also used by the Audit team page) is a head that scrolls away (`.pg-head`: the optional bar and the filters) and one slim pinned find row (`.pg-find`: search, save status, message), pinned at `--stick-top`. Targets are 44 px and the checkbox is 28 px. Custom tags get their ✓ and ✕ from CSS, so their text is unchanged. `tests/unit/access-look.test.js` guards the stylesheet: no pill radius, no rem or px font sizes, no all-caps, no gradients or colour literals, no dead classes.
