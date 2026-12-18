# Emergency Billing redesign: design note (16 Dec 2026)

Branch `redesign/ebill`, from `origin/main` at `c476211` (Invoice Desk, Tools and the restore-drill work already merged). Look and layout only. Nothing under `js/modules/ebill/data/`, `js/modules/ebill/domain/`, `js/core/`, `supabase/` or `sw.js` changes. Not merged; the owner merges.

**Approved 16 Dec 2026:** approach A, all recommendations taken (popups keep their current build and are lifted above the header; the "Workspace / Emergency POS" line is hidden on the billing screen). The owner also said "remove unneeded boxes": only the **U.Dist** column and the **"Sale and Return"** label change nothing that is saved, printed or counted, so those two go; Receipt disc, VAT / sales tax %, Adjustment, Additional comments and Receipt type feed the saved bill or the slip and stay (ruling, see the plan).

## Intent

Two very different people use this module.

- **The cashier** at a 1366x768 counter PC, with keyboard and barcode scanner, sometimes full screen, serving a queue. Eyes go: scan, look at the figure, take cash, look at the change, save. The screen has to say **how much to ask for, how much change to give back, and where Save is**, without scrolling and without hunting.
- **The owner and senior staff**, usually on a phone, in History and Settings: what was sold, what failed to upload, who may bill. The screen has to say **what state each invoice is in and how much it was for**, and what the one useful action is.

## What is wrong now

Measured on the stub-data harness with the real shell and the real Emergency Billing screens (stub products, invoices and servers; real Chrome; not a phone and not a printer). Screenshots: 25 views x 390 / 1366 px x light / dark, plus 1280x720 and 900 px for the main ones.

**Billing screen**

1. **The money is below the fold.** The shell (header, "Workspace / Emergency POS" line and tabs) takes 163 px of the 768, so the billing screen gets about 590. At 1366x768 the Cash received, Change and Still due box is clipped to its label even on an **empty bill**. At 1280x720 the **Net total is cut in half** with three lines on the bill. With the offline notices showing (two sentences that say the same thing), the Net total is **gone** at 1366x768.
2. **The grid is a keyhole.** Two to four lines show at a time. A 300-line bill is read through that gap. The Total row sits half-covered at the bottom.
3. **Save is far from the cash.** Cash and Change are in the right column, Save is in the bottom bar at the far corner, with six other controls between (hold arrows, payment mode, two comment boxes, print, copies, search receipt, receipt type).
4. **Net total** is white text on a solid teal block with its label squeezed against the figure ("Net total302.00").
5. **Dark mode is broken.** Inputs and selects are still white boxes with pale grey text, the Total row stays pale yellow with light text (unreadable), empty filler rows are grey slabs.
6. **Colour is doing the work words should.** `Offline` is a red box and `Failed` is red text with no mark.
7. **Heavy chrome.** 3 px mint borders on every cell, solid teal header cells, a mint panel behind everything, bold capitals for every label, 28 px and 38 px controls on a counter where Save, Hold and quantity must be hit quickly.
8. **Phone (390 px).** The order is every field, the whole grid, then totals, then six controls, and Save is about 1,000 px down. It works, but nothing says where you are.

**Popups**

9. **The top of every tall popup is under the app header.** The header sits at layer 60 and popups at 50. In Product Help the search boxes and the Close button are covered at 1366x768 (tested: the point on the Search box lands on the header). The same happens to the title and Print/Close of the invoice detail, the refund dialog, the report window. Escape still works; the mouse cannot reach Close.
10. **Refund opens on top of the invoice detail**, both visible, the refund title and reason box out of view above the fold, the Refund button clipped below.
11. **Popups are huge.** The question dialog is fine; Product Help, Held bills and Report take almost the whole screen and have no clear one thing to do.

**History**

12. **The two things you read are not marked.** Status and Net are two of 13 equal columns. A local (not yet uploaded) row has an **empty Status cell** and its state sits in a different column ("Sync"). Failed rows are a pink band with a red pill.
13. **13 columns** are the same weight; on a phone the Invoice number wraps ("EB-" / "001200"), the Device cell shows "Browser device dev-".
14. The red warning ("9 pending, 5 failed … not included in the server totals") is correct and complete but is a long red sentence next to two small buttons.

**Settings**

15. The three sections are cards that **touch each other** with no space; the Receipt card is a long form where the preview scrolls off. Every table button is the same outline weight, so "Remove PIN" looks as important as "Set PIN".

Good already and kept: one invoice id per bill, PIN on every save, the bill stays open on any failure, held bills (six), every message and confirmation, the keyboard (F2, F5, Enter, Escape, full screen), stock labelled "saved on this device", no batch, expiry, barcode or cost column, the slip and exports.

## Approaches

**A. Counter layout (recommended).** The billing screen is rebuilt as one screen that never scrolls the page: a quiet strip, a code and customer row, a grid that scrolls inside itself, and a right column that is a short ladder: the small adjustments, **Net payable**, **Cash received**, **Change**, **Save invoice**. Everything else (hold, payment mode, comments, print, search receipt) is one quiet row under the grid. Rules, not boxes; the same parts as Closing, STR and Access.

**B. Tighten what is there.** Keep the skeleton (totals in the right column, Save in the bottom bar), shrink spacing, restyle borders and colours, fix dark mode. Lowest risk and quickest, but the cash to Save path stays a zig-zag and the clipped Cash and Change box is only squeezed, not rearranged. It would fix 4 to 7 and 9, not 1 to 3.

A wins because problems 1 to 3 are about **order and room**, and only A changes those. The cost is that Save and "New" move to a different place in the page markup. Their ids, their handlers and the keyboard path do not change.

## The design (A)

### Billing screen, 1366x768

```
 Dua  | Emergency Billing                            Kanwal Yasin  Sign out
 [ Emergency POS ]  History   Settings                       (shell: unchanged)
 ----------------------------------------------------------------------------
 Online · Pending 0 · Last sync 10:50 · ✓ Ready for offline     [ Full screen ]
 Sale person  Customer         Qty  [ Scan or type a code, Enter · F2 ] [?]  Receipt # Draft · 16 Dec 10:50
 ---------------------------------------------------- | ----------------------
 Sr  Code  Name (generic, quiet)  Unit Rate Qty U.Dist | Gross total      302.00
 1   ...                                              | Customer disc %      0
 2   ...    (scrolls inside; header and total row stay) | Receipt disc  Rs  0
 3   ...                                              | Net gross total  302.00
 ...                                                  | Adjustment  /  VAT %
 Σ   Records 4                          4   0.00  302 |
 ---------------------------------------------------- |   Net payable
 « ‹ › » Hold Cancel [0/6]   Cash ○ Credit ○ Card ○    |      302.00     (big)
 Comments  Additional   [] Print  Copies  Search receipt | Cash received [ 500 ]
                                                       |   Change   198.00 (big)
                                                       | [ Save invoice ]  New
```

**Bold element.** The **Net payable** figure, the **Change** figure and **Save invoice**. Save is the only filled button. Nothing else on the screen is heavier than ordinary text: no teal block, no coloured panel. Net payable and Change are large figures in the tabular (mono) face, right aligned, under a plain ruled line; Change turns green only when cash covers the bill, amber when short, with the words "Short by …" as today.

**How the eye moves.** The cursor sits in the code box top left. A scanned line lands in the grid under it. The eye crosses to the right column, where Net payable is the first big figure; Cash received is the next box; Change is the next figure; Save is the next and last thing. The path is one straight line down the right column. Nothing between Net payable and Save is optional.

**Room.** Page area gets back what it can: the "Workspace / Emergency POS" line is hidden while the billing screen is open (the tab already says where you are): about 45 px back. The strip is one line. The grid takes all remaining height and scrolls inside itself with its header row and its Σ row staying put, so a 300-line bill shows about 11 lines at 1366x768 instead of 3, and Net payable, Cash, Change and Save are on screen at **1366x768 and 1280x720** whatever the bill length. To be measured on the build with every height listed in the plan.

**Notices.** Offline and "Connection lost" become one two-line strip row (`! Offline` amber word and mark, the explanation, one sentence). Both sentences stay in the markup so every message still exists; the quiet strip takes the room. Failed uploads are `! Failed 6` red, Pending is amber `Pending 8`, never colour alone.

**Grid.** Ruled rows, 1 px lines, no cell boxes. Header is plain text on a quiet band, sentence case. Name is the widest column; the generic name and the "No stock on this device's copy" line are the quiet second line, with a `!` mark. Unit becomes a narrower select ("Loose" / "Pack" read in full). Quantity, discount and delete are at least 32 px high on the counter PC and 44 px on a phone. Filler rows are faint rules, not slabs. All ten columns stay (Sr, Code, Name, Unit, Rate, Qty, U.Dist, Discount, Total, delete).

**Dark mode.** Inputs, selects and text areas take `--surface`, `--text`, `--control-border`; the Σ row takes `--surface-2`. No colour literals outside the receipt rules.

**Phone (390 px).** Same order, single column: the code box and customer first, the grid (scrolls sideways inside its frame, by design), then the ladder (Net payable, Cash, Change, **Save invoice**) and then the quiet row. A pinned bar at the bottom of the screen shows **Net payable and Save invoice** (about 64 px, with the safe-area padding) so Save is never 1,000 px down. Tested at 390 px with a 300-line bill so it does not cover the last line of the grid.

### Product Help, Held bills, Search receipt

Same popups, same keys, same three filters. The top is no longer under the header (the popup layer goes above it). Product Help: one head line (search, code, "Saved on this device, not live" pill, Clear, Refresh stock, Close), the three filters as quiet chips, a ruled table with the **name and stock** as the bold columns, and the key hints line. Held bills: customer or label and **net total** bold; **Resume** the outlined button, Delete quiet text. Search receipt: invoice number and **Print**.

### Small question dialog and PIN

Same dialog; same PIN rules (password field, numeric keypad, off autocomplete, cleared on close, refusal text word for word inside the alert). The look: sentence-case labels, one filled button, a red `! ` mark in front of a refusal. Focus returns to **Save invoice** after the dialog closes, exactly as now.

### History

Bold: the **status word and the amount**. Order of columns: Invoice, Date and time, Customer, **Net**, **Status**, then the quiet ones (Staff, Items, Gross, Discounts, Payment, Sync, Device, PIN). Status uses the shared `.status-word`: `✓ Posted`, `Refunded`, `Part refunded`, `Corrected` (grey, with a mark), `! Failed` (red), `Pending` (amber). Local rows now say their own state in the Status cell (today that cell is empty and the word is in Sync). Refunded amounts show as `(763.00)` in red, the way the rest of Dua shows a minus. The red warning keeps every word and both buttons, as a `.note-error` with a `!` mark. Refund and Correct stay manager-only, never filled on a row; in the detail the filled button is Print receipt, Refund... is outlined. The detail and refund popups are no longer under the header, and the refund popup shows its reason box and buttons without scrolling the page (the lines table scrolls inside).

### Report window

Same numbers, same four downloads. The red warnings keep their words and Upload now button, with a mark. The six figures are the ruled line (`.ledger-total`), **Net after refunds** the bold one.

### Settings

Sections are separate ruled blocks with room between them. The one action each section needs is the only filled button: **Set PIN** on a person who may bill but has no PIN; **Change** for the shop defaults; **Save receipt settings** in the receipt form. Remove PIN and Switch off are quiet text. A switched-off device reads `✕ Switched off` red with the reason. The receipt form is a two-column block on desktop with the preview beside it staying in view; on a phone the preview follows the form.

### Full screen

Looks the same as today, with the strip on top. Pinned parts do not cover Net payable or Save at 1366x768.

### Parts and CSS

Shared `.btn`, `.note-info`, `.note-error`, `.status-word`, `.ledger-total`, `.tabs-seg`, `hero()` wherever behaviour allows. All in `css/ebill.css` (no new stylesheet, so no `index.html`, service-worker list or `tools/sw-precache.mjs` change). Prefixes stay `eb-` and `ebs-`. No bare class names. Tokens only outside the receipt rules: no colour literals, no gradients, no pill radii, `--fs-*` sizes, sentence case, `[hidden]` rules where `hidden` is toggled, explicit checkbox size, inset focus rings where `overflow` clips.

**Paper is frozen.** The receipt rules (`#eb-print-root`, `.eb-rc*`, `@page eb58/eb80`, the `@media print` block, the Settings preview) get `paper:begin` and `paper:end` fences (comment only), a pinned copy in `tests/fixtures/ebill-paper-blocks.css`, and hashes of `domain/receipt.js`, `ui/receiptPrint.js` and `domain/reportFile.js`. The printed slip, CSV, Excel and PDF stay byte for byte.

**Markup changes**, each recorded as a ruling with the test that moves: (a) `#eb-save` and `#eb-new` move into the totals column; (b) History columns reorder and the local row's Status cell gets its word; (c) a few wrapper elements for the new strip and the pinned phone bar. Ids, `data-act` and `data-*` hooks do not change.

## Questions for Kanwal

1. **Popups.** The popups (Product Help, Held bills, the PIN and question dialogs, History detail) can keep their current build and just be lifted above the header (small, safe, I recommend it), or move onto the shared native pop-up Dua uses in Access (traps the Tab key and closes on Escape by itself, but F2, F5 and Escape in Product Help and full screen were tuned around the current ones, so it is a bigger and riskier change). **I recommend keeping the current popups.** Which do you want?
2. **Buttons and boxes that look unneeded.** I will not remove anything on my own. Still on the billing screen: the **Receipt disc** tick box with its greyed-out **Rs / %** box, **VAT / sales tax %**, **Adjustment**, **U.Dist**, **Additional comments**, **Receipt type**, and the **Sale and Return** label (there is no Return button). Do you want any of these gone? If you say nothing, they all stay.
3. **"Workspace / Emergency POS" line.** I plan to hide it on the billing screen only to win 45 px. That is my call; tell me if you want it back.

## What I will not change

Anything about how bills are saved, held, refunded, corrected or uploaded; the PIN rules; what the server decides; what is stored on the device; the keyboard; the slip and the exports. I will not create, hold, refund, correct or save an invoice, set a PIN, change a limit, register or switch off a device, change receipt settings, or grant a permission on the live database while testing. Every check runs on stub data.

## Not building yet

The plan (`docs/superpowers/plans/`) comes after you approve this.
