# STR redesign: design (for approval, nothing built yet)

Look and layout only. STR stays read-only; no behaviour, figure, rule, filter, preference or permission changes. `domain/`, `data/`, `supabase/` and what Inventory reads are not touched. Paper (`#str-print-root`, `ui/print.js`, `printHead`) is fenced and pinned first and never restyled.

## State of main (checked 13 Dec)

`main` is at `f91289b`, which already contains the merged Closing redesign (PR #233). The "do not build on redesign/closing" caution is therefore moot; `redesign/str` starts from that head. Closing files are untouched.

## What is wrong now (screenshots: 390 and 1280, light and dark, normal and stress data; stub-data harness, not a phone)

1. **The phone tables hide the point of the page.** On Detail, Report and Zero Dispatch the Sr#, Product and R. Price columns fill a 390 px screen. Product is squeezed to about 70 px (a 60-character name wraps onto 8 lines) and STR, Dispatch, Receive and **Difference are all off-screen**. The scrolling is inside the box (no page overflow was measured in any of the 40 shots), but the figure staff came for needs a swipe.
2. **Boxed grids.** Every cell has a border (vertical lines), headers have grey fills, totals are bold rows, not a ledger total.
3. **Filters push the list down.** Four stage pills plus three chips plus two date fields plus Clear take about 800 px on a phone before the first transfer. They are 999 px pills with a solid teal fill.
4. **The "To" date field runs past the card edge at 390 px.**
5. **Hand-made status.** The stage badge is a pill with `#b9660f` and `--amber`; the Difference cell and notes are hand-made. A line with nothing dispatched reads as a plain "0".
6. **Literals.** About 9 colour literals, 2 pill radii, 10 rem/px sizes in `css/str.css`; the print block is not fenced or pinned.
7. **Received card** uses the same boxed grid for four short columns and `money()` (a minus sign) rather than the shared bracket helper.

## Two approaches

**A. Ruled sheet, scrolling inside its box (recommended, as amended by the owner 13 Dec).** Keep every column, in the same order, with Sr# as its own column. Hairline rows, a heavier rule under the heading, no vertical lines. Nothing is pinned: the box scrolls sideways as a whole and that is accepted. The Product cell gets a sensible minimum width so a long name reads on 2 or 3 lines, not 8, and figure columns are tight mono, so Difference needs a shorter swipe.

**B. Labelled lines under 520 px** (the Audit `aud-stack` pattern). Every line becomes a small block with labelled figures. Nothing scrolls, but Report with six optional columns turns into very long pages, and a line loses its place in a column you can compare down. Not recommended for Report; could suit the Received card.

## One bold element per page

| Page | Bold | Everything else |
|---|---|---|
| Transfers | The stage control: Awaited / Dispatched / Received as one full-width segmented bar, active segment solid teal | Branch chips and dates become quiet text-weight controls; rows are ruled lines with the stage as a `.status-word` on the right |
| Detail | The Difference column (mono, red/green with ▼ ▲ and the word) | Header fields as a quiet two-column list; subtotals plain; the grand total a `.ledger-total` |
| Report | The table itself; controls collapse into one quiet block above it | |
| Zero Dispatch | The ticked STR (a real 24 px box in a 44 px row, focus ring) | Print selected stays the one filled button |

## Parts

- Stage badge becomes `.status-word`: awaited plain, dispatched `is-attention`, received `is-ok`; keeps ○ ➜ ✓. No colour literal remains.
- Difference stays red when short, green when over (R5) and keeps ▼ ▲ and the word. Even lines go quiet (muted `= 0`). Pack quantities are not bracketed; retail value and cost use `ledgerMoney` (brackets, no minus sign).
- Notes use `.note-info`. Grand totals use `.ledger-total` (one per table, label above).
- Tokens only: radii `--r-1/--r-2`, sizes from `--fs-*`, no pills, no literals. Segmented stage control and chips: 44 px targets, inset focus rings (the scroll box and the segmented bar clip an outside ring). Checkboxes get an explicit size. `[hidden]` rule added.
- Paper: `body.str-printing #str-print-root` rules wrapped in `/* paper:begin print */ ... /* paper:end */`, pinned by `tests/fixtures/str-paper-blocks.css` before anything else.

## Owner rulings (13 Dec)

1. Product column is not pinned; side scroll is fine. Sr# stays a column (no folding).
2. Difference is not pinned.
3. No "not sent" word. No new words anywhere.

## Plan shape and review focus

As you set it: T1 guards (token guard with `ALLOWED`, paper fence and fixture, helpers); stylesheet and shared parts; Transfers and Received card; Detail; Report and column picker; Zero Dispatch; sweep that empties `ALLOWED`; full matrix and close-out. Review focus (a) to (g) exactly as in your brief.
