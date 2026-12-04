# Manager module: Dispensary Register pass (design)

Date: 4 Dec 2026 · Branch: `redesign/dispensary-register` (module branch `redesign/manager`, merged back when done) · Parent design: `2026-12-03-dispensary-register-design.md`

## Intent

Manager is the owner's private workspace for people and money: staff, credit, salary, generic, incentive, petty cash, ledgers, Jazz Cash, attendance. It is the most register-like part of Dua, so it should be where the "Dispensary Register" look is clearest. The owner opens it mostly on the phone, often only to look, and sometimes at a desk to edit. It must be calm to read, exact about money, and never ambiguous about a sign.

## Goals

1. Every Manager page uses the shared foundation (tokens, page header with double rule, ledger tables, status tags) with no module-specific colours.
2. The four wide sheets (Staff Credit, Salary, Generic, Incentive) read well on a 390 px phone as grids, with a pinned name column. **Decided by the owner on 4 Dec: keep the grid on phones; no per-person card layout.**
3. Money is unambiguous: negative amounts on screen show as `(1,200)` in the danger colour; positive and zero in text colour; figures are monospaced and tabular.
4. Light and Dark both pass 4.5:1 for text and 3:1 for control edges, including disabled inputs inside grids.
5. Dashboard becomes a quiet register summary: one card style for every ledger.

## Non-goals

- No change to money rules, rates, rounding, permissions, RPCs, migrations or the data layer.
- No per-person phone layout for sheets (owner chose to keep grids).
- No new features, no hiding of pages, no change to what each page shows.
- Printed output (payslip, Reports print, Petty vouchers) is frozen: same layout on paper.

## Anti-goals (a failure even if the tests pass)

- Colour used to tell ledgers apart (the old teal / green / brown / purple cards).
- A change that moves a figure, label or button the owner knows by heart without a reason.
- A grid whose sticky name column hides the cell being edited, or a focus ring that is clipped by the scroll container.
- Any "−" character where a parenthesised negative is meant, or the other way round inside an input the owner types into.

## Constraints

- Plain JS modules, no build, CSP `script-src 'self'`; text from the database goes through the `html` tag (escaped).
- Edit only `css/manager.css`, `css/manager-dashboard.css`, the Manager UI files under `js/modules/manager/ui/`, and the shared money formatter in `js/shared/format.js` (Foundation, authorised).
- Keep existing class names (`mg-*`, `md-*`, `at-*`, `rpt-*`) so tests and print rules keep working; add new ones with the `mg-` / `md-` prefix.
- Module CSS uses tokens only: no hex colours, no `text-transform: uppercase`, no gradients.

## Approaches considered

- **A. Restyle in place (chosen).** Keep markup and class names; rewrite the two stylesheets onto the tokens; small markup edits only where a page needs a header, a tag or a formatter. Least risk to behaviour and to the 17 Manager test files; fully reversible per page.
- B. Rebuild each page's markup. Cleaner result, but touches logic-adjacent code in 6,600 lines and invites regressions in money screens. Rejected.
- C. Per-person phone cards for sheets. Better to edit on a phone, but the owner mostly looks and chose to keep grids. Deferred; the grid work does not block it later.

## Design decisions (my calls, for the owner to correct)

- **Dashboard:** keep the order (month, ledger cards, misc sections, working summary, inbox link, quick links). All ledger cards share one look: white card, Caladea title, hairline rule, a mono total. The total is red in parentheses when negative. "OPEN ↗" becomes a plain text link "Open". Section titles become sentence case Caladea (not tracked capitals).
- **Sheet grids:** keep full cell lines (you tab between cells), heavier rule under the heading, sticky `#` and name columns, totals row with a double rule above it, inputs right-aligned mono. Disabled inputs look like plain text (no box), so a locked cell reads as a printed figure.
- **Tag colours:** only `--ok`, `--danger`, `--attention` for balanced / short / needs filing.
- **Menu groups:** the default layout has People (Overview, Staff, Attendance), Pay (Salary, Generic, Incentive, Petty) and Ledgers (Credit, Inbox, Expenses, Jazz Cash, Misc, Reports). Left as is; the owner can rearrange in Tools.

## Order of work

1. A scratch fixture harness so the real Manager pages can be seen with made-up data (outside the repo; no sign-in, no network stubbing: only the module's data file is swapped for fixtures).
2. Shared pieces (money formatter, CSS token test).
3. Dashboard. 4. Sheet grids (Credit, Salary, Generic). 5. Incentive and Payslip (screen only). 6. Staff Registry and Staff notes. 7. Petty Cash. 8. Ledgers (Expenses, Jazz Cash, Misc, Tally). 9. Credit Inbox and Reports (screen only). 10. Attendance. 11. Close-out (docs, verify, push).

Each step: change, screenshot Light and Dark at 390 and 1280 px, critique, fix, `npm run verify`, commit.

## Open questions

None blocking. Defaults above stand unless the owner says otherwise.

## Risks

- Tests that pin Manager text or classes: keep class names; update a test only when the visible text changes, with a note in the commit.
- Sticky columns plus focus: checked by screenshot with a focused input in the last column.
- Fixture data can hide real-data problems (very long names, 40 staff, huge amounts): fixtures include these on purpose.
