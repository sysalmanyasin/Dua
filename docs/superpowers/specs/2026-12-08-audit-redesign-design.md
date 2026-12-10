# Audit redesign: design

Status: draft for Kanwal's approval, 8 Dec 2026. Branch `redesign/dispensary-register`.

## Intent

Audit is where stock is counted against the system and the difference is ruled off. It has three kinds of user at three speeds: the Owner reviewing and finalizing a round at a desk, a counter on a phone typing quantities for an hour, and a person logging expiry or scanning barcodes. It is the largest module left (20 routes, 1,781 lines of CSS, 101 hex colours, 2 gradients) and the last one that still has its own accent colour (crimson).

The look is not reopened. It stays inside the approved **Dispensary Register** direction. This doc decides what Audit does with it.

## What is wrong today (seen on every page at 390 and 1280 px, light and dark)

1. **A second accent.** Every card heading has a 4 px crimson bar; chips, badges and the "Continue" button use crimson or an Audit-only green and amber. Crimson sits next to the real red (money is wrong), so a heading looks like an error. The Foundation palette already has the one action colour.
2. **The Overview is a different product.** Three tiles in violet, green and orange gradients; section labels in tracked capitals with a coloured dot in front; the "Continue" button on the active audit has red text on teal (about 1.5:1, unreadable).
3. **Too much chrome before the content.** On a phone, Team Audit pages spend about 300 px on: a "Home / Overview" bar, four primary tabs, the audit-and-round line, a second row of tabs, breadcrumbs, a small "Audit" label, then the title and its rule.
4. **Money written four ways.** `-Rs 1,234,567.50`, `(Rs 12,400,000,000)`, `RS 9,294` (forced capitals) and counts like `+123456700` with no thousands separators, all on one Review screen. Home and Sales already write `(₨ 1,234,568)`.
5. **Red where nothing is wrong.** The counting screen shows a red difference (`-11`, `-1,237.50 assumed`) on every item nobody has counted yet, so a fresh round is a wall of red.
6. **Status pills with no rule.** "Open" is green text on a pink pill; "Closed" is red on pink; "Compiled" is another tint.
7. **Step glyphs and numbers as decoration.** `✓ ● ○` marks and a numbered "1 Scope and method" row on the New audit form. (The round's road from set-up to Final and the wizard are real sequences, so they stay a sequence; only the drawing changes.)
8. **Tables on a phone.** Reports and Final lines scroll sideways inside the card, with the action button cut off.

## Goals

- Audit reads as a **count sheet in the register**: paper page, white ruled sheet, serif headings, mono figures, one teal.
- Every page has one quiet structure and at most one bold thing.
- One look in light and dark, 390 px and 1280 px, tokens only (no hex, no gradient, no capitals).
- Every figure, permission gate, offline behaviour and link stays exactly as it is.

## Non-goals

- No new data, features or permissions, and no database change.
- No change to counting rules (AUD-4 no blind counting, AUD-5 what a counter sees), the offline outbox or the sign-out guard.
- No navigation rework (two tab bars stay; the shared tab wrapping is on the cleanup list for the end).

## Anti-goals

A result that passes the tests but looks like a stock-take dashboard: coloured tiles, a pill for every status, a progress ring, an arrow beside every number.

## Constraints

Plain JS ES modules and Supabase, no framework, no build, no new dependency. CSP `script-src 'self'`: no inline style attributes. Classes keep the `aud-` prefix (the stylesheet loads on every page). Red means money is wrong, green means confirmed, amber means attention. Mobile 390 px and desktop 1280 px, light and dark equally.

**Paper is frozen.** The print block (`#aud-print-root`, `body.aud-printing`, the three `@media print` blocks), the CSV and the PDF exports, and the report prints do not change by a byte. They are fenced with `/* paper:begin */ … /* paper:end */` and pinned by a fixture, as in Sales. Any new on-screen money helper is separate from the formatters the print and export code use.

## Decision for you (one)

**Crimson was an owner decision.** `css/audit.css` says "the original Audit Hub's crimson accent is kept (owner decision AUD-12)". I recommend retiring it, because it clashes with red-for-money and no other module has its own colour. If you want to keep it, the alternative is crimson as a single thin rule under the page title and nowhere else; say so and I will do that instead. Everything below assumes retiring it.

## Approaches

**A. Same pages, redrawn. Recommended.** Layout, tabs, routes and data stay; the look changes, the chrome shrinks a little (the repeated "Audit" label goes; breadcrumbs and the audit-and-round line are kept but quiet), and the money and the red-for-nothing problems are fixed. Lowest risk for a module with 40 test files and an offline path.

**B. Rework the navigation as well.** Merge the two tab bars into one, fold breadcrumbs into the title, and make the audit-and-round line the page header. Saves about 150 px on a phone and is the better end state, but it rewrites the workspace tests, touches AUD tab decisions, and is better done once, in the cleanup pass with the shared tab wrapping.

A is the basis below.

## Design

### The one bold thing

**The round's result as a ledger total.** A stock-take ends in one line: how many items differ and the net value. On Review, Final, Individual and the counter's own header it is typeset as a register total: a mono figure at `--fs-6`, a hairline above, the double rule below (`4px double var(--control-border)`), the same device as Home's takings. The negative is `(₨ 1,234,568)` in `--danger`. Nothing else on those pages is larger than a section heading.

### Palette (existing tokens, nothing new)

Shelf page, Counter sheet, Ink text and rules, Teal for action, Red for a money shortfall, Green for confirmed or balanced, Amber for needs a look. The `--aud-crimson`, `--aud-ok`, `--aud-warn` variables and every colour literal are removed.

### Type

Caladea Bold for page and section titles, Inter for the interface, IBM Plex Mono for every figure, quantity and code. Sentence case everywhere; no tracked capitals, no one-word accents.

### Layout concept

Each page is **one sheet** (a ruled white card) with serif section headings over hairlines, instead of a stack of identical cards each with a coloured bar. Lists are ruled rows. Status is a plain word with colour only where it means something (counting = amber, submitted and final = green, conflict or shortfall = red); no pink pills.

Overview, phone (390 px):

```
Audit overview                      [Refresh]
[ Continue counting  1 of 3 counted ]     <- the one teal button
Find a product  [____________][Search]

Needs you (5)
 Annual audit 2026 · Round 1          [Open]
 Ready to compile
 ...
This month  Individual audits
 December 2026: 2 people, 3 rounds, 2 done
 ===============================  67%
Active team audit        [Continue]
```

Review, phone:

```
Round 1 review
 214 of 5,900 items differ
 ─────────────────────────────
 (₨ 1,234,567.50)                 <- ledger total
 ═════════════════════════════
 Compiled 7 Dec · revision 2
Who has counted   (ruled rows)
Items             (ruled rows, mono figures, brackets for a loss)
```

### Per page group

1. **Shell and shared parts:** stylesheet header and tokens, frame tabs and context line, breadcrumbs, pipeline strip, empty and error cards, the shared money helper for screens, the status word style, buttons.
2. **Overview and Tools:** one teal action, one sheet for needs-you, the month, the active audit; Tools as a ruled list.
3. **Audits, one audit, one round (set-up):** the New audit form keeps its four steps as a quiet step row; rounds as ruled rows; split preview.
4. **Counting and its panels:** header total, rows with the difference shown muted until an item is counted (still the same figure, no longer red until it is a counted shortfall), calculator, scanner and live-progress popups in tokens.
5. **Review, Corrections, Final, Reports:** ledger total, ruled item rows, conflicts and corrections with plain status words; tables become stacked rows under 520 px.
6. **Individual audit pages and Templates.**
7. **Expiry, Racks, Barcode, Team access.**

The last group removes `audit` from the token-guard allow-list.

## Rulings I would make (tell me if you disagree)

1. Retire crimson (above).
2. On the counting screen an uncounted item keeps its figure but is muted, not red. Red appears only for a counted shortfall.
3. Screen money uses `ledgerMoney` with `₨` and paisa kept (`(₨ 301.50)`), never `-Rs`; counts get thousands separators on screen only.
4. The repeated small "Audit" label above page titles is dropped on every Audit page.

## Review focus (for the plan)

Pinned totals visible under the tabs at 390 and 1280 (two rows of tabs); 9-digit counts and 10-digit values, negative figures and 70-character product names not overlapping; dark contrast and charts readable without colour; paper byte-identical (print block, CSV, PDF); popups, dialogs and toasts in both themes; offline "n left" bar and Submit still work; keyboard focus visible on every control.

## Left to the builder

Class names inside the `aud-` prefix, exact spacing, and how each table stacks under 520 px.
