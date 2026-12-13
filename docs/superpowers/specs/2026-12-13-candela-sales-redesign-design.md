# Candela Sales in the Dispensary Register look: design

13 Dec 2026. Branch `redesign/candela-sales` (from `main` ecefd4f; the screenshots were taken at f91289b and no Candela, shared-code or Candela-stylesheet file has changed since). Status: **waiting for the owner's approval**. Nothing is built.

## Intent

The owner reads what Candela sent, on a phone and at a desk. Make every page readable at 390 px, make the one figure or state that matters on each page easy to find, and say plainly when something is old, corrected, stale or failed. Look and layout only. Paper, permissions, data calls, domain code and the pill's one-number rule do not change.

## What is wrong today (stub-data harness, not a real phone)

Measured at 390 px (page width in px; it should be 390):

| Page | Normal data | Stress data |
|---|---|---|
| Daily History | 493 | 704 |
| Reports | 627 | 837 |
| Gateway guide | 414 | (no data) |
| Credit by Customer | 390 | 411 |

Also:

1. The pages borrow Sales classes. On Overview the time of the last update is set as large as today's sales, so nothing leads.
2. A negative amount reads `−12,500` in ordinary ink. No brackets, no red.
3. Daily History wraps each date onto three lines, and Total is the column furthest off screen.
4. Ask Candela: waiting, failed and timed out are coloured sentences with no word or mark. An old answer is red, though nothing failed (the rule says amber).
5. Gateway: health is a coloured sentence. "Stale" is bold red (should be amber). The switch buttons are set in the figure face because they sit in a `.num` cell.
6. The gateway guide's "Golden rule" is in failure red, though nothing has failed.
7. A customer row opens by tap only. A keyboard cannot reach it.
8. A small "Candela Sales" label sits above every title, repeating the menu (Inventory removed its own).

## Two faults in behaviour (not look). Owner decides.

Both were reproduced in the harness.

- **F1. An old Ask Candela answer keeps looking fresh.** The page repaints once, 60 s after the answer. Left open for 20 minutes it still says "1 min ago" in green, and "Old answer, run again" never appears. The clock time beside it stays correct.
- **F2. History can show the wrong range.** Change the date twice quickly: if the first, wider request answers last, the date box says one thing and the table shows another. Credit by Customer is written the same way.

Proposed: fix both, each as its own task with a failing test first. F1 repaints the age every minute for as long as the answer is on screen, and stops on leaving the page or asking again. F2 drops a late answer (a draw token). No request, timeout or message changes. If not approved, both are recorded in KNOWN_ISSUES and left alone.

## Approaches

**A. Register first (recommended).** A real `css/candela.css`. Each page leads with one thing. Tables stay tables, scroll inside their box with the first column pinned, and History puts Total next to Day so it shows on a phone without swiping.

**B. Skin only.** Same order and composition: add the stylesheet, scroll boxes, bracket money and status words. Smaller diff and less risk, but Total stays off screen on a phone and the Overview still has three equal boxes.

Stacking each table row into labelled lines was considered and dropped: the brief says tables scroll in their box.

## The pages (approach A)

Shared: hairline rows; no zebra or vertical lines; negative money and quantities in brackets and red on screen; the "Candela Sales" label hidden on screen; 44 px targets.

**Overview.** Bold: today's total.
```
Overview
Sun, 13 Dec 2026
═══════════════════════
Today
──────────────
₨ 54,000            (.ledger-total)
══════════════
(₨ 12,787) vs yesterday, (19%)
Last update from Candela: 13 Dec, 2:21 pm (Pakistan time)
Today by payment type
Cash      41,000   76%
Card       9,000   17%
Credit     4,000    7%
Total     54,000
───────────────────────
Month so far     ₨ 820,725   (smaller ledger total)
13 days recorded · last month ₨ 2,180,275 (30 days)
```
The last-update time moves directly under today's figure so it is never read without it. The arrows go (design system: no arrows, no minus signs). With no figure today, the existing "Nothing has arrived" words take the figure's place.

**Daily History.** Bold: the ruled range total row. Columns Day, Total, Cash, Card, Credit. Day as "Sun 13 Dec" over the year. "Corrected" is an amber status word.

**Credit by Customer.** Bold: the credit total row. "This is not an outstanding balance" moves out of the filter card to a `.note-info` directly above the results, at normal size. The name becomes a button (keyboard and tap); its days sit indented under it. A long name wraps in a column of limited width.

**Reports.** Bold: the month's Total column. Both tables get scroll boxes on screen. The printed page is unchanged.

**Ask Candela.** Bold: the answer table with its "read at" stamp, which sits above the scroll box and never scrolls away sideways. Every state is a status word with a mark:

| State | Word | Colour |
|---|---|---|
| queued | … Waiting | amber |
| running | ↻ Reading | amber |
| done | ✓ Read | green |
| done but old | ! Old | amber |
| failed | ✕ Failed | red |
| no answer | ✕ Timed out | red |
| computer not checking in | ! Offline | amber |

The existing sentences stay word for word beside them. The marks are hidden from screen readers; the words carry the meaning.

**Gateway.** Bold: the health words. Order stays. Computer: ✓ Online (green), ✕ Offline or Never heard (red), ! Disabled (amber). Feed: ✓ OK (green), ! Stale or Never (amber), ✕ Error (red, with the message). Switches in the interface face, with the On or Off word beside each.

**Gateway guide.** Bold: the step numbers down the page. Wording word for word. Golden rule and "never" boxes amber; step warnings stay red. Tables scroll in their box; commands keep wrapping.

**Status pill.** Unchanged.

## Paper

- New screen rules in `css/candela.css` are all inside `@media screen`, so they cannot reach paper.
- Fenced and pinned first: the `@media print` block in `css/candela.css`, and the `.gg-print` print block in `css/components.css` (it lives there, not in the Candela file), in `tests/fixtures/candela-paper-blocks.css`.
- The Reports page and the guide sheet print the same markup the screen uses. Where the screen differs (brackets, the hidden label, column helpers), paper keeps today's text: a negative keeps its minus sign, the label still prints.
- Before and after PDFs from the harness are compared page image by page image.
- Today's Reports printout includes the "Workspace / Reports" line. It is left as it is.

## Rulings in this design

- New classes use the `candela-` prefix. Existing `gg-` and `gw-` stay. Cost if wrong: a rename.
- `.table`, `.num`, `.fields`, `.span-all` stay: every module shares them although they live in `css/sales.css`. Candela stops using `kpi`, `kl`, `kv`, `ks`, `kchip`; their rules stay in `css/sales.css` for the other modules. Cost if wrong: a few more rules to copy.
- `.sum` rows stay (tests and print depend on them); they are ruled like a ledger total rather than adding a second total block. Cost if wrong: one block per page.

## Testing

Token guard and paper fixture first (copying `inventory-look`), then test-first per page group. Screenshots at 390 and 1280, light and dark, normal and stress data, with an overflow check that compares the page width with 390 (the check `scrollWidth > innerWidth` passed wrongly in phone emulation). Every existing Candela and gateway-guide test stays untouched and green. Nothing is sent to the shop computer or the live database.
