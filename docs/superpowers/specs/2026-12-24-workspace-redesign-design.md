# Workspace redesign: design note (24 Dec 2026)

**Status: approved by the owner on 24 Dec 2026; built on this branch.** Branch `redesign/workspace`.

## Intent

The owner wants the whole Workspace module (document list, Notes, Sheets) redesigned, and a full screen view for Sheets. Stated preference: a sheet should feel like an Excel screen in WPS Spreadsheet.

## Goals
- A workbook opens full screen: the grid takes all the space not used by the sheet's own bars.
- List, Notes, Sheets and their dialogs use the shared Dispensary Register design system (`docs/modules/DESIGN_SYSTEM.md`).
- Works on a phone (390 px) and a desktop (1280 px), light and dark.
- Everything that works today still works.

## Non-goals
- No database, migration, RPC, permission or sharing change.
- No change to saving, autosave, conflicts, undo, formulas, CSV/Excel or print behaviour.
- Excel formula and formatting import (a later, separate piece of work).
- No new third-party code.

## Anti-goals
- A full screen that hides the way back, or the saved/unsent state.
- A look-alike ribbon with controls that do nothing.

## Approaches
1. **Full screen button only.** Small, low risk; the rest stays old. Not chosen.
2. **Full redesign, logic untouched.** Chosen by the owner.
3. **2 plus Excel formula and formatting import.** Closest to WPS; much bigger. Left for later.

## Design

Colours, type and radii come from `css/tokens.css`; no hard-coded values except the grid's deliberately light paper. The one bold element is the sheet's full screen layout with the selection total ruled off like a register total.

### Full screen
- The `/workspace/sheet` route is marked `fullScreen: true` in the manifest. The shell (a small Foundation change in `js/core/shell.js` and `css/shell.css`) then hides the app header, menu, crumb, sub-tabs and bottom bar, and restores them on leaving.
- `‹ Workspace` is always at top left.
- The red "Attendance is not being recorded" banner stays visible.
- The Saved / unsaved / sending word is worked out from the existing editor, sender and refresh states; how saving works does not change.
- A "Full screen" button also asks the browser to hide its own bars, where the browser allows it. It reads "Exit full screen" while on. Leaving the page exits.
- Height uses `100dvh`, with safe-area insets. The existing grid ResizeObserver handles resizing.

### Sheet, desktop
```
‹ Workspace  Stock list  Owner   Saved · Rename Refresh Full screen
[existing toolbar, one row, grouped; scrolls sideways if narrow]
C4 | fx  =SUM(C2:C3)
+---- grid (fills the rest) ----------------------------------+
Sheet1  Sheet2  +  Sheets                        Sum 1,240
```
- "Delete this workbook" moves into a "More" menu.
- The help sentence and "Updated ..." line move into the More menu and the top bar state.
- Banners (offline, waiting change, filter) sit between the formula bar and the grid and never cover cells.
- New: with two or more cells selected, the bottom right shows Sum, Average and Count of the calculated values (as in Excel: Count is every non-empty cell, Sum and Average use numbers only; hidden and filtered rows and hidden columns are left out). A pure function in `domain/`. On a phone they sit in the sheet tabs row.

### Sheet, phone
Top bar (back, title, More), formula bar, grid, sheet tabs, then the toolbar at the bottom edge. When the keyboard is up, the toolbar hides so the cell being typed stays visible.

### Document list
Page title with the double rule; one primary button (New workbook) and New note beside it; search; scope tabs; folder filter. Documents are one ruled list: a type mark with the word (Note, Sheet), title, owner, your role and edited time, and a "⋯" menu. Move to folder is there for everyone (folders are personal, including for shared documents); Archive and Delete stay owner only. In Trash the row has Restore. Remove the out-of-date sentence saying formulas and formatting are not available yet.

### Note
A writing column (max about 75 characters wide) on a white page, formatting toolbar stuck to the top, save state beside the title, Share and History as buttons, Archive and Delete under "⋯". Phone: toolbar stuck at the bottom.

### Dialogs
Same shared panel, restyled: 14 px radius, serif title, bottom sheet on a phone. Dialogs must sit above the full screen layout, and be visible in browser full screen (append inside the full screen root, or make the root the whole document).

## Testing
- All existing Workspace tests pass; tests that pin old markup are updated, not deleted.
- New: selection totals; shell hides and restores its bars; a CSS token test for `workspace.css` like the other modules have.
- Screenshots at 390 and 1280 px, light and dark, from a local rig with invented data. A real phone check is the owner's.

## Delivery
Three steps on one branch, each passing `npm run verify`: (1) full screen sheet, (2) list, (3) Notes and dialogs. A pull request; nothing is merged without the owner's word, since merging to `main` publishes the site. Update the design system and user guide notes.

## Left to the builder
Exact spacing, icon drawings, class names, and whether the old `--blue-50` alias can be removed.
