# Home redesign: design

Status: proposed, waiting for Kanwal's approval. Branch `redesign/dispensary-register`. No code written.

## Intent

Home is the first screen everyone sees. The Owner opens it to learn two things in one glance: how the shop sold, and what needs them. Staff open it to see their own work and pay. It is the last big screen still carrying the old look (21 hex colours, 10 gradients, tracked all-caps labels, two dark gradient hero cards), so it is the odd one out next to Manager and Sales.

The look is not reopened. It stays inside the approved **Dispensary Register** direction. This doc decides what Home does with it.

## Goals

- Home reads as the front page of the register: paper page, one ruled sheet of figures, quiet lists around it.
- The Owner's two numbers (latest sale, month so far) are the first thing under the greeting and the only loud thing on the page.
- One look in light and dark, 390 px and 1280 px, using tokens only (no colour literals, no gradients, no all-caps labels).
- Every figure, permission gate, refresh behaviour and link stays exactly as it is.

## Non-goals

- No new data, no new sections, no change to which person sees what.
- No restyle of Tasks' own pages. Home's task and message lists use Tasks' `tk-` classes; Home restyles them only under its own containers and leaves `css/tasks.css` for the Tasks pass.
- No printed paper exists on Home (no `@media print` in `home.css` or `tasks.css`), so nothing is frozen.

## Anti-goals

A result that passes the tests but looks like a stock pharmacy dashboard: identical rounded cards, a gradient wash, a big number on a coloured tile, status pills in three colours, or an arrow beside every percentage.

## Constraints

Plain JS ES modules and Supabase, no framework, no build step, no new dependency. CSP `script-src 'self'`: no inline style attributes (the target bar width is already set from script). New classes keep the existing `home-` and `ops-` prefixes. Red means money is wrong, green means confirmed, amber means needs a look. Tokens and helpers from `docs/modules/DESIGN_SYSTEM.md`; brackets for negatives through `ledgerMoney`, `moneyClass` and `ledgerSigned`.

## Approaches

**A. Same page, redrawn. Recommended.** Section order and data stay; the look changes. Lowest risk, and it brings Home level with Manager and Sales quickly.

**B. Reorder by question.** One "Today" strip merging the KPI cards with Latest closing summary, attention and Business intelligence below. Shorter path to the numbers, but it moves content people already rely on and rewrites many tests. Worth revisiting after the whole redesign is merged.

A is the basis below. Only one small reorder is taken from B (see Rulings 2).

## Design

### The one bold thing

**The day's total, typeset as a ledger total.** In a register, a total has a single rule above it and a double rule below it. Latest sale is set that way: large mono figure, a hairline above, a double rule beneath (the same double rule the page header uses). Nothing else on Home gets this treatment, so it is the one thing the eye lands on, and it comes from the subject (a daybook) rather than from a gradient.

### Palette (existing tokens, nothing new)

Shelf `#edf1f0` page, Counter `#ffffff` sheet, Ink `#0f2a2b` text and rules, Teal `#0a7279` action and the target bar, Red `#c0392b` money wrong, Amber `#8a5a00` / `#e8a317` attention, Green `#1e7b4f` confirmed. Dark uses the dark values of the same tokens.

### Type

Caladea Bold (`--font-display`) for the greeting and section headings, Inter for everything else, IBM Plex Mono (`--mono`, tabular) for every figure. The headline figure is `--fs-7` (36 px); the month figure and BI figures are `--fs-6` (28 px) or `--fs-5` (22 px). A figure of more than 10 characters steps down one size so a 9-digit amount never overflows at 390 px. Labels are sentence case, muted, 13 px.

### Layout concept

The money sections sit on **one sheet** (a single white ruled card) instead of ten separate cards: takings, latest closing, stock, business intelligence, divided by hairlines and serif headings, like sections of one register page. Around it: Needs attention above, and flat panels below for people and activity (Messages, Staff and team, Recent activity).

Owner, phone (390 px):

```
Good afternoon, Kanwal      [Refresh]
Sun, 6 Dec 2026
════════════════════════════════
Needs attention   6 items · 1 critical ⌄
────────────────────────────────
┌──────────────────────────────┐
│ Latest sale · Sat 5 Dec      │
│ ──────────────────────────── │
│ ₨ 614,758                    │
│ ════════════════════════════ │
│ (24,977) vs COMP             │
│                              │
│ This month so far · December │
│ ₨ 3,171,201                  │
│ +58.6% on the same days last │
│ year                         │
│ ▓▓░░░░░░░░ 19% of ₨ 16,500,000│
│ ₨ 13,328,799 to go           │
│ ──────────────────────────── │
│ Latest closing summary       │
│ Carried CC     │ Deposits    │
│ 19,872         │ 455,000     │
│ ...                          │
│ ──────────────────────────── │
│ Stock value    │ Negative    │
│ ₨ 98,765,432   │ (₨ 48,210)  │
│ ──────────────────────────── │
│ Business intelligence        │
│ [7 days] [30 days] [90 days] │
│ ...                          │
└──────────────────────────────┘
Messages / Staff and team / Recent activity
```

Owner, desktop (1280 px): the sheet is two columns at the top (Latest sale, This month so far, with a vertical hairline between), the closing summary is one ledger row of five figures, stock is one row of two, and Business intelligence is three columns (Sales, Transactions, Operations).

Staff (phone): My work snapshot first as one ruled strip of six counts (no six boxes; Overdue in red when above zero), then My tasks, Needs attention, a smaller sheet with only what their permissions allow, Messages, and the two folds.

### Component decisions

- **Page header:** serif greeting over the shell's double rule, the date beneath in muted text, Refresh as a quiet bordered button. Left-aligned.
- **Needs attention:** stays a collapsed block. Rows are a ledger list: a small square marker and the severity word in its status colour, a bold title, muted detail, an Open button on the right. No tinted backgrounds and no coloured left stripes. The closed badge keeps the total and the critical count.
- **Takings:** as above. Change since the comparison day is `(24,977)` or `+64,792` via `ledgerSigned`, in red or green by sign; percentages read `+58.6%` or `(7.8%)`, never an arrow. The label "vs COMP" is kept, as Sales uses it.
- **Target bar:** a 6 px hairline track with a teal fill; green only at 100% (see Rulings 3).
- **Latest closing summary:** a ruled ledger row; labels sentence case; `₨` figures in mono.
- **Stock:** one ruled row of two figures; negative stock in brackets and red.
- **Business intelligence:** period choice looks like the page tabs; each column shows a figure, one comparison line with a text alternative (kept), plain teal trend bars on a hairline baseline. A column shows "No earlier period to compare with" exactly as today.
- **Messages:** list rows with a small teal dot for unread and the time on the right. No left stripe.
- **Staff and team:** a ledger table (right-aligned mono figures) that stays a grid at 390 px. The completion cell shows `75%` with `3 of 4 on time` as a second line, so the column stops being cut off.
- **Recent activity and the folds:** flat panels with a serif heading and a hairline.
- **Loading:** the three skeleton blocks pulse in opacity instead of a gradient shimmer; no motion under `prefers-reduced-motion`.
- **Motion:** none other than opening and closing the blocks.

### Copy

Sentence case and plain verbs. Names stay: Needs attention, Latest sale, This month so far, Latest closing summary, Business intelligence, Messages, Staff and team ("&" becomes "and"), Recent activity. One spelling for money: `₨ 614,758`, as Sales writes it.

## Review against the brief

The first plan used coloured KPI tiles with a big number, a card per section and three coloured severity pills. Worked through for any pharmacy app, that lands on the generic dashboard. Changed: the big number became a ledger total with single and double rules (specific to a daybook); ten cards became one sheet; pills became a marker plus a word; arrows went; the red/amber/green target bar went. What remains the same as any dashboard: a large figure with a small label above it. That is intentional, because the Owner needs it, and the rules around it are what make it Dua's.

## Rulings (my calls; overrule any)

1. **One sheet wrapper** around the money sections. Markup change in `page.js`; no logic change.
2. **Takings moves above Latest closing summary** in the Owner view. Today the closing summary comes first. Cost if wrong: one line moved back.
3. **Target bar colour.** The bar used red under 75%, amber under 100%, green at 100%. On day 5 of the month it showed red at 19%, which says "money is wrong", and it is not. Now teal below 100% and green at 100%. Class names stay. Cost if wrong: one CSS rule restores the urgency colour.
4. **Rupee spelling.** `Rs. 19,872` in the closing summary becomes `₨ 19,872`. Its domain test changes with it.
5. **Staff and team rate cell** gets a two-line markup (`75%` over `3 of 4 on time`).
6. **Toast over the header.** "You have 3 new messages" covers the header text at 1280 px. That is the shell's toast, so it is fixed in the shell task, not in Home's CSS.
7. **Tasks' `tk-` classes** are restyled only under Home containers.

## Left to the builder

Exact spacing on the 4 px grid; the 10-character step-down rule for long figures; the order of the staff strip's six counts (kept as they are today).

## Review focus (for the plan)

Pinned totals: none on Home, but the sheet must clear the sticky tabs at the top. At 390 px and 1280 px: a 9-digit amount, a negative amount and a long person name never overlap; the Staff and team table is a grid, not cut off. Dark: contrast on every figure, bar and marker; trend bars readable without colour (hairline baseline plus the text alternative). Toast and dialogs fine in both themes. Empty, error, loading and stale states checked. Owner and Staff both screenshotted in four combinations.

## Tests (for the plan)

A Home token guard with an allow-list shrinking to nothing; a look test (sheet wrapper present, no `▲` or `▼`, brackets for negatives, no minus on screen); updated expectations for the arrow chips, `Rs.` spelling and the rate cell. Existing Home tests stay green otherwise.
