# Workspace browser harness (throwaway, kept as text)

Why: jsdom has no layout and ignores CSS specificity, so it cannot show scrolling, paint order, `hidden` bugs or CSP
problems. A real Chromium found three bugs jsdom could not (role pill contrast, frozen header paint order, conflict
buttons always visible). Nothing here is part of the app. The files end in `.txt` so lint and prettier leave them alone.

What it does: serves the repo with the app's real Content Security Policy, loads the Sheets screen, and replaces
`data/workbooks.js` with a stub that uses the JS reference model (`domain/spreadsheet.js`) as the server. The stub builds a
3,101-row workbook with styles, about 1,900 formulas (a value per row, running totals, an error, a circular pair) and a frozen first row and column. It does not touch Supabase.

Run (from the repo root, in a scratch folder outside the repo):

1. `mkdir /tmp/harness && cd /tmp/harness`, then copy each file here and drop the `.txt` (`server.mjs.txt` becomes
   `server.mjs`, `drive.cjs.txt` becomes `drive.cjs`, and so on).
2. Playwright is installed globally in this environment (`/opt/npm-tools`), so use
   `NODE_PATH=/opt/npm-tools/node_modules` and set `CHROME` to a Chromium binary. `@sparticuz/chromium` on npm bundles one
   if no binary is present. Run with `--no-sandbox` as root (the scripts already do).
3. `cd /tmp/harness && DUA_ROOT=/path/to/repo NODE_PATH=/opt/npm-tools/node_modules CHROME=/path/to/chromium node drive.cjs`
   (the scripts start the server themselves; set `DUA_ROOT` in the environment they inherit).

Scripts: `drive.cjs` (errors, CSP, cell count for a long sheet, contrast, paint order of frozen headers, tap, scroll cost,
dark mode, landscape; screenshots to `/tmp/shots`), `keys.cjs` (arrow keys, Page Down, End), `edit.cjs` (edit a styled cell,
formula refusal, unsaved-draft guard), `conflict.cjs` (a real conflict and "Keep theirs"), `toolbar.cjs` (the toolbar with a real mouse and keyboard on desktop and touch on a 390 px phone: bold, drag a range, palette, fills, borders, number formats, insert, delete, width, keyboard ranges, dark mode), `toolbar2.cjs` (the 1113 controls: all 7 library fonts load and draw, decoration, wrap, frozen panes stay put while scrolling), `incell.cjs` (editing in the cell: desktop with a real mouse and keyboard and a 390 px phone with touch; found the 90 px textarea height and the box left read-only after a save), `entry.cjs` (Excel-like entry on a phone-sized screen: tap, tap again to type, Enter saves and moves down, moving saves, type to replace, 14 rows entered in a row keep the selected cell in view), `entry.cjs` (Excel-like entry on a 390 px screen with real taps and keys), `sheets.cjs` (sheet management on a 390 px phone screen: tab row, the Sheets panel, add / rename / move / delete with the real dialogs, Escape with a dialog on top of the panel, 20 sheets with 31-character names, sideways overflow, dark mode; found two bugs jsdom could not: Escape closed both panels, and the "Open" marker was white on white), `formulas.cjs` (about 1,900 formulas: results, `#DIV/0!`, `#CIRC!`, running totals, the bar, an edit that recalculates, scroll cost, and that no number is cut short).

Limits: desktop Chromium emulating a phone screen is not a phone (no soft keyboard, no real touch scrolling, a fast CPU).
The stub server is the model, not the database. Update `stub-workbooks.js` if the data-layer exports change.
