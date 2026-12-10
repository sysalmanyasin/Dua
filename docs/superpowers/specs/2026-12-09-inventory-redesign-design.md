# Inventory in the Dispensary Register look: design

Date: 9 Dec 2026. Branch `redesign/dispensary-register`. Web only, no database change, not merged to main.
Approved by Kanwal on 9 Dec ("Option A approved. Go ahead").

## Intent

Inventory is the stock register: find a product, see what to buy, what to stop buying, and whether the stock file is fresh. Its seven
screens (Overview, Stock Ledger, Reorder, Excess Working, Health, Deactivated, Sync) still look like the pre-redesign app: a box per
product, filled pill chips, a doughnut in six colours and hex colours in CSS and in JavaScript. The redesign brings them onto the shared
tokens so they read as one ruled stock register, the way Home, Sales, Manager and Audit now do.

## Goals

- Every screen is a stock register: paper page, ruled rows, serif headings, mono figures, one teal. Both 390 px and 1280 px, light and dark.
- `css/inventory.css` uses tokens only (no colour literals, gradients, all-caps labels, off-scale radii or `rem` font sizes) outside the frozen print block.
- Every figure, rule, permission, export and offline path stays. Only look, layout and small markup changes.

## Non-goals and anti-goals

- No change to `data/`, `domain/`, Excel, CSV or PDF output, the print block, `print.js`, `export.js`, the manifest, routes or nav. The Emergency
  Billing and Home quick-search data path (`data/local.js`) is not touched; a final `git diff` of `js/modules/inventory/data` must be empty.
- No new figures, no new features, no merge of screens, no product drawer.
- Not a failure but out of scope: the shield nav icon (a Foundation request), a tablet icon rail, removing the alias tokens.
- Anti-goal: a dashboard. Nothing here is a tile grid, a gradient wash or a number with a decorative accent.

## Constraints (from the project rules)

Plain JS ES modules and Supabase, no framework, build step or dependency. CSP `script-src 'self'; style-src 'self'`: no inline style
attributes, no inline scripts, no `innerHTML` (the `html` template escapes). Class names keep the `inv-` prefix. Red means money is
wrong, green confirmed, amber attention. Every stylesheet loads on every page, so a global rule must not change another module.

## What is wrong today (found by reading; screenshots confirm each as the screens are redone)

1. `.inv-badge-excess` is `#d97706` on `#fff`. Health keeps six hex colours in JS (red for "Reorder", violet, slate) and sets them with
   `style="…"`, which `style-src 'self'` blocks, so those badges probably show uncoloured today.
2. Each product is its own bordered box, so a page is dozens of stacked cards; Health opens with four KPI tiles and a doughnut.
3. Money reads `−1,234` with no rupee sign; Home, Sales and Audit read `(₨ 1,234)`.
4. `qty()` caps at 2 decimals although stock is an unbounded `numeric` (0.125 shows as 0.13). Overview keeps its own copy of it.
5. Chips and badges are `999px` pills; labels use 0.72 to 0.85 rem, below the type scale.
6. Reorder, Excess and Health chips have `role="tab"` but no `aria-selected`. The selected chip is filled teal, so its focus ring can vanish.
7. `.inv-top` sticks at `top: 0`, behind the shell's status bar and page tabs; it should use `--stick-top`.
8. Cards use a plain `h3`, not the serif card heading; the hero repeats the label "Inventory" over every title.
9. `.note-info` is defined only in `css/inventory.css`, yet Emergency Billing's offline and "saved on this device" notes use it. Restyling
   Inventory must not change Emergency Billing, so the rule moves, unchanged, to `components.css` (Foundation decision 3).
10. Overview prints a unit price through whole-rupee `money()`, so Rs 12.50 reads 13.

## Approaches

- **A. Ruled rows, redrawn in place (chosen).** Products become hairline rows in one ruled sheet; status is a word; totals are ledger totals; controls
  are tidied into one quiet card. Markup stays nearly the same, so the existing screen tests keep their hooks. Fast to land and review.
- **B. Register tables from 720 px.** Columns from the export headings. Better end state at a desk, but rewrites the markup of all seven screens
  and duplicates content for the phone form. Held for the cleanup pass.
- **C. Merge Ledger, Excess and Reorder, or add a drawer.** Rejected: changes features and navigation.

## Design

**The one bold element: the list total as a ledger total** (hairline above, `4px double` below, mono figure, a loss in brackets). It sits at the
head of Overview (stock worth), Ledger (list value), Reorder (to buy), Excess (excess in whole packs) and Health (stock value), with the
"as of" time as its date line. It is used only where the figure is a true sum. Everything else is quiet.

**Shared (Foundation) promotions, in `components.css`:** `.ledger-total` and `.ledger-total-label`; `.status-word` with `is-open`, `is-ok`,
`is-attention`, `is-bad`; and `.note-info` moved verbatim. Audit keeps its own `aud-total` and `aud-badge` (its tests pin those selectors);
moving Audit onto the shared classes is a cleanup-pass task. `aud-stack` is not promoted: Inventory's phone rows are denser.

**Figures (`ui/fmt.js`, screen only):** `rs(n)` gives `₨ 12,345` and `(₨ 12,345)` for a loss, whole rupees as before; `rsClass(n)` gives `neg` for a
loss; `unitPrice(n)` shows paisa only when there are some; `qty(n)` keeps up to three decimals and drops float noise. Exports pass raw numbers and
are not touched; the printed table keeps its own two-decimal formatter (deferred minor).

**A product row** (`.inv-list` is one bordered sheet, `.inv-row` a hairline-separated line): name (bold) and the figure on one line; code and
supplier muted under it; the facts (stock, whole packs, cover, last sale) as small separate items that wrap, not one run-on sentence; the
status word and action last. At 900 px and up the row is a grid: name and codes, facts, status and action, figure. Stock below zero stays red.

**Chips** become small rectangular filter tabs, 40 px tall: the selected one is outlined, bold and underlined in teal (never filled), and every
tab sets `aria-selected`. Focus rings are visible on selected and unselected ones in both themes.

**Status words:** Excess = attention, Retained = open (teal outline), Loose = neutral; Health classes: Reorder, Excess, Dead stock = attention,
Never sold and Zero stock = neutral, Healthy = ok; Sync results: Updated and No change = ok, Failed and Refused = bad. Red appears only for a
loss, a negative stock figure and a failed or refused sync.

**Per screen**
- *Overview:* a register header (the ledger total "Stock worth", `12,345 products · as of 10:00 am`, Refresh); the search card is the pinned part,
  placed under the shell bars with `--stick-top`; the links to the other screens become one ruled list; results are the ruled sheet.
- *Ledger and Reorder:* the tabs, window, sort and search sit in one controls card (fields in a two-column grid on a phone); the total is a ledger
  total with Excel, PDF and CSV beside it (below it on a phone); supplier groups in Reorder are ruled sub-headings with their count and value.
- *Excess:* the headline "Excess (whole packs)" is the ledger total; After misc, Retained, Loose, Top 10 and the variance are ruled lines under it;
  Filters and Adjustments are cards with serif headings.
- *Health:* Stock value is the ledger total; To reorder, Not sold and Excess are ruled lines with their product counts; the doughnut goes (the counts are
  already in the filter tabs); the two bar charts stay in one teal read from the theme at draw time. The class badges become status words
  (no inline style).
- *Deactivated and Sync:* the same sheet and status words; Sync's result notes keep their wording.

## Rulings (decisions made; each can be reversed)

1. Money is `₨ 12,345`, a loss `(₨ 12,345)`, no minus sign, on screen only.
2. Quantities keep up to 3 decimals.
3. A negative stock quantity or value stays red (a wrong record).
4. The Health doughnut is removed; "draws three charts" becomes two.
5. Status colours as above; amber, never red, for reorder and excess.
6. Chips as above, with `aria-selected` everywhere.
7. The hero label "Inventory" is dropped (the `hero()` label renders only when passed).
8. `.note-info` moves unchanged to `components.css`.
9. Unit price shows paisa when there are some.
10. Report status bar is not pinned (it is information plus Refresh); only Overview's search is.

## Left to the builder

Exact paddings and breakpoints within the tokens; the harness for screenshots (kept outside the repo); wording of aria labels.

## Review focus

Pinned search clears the shell bars at 390 and 1280 px; a 9-digit quantity, a 10-digit value and a 70-character product name never overflow;
fractional quantities and prices show their decimals; a negative value shows in brackets and red; the print block, `data/`, `domain/`, `print.js`,
`export.js` are byte-identical; Emergency Billing's `.note-info` looks as before; chart bars readable without colour; focus rings on every control in both themes.
