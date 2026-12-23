# Plan: typed dates become real dates, and the next session (written 23 Dec 2026, not started)

## Problem
`31/12/2026` typed or pasted into a cell is stored as text. `=A1<TODAY()` is then FALSE even for a past date, `=A1-TODAY()` is `#VALUE!`,
and sorting and number filters treat it as text. Date functions already read it (`workspace.formulas.md`, "A date argument").

## Proposed rules (owner to confirm before code)
1. `d/m/yyyy` (with `/`, `-` or `.`, one separator, day first) and `yyyy-mm-dd`, four-digit year, 1901 to 2199, real calendar date: stored as the date number.
2. Everything else stays text: two-digit or no year, time of day, impossible date, leading apostrophe.
3. The cell gets the `dd/mm/yyyy` format and keeps its other formatting. A date format already there is kept; any other number format is replaced.
4. Editing such a cell shows `dd/mm/yyyy`, never the number. A number with a time of day is shown as today.
5. Text dates already stored are NOT changed. No migration, no live data write.

## PR 1: typing and pasting (branch `workspace/typed-dates`)
Each task: failing test first, then code, then commit.

1. **One reader.** Move the text-date reading from `formulas/dates.js` to `formulas/serial.js` as `readDateText(text) -> serial | null`; `dates.js` uses it.
   Existing fixtures must pass unchanged.
2. **Typing** (`domain/cellInput.js`). `parseCellInput` gives `{ kind: 'value', value: serial, date: true }`. `editState(cell, style)` shows date text.
   `buildCellEdit` returns `set_cells`, or `[set_styles, set_cells]` when the sheet has no matching style (reuse `styleIds` from `toolbarOps.js`).
   Check that importing it makes no import cycle. `spreadsheet.js` has another `parseCellInput`: not the one the screen uses.
   Tests: `05/03/2026` gives 46086; `'05/03/2026`, `31/02/2026`, `5/3/26`, `31/12` stay text; a bold cell stays bold; editing and saving unchanged writes the same cell.
3. **Editor** (`ui/cellEditor.js`). Pass the style to `editState` (two places). Accept the two-operation save. It reads `r.results[0].result`:
   for a batch it must read the `set_cells` result, or a conflict would be reported as saved. Tests: conflict, no answer then retry, one Undo removes the edit (`history.js`).
4. **Paste** (`domain/clipboard.js`). Same rules; add the style operation once. Tests: pasting a column of dates adds one style; copy then paste of a date cell is unchanged.
5. **Docs and checks.** `workspace.design.md`, `workspace.formulas.md`, acceptance, progress, changelog. `npm run verify`, mutation check on a copy, 390 px browser check.

## Review focus
- A column mixing old text dates and new date numbers sorts and looks up wrongly (the case for PR 2).
- Fill-down from one date and from two dates: decide what it should give and test it.
- A text date that was never edited must not change just because the editor was opened.
- Two people adding the first date style at once could pick the same style id (the toolbar may have this risk already): check, do not assume.
- Barcodes, batch codes and leading zeros must stay exactly as typed.

## PR 2 (only if the owner wants it): "Convert to dates"
A toolbar action on the selected cells that turns text dates into date numbers, says how many it changed and skipped, and can be undone.

## After that: what is left of feature 6
Steps c, d, e, f and g are built. NOT built (the parser refuses them on 23 Dec): (a) other-sheet references (`Sheet2!A1`), (b) whole columns and rows
(`A:A`) and `%`. Also the function list with argument hints while typing, and matching-bracket highlight.

## Next session: paste this to start
> Continue the Workspace (Sheets) module of sysalmanyasin/Dua. Read the latest main, open PRs and CI, then
> `docs/superpowers/plans/2026-12-23-workspace-typed-dates.md` (from branch `docs/typed-dates-plan` if it is not on main), the last 10 entries of
> `workspace.progress.md`, `workspace.formulas.md` and section 3 of `workspace.session-prompt.md`. Run `npm ci` and `npm run verify`.
> Ask me to confirm the five proposed rules, then build PR 1 only. New branch from main; do not merge without my OK; no migration without asking;
> never say a check passed unless you ran it. Check early that you can push; if not, ask me for a short-lived token.
