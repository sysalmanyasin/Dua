# Invoice Desk redesign: implementation plan (16 Dec 2026)

Spec: `docs/superpowers/specs/2026-12-16-invoice-desk-redesign-design.md` (approved 16 Dec 2026, all seven calls taken as recommended).
Branch: `redesign/invoice-desk`, from `origin/main`. Scope: UI, CSS, tests, docs. No change to `domain/*`, `data/api.js`, `manifest.js`, `renderers.js`, `print.js`, `js/core/**`, shared CSS or the database.

## Rulings made while planning

- **Prefix.** `idk-` for page components under a `.idk` root; `id-` stays for the paper only. Cost if wrong: a rename.
- **Business-change confirm is inline, not a modal.** A strip inside the page (`role="group"`, two buttons) instead of `openDialog`. jsdom has no `showModal`, a modal adds a focus trap for a two-button question, and the strip keeps the form visible. Cost if wrong: swap the strip for `openDialog`.
- **One register element.** The total, words, error and Save are one `.idk-register`: pinned above the phone bottom bar, a sticky rail from 1100 px. No duplicated figure.
- **Two-column breakpoint 1100 px** (the real shell has a sidebar above 850 px, so a 900 px breakpoint would leave the form about 300 px wide).
- **Test harness.** The browser harness boots the real shell (`startShell`) with a stub Supabase and every other host blocked, so tabs, bottom bar and `--stick-top` are real.

## Tasks

Each task: failing test first, implement, `npm run verify` exit 0, commit, fetch, push, confirm remote HEAD.

**T1 Baseline and guards.**
Fence the paper in `css/invoice-desk.css` (`paper:begin slip` … `paper:end`, and `paper:begin print` … `paper:end`). Freeze both in `tests/fixtures/invoice-desk-paper-blocks.css`. New `tests/unit/invoice-desk-look.test.js`: paper frozen; page rules scoped under `.idk`; no inline style, no `innerHTML`; no colour literals, gradients, pill radius, all-caps or rem/px font sizes outside the paper; every page class used in the three pages is defined and every defined class is used; 44 px rule present for `.idk .btn`; no `id-` page classes outside the paper. Capture before-images of all three slips (screen light and dark, print emulation) from `main` code into the scratchpad. Prove the paper guard by editing a paper rule.

**T2 Page structure, hero, shared parts.**
`.idk` root on all three pages, page titles equal to the tab names, the business segmented control as a shared page part (used by Create and Products), 44 px targets inside `.idk`, status word and mark parts.

**T3 New Invoice.**
Segmented business radio group; header row; ruled item rows with a per-line total; receipt fields by business; the register (Net payable as `.ledger-total`, words, subtotal and discount line, error, Save with `aria-disabled` and a guard); the inline business-change confirm (only when lines or receipt fields hold text); saved state with Print invoice and New invoice, focus to the saved heading; a failed save keeps everything and focus stays on Save. Whole-rupee refusal keeps the figure and shows the reason beside it.

**T4 Preview placement.** The slip (unchanged) sits beside the form on desktop and below the saved bar on a phone; the markup around it only.

**T5 History.** One find row inside a `<form>` (Enter searches); ruled rows (number, business, date, total) as one 44 px button each; preview opens in place and scrolls to itself, Close returns focus to the row; search and page kept across open, close and print; pager top and bottom with the range; no raw template id in rows.

**T6 Products.** Business segments lead; compact form; ruled rows with a status word and a mark (`✓ Active`, `– Inactive`); the KI-12 line while editing an inactive product; 44 px actions.

**T7 CSS cleanup.** Remove obsolete `id-` page rules, scope everything, confirm `css-class-collisions`, check computed styles in the browser for leaks (`table-clarity.css`, `sales.css`), add the fenced slip-isolation block (call 2).

**T8 Verification.** Matrix of 390 and 1280, light and dark, normal and stress data; Tab-key focus; overflow and target measurements; print comparison before and after; `sw-precache`, `gen-module-facts`; docs; independent review; fixes.

## Review Focus

The slip is unchanged in layout and content (image comparison, frozen fixture). Dark theme never reaches paper. Whole-rupee rule intact. Duplicate invoice numbers still save. Save cannot double-submit. A failed save keeps everything typed and the same idempotency key on retry. The total is always visible and equals the saved total. History keeps its search and page across preview, close and print. Inactive products are marked with a word and a mark. Permission, owner-only and MFA unchanged. Long text never overflows. Every control is keyboard reachable with a visible ring. Both themes, both widths. Nothing removed.
