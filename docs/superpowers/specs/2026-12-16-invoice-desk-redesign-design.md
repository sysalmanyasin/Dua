# Invoice Desk redesign: the counter register (design, 16 Dec 2026)

**Status:** proposal, awaiting owner approval. Nothing has been built. Branch `redesign/invoice-desk` was created from `origin/main` (`8d8f247`, merge of PR #252) and holds only this file.

**Process note.** Superpowers skills (`brainstorming`, `writing-plans`, `executing-plans`, `verification-before-completion`) and the `feature-dev:code-reviewer` agent are not available in this session. I am following the same stages by hand. The `frontend-design` skill was available and loaded. Its advice to take an aesthetic risk yields to the brief: the Dispensary Register is mandated, so the one bold element is the pinned register total.

**Handoff files.** `claude/` and `areas/dua.md` do not exist in the repository. This design rests on the committed specs, plans, changelog and known issues (Tools PR #252 first).

---

## 0. The job

Pick the business, type the number, add lines, check the total, save once, print. Then find and reprint an old invoice. Used fast, at a counter, on a phone or a small PC. The slip is paper and stays exactly as it is. This is a look, layout and interaction redesign. It adds no feature.

## 1. What exists today

Three routes, all `invoice_desk.manage`, owner-only, MFA for admin accounts: New Invoice (`ui/create.js`), History (`ui/history.js`), Products (`ui/products.js`). The shell already draws the three page tabs (`#subtabs`, `aria-label="Pages"`), so the module draws none.

- **Create.** Cards in order: business select, number, date, then Items, then (Best Choice only) Discount, then Receipt fields, then Live total, then a sticky `.actions-bar` with Save. The slip appears only after a save (`state.saved`), under a "saved" card with Print invoice and New invoice. There is no pre-save preview. Save is a transactional RPC with an idempotency key, guarded by `state.busy`.
- **History.** One filter card (business, number, from, to, Search, Previous, Next), then a list of 100 per page. Each row has an "Open / Print" button. The preview opens in `#id-history-preview` under the list.
- **Products.** Business select and the add/edit form share one card. Active and inactive appear only as the words "Active" or "Inactive" in small muted text.
- **CSS.** `css/invoice-desk.css`, 376 lines. Lines 2–53 are page rules (`id-fields`, `id-line`, `id-grand`, `id-words`, `id-history-row`). Lines 55–322 are the slip (`.id-paper`, `.id-bs`, `.id-safari`, `.id-best`, row heights, `.s8`–`.s24`, fonts, logo). Lines 325–376 are `@page invoice-thermal`, a phone rule for `.id-line`, the off-screen measuring rule and `@media print`.
- **Shared parts reused already:** `hero()`, `.card`, `.field`, `.btn`, `.btn-sm`, `.note-*`, `.actions-bar`, `.muted`, `.small`.
- **Tests.** `invoice-desk-{create-page,history-page,products-page,domain,slips,known-defects}.test.js`, `ebill-invoice.test.js`. There is no look test and no paper fixture for this module yet. `tests/fixtures/` holds `*-paper-blocks.css` for the other modules.
- **Known issues in force:** KI-2 whole rupees, KI-11 live total, KI-12 inactive product reactivates on save.

## 2. Problems found (measured, stub data, browser harness)

Method: the real page modules and the real stylesheets, served from disk, with a stub Supabase and every other host blocked, in desktop Chrome at 390 and 1280 px, light and dark. The harness mounts the page module only. It does not boot the shell, so the page tabs and the phone bottom bar are not in these shots. Stage 2 must boot the real shell.

**Paper (the serious one).**
1. **Dark theme reaches the slip.** Computed on the slip's table in dark: background `rgb(18, 33, 35)`, text `rgb(230, 239, 238)`. Cause: `table { background: var(--surface); color: var(--text) }` and `table td { border-bottom: 1px solid var(--dua-grid-line) }` in `css/table-clarity.css`. The `.id-paper` wrapper is white, but its table paints over it. On screen the slip preview is light-on-dark in dark theme. In light theme the slip's text is the teal ink `rgb(15, 42, 43)`, not black, with the shared hairlines under every cell. I did not test the print path in dark, so I do not know if this reaches paper. The brief requires the preview to stay white-on-black-ink in both themes.

**New Invoice.**
2. The total is not visible with the form. At 390×844 the Live total card is below the fold on the blank form, and the sticky Save sits at y=724 with no figure beside it. Save and the total are separate things.
3. The page is long: 1,604 px blank and 2,561–2,652 px after a save at 390 px.
4. Business is a plain select. It decides the template, and it is the least visible control on the page.
5. Changing business after typing silently clears the lines (probe: description and price came back empty) and keeps the number. No warning.
6. A failed save puts the error 1,488 px from the top of the viewport (about 650 px below the fold, away from Save), and keyboard focus falls to `body` after the redraw. Typed values are kept (good).
7. An invalid amount (paisa) replaces the whole total figure with an error note. The figure disappears instead of staying beside its reason.
8. Page title "Create Invoice" does not match the tab "New Invoice". History and Products have the same mismatch ("Invoice History", "Product Suggestions").
9. The sticky bar is the shared sales `.actions-bar`, so Save floats over the "Receipt fields" heading in the shots. Its offset assumes a phone bottom bar that the harness lacks, so I treat this as one more reason to own the bar in this module, not as a measured defect.

**History.**
10. Enter in the number box does not search (typed "1002", Enter, 14 rows; Search button, 1 row). The filters are not a form.
11. On a 100-row page, opening row 61 renders the preview about 5,100 px below the viewport (preview at y≈12,373, viewport at y≈7,259). The click looks like it did nothing.
12. Previous and Next sit only above the list, so the end of 100 rows is about 11,000 px from the pager.
13. Rows show the raw template id ("bs-mart-v1 v1"), which means nothing at a counter.
14. The business is the bold first word and the number is a smaller part of one string. The total is right-aligned but not in the figure face's column.

**Products.**
15. Inactive is a small muted word. No mark, no change to the row.
16. The business select shares a card with the form, so it reads as a form field rather than the scope of the whole page.

**Targets and overflow.**
17. Below 44 px: Add item 84×36; Remove 36 tall (356 wide at 390, 78 at 1280); Open / Print 104×36 (×14 rows); Close 63×36; Edit 51×36; Activate / Deactivate 95×36 and 79×36. Inputs and selects pass.
18. No horizontal page scroll at 390 or 1280 on any captured page. A 60-character invoice number did not overflow History at 390.

**Behaviour that works and must survive.** Double tap on Save sent one RPC (probe: two `click()` calls, one `rpc`). A failed save kept the number and lines. Add item kept typed text and left focus on Add item. The whole-rupee refusal works. Duplicate numbers save.

**Not yet probed (will be in the Stage 2 baseline):** Enter on the number field in Create, what editing the number after a save does to the saved card, the unauthorised view, real `:focus-visible` with Tab, offline copy, the print path in dark, and the real shell's pinned stack.

## 3. Two approaches

### A. The counter register (recommended)

One column on a phone, two on desktop. The money is always in view.

**New Invoice, phone:**
```
 Invoice Desk · New Invoice            (hero, one line of help)
 [ B.S Mart | Safari Book Land | Best Choice ]   business, 3 segments, 44 px, chosen = solid teal
 Number [__________]  Date [__/__/____]
 ── Items ───────────────────── Add item
 Description [________________________]
 Qty [1]   Price [0.00]        Rs. 0       Remove
 ── Receipt fields (per business) ──
 ...
 ┌ pinned above the bottom bar ───────────┐
 │ Net payable          Rs. 300           │   .ledger-total, IBM Plex Mono
 │ Three hundred rupees only              │
 │ [ Save invoice ]                       │
 └────────────────────────────────────────┘
```
**Desktop (1280):** form in a left column (about 60%). A right rail, sticky at `--stick-top`, holds the register total, amount in words, the error or saved state and Save. After a save the rail becomes the saved state (Print invoice, New invoice) and the slip appears in the rail's column under it, beside the untouched form.

- **Form.** Business is a segmented radio group (it is the template choice). Lines are ruled rows: description full width, then qty, price and the line's own total in mono, then Remove at 44 px. Receipt fields are a quiet section whose labels follow the business.
- **Total.** One register total: Subtotal and Discount (Best Choice only) as small rules, Net payable as the `.ledger-total`, the words under it. An invalid amount keeps the figure and adds the reason beside it (`.note-error`, role alert).
- **Preview.** After save only, as today. It never pushes the form away: on desktop it sits beside it, on a phone it follows the saved bar and focus moves to the saved heading.
- **History.** One find row, then compact ruled rows (number, business, date, total), each row one 44 px+ tap target. The preview opens in place under its row on a phone and beside the list on desktop. Pager at top and bottom with the range ("101 to 200").
- **Products.** The business segments lead the page. The form is a compact card. The list is ruled rows: name, price, a status word with a mark, then Edit and Activate or Deactivate.
- **Navigation.** The shell's three tabs stay. Page titles are renamed to match them.

**Strongest emphasis:** phone, the pinned Net payable and Save bar. Desktop, the right rail's Net payable.

*For:* the total and Save are never apart, so the owner can't save without seeing the figure (the stated risk). One path top to bottom. No new data flow. The slip is rendered exactly as today.
*Against:* a pinned bar costs about 120 px of a phone screen; the rail is new layout work; pinned stacks are fiddly (title bar, tabs, bottom bar; Closing solved this, so the pattern exists).

### B. Live slip beside the form

The page is the worksheet: on desktop the slip renders live next to the form, on a phone a Form | Slip switch.

*For:* highest fidelity; the owner sees the paper before saving.
*Against:* `renderers.js` takes saved invoices. Feeding it unsaved state means a draft adapter and a re-render per keystroke, with the amount in words computed client-side and the saved copy computed in the database. If the two ever differ, the preview lies. It puts the paper, not the figure, in the strongest position, which contradicts "check the total". It lengthens the phone path with a switch. It leans on the paper code the brief says to leave alone.

### Recommendation

**A.** B's one real benefit (seeing the slip first) is covered by the live total and amount in words plus a slip shown straight after save, where it is the true saved record.

## 4. Page hierarchy and layout

| Page | 1st | 2nd | 3rd |
|---|---|---|---|
| New Invoice | Business and Net payable (pinned) | Number, lines | Receipt fields, saved state |
| History | Find row | Rows (number, total) | Pager, preview |
| Products | Business scope | Add / edit form | List with status words |

Breakpoint: a two-column grid from 900 px; one column below. Page content max width about 1100 px. Safe-area padding on the pinned bar. No horizontal page scroll.

**Light and dark.** Page parts use existing tokens only. Slip: see section 5.

## 5. Paper handling

- Fence lines 55–322 as `/* paper:begin slip */ … /* paper:end */` and lines 325–376 (the `@page`, measuring and print blocks) as a second fenced region. Freeze both in `tests/fixtures/invoice-desk-paper-blocks.css`, checked by a new `tests/unit/invoice-desk-look.test.js`, with the same pattern as `tools-look`. Prove the guard by changing a paper rule and watching it fail.
- `renderers.js`, `print.js` and `domain/*` are not touched.
- **Slip isolation (needs your call 2).** Add one small fenced block that stops `table-clarity.css` reaching the slip in dark. It sets the slip table's background and text to the exact light values it has today, and its cell rules too if you want them gone. Light on-screen appearance stays byte-for-byte what it is now.
- **Before and after.** For all three businesses, render the slip in the harness (screen, light and dark) and the print path (`emulateMedia print`, page images) on the `main` code and on the branch, and compare image by image. No physical printer is used.

## 6. Components and CSS architecture

- Reuse `hero()`, `.card`, `.field`, `.btn`, `.note-*`, `.status-word`, `.ledger-total` (the invoice total only). New in this module only: the business segmented control, the ruled line row, the pinned register bar and rail, the history row. All are new classes scoped under one page root.
- **Prefix (ruling, no call needed).** Keep `id-` for the paper only (`.id-paper`, `.id-bs`, `.id-logo`, `#print-root`). Page components move to `idk-` under a `.idk` root. Reason: one prefix for two jobs makes the paper fence hard to read and to test. `css-class-collisions` will confirm no other module uses `idk-` in T1.
- 44 px targets set inside `.idk` only. `.btn-sm` stays 36 px for other modules.
- The module's own sticky bar replaces the shared `.actions-bar` on these pages. No shared CSS changes. Computed-style checks in the browser for leaks (we already found one, `table-clarity.css`).
- No inline styles, no `innerHTML`, no gradients, no new icons. Marks are text characters with `aria-hidden`.
- Reduced motion honoured; no motion added.

## 7. Interaction states

- **Saving:** button says "Saving…", uses `aria-disabled` plus a guard so focus stays on it. The existing `busy` guard and idempotency key stay; a test taps twice and expects one RPC.
- **Failed:** the error appears in the pinned bar (role alert) next to Save and the form keeps everything. Focus stays on Save.
- **Offline:** the existing message, shown in the same place.
- **Saved:** the bar becomes a green `✓ Saved` status word with Print invoice and New invoice. Focus moves to the saved heading.
- **Invalid (paisa):** figure stays, reason beside it, Save `aria-disabled`.
- **History empty and no results:** the existing copy, as a note with the action ("Clear the filters").
- **Products none:** an invitation to add the first one.
- **Unauthorised:** unchanged (route and shell guards).
- A redraw never wipes typed text, focus or scroll. Tests assert this.

## 8. Accessibility

44 px targets; visible `:focus-visible` rings, tested with real Tab presses; the business control is a `radiogroup` with arrow keys; the pager and rows are real buttons; status is a word plus a mark; `aria-live` polite on the total; labels stay associated with inputs; the history list keeps its heading count ("Saved invoices (14)").

## 9. Security and business-logic preservation

`invoice_desk.manage` on all routes, owner-only, MFA: untouched (manifest, `js/core/**`). No change to the RPC, idempotency key, whole-rupee refusal, duplicate-number rule, calculations or amount in words. No browser storage added. CSP kept. All work on stub data; no live page, RPC or database is touched.

## 10. Known limitations

- Screenshots are stub-data harness shots in desktop Chrome, not phone shots.
- No printer is used; print is compared in the browser.
- The unprobed items in section 2 are unverified until T1.
- There is no pre-save slip, by design (call 6).
- Money shows two decimals ("Rs. 300.00") although amounts are whole rupees. I keep it because it matches the saved record and slip.

## 11. Scope

**In scope:** `css/invoice-desk.css` (page rules and the fenced paper isolation block), `ui/create.js`, `ui/history.js`, `ui/products.js` (markup and wiring only), new `tests/unit/invoice-desk-look.test.js`, `tests/fixtures/invoice-desk-paper-blocks.css`, updates to the three existing page tests, docs, `sw.js` and `docs/MODULE_FACTS.md` via their tools.

**Out of scope:** `domain/*`, `data/api.js`, `manifest.js`, `ui/renderers.js`, `ui/print.js`, `js/shared/navLayout*.js`, `js/core/**`, RPCs, migrations, Edge Functions, shared CSS, any new feature.

## 12. Calls for you

1. **Approach.** A, the counter register (recommended), or B, the live slip.
2. **Slip in dark.** Allow one small fenced rule so the slip stays white-on-ink in dark (recommended, light unchanged). Also make the ink pure black in light? Recommend no: it changes what you have accepted.
3. **Changing business with items typed.** Ask first, in the shared dialog, only when lines hold text (recommended); keep the current silent clear; or carry lines over (risky if a line came from a product of the other business).
4. **After New invoice.** Keep the chosen business and date, clear number, lines and receipt fields (recommended) or reset everything as today.
5. **Page titles.** Rename to match the tabs: New Invoice, History, Products (recommended).
6. **Pre-save slip.** None; the slip appears after save (recommended), or build B later as its own project.
7. **Editing an inactive product.** Show the line "Saving makes this product active again" in the form (recommended; documents KI-12), or leave it unsaid.
