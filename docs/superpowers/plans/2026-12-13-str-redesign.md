# STR redesign: plan

**Goal:** the Dispensary Register look on STR (Transfers, Detail, Report, Zero Dispatch). Look and layout only; read-only module; behaviour, figures, rules, filters, search, per-person prefs, permissions and cost visibility unchanged.
**Branch:** `redesign/str` from `origin/main` (`f91289b`). Push to it only; never merge. **Spec:** `docs/superpowers/specs/2026-12-13-str-redesign-design.md`.
**Never touch:** `js/modules/str/domain/`, `data/api.js`, `data/inventory.js`, `supabase/`, `css/closing.css`, `js/modules/closing/`, `str_in_transit_lines` / `str_cost_by_code` shapes. Existing `str-*` tests stay green untouched.
**Ledger:** `.superpowers/sdd/2026-12-13-str-redesign/progress.md` (task-start, task-done, `Ruling: ... - cost if wrong`).
**Every task:** red test first (see it fail; for a fix, break the code once and see red), `node tools/sw-precache.mjs` if loaded files change, `npm run verify` exit 0 and read, commit with `git add -A . ':!.superpowers'` (message ends with the Co-Authored-By and Claude-Session lines), fetch, push, `git ls-remote origin redesign/str` equals local head.

## Tasks

- [ ] **T1 Guards.** `tests/unit/str-look.test.js` from `closing-look`/`inventory-look`: paper splitter, `ALLOWED = ['css/str.css']`, token guard (no literals, gradients, caps, pills, rem/px sizes). Wrap the `#str-print-root` block in `/* paper:begin print */ ... /* paper:end */`; pin with `tests/fixtures/str-paper-blocks.css`; pin `ui/print.js` by hash. Test the `printHead` text. Red: edit one print rule, see fail, restore.
- [ ] **T2 Stylesheet and shared parts.** Stage badge becomes `.status-word` (awaited plain, dispatched `is-attention`, received `is-ok`, marks kept); Difference cell on tokens (red short, green over, ▼ ▲ and word kept; even lines muted); notes `.note-info`; `[hidden]` rule; checkbox size; inset focus rings; hairline table base (no vertical lines, no zebra). Regex tests on the stylesheet text.
- [ ] **T3 Transfers and Received card.** Stage control as one segmented bar (the single bold element), chips and dates quiet, "To" field inside the card, ruled rows with `.status-word`; Received card on hairlines with `ledgerMoney`. Cost column only when `showCost`. Test: no cost text without permission. Screenshots, overflow check, critique.
- [ ] **T4 Detail.** Quiet header list, hairline supplier tables, plain scroll (nothing pinned), Product minimum width, Difference leads, grand total as `.ledger-total`. Print output unchanged.
- [ ] **T5 Report and column picker.** Same table; controls as one quiet block; picker and Hide 0-Dispatch checkboxes sized, focus ring visible, saved prefs still applied. Cost never offered without permission.
- [ ] **T6 Zero Dispatch.** Per-STR checkbox in a 44 px row, unchecked by default, only ticked STRs print; select all/none unchanged.
- [ ] **T7 Sweep.** Empty `ALLOWED`; grep markup before deleting any class; second-page leak check (scope with `:not(...)`).
- [ ] **T8 Matrix and close-out.** All pages x 390/1280 x light/dark x normal/stress; overflow detector proven by an injected broken row; real `:focus-visible` after Tab on tabs, chips, buttons, inputs, links in scroll boxes; fresh read-only code review of the whole branch; fix Critical/Important red then green; docs (`str.progress.md`, `CHANGELOG.md` with an honest "Still rough" and "stub-data shots, not a phone", `DESIGN_SYSTEM.md`, `str.md` if a rule's wording changed, handoff doc, `areas/dua.md` line); run `docs-consistency.test.js`; delete the plan workspace.

## Review Focus

(a) 9-digit quantity, long product name and long supplier name do not overflow or clip at 390. (b) Wide tables scroll inside their box; the page never scrolls sideways. (c) No cost anywhere without permission, on screen or on paper. (d) Difference and stage read without colour. (e) Paper byte-identical. (f) Column picker, filters and search work with saved per-person choices; checkboxes have a real size and focus ring. (g) Inventory's use of STR data unaffected.
