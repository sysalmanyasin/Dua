# Closing in the Dispensary Register look: design

Date: 11 Dec 2026. Branch `redesign/closing` (from `origin/main` at `9be2275`). Web only, no database change, not merged to main.
Status: **awaiting Kanwal's approval.** Nothing has been built.

## Intent

Closing is the day-end rule-off: a cashier, on a phone, under time pressure, counts the shift, types a few dozen figures and submits.
Its 12 screens still look like the pre-redesign app: a teal-and-navy gradient banner on eight of them, solid teal and navy total bars,
pale-red bands, navy-blue wells that make the dark theme a different app, and about a hundred colour literals in two stylesheets that fight
each other. The redesign brings them onto the shared tokens so Closing reads as the same ruled register as Home, Sales, Audit and Inventory.

This is a look-and-layout job. **A cashier does exactly what they do today, in the same order.** Closing is built and live; owner
acceptance is still pending, so no behaviour may change.

## Goals

- Every screen is a ruled register page: paper, hairline rows, serif headings, mono figures, one teal. 390 px and 1280 px, light and dark.
- `css/closing.css` uses tokens only (no colour literals, gradients, all-caps labels, pill radii or `rem` font sizes) outside the paper fences.
- One stylesheet instead of two (see Approaches).
- Cashier targets are 44 px or more on a phone. The save chip, progress bar, jump bar and action bar clear the shell bars, and still work with the keyboard open.
- Big figures never clip: 9-digit amounts, paisa, a negative variance and 60-character account names.

## Non-goals and anti-goals

- No change to `js/modules/closing/domain/`, `data/api.js`, `supabase/`, routes, permissions, or the data Home (`closing-summary.js`, `domain/*`),
  Manager (`ledgerPanel.js`) and Sales (`sales/data/api.js`) read from Closing. `tests/fixtures/closing-cases.json` and every existing `closing-*` test stay green untouched.
- No new figures, no new features, no merged screens, no new money maths.
- Paper is never restyled (see Paper).
- Anti-goal: a dashboard. No tile grid, no gradient wash, no number with a decorative accent.

## Constraints

Plain JS ES modules and Supabase. No framework, build step or dependency. CSP `style-src 'self'`: no inline `style=`, no inline scripts, no `innerHTML`.
New classes keep the `cls-` prefix. Red means money is wrong, green confirmed, amber attention; status is never colour alone.

Constraints from existing tests that I may not touch (they read `css/closing.css`): it must keep `.cls .cls-trow.cls-trow-signed` with `grid-column: 1 / -1`,
the rule `.cls .btn-sm > span[aria-hidden='true'] { display: inline }`, and the A4 block `.cls-a4-nums { display: grid; grid-template-columns: repeat(10, 1fr); }` as written.
Tests also pin the variance strings (`250.00 (Less)`, `▼ Less`, `▲ Plus`, `✓ Variance`) and the minus form `−1,777.00` on the saved closing's final card.

## What is wrong today

Measured in a browser harness that runs the real Closing screens with the production CSP, stub data and the shared shell classes. It is **not a phone**: it shows layout, not touch or keyboard behaviour.

1. **The inline styles are blocked in production.** There are 11 `style="…"` attributes (7 in `ledger.js`, 4 in `sections-late.js`). `style-src 'self'` refuses all of them; the browser logs a violation on every ledger section. Result: **the progress bar is a full-width teal line on every section**, so it reads 100% on section 1, and the column counts (`--cols`) are never applied. The tables only survive because `closing-grid.css` selects `[style*='--cols: 3']`, which matches the attribute text even though it has no effect.
2. **Three stylesheets fight.** `css/table-clarity.css` (shared, Foundation) carries a 14-rule `.cls` block that boxes every row with cell borders, zebra stripes and a blue hover. `closing-grid.css` loads last and overrides `closing.css`. `closing.css` says "returns are not red"; the grid file paints them pale red with a red edge (maroon in dark). Routine deductions look like errors.
3. **Hard-coded palette.** About 100 lines with colour literals (69 and 31), 7 all-caps labels, 1 gradient, 5 pill radii, 38 `rem` sizes. The guided ledger's dark theme is navy blue (`#172b46`, `#0b182b`) against the app's teal-black.
4. **Own coloured header.** Saved closing, Bill Number Sheet, Credit, Misc, Book, the three histories, Review and Settings open with a teal gradient banner and a small "Closing" label.
5. **Three different ways to write a variance and none of them is bracketed:** `11,215.00 (Less)` in lists, `▼ Less 11,215.00` in the Audit banner, and `−12,632.00` in white on a teal bar on the Final section. Negatives in the Credit Ledger and CC history are a bare minus, not red.
6. **Figures clip.** With 9-digit data: the calculated shift figure in section 3 is cut off (`987,654,321.5(`), Net Committed Cash is cut off in its teal block, and `−730,603,520.00` runs into its label on section 14. The previous-closing card writes `Rs. -123,456,789.75`, a third minus form.
7. **Targets.** At 390 px, 15 to 20 controls per ledger section are under 44 px (Add Row, Add entry, Days, Type, strike buttons are 36 px; the save chip is 28 px). Review has 18, Settings 15, Book 10.
8. **The Start screen puts the calendar first.** At 390 px the calendar and its legend fill the first screen; the draft a cashier has to continue is 400 px down, and again in Saved records. The nine page links are one sideways-scrolling row that shows three of them.
9. **The ledger header wraps.** "Morning closing" breaks over three lines beside the Days button, save chip and Type button. Then four bars stack (shell header, page tabs, step line, progress, jump bar): 135 px stays pinned on a phone, plus the 61 px bottom bar.
10. **Desktop.** At 1280 px a ledger row is label at the far left, figure at the far right, 1,100 px apart. Start is a 460 px calendar floating in a wide card.
11. `.cls-bar` sticks at the header's height, not the shell's `--stick-top`, so it slides over the page tabs.
12. Decoration without meaning: emoji in headings and buttons, a dashed outline on every small button, a navy bar for "Total Returns".

## Findings that change the brief (please read)

- **The Closing Book on `main` has no on-screen sheet and does not flip.** It is a date-range form, a list of closings and a **Download PDF** button. The flip-through Book was removed on 14 Nov (progress log, Session D4) when the PDF writer in `domain/sheet.js` replaced it. Saved closing is a stack of read-only cards, not a facsimile. The only paper facsimile on screen is the **Bill Number Sheet** preview. So "the sheet itself on the Book" cannot be the bold element; see the table below. Rebuilding an on-screen sheet would be a new feature, not a restyle.
- **The pinned Net cash and variance is a good idea with one risk.** Both figures come from the server preview and depend on the till, vault, credit and deposit sections. Pinned from section 1, the strip would show a large red "Less" before the cash has been counted, which is not money being wrong yet. My proposal below shows it only after the person has opened the Audit section once.
- **Fixing the blocked inline styles changes what the progress bar shows**: it will start showing the real position (3 of 14) instead of always 100%. That is the intended behaviour; I mention it because it is a visible change.

## Approaches

- **A. Restyle in place on the shared parts (recommended).** Same screens, routes, markup bones and flow. One stylesheet. Rows become hairline rows, boxes mean "you type here", sums become `.ledger-total`, words become `.status-word`. The 14-section flow, jump bar, drafts, sync and the submit gate are untouched. Fast to review; the existing page tests keep their hooks.
- **B. Desk layout from 1100 px.** A permanent left rail listing all 14 sections with their running figures, the section in the middle, the previous-closing card on the right. Better at a desk, but it is a new component, changes how the jump bar works, and cashiers use a phone. Held for a later pass.
- **C. Rebuild the Book and Saved closing as an on-screen paper sheet.** Rejected for this job: a new feature, and `domain/sheet.js` is paper.

Recommended: **A.** It is the only one that keeps the cashier's flow identical, and it removes the actual faults above.

## Design

No new colours. Everything uses `--bg --surface --surface-2 --text --text-muted --border --control-border --primary --danger --ok --attention --attention-text`, `--font-display`, `--mono`, `--fs-*`, `--r-*`, `--space-*`.
Closing's own `--cls-*` and `--g-*` palettes are retired. Two things are not on tokens today and need a ruling:

- **Shift marks** (Night indigo circle, Morning sky square, Evening magenta diamond, Handover teal triangle) are a meaning, not a decoration (CLS-15, colour and shape). They become four tokens `--mark-night`, `--mark-morning`, `--mark-evening`, `--mark-handover` in `css/tokens.css` (light and dark). Ruling needed: this edits a Foundation file, which you allowed earlier for the redesign.
- **Carried-forward amber** stays amber (CLS-15) and maps to `--attention` and `--attention-text` on a tint made with `color-mix`.

### The bold element on each page

| Page                | The one bold thing                                                                                                                                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start               | The **continue-draft card** (slot, date, who, one 44 px Continue). Everything else is quiet.                                                                                                                            |
| Closing Ledger      | The **ruling-off**: the section's `.ledger-total`, and on Audit the Net cash and variance block. Section totals stop being solid teal and navy bars. Plus the pinned strip below.                                       |
| Saved closing       | The **ruled-off result** at the top: Net cash with its variance status word, from the stored figures. Final card stays last.                                                                                            |
| Bill Number Sheet   | **The paper sheet itself**, shown as paper on the shelf colour. The form above it is quiet.                                                                                                                             |
| Credit Ledger       | Each snapshot's stored **Total credit** as a ledger total. Negative lines in brackets and red.                                                                                                                          |
| Misc Ledger         | The **amount column** (mono, right). No total (it would be new maths) and no age colours (the owner set no thresholds).                                                                                                 |
| Closing Book        | **Download PDF** and the line "6 closings · 12 PDF pages". There is no sheet to promote (see Findings).                                                                                                                 |
| CC, RBD, MEDIQ      | Quiet. Dated ruled cards, a real tab row (`aria-current`) instead of three buttons. No bold element.                                                                                                                    |
| Review              | The **variance status word** on each closing.                                                                                                                                                                           |
| Settings            | Quiet. The three numbers (till float, charge per customer, audit switch) lead.                                                                                                                                          |

### The guided ledger

```
390 px                               1280 px (one 720 px column, centred)
┌──────────────────────────┐         ┌─────────────────────────────────────┐
│ ‹ Days            ✓ Saved│         │ ‹ Days                      ✓ Saved │
│ Morning closing          │ scrolls │ Morning closing                     │
│ Fri 11 Dec 2026 · Shift  │ away    │ Fri 11 Dec 2026 · Shift             │
├──────────────────────────┤         ├─────────────────────────────────────┤
│ 3 of 14 · Shift          │ pinned  │ 3 of 14 · Shift                     │
│ ▮▮▮▯▯▯▯▯▯▯▯▯▯▯           │ under   │ ▮▮▮▯▯▯▯▯▯▯▯▯▯▯                      │
│ POS MEDIQ [Shift] HS …   │ shell   │ POS  MEDIQ  [Shift]  HS  Strips …   │
├──────────────────────────┤         ├─────────────────────────────────────┤
│ Shift                    │         │ Shift                               │
│ ─────────────────────────│         │ ─────────────────────────────────── │
│ Book Bill 1     [ 8390 ] │         │ Book Bill 1             [ 8,390 ]   │
│ Book Bill 2     [      ] │         │ Book Bill 2             [       ]   │
│ Calculated        131,924│  plain  │ Calculated                  131,924 │
│ ═════════════════════════│  mono   │ ═══════════════════════════════════ │
│ Net sale          126,146│  = rule │ Net sale                    126,146 │
├──────────────────────────┤         ├─────────────────────────────────────┤
│ Previous closing …       │         │ Previous closing …   (beside, 1100+)│
└──────────────────────────┘         └─────────────────────────────────────┘
 [ ‹ Back ]        [ Next › ]  ← pinned above the phone bottom bar
```

- **Header:** two short lines. `‹ Days` and the save chip on one line; the serif title and the date and type under it. The owner's "Type: Shift" button sits on the date line. No dashed outlines.
- **Save chip** becomes a `.status-word`: Saved ✓ (green), Saving… (plain), Not saved yet (plain), Offline, draft kept (amber), Fix the marked fields (amber), Failed, tap to retry (red), Changed elsewhere (red). The words are unchanged. It stays a real button; its hit area is 44 px.
- **What is pinned:** only the step line, progress and jump bar (today's `.cls-bar`), and the strip below on sections 9 to 12. The title, date and Days/save-chip line scroll away, as today. The bar sticks at `top: var(--stick-top, 0)` (today it uses the header height only, finding 11). Budget on a phone: the bar stays at or under 76 px (it is 73 px now); the strip adds 36 px on four sections.
- **Progress** is 14 ticks, one per section, filled up to the section you are on (the same number the bar means today, `(section + 1) / 14`, not the sections opened). It is set from script after drawing (CSSOM is allowed by the CSP; Home already does it for its goal bars), never from an inline attribute. The jump bar stays a sideways row of text tabs with an underline on the current one.
- **Rows:** a hairline under each row. **A box means you type here.** A figure the app worked out is plain mono text with no box; a carried-in figure keeps the amber box and is read-only. Returns and refunds are neutral (bold label and the `−` sign carry the meaning), not red.
- **Totals:** `.ledger-total` (hairline above, double rule below, mono figure; red in brackets when it is a loss). Not on every line: one per section where the figure is a true sum.
- **Long figures** step down one size above 12 characters (a small helper in the module, since Closing may not import Home's), sit in a flexible column, and never clip. Labels wrap; figures do not.
- **Inputs** keep `inputmode` and numeric keyboards; they get a visible `:focus-visible` ring that is inset where a box has `overflow: hidden`.
- **Action bar:** Back and Next are pinned above the phone bottom bar (`bottom: calc(64px + env(safe-area-inset-bottom))`) so a cashier no longer scrolls past the previous-closing card to move on. It hides while a text box has focus, so it never sits between the keyboard and the box. Save as Draft and View all stay inline below the section. All 44 px.
- **Pinned strip (ruling needed).** On Till, Vault, Credit and Deposit (sections 9 to 12) a slim strip under the progress shows **Net Cash Available** and the **variance with its word**: the Reconciliation banner's own figures (`bCash`, `bVarLabel`, `bVar`), so in Final mode they mean what the banner means there. They come from the server preview, so the strip stays hidden until a preview exists (until the first save) and **until the person has opened Audit (13) in this sitting** (the existing in-memory `S.seen`; resuming a draft starts it fresh, which only errs toward showing less; nothing new is stored). Before that nothing is pinned, so a half-entered closing never shows a red "Less". If you would rather have it from section 9 always, it is one condition.
- **Audit and Final:** the Reconciliation block becomes the page's one bold object (ledger total for Net cash, the variance as a status word beside it). The solid teal bars go.
- **Variance:** the strings stay as the tests pin them. They gain a status word: `is-bad` for a shortfall, `is-ok` for ✓, plain for Plus. The submit review keeps its existing thresholds (≤ 100 fine, ≤ 1,000 warning, above that bad) and maps them to `is-ok`, `is-attention`, `is-bad`.
- **Dialogs and toasts** (submit review, conflict, reopen, type change, audit switch): the shared `.dlg` and toast, token-only, with the reason box at the same size as other inputs.

### Start

```
390 px                          1280 px
┌───────────────────────┐       ┌───────────────────────┬───────────────────┐
│ Fri 11 Dec 2026       │       │ Fri 11 Dec 2026       │ Pick another day  │
│ ▪ Morning · Draft     │       │ ▪ Morning · Draft     │  December 2026    │
│   Responsible: Bilal  │       │   [   Continue   ]    │  Su Mo Tu …       │
│ [     Continue      ] │       │ Saved records         │  grid             │
│ Pages                 │       │  rows …               │ Pages             │
│  Bill Number Sheet    │       │                       │  two-column list  │
│  Credit Ledger …      │       └───────────────────────┴───────────────────┘
│ Pick another day      │
│  calendar             │
│ Saved records         │
└───────────────────────┘
```

The day card moves above the calendar; the nine links become a wrapped two-column list that shows all of them; Saved records is unchanged. The day card is the same panel as today (it shows the draft to continue, or the Slot and Type choice and Start), so what a cashier taps and in what order does not change. Ruling needed: this is a reorder.

### Other pages

- **Page header:** the shared plain `hero()` (serif title, double rule, no "Closing" label, no gradient), as on the other modules.
- **Lists** (Review, Book, Credit, histories, Settings): one ruled sheet per date or group, hairline rows, a serif card heading, no box inside a box.
- **Negative money:** brackets and red wherever no existing test pins the minus (Credit Ledger lines, CC history, previous-closing card, Misc). Where a test pins the minus or the word form (saved closing's final card; the variance in Start's list and the Book list), the figure stays as is and gets red only.
- **Emoji** in headings and buttons go (nothing reads them). Warning glyphs `⚠ ⛔ ▲ ▼ ✓` stay, because they carry meaning next to words.
- **Desktop:** content is capped at a reading width so the eye can travel from label to figure; Start is two columns; the histories and Review are a two-column grid of dated cards from 900 px.
- **Dark theme** follows from tokens. There is no separate Closing dark palette any more.

## Paper (never restyled)

Fenced with `/* paper:begin … */ … /* paper:end */` in `css/closing.css`, and pinned by a fixture before anything else is touched:

- the 80 mm thermal slip: `#cls-print-root`, `@page cls-thermal`, its `@media print` block, `ui/print.js`;
- the A4 Bill Number Sheet: every `.cls-a4*` rule, `#cls-a4-root`, `@page cls-a4`, its `@media print` block, and the screen shrink of the preview (`zoom`), which is the paper's own scale;
- the `@media print` rule in `closing-grid.css` (it disappears with the file; only its two print-only variables matter, and the print rules for the slip and the sheet already carry their own colours);
- the Closing Book PDF: `domain/sheet.js`, `domain/pdf.js` (already pinned by `closing-sheet.test.js` and its fixture) and `ui/book.js`'s `saveBlob` and PDF call, which keep their code; only the chrome markup around them is restyled.

## Test plan (shape)

`tests/unit/closing-look.test.js`, copied from `inventory-look.test.js`, including its four newest checks: a `[hidden]` rule wherever `hidden` is toggled on a styled grid element; an inset focus ring on any box of links or buttons with `overflow: hidden`; a checkbox with an explicit small size; a loss in red in the note under a figure. It checks the paper fixture, tokens only (with an `ALLOWED` list that the last task empties), no `style=` and no hex colour in `ui/*.js`, no all-caps, and the furniture rules above. Each CSS fix gets a regex test written first and seen to fail. A deliberately broken row is injected to prove each overflow and target-size detector fires.

## Review focus (for the final review)

(a) The progress bar, 14-section jump bar, save chip and action bar clear the shell bars and the phone bottom bar, with the keyboard open. (b) 9-digit amounts, a negative variance, paisa and long names do not overflow; number inputs keep numeric keyboards. (c) Save-chip states and the submit gate read without colour. (d) Paper is byte-identical. (e) Correction and submit dialogs, toasts and the reason box work in both themes. (f) Home's closing summary and Manager's credit panel are unaffected.

## Decisions for you

1. **Pinned strip:** after Audit has been opened, on sections 9 to 12 only (recommended), or from section 9 always?
2. **Pinned Back and Next bar** on phones, hidden while typing (recommended), or leave them at the end of the page?
3. **Start reorder** (day card, pages, calendar, records) as drawn, or keep the calendar first?
4. **Four shift-mark tokens** added to `css/tokens.css`, or keep the shift colours as a short `ALLOWED` exception in the guard test?
5. **Book:** accept that it has no sheet and is quiet around Download PDF, or ask for an on-screen sheet as a separate piece of work (Option C)?

## My calls (change any of them)

- The 14 `.cls` rules in `css/table-clarity.css` (cell borders, zebra, blue hover, boxed rows) are deleted from that shared file, since `closing.css` now owns the look. Another Foundation-file edit, like `tokens.css`, so it is flagged for you. No test pins it. I will check the Bill Number Sheet preview in the plan, because `.cls table` also reaches inside it; if it uses tables I re-scope those borders inside the paper fence so the sheet does not change.
- One stylesheet: `closing-grid.css` is folded into `closing.css` and deleted, with its `<link>` removed from `index.html` and its line from the service worker list (`tools/sw-precache.mjs`). Two files fighting is the root of finding 2.
- Variance tones and thresholds are not changed, only drawn differently.
- Draft rows are still listed twice on Start (the day card and Saved records). Removing one would change what the list shows; left as it is and noted as a minor.
- The harness used for the screenshots lives outside the repo.

## Out of scope and known rough

Bracket form on the four pinned variance and final-card strings (needs a change to tests you froze). Print, CSV and PDF keep their minus signs. Checked with stub data in a browser harness, not on a real phone or live data.
