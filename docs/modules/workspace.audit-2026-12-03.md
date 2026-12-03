# Workspace re-audit, 3 Dec 2026 (in progress)

Plain English. Each line says how it was checked. "Read" means read in code or docs only; "ran" means executed. Nothing here
was run on a real phone or in a real browser: no browser could be installed in this session (the Playwright download host is
not reachable from the work machine). Everything that needs layout, touch or the real CSP is **not verified** and is listed
in the owner's checklist in `workspace.acceptance.md`.

## 1. Repo health (ran)
- `main` at `9eb2122`: CI, "pages build and deployment" and "Daily backup" runs all succeeded (GitHub API, 3 Dec 2026).
- `npm ci` then `npm run verify` at `9eb2122`: 235 test files, 4,203 tests passed; secrets check and vendor check passed.
- Docs said migration 1113 (and 1112) were "NOT applied". **Stale.** Live read-only check, 3 Dec 2026: registry 153 rows with
  versions 1100, 1101, 1102, 1110, 1111, 1112, 1113; the live `workspace_apply_one` body contains the structure guard and the
  freeze handling. Fixed in `workspace.next-session.md` and `workspace.progress.md`.

## 2. Database, read-only (ran against the live project)
- 51 `workspace_*` functions in `public`; 0 executable by `anon`; 0 without a pinned `search_path`.
- 0 `workspace_*` tables without row-level security.
- **Not done yet:** function-body hashes against the repo files (md5 with comments), registry-versus-files row by row,
  the security advisor. These are still to do.

## 3. Feature matrix (read: code search only; not checked in a browser)
| Feature | State | Where |
|---|---|---|
| Typing text, numbers, formulas in a cell | Built | `ui/cellEditor.js`, `domain/formulas/` |
| Click a cell while typing a formula | **Built 3 Dec** (PR #157) | `domain/pointMode.js` |
| Rename / delete a sheet from its tab | **Built 3 Dec** (this branch) | `ui/sheetTabs.js` |
| Add, rename, reorder, delete sheets (panel) | Built | `ui/sheetManager.js` |
| Insert/delete/resize rows and columns, freeze | Built | `ui/toolbar.js`, `domain/toolbarOps.js` |
| Formats (bold, italic, colours, wrap, number formats) | Built | `domain/toolbarOps.js` |
| Copy, cut, paste | Missing (no code for sheets) | feature 1 |
| Undo, redo | Missing | feature 2 |
| Fill handle, AutoSum | Missing | feature 3 |
| Sort, filter, hide | Missing; `sort_range`, `move_rows`, `move_cols`, `duplicate_sheet` answer "not available yet" in the database | feature 4 |
| CSV / XLSX import and export, print | Missing | feature 5 |
| More functions, other sheets, `%`, whole columns | Missing (11 functions, one sheet) | feature 6 |
| Find and replace, merge, conditional formats, validation, notes, charts | Missing | feature 7 |
| Offline store, live sync, conflicts panel | Missing | feature 8 |
| Accessibility pass | Partly (grid roles exist; row wrappers, live region missing) | feature 9 |

## 4. The owner's two bugs
- **1a** reproduced by reading the code: a click on a cell while editing always tried to save and move (`gridView.js`),
  so a reference could only be typed. Fixed on PR #157 with tests; real browser and phone **not** checked.
- **1b** the database accepts rename and delete for any sheet but the last. The tab had no gestures; the only way in was the
  Sheets button. Built on `workspace/sheet-tab-menu`. Details in `workspace.progress.md` (3 Dec). Not reproduced on a phone.

## 5. Bug hunt: not started
Huge paste, 10,000 rows, two tabs on one cell, Arabic/Urdu, 13-digit barcodes, dark mode and a 390 px screen all need a real
browser. They are the first things to do once one is available (the owner's phone, or a machine that can run the harness in
`docs/modules/workspace-browser-harness/`).

## 6. Docs audit (so far)
- Fixed: two "NOT applied" lines (1112, 1113).
- To do: `PROJECT_STATUS.md`, `README.md`, `ROADMAP.md`, `TESTING.md`, `TEST_ACCEPTANCE_MATRIX.md` current at each merge.
