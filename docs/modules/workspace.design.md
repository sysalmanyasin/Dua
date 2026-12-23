# Dua Workspace — design for the parts not built yet

Written 19 Nov 2026 so a new session can continue without the original planning conversation. Approved by the owner on 18 Nov 2026 (decisions N-1 to N-17 in `workspace.md`). Notes (Phases 2–4) are built; this file covers **Phases 5–11**: Sheets, formulas, offline editing, synchronisation, attachments and acceptance. Where this file and `workspace.md` disagree, `workspace.md` and the code win, and this file should be corrected.

Tags: **[V]** verified in the repository or live project; **[A]** design choice; **[?]** not verified (open question).

## 1. Principles (do not trade these away)

1. Security before convenience. The database decides access (`workspace_role()`); buttons only hide things.
2. No silent data loss. Never overwrite a concurrent edit; keep the loser as a conflict. Never delete unsent work without telling the person.
3. Local-first editing with a durable outbox; Realtime is a nudge, never the only way to sync.
4. No `eval` and no `new Function` anywhere; formulas are parsed into a tree and evaluated by our own code.
5. No runtime CDN; third-party code is vendored and hash-checked (decision D-43).
6. Small, reviewable increments; each phase has a gate (tests pass in CI, acceptance criteria met, owner says go).
7. Do not touch other modules or existing migrations. Foundation files only through the approved requests (section 10).

## 2. Limits (owner decision N-9)

20 sheets per workbook · 10,000 rows × 100 columns per sheet · 50,000 non-empty cells per workbook · formula length 1,000 characters · string cell 32,767 characters · CSV import 5 MB · note revision 256 KB · attachments 10 MB each, 20 per document · 50 members per document. Allowed attachment types: PDF, PNG, JPEG, WebP, TXT, CSV, DOCX, XLSX; download only (no inline preview, which avoids a CSP change).

## 3. Sheets storage (Phase 5, migration `1102`)

**Decision (N-8): hybrid.** The cell table is the current truth; an append-only operation log gives ordering, idempotency and history; snapshots give restore points. Rejected: one JSON blob per workbook (rewrites everything per edit, no per-cell conflicts), log-only (slow to open, hard to test), snapshot-plus-log without a cell table (cannot query or page cells).

**Stable row and column ids.** Cells are keyed by `(sheet_id, row_id, col_id)`; ids are integers that are never reused. *As built (1102):* ids are **chosen by the client**, not counted by the server, so a row created offline can be edited before it reaches the server. A new sheet starts with rows 1–100 and columns 1–26 (ids 1–999 are reserved for that first grid); every id a client creates is **1000 or more** (use random 31-bit integers). The server rejects an id already in the sheet or used before. There are no `next_row_id` / `next_col_id` columns. Each sheet stores the visible order as arrays `row_order int[]` and `col_order int[]`. Inserting, deleting or moving rows or columns changes only those arrays; a cell edit made offline against `(row_id 17, col_id 3)` stays valid when someone inserts a row above it. Operations are **anchor-based** ("insert two rows after row_id 17"), never index-based, so no operational transformation is needed. Formulas keep A1 text; structural operations carry the rewritten formulas in the same batch (the browser shifts references; the server only stores). Deleting a referenced row turns the reference into `#REF!`.

Tables (all with RLS, SELECT-only grants, every write through a function; follow `1100`/`1101` for style):

| Table | Columns (types) | Notes |
|---|---|---|
| `workspace_sheets` | `id uuid pk`, `document_id fk`, `name text 1–31`, `position int`, `row_order int[]`, `col_order int[]`, `next_row_id int`, `next_col_id int`, `row_sizes jsonb`, `col_sizes jsonb`, `frozen_rows int`, `frozen_cols int`, `created_at`, `deleted_at` | unique `(document_id, lower(name)) where deleted_at is null`; checks `cardinality(row_order) <= 10000`, `cardinality(col_order) <= 100` |
| `workspace_cells` *(as built: a cleared cell, or a cell of a deleted row or column, stays as an empty marker row with its `last_seq`; markers are not counted and are hidden from browsers by the read policy)* | `sheet_id fk`, `row_id int`, `col_id int`, **pk of the three**, `value jsonb` (number, string or boolean; null for empty or formula), `formula text <= 1000`, `style_id int`, `last_seq bigint`, `updated_by` | not both value and formula; index `(sheet_id, last_seq)` for delta pulls; **computed results are never stored** |
| `workspace_sheet_styles` | `sheet_id`, `style_id int`, `style jsonb`, pk both | validated by a `workspace_style_valid` function (whitelisted keys: weight, size 8–72, colours `#rrggbb`, borders, alignment, number format) |
| `workspace_operations` | `document_id fk`, `seq bigint` (pk with document), `op_id uuid`, unique `(document_id, op_id)`, `device_id`, `actor_user`, `op_type`, `base_seq`, `payload jsonb <= 256 KB`, `status` (applied, conflict, rejected), `result jsonb`, `applied_at` | append-only trigger (copy `activity_log_immutable`); `op_type` ∈ set_cells, set_style, insert_rows, delete_rows, move_rows, insert_cols, delete_cols, move_cols, resize, add_sheet, rename_sheet, delete_sheet, reorder_sheets, duplicate_sheet, sort_range, restore_snapshot |
| `workspace_sheet_revisions` | `id`, `document_id`, `seq`, `kind` (checkpoint, manual, pre_restore), `label`, `snapshot jsonb <= 8 MB`, `bytes`, `created_by`, `created_at` | immutable; auto-checkpoint every 200 applied operations or 24 h of activity; keep last 20 automatic + all manual + one per day for 30 days; operations older than 90 days that precede the oldest kept snapshot may be pruned by a maintenance function |
| `workspace_conflicts` | already exists (`1101`) | kinds `cell`, `target_deleted`, `structure` are already allowed by its check |

Also in `1102`: add `alter function … set search_path = public` for the four trigger-guard functions (Supabase advisor follow-up) and drop nothing.

Functions (each re-checks `workspace_role()` and takes an idempotency key where it writes): `workspace_apply_ops(p_doc, p_ops jsonb)` (≤ 200 operations in one transaction), `workspace_pull(p_doc, p_since_seq, p_limit)`, `workspace_load_sheet(p_sheet, p_cursor)` (paged cells), `workspace_snapshot_create`, `workspace_sheet_restore` (**owner only**; writes a `pre_restore` snapshot, then a `restore_snapshot` operation that stamps all touched cells with a new `last_seq`). Roles: owner and editor write; viewers read; only the owner restores (matrix in `workspace.md` §5). Archived workbooks are read-only. Workbook rename reuses `workspace_document_rename`.

## 4. Applying operations (`workspace_apply_ops`)

One transaction per batch:

1. Lock the document row (`for update`) — this serialises writers per document and gives the next `seq`.
2. Role check (owner or editor, not archived, not deleted); otherwise return `rejected` for every operation without touching data.
3. For each operation in order: if `(document_id, op_id)` exists, return its **stored** result (`duplicate`); else validate shape and limits (`rejected_invalid`); then apply:
   - `set_cells`: per cell compare `cell.last_seq` with the cell's `base_seq`. If `last_seq <= base_seq`, or the stored content already equals the incoming content, write it with the new `last_seq`. Otherwise it is a **cell conflict**: nothing is written for that cell and a `workspace_conflicts` row records server and local content. Different cells never conflict.
   - Structural operations apply to the order arrays using anchors; a deleted anchor is a `structure` conflict. Operations aimed at a deleted sheet, row or column are `target_deleted` conflicts (the local content is kept).
4. Insert the operation with its status and result and the next `seq`; set `documents.head_version`.
5. Return `{ results: [{ operation_id, status, seq, conflict_id? }], head_seq }`; create a snapshot when due.

A workbook restored while someone is offline turns that person's stale edits to restored cells into conflicts, not silent losses (the restore stamps cells with a new `last_seq`).

## 4a. Operation payload reference (as built in `1102_workspace_sheets.sql`)

Send operations with `workspace_apply_ops(p_doc, p_ops, p_device)`; `p_ops` is a list of at most 200 `{ operation_id (uuid), operation_type, payload }`. The answer is `{ results: [...], head_seq }`; each result has `operation_id`, `seq`, `status` and details. `status` is one of **applied**, **conflict** (nothing, or only some cells, written; `conflicts` lists them), **rejected** (invalid; `reason` is plain English; nothing written, but the operation still takes a seq) or **duplicate** (the operation id was seen before; `original_status` and the stored `result` are returned and nothing changes). Operations that are not valid envelopes (bad id, unknown type, empty or oversize list) refuse the **whole** call before anything is written. A cell edit names `base_seq`: the seq of the browser's view when it made the edit (the browser's last synced seq is correct for every cell; put it once on the operation, or per cell to override).

| `operation_type` | `payload` | Notes |
|---|---|---|
| `add_sheet` | `{ sheet_id (uuid, chosen by the client), name }` | at most 20 live sheets; name 1–31 characters, unique (any case) |
| `rename_sheet` | `{ sheet_id, name }` | |
| `delete_sheet` | `{ sheet_id }` | soft; the last sheet cannot be deleted; its cells stay for restore |
| `reorder_sheets` | `{ order: [sheet_id, …] }` | must list every live sheet exactly once |
| `set_styles` | `{ sheet_id, styles: [{ style_id 1–10000, style }] }` | at most 200 per operation, 500 per sheet; style keys: `weight` (normal, bold), `size` 8–72, `color`/`bg` `#rrggbb`, `halign`, `valign`, `borders` {top,right,bottom,left: thin, medium, thick}, `numfmt` {type: general, number, currency, percent, date; decimals 0–10; currency `XXX`; pattern `dd/mm/yyyy`, `yyyy-mm-dd`, `dd mmm yyyy`} |
| `set_cells` | `{ sheet_id, base_seq, cells: [{ r, c, value \| formula, style_id, base_seq? }] }` | 1–5000 cells; `r`, `c` are row and column **ids**; sets the **whole** cell (include the current `style_id` when editing a value, and the current value when changing a style); `value` is a number, text (≤ 32,767 characters) or true/false; `formula` starts with `=` and is ≤ 1,000 characters; neither value nor formula nor style = clear |
| `insert_rows` / `insert_cols` | `{ sheet_id, after (id or null = at the start), ids: [new ids ≥ 1000] }` | 1–1000 ids; at most 10,000 rows / 100 columns; an `after` that no longer exists is a `structure` conflict |
| `delete_rows` / `delete_cols` | `{ sheet_id, ids: […] }` | cells are blanked, ids are never reused; deleting something already gone is harmless; at least one row and column must remain |
| `resize` | `{ sheet_id, rows: { "<id>": 10–2000 \| null }, cols: { … } }` | last writer wins (layout, not content); ids that no longer exist are ignored |
| `move_rows`, `move_cols`, `duplicate_sheet`, `sort_range` | — | allowed by the log's check but **not implemented yet**: answered `rejected` |

Reading: `workspace_workbook_open(doc)` (sheets with `row_order`, `col_order`, sizes, and the workbook's `head_version`), `workspace_load_sheet(sheet, after_row, after_col, limit)` (non-empty cells in (row, column) order, 5,000 per page by default), styles from the table `workspace_sheet_styles`, `workspace_pull(doc, since_seq, limit)` (operations that changed something, with only the cells that were really written for a partly conflicted operation). After loading all pages of a sheet, pull from the `head_version` you opened at, and apply what comes back, to close the gap while you were paging. Restore points: `workspace_snapshot_create`, `workspace_snapshot_list`, `workspace_sheet_restore` (owner only, writes a new state, stamps every restored cell with the new seq). A restore point is taken automatically every 200 operations.

## 5. Offline and synchronisation (Phases 8 and 9)

Local store: one IndexedDB database `dua-workspace`, every row tagged with `user_id`: `docs` (metadata, last known version, role, offline flag), `notes`, `cells` (sparse per sheet), `outbox`, `conflicts`, `meta` (user id, device id, last sync). A document is written locally **before the screen says Saved**. If IndexedDB is unavailable the app says so and refuses offline saving. Reuse the shape of `js/modules/audit/data/outboxStore.js` and eBill's "persist before acknowledging" rule [V].

Operation envelope (also the shape sent to the server): `operation_id`, `document_id`, `user_id` (informational; the server uses `auth.uid()`), `device_id`, `operation_type`, `base_version`, `payload`, `created_at`, `status` (pending, sending, applied, conflict, rejected_permission, rejected_deleted, rejected_invalid). Per-document first-in-first-out. Typing is coalesced (one pending operation per cell or note within 2 s) but a coalesced operation is stored before it is sent.

Client loop (on `online`, app start, a Realtime nudge, and every 60 s): **push** (≤ 200 operations or 256 KB) → handle results → **pull** (`workspace_pull(since_seq)`), apply to the local copy, rebase remaining pending operations (cell operations need no transformation thanks to stable ids). Retry with exponential back-off 2 s → 5 min plus jitter. An operation is deleted locally only after the server confirmed it. The note path already follows this: see `domain/autosave.js` (same operation id resent until answered).

| Case | Behaviour |
|---|---|
| Network lost mid-upload | the same operation ids are resent; the server returns the stored outcome |
| Duplicate delivery | `(document_id, op_id)` is unique; the stored result is replayed |
| Permission revoked while offline | `rejected_permission`; the document moves to a **Recovery** area: unsent operations kept, document read-only, banner "You no longer have access", button to export unsent changes (JSON/CSV/text) |
| Document deleted or archived | `rejected_deleted`; same Recovery handling |
| Account switch on one device | local rows carry `user_id`; another user's data is never shown; wiped only through the sign-out gate |
| Different cells edited concurrently | both apply |
| Same cell edited concurrently | first to arrive wins; the second becomes a conflict the person resolves |
| Note edited by two people | `base_version` mismatch → conflict row (built); Phase 9 adds block-level merge and Compare |

Conflict screens (Phase 9): notes use a three-way merge by top-level block id (ancestor, server, mine) — if blocks changed on only one side, merge automatically and save a `merge` revision, otherwise open **Compare** with Keep mine / Keep theirs / Keep both. Sheets get a **Conflicts** panel listing cells (label like `C7`, their value, my value) with per-cell and bulk Keep mine / Keep theirs; "Keep mine" re-sends with the current `base_seq`. A badge on the document list and a warning in the status pill show open conflicts. **Never choose automatically for the same cell or block.** (Block ids already exist: `domain/editorModel.js` keeps and de-duplicates them.)

Realtime (Phase 9): publish only `workspace_documents` head changes (payload `(id, head_version)`); on a nudge the client pulls. Needs a migration adding the table to the `supabase_realtime` publication and, **if a browser prototype shows it is needed**, `wss://*.supabase.co` in the CSP `connect-src` (Foundation). Realtime: the Closing module (migration `0217`) already adds a table to the `supabase_realtime` publication and `supabase/tests/run.sh` creates an empty publication for CI [V, 19 Nov 2026], so the publication mechanism exists; Workspace itself does not use it yet. If it fails, the 60 s poll still works. Whether Supabase stops delivering to a user the moment a membership row is deleted is unverified [?]; the design never depends on it.

Sign-out (Foundation request M-3, approved, not built): add `js/core/cleanup.js` with `onSignOut(fn)`; `signOut()` awaits the hooks (5 s timeout each, with an explicit "discard and sign out") before `auth.signOut()`. The Workspace hook: outbox empty → delete the whole local database; pending operations and online → sync first, then delete; pending operations and offline → **block sign-out** with *Export unsent changes*, *Stay signed in* or *Discard and sign out*. Never silent deletion. Owner decision N-6: offline copies of **shared** documents are opt-in per document, with a seven-day offline window after the last online check; N-7: wipe on sign-out, not "keep encrypted on the device". Also needed (M-2): add `workspace.use` to `KEPT` in `js/core/offlineContext.js` [V: today only `ebill.use` is kept] so Workspace can start offline; and register the service worker for Workspace (today only Emergency Billing registers it) [V].

## 6. Formula engine (Phase 6, pure code in `domain/formulas/`)

`lexer.js` → `parser.js` (tree) → `evaluator.js` with `functions.js` and `dependencies.js`. Functions: `SUM AVERAGE MIN MAX COUNT COUNTA IF AND OR ROUND ABS CONCAT`. Operators: `+ - * / ^ &`, comparisons `= <> < > <= >=`, unary minus. References: `A1` and `A1:B9`, **same sheet only** (cross-sheet references are deferred, decision N-10). Errors as values, never thrown: `#REF! #VALUE! #DIV/0! #NAME? #CIRC!`. Circular reference detection (direct, indirect, through ranges). Dependency graph with incremental recalculation. Row and column insert/delete must rewrite references (and turn deleted ones into `#REF!`). Numbers: JavaScript doubles with a documented rounding rule for `ROUND` (half away from zero); text/number coercion rules written down in the module's brief before coding. Tests: fixture file of formula cases (invented numbers), a fuzz test (random input never throws and never reaches `eval`), ESLint already bans `eval`/`new Function`. HyperFormula was rejected: GPL-3.0-only (checked in the npm registry) and the repository has no LICENSE file [V].

## 7. Grid, formatting, sort, filter, CSV (Phases 5 and 7)

Custom DOM-virtualised grid (no Tabulator: it is a data-table library; stable ids, per-cell styles and formula references fit poorly). Needs selection and range selection, copy and paste (tab/newline text), row and column insert/delete/resize, keyboard navigation, an ARIA `grid` pattern, and a phone-friendly editing mode. This is the largest and riskiest piece (accessibility and touch). **Fallback if it proves too costly on real phones:** a read-mostly grid with an edit bar for the active cell. Styles are stored once per sheet and referenced by id; formats: weight, size, text and background colour, borders, alignment, number format (general, fixed decimals, currency, percent, date). Sort and filter are view-only unless the person chooses **Sort range**, which is an operation. CSV import with preview, validation, UTF-8/BOM, commas, quotes and line breaks (RFC 4180 parser, 5 MB cap); CSV export must say that CSV keeps only values: no sheets, formatting or live formulas. Out of scope for v1: XLSX, macros, pivot tables, charts, external data, full Excel compatibility, character-level co-editing, cross-sheet references.

## 8. Attachments (Phase 10, migration `1104`)

Private bucket `workspace-attachments` (not the `imports` bucket; no bucket exists in the repository and no Storage code at all [V]); object path `<document_id>/<attachment_id>/<safe_name>`; `workspace_attachments` table (`id`, `document_id`, `object_path` unique, `original_name`, `safe_name` `[a-z0-9._-]` ≤ 80, `mime`, `size_bytes` ≤ 10 MB, `sha256`, `status` pending/ready/deleted, `uploaded_by`, `created_at`, `committed_at`, `deleted_at`). Flow: `workspace_attachment_begin` (editor or owner; validates type, size, count; inserts pending) → upload with the person's own session (Storage policy allows only paths of a document they can write **and** a matching pending row) → `workspace_attachment_commit` (checks the object exists with the declared size) → `workspace_attachment_sign_download` (reader only; signed URL valid 60 s; downloaded by navigation so no CSP change). Cleanup: `pg_cron` calls Edge Function `workspace-storage-cleanup` (service role inside the function only) to remove pending rows older than 24 h and their objects, and objects of purged documents. Attachments are never cached offline in v1. The database test harness has no `storage` schema [V]: ask Foundation (M-7) for a stub in `supabase/tests/stub_auth.sql` or put one inside the Workspace test file. New Edge Function folders need one line in the Deno loop of `.github/workflows/ci.yml`.

## 9. Phases still to do

| Phase | Scope | Files | Database | Gate |
|---|---|---|---|---|
| 1 (open) | Browser prototypes in a **throwaway** copy, not the repo: CSP behaviour, `wss:`, grid scrolling on a real phone | none | none | owner approves findings |
| **5** | Workbooks and grid: sheets, cells, styles, operations, snapshots, `workspace_apply_ops` (online first), stable-id structural operations, grid with selection, copy/paste, resize, keyboard | `1102_workspace_sheets.sql` and test; `domain/spreadsheet.js`; `data/workbooks.js`; `ui/sheets.js`, `ui/workbook.js`; routes `/workspace/sheet` (+ home enable "New workbook") | yes | DB tests for every row of the permission matrix; parity test of JS reference model vs SQL (same operation sequences give same results); scrolling 10,000 × 100 smooth on a real phone; keyboard and touch work |
| 6 | Formula engine (pure code) | `domain/formulas/*` and fixtures | none | all fixtures and fuzz pass; no `eval` |
| 7 | Formatting, sort/filter, CSV | `domain/formatting.js`, `domain/csv.js`, UI | small (style validation function) | CSV edge-case suite; formats match fixtures |
| 8 | IndexedDB local store, outbox, offline create/edit, sign-out hook wiring, service worker registration | `data/localStore.js`, `data/outbox.js`, `data/cleanup.js`, `ui/recovery.js`; Foundation: M-2, M-3, M-6 | none | `fake-indexeddb` tests; kill-tab and reload test; real phone in aeroplane mode |
| 9 | Synchronisation and conflicts: pull, resolve, merge and Compare screens, Realtime nudge | `1103_workspace_sync.sql`, `domain/conflicts.js`, `ui/conflicts.js`; Foundation: CSP if needed (M-4) | yes | concurrency DB tests; two-device manual test; polling-only fallback works |
| 10 | Attachments | `1104_workspace_attachments.sql`, `data/attachments.js`, Edge Function; Foundation: M-5, M-7, CI line | yes | Storage policy tests; type, size, limit tests; revoked-access download refused |
| 11 | Integration, security review of every policy and function, full regression, accessibility pass, low-end-phone tests | docs | none | all green in CI; owner phone try-out; owner marks Accepted |

Kill switch at any time: the `modules_disabled` setting. Database rollback is fix-forward with a new migration in 1100–1199 (never edit an applied migration).

## 10. Foundation requests (approved by the owner acting as Foundation on 18 Nov 2026)

| # | Request | State |
|---|---|---|
| M-1 | Range 1100–1199; Invoice Desk range recorded; registry kept by hand with repo numbers | done |
| M-2 | `workspace.use` in `KEPT` (`js/core/offlineContext.js`) | open, Phase 8 |
| M-3 | Sign-out cleanup hook (`js/core/cleanup.js`, `signOut()` awaits hooks) | open, Phase 8 (also solves Audit's AUD-9) |
| M-4 | CSP `wss://*.supabase.co` only if a prototype proves it is needed; Realtime publication | open, Phase 9 |
| M-5 | Private bucket `workspace-attachments` | open, Phase 10 |
| M-6 | Precache list regenerated | done in Phase 4; registering the worker for Workspace is Phase 8 |
| M-7 | `storage` stub for DB tests | open, Phase 10 |
| M-8 | ProseMirror vendored bundle | done in Phase 4 |
| M-9 | Formatting baseline; new Edge Function in the CI loop | baseline done; CI line open, Phase 10 |
| M-10 | Database security design sign-off | done |
| **new, not requested** | Router: a route with an id segment (shareable links) | optional; D-44 |

## 11. Main risks still open

| Risk | Severity | Mitigation |
|---|---|---|
| Sync or conflict bug loses or overwrites data | high | server never overwrites a stale base; conflicts stored; outbox kept until confirmed; parity tests between a JS model and the SQL; two-device manual test |
| A policy mistake exposes another person's document | high | one decision function; every table tested directly with every role; policy review in Phase 11; no admin override |
| Private data left on a shared phone | high | sign-out hook; opt-in offline for shared documents |
| Custom grid weak on phones or for accessibility | medium | real-device checks every phase; ARIA grid; fallback grid |
| Formula edge cases | medium | fixtures, fuzz, small function set, errors as values |
| Free-plan limits (database size, Storage egress, Realtime connections) | medium | hard limits in section 2; snapshot retention and operation pruning; check quotas before Phases 9 and 10 (OD-7) |
| CSP blocks the Realtime WebSocket | medium | prototype first; polling-only fallback |

## 12. Owner decisions still open or to confirm

- Phase 1 browser prototype results (CSP, `wss:`, grid on a phone) before Phases 5 and 9.
- Whether to ask Foundation for the router change (shareable links to notes and workbooks).
- Whether editors may rename documents (today owner only, per the approved matrix).
- Whether to build the break-glass reassignment for documents whose owner is disabled (approved in principle, N-4; not built).
- Who gets `workspace.use` and `workspace.create` first.

## Copy, cut and paste (feature 1, 3 Dec 2026)

Code: `domain/clipboard.js` (pure rules), `ui/clipboardControl.js` (keys, buttons, the browser clipboard), `moveRefs` in
`domain/formulas/rewrite.js`. Tests: `workspace-clipboard.test.js` (rules, against the JS reference model),
`workspace-clipboard-ui.test.js` (the screen). No database change: a paste is ordinary `set_cells` operations (and `set_styles`
for formats a sheet does not have yet), so the database judges every cell as before.

**Two kinds of paste.** The page remembers what was last copied or cut from a sheet (formulas, results, formats). When the text
on the system clipboard is the same as the text that copy put there, the page's own copy is used (formulas and formats kept).
Any other text is treated as coming from outside (Excel, Google Sheets, a text file): rows by line break, cells by tab, a cell with
a tab, line break or quote is wrapped in quotes with the quote doubled. Each outside cell is read as if typed: `42` is a number,
`00123` and `1,200` stay text, `TRUE` is a boolean, `=A1+1` is a formula (not translated, it is just text from outside), and an
unreadable `=...` is kept as text and counted in the message. A 13-digit barcode stays a number only if it fits 15 digits, as when typed.

**Copy** keeps each cell's value or formula text, its calculated result, and its format. **Paste** writes the whole state of every
target cell (value or formula, and format), so a blank in the copy clears the target. A copied formula's references move by the
distance pasted (`translateFormula`: `=A1+B1` copied one row down is `=A2+B2`; `$` parts stay; off the sheet is `#REF!`). One copied
cell, or a block that divides the selection evenly, fills the whole selection. Cells whose new state equals the old are not sent.
**Paste special:** values only (a formula becomes its result; an error becomes its text, e.g. `#DIV/0!`; the target keeps its format)
or formats only (the target keeps its content). Pasting text from outside keeps the target cell's own format.

**Cut is a move, inside one sheet.** The cells (and their formats) go to the new place, the old place is emptied, and every
formula on the sheet that pointed at a moved cell now points at its new place (`moveRefs`; a range follows only when all of it
moved; a moved formula keeps pointing at the same cells, except cells moved with it). Cutting to another sheet is refused with
the way to do it (copy, paste, clear). The clip is spent after one cut-paste. Esc forgets the frame and the cut.

**Limits.** A paste is refused whole, never half written: past the last row or column (the message says how many rows and columns
are missing; inserting them first is the way), over 20,000 cells (the format limit), over 50,000 filled cells in the sheet, a text
cell over 32,767 characters, more than 500 formats on the sheet. The cells go in operations of at most 2,000 (the database allows
5,000), at most 10 operations for 20,000 cells (the database allows 200). If a later operation fails the screen says that part of the
paste was made (the existing "partial" message). **Not yet:** pasting past the end of the sheet by adding rows; cut across sheets;
the system clipboard's rich (HTML) format, so colours do not travel to or from other apps, only text does.

**Screen.** Ctrl or Cmd + C, X, V on the grid (the browser's copy, cut and paste events, no permission needed); Ctrl+Shift+V pastes
values; typing in the cell box leaves the keys to the browser. The toolbar has Copy, Cut, Paste and Paste special for a phone; the
Paste button asks the browser to read the clipboard (the browser may ask first) and falls back to the page's own copy, saying so.
Copy works for a viewer; cut and paste need edit rights. A frame in the accent colour marks the copied cells on their sheet.

## Undo and redo (feature 2, part 1: cells, formats, sizes, freeze, sheet names; 3 Dec 2026)

Code: `domain/history.js` (pure rules), `ui/undoHistory.js` (the recorder around the operation sender), the Undo and Redo buttons in
`ui/toolbar.js`, `stepHistory` in `ui/sheet.js`. Tests: `workspace-undo-domain.test.js` (against the JS reference model),
`workspace-undo-ui.test.js` (the screen). No database change in this part.

**How.** Every change goes through the operation sender. Just before it is queued, the recorder writes down what it is about to
overwrite (each cell's value, formula and format; the old size; the old name...). When the database answers, only what was really
written is kept (a cell the database refused is not). **Undo** sends those old states as ordinary operations through the same
`runBatch` as any change, so it gets the same checks, the same waiting rules and the same retry with the SAME operation id. The
recorder sees that undo's own overwrite and turns it into the redo entry. A new change empties redo. Up to 100 steps and 200,000
remembered cells per person, per open screen (leaving the screen, or reloading, forgets them: nothing is stored).

**Never overwriting somebody else.** Every cell of an undo carries its own `base_seq` = the seq of the operation that last wrote
that cell for this person. If anybody else wrote the cell after that, the database refuses just that cell as a normal conflict (and
records it), writes the other cells, and the screen says how much was done (the existing "part of it" message). The refused cell
stays as the other person left it. If the person has since changed the same cell again (and undone that again), the older entries
are moved on (`rebase`): an entry whose own write was the one just reversed now expects the seq of the reversing write, so a
person's own undo is never mistaken for somebody else's change.

**What is undoable:** typing, clearing, formats, paste, cut-and-paste, resize, freeze, renaming, adding and moving a sheet (undo of
"add a sheet" removes it; that step cannot then be redone). **What is not, yet, and ends the history** (the message says so):
inserting or deleting rows or columns, deleting a sheet. Undoing those needs the database to bring ids and sheets back; that is
part 2 of this feature and needs a new migration (plan: operations that revive the ids of deleted rows and columns, and restore a
deleted sheet, both checked against name and limit rules). A formula undone after rows or columns changed is refused by the
existing structure check, which is correct (it would point at other cells).

**Keys and buttons.** Ctrl or Cmd + Z, Ctrl+Y, Ctrl+Shift+Z on the grid (typing in a cell box keeps the browser's own text undo);
Undo and Redo buttons in the toolbar, whose hover text names the step ("Undo a change to 4 cells"). A viewer has no undo.
Undo while text is being typed saves or refuses that text first. If the step cannot start (a change is still waiting to be sent),
it stays on the stack.

## Undo and redo, part 2: rows, columns and sheets (migration 1114, applied to the live database on 4 Dec 2026)

Database (`supabase/migrations/1114_workspace_undo_structure.sql`, tests `supabase/tests/1114_workspace_undo_structure_test.sql`, 52 checks,
plus two cases in the parity fixture that the real database and the JS model both answer the same):
- **`workspace_sheets.deleted_rows` and `deleted_cols`:** the ids taken out of a sheet are remembered. Only those ids can come back, and
  `insert_rows` and `insert_cols` now also refuse them (before, only ids that had cells were refused). Rows deleted before the
  migration were not remembered and cannot be restored.
- **`restore_rows` and `restore_cols`:** payload `{ sheet_id, base_seq, items: [{ id, after }] }`; ids go back after the id they followed (`after: null` = the
  top), in the order given, under the same structure guard as insert and delete (a `base_seq` older than the last layout change is a
  structure conflict and nothing changes; so is an anchor that is not in the sheet). Limits 10,000 rows and 100 columns.
- **`delete_rows` and `delete_cols` accept `only_if_blank: true`:** refused as a conflict, changing nothing, if any cell in those rows or columns has a value, formula or
  format. This is how "undo an insert" can never remove somebody's typing.
- **`restore_sheet`:** brings a deleted sheet back with its cells if its name is still free (ignoring capitals), the workbook has fewer
  than 20 sheets, and the 50,000 filled cell limit holds.
- Same hygiene as before: both functions are replaced with their 1113 text plus the change, `search_path = public, pg_temp`, no new grants.

Screen (`domain/history.js`, `ui/undoHistory.js`): undo of "insert rows or columns" is `delete_*` with `only_if_blank`; undo of "delete rows or
columns" is `restore_*` and then the cells that were in them and the formulas that had been rewritten, all in ONE batch, structure first (so the cells have somewhere
to go, and a stale formula is refused by the existing structure check). Undo of "delete a sheet" is `restore_sheet`; redo of everything is
the same code, because the recorder records what an undo overwrites. Before an undo or redo that changes rows, columns or sheets, the screen reads the latest
changes first, so it checks against what is really there. One narrow gap: if somebody types into the inserted rows between that read and the
database receiving the undo, the database refuses the delete (nothing is lost) but the formulas that were put back in the same batch are
refused too only when the layout also changed; otherwise they are written. Closing this fully would need a batch that stops at the first refusal.

Not tested (too big to build in a test): the 50,000 filled cell check of `restore_sheet`, and the 10,000 row and 100 column limits of `restore_rows` and `restore_cols`
(the text of both checks is the same as for insert and add).

## Deleting a workbook, archiving and the Trash (4 Dec 2026)

Code: `ui/home.js` (the list), `ui/sheet.js` (`deleteWorkbook`). Tests: `workspace-home-actions.test.js`, `workspace-sheet-delete-workbook.test.js`.
No database change: `workspace_document_state` (migration 1100) already had `archive`, `unarchive`, `delete` and `undelete`, owner only; the screen simply never offered them
for a workbook, and the list never offered a way back from the Trash.

- **In the list** each document the person owns shows **Archive** (or **Unarchive**) and **Delete**; in the Trash tab it shows **Restore** instead. Someone a document is shared with sees none of these.
- **Delete** asks first (what it is, that people it is shared with can no longer open it, that it can be brought back from the Trash tab or with Undo), then sends `delete`
  with a new operation key each time. The row leaves the list and a message with **Undo** (`undelete`) appears. Archive needs no question (nothing is lost) and also offers Undo.
- **Inside a workbook** the owner has "Delete this workbook" at the bottom. It says how many sheets are in it, is refused while text is typed and not saved or a change is still waiting to be sent
  (so nothing typed is lost), and on success returns to the list. The database refuses anyone who is not the owner.
- **Not built:** deleting forever. A deleted document stays in the Trash (the database has no purge); that needs a migration and a retention decision, which is the owner's to make.

## Fill and AutoSum (feature 3, 4 Dec 2026)

Code: `domain/fill.js` (pure rules), `ui/fillControl.js` (what the buttons and keys do), the fill handle in `ui/gridView.js`, the Fill and
Σ buttons in `ui/toolbar.js`. Tests: `workspace-fill.test.js` (rules, against the JS reference model), `workspace-grid-fill.test.js` (the
handle), `workspace-fill-ui.test.js` (the screen). No database change: a fill is ordinary `set_cells` (2,000 cells per operation) plus
`set_styles`, so Undo covers it with no extra code.

**Fill.** The selected cells are the pattern; it is carried on one column at a time (down or up) or one row at a time (right or left).
- A formula is copied with its references moved by the distance, as in paste (`=A1+B1` filled down is `=A2+B2`; `$` parts stay).
- Numbers continue the straight-line trend through them (1, 2 gives 3, 4; any straight line works). One number is copied, not counted (as Excel does).
- Text that ends in a number counts: `Item 1` gives `Item 2`; one such cell counts by 1; two set the step; leading zeros stay (`A007` gives `A008`).
- Day and month names, short or long, in the capitals the first has, go round and round (`Nov, Dec` gives `Jan, Feb`).
- Dates written `yyyy-mm-dd` continue by the same number of days (one date steps by 1 day). A single whole date number in a date-formatted cell also steps by 1 day; two or more continue like numbers (so month starts do not step by month). (How dates are read from CSV is still open; see the note in `domain/grid.js`.)
- Anything else, or a mix, repeats in turn. A column that has formulas in it never makes a series.
- Filling up or left goes backwards (one `Item 5` gives `Item 4`, `Item 3`).
- Each new cell takes the format of the cell it repeats. A blank in the pattern clears the cell it lands on.
- Refused whole, with a sentence and nothing written: a fill past the first or last row or column (it says how many are missing), over 20,000 cells, or past 50,000 filled cells. Cells whose new state equals the old one are not sent.

**Ways to fill.** Drag the small square at the corner of the selection (a finger can drag it too; it is bigger on a phone; the sheet scrolls when the drag nears an edge). The longer way wins; a frame shows where it would go. Double-click the square to fill down as far as the data goes in the column to the left (else the column to the right). Ctrl or Cmd + D copies the top row of the selection down, Ctrl+R the left column to the right (one row selected copies the row above into it; one cell, the cell above or to the left). These two never make a series. The Fill buttons do the same for a phone. After a drag or a double-click the filled block is selected.

**AutoSum** (the Σ button, or Alt+=): one cell gets `=SUM(...)` over the numbers just above it (else just to its left; a formula counts as a number when its answer is one); one row of cells gets its total to the right; a block of rows gets a total under each column. It says so when there is nothing to add or no room for the total.

**Not yet:** AutoFill options (the little menu after a fill); fill with a series by a custom list; growth (multiplying) series; fill by a long press on a phone (the buttons and the drag cover it); double-click to the right.

## Sort, hide and show, duplicate a sheet (feature 4, part 1; migration 1115, applied to the live database on 4 Dec 2026)

Database (`supabase/migrations/1115_workspace_sort_hide_duplicate.sql`; tests `supabase/tests/1115_workspace_sort_hide_duplicate_test.sql`, 34 checks, plus 2 parity cases that
the real database and the JS model answer identically). Fix-forward; two functions replaced with their 1114 text plus the change; no table or constraint changes (both operation names were
already allowed).
- **`sort_range`** replaces the contents of a block of cells ALL OR NOTHING. A sort moves cells about, so half a sort would scramble the block: if any cell of the block was changed by
  somebody else since `base_seq`, nothing is written, nothing is recorded in the conflict list, and the answer is a conflict that names the cells in the way. Payload: `sheet_id`,
  `base_seq`, `rows` and `cols` (the ids of the block), `cells` (the new state of the cells that change, each inside the block, 1 to 5,000). Any `set_cells` may also ask for the same
  promise with `"atomic": true`. (Done with a sub-block inside the function that undoes its own writes.)
- **`duplicate_sheet`** (payload `sheet_id`, `new_id`, `name`): a copy with its sizes, hidden rows and columns, frozen panes, formats and every filled cell, a free name (1 to 31
  characters, unique ignoring capitals), at the end of the tabs, under the limits of adding a sheet (20 sheets, 50,000 filled cells). Cells of the copy carry the seq of the duplicate.
- **`resize` accepts 0**: a row or column of size 0 is HIDDEN (it keeps its data and formulas). `null` shows it again at the standard size (a custom size is not remembered). At least one row
  and one column must stay shown (the screen checks; the database does not).
- `move_rows` and `move_cols` stay "not available yet": a sort covers what was asked for.

Screen:
- **Sort** (toolbar, "Sort"): A to Z or Z to A by the column the cursor is in, or "Sort range…" (up to three columns, each with its direction, and a header checkbox, guessed from the data). One cell
  selected means the block of data around it (up to the first empty row and column); several cells means just those. Rules in `domain/sort.js`: ascending order is numbers, text (capitals and accents
  do not matter), true/false, errors; empty cells are always last; descending reverses the rest; equal rows keep their order; a formula sorts by what it shows. The cells move with their formats;
  a formula moves like a copy (its references shift by the distance, `=B2*2` moved from row 2 to row 5 becomes `=B5*2`); formulas outside the block that point into it do not change, as in Excel.
  A sort may change at most 5,000 cells. It is one operation, so Undo is one step, and it is refused whole (with "Nothing was sorted.") if anybody changed the block meanwhile.
- **Hide and show**: Size menu, "Hide selected rows / columns", "Show all hidden rows / columns"; a hidden row or column is not drawn and the arrow keys step over it; a small marker on the
  header next to a hidden run shows it again (tap it; finger-sized target). Undo covers it (it is a resize).
- **Duplicate** in the menu of a sheet tab: offers "<name> copy" (or "copy 2"...), the copy goes at the end; Undo removes it, Redo brings it back.
- **Filter is NOT in this part.** Decision (written down as the brief asks): a filter is kept on the person's own screen, per workbook and sheet (in the browser's session storage), not in the
  database. It hides rows for the person who set it, changes no data, and is not shared; storing it per person in the database would need a new table for little gain. It comes in the next part (feature 4, part 2, below).
- **Not built:** move rows and columns, sort by colour, sort that changes more than 5,000 cells.

## Filter (feature 4, part 2; 10 Dec 2026; no migration)

**What it is.** A filter hides the rows of a block of data that do not match, on the screen of the person who set it. It changes no cell, is not shared, and is not in the database (decision of 4 Dec 2026, above). It lives in the browser's session storage under `ws-filter:<workbook id>:<sheet id>`; closing the tab ends it. Storage that is missing, full or holds nonsense is ignored: the sheet then shows every row.

**What is stored.** `{ v: 1, top, bottom, header, conditions }`. `top` and `bottom` are ROW IDS (never positions), so inserted and moved rows stay inside the block; `header` says the top row is a header (it is never hidden); `conditions` is `{ <column id>: condition }`. A row is shown when it passes EVERY condition (AND between columns). If the top or bottom row, or a column that has a condition, no longer exists (deleted by anybody), the filter is dropped and the person is told in one sentence. The block is the current region around the selected cell (as for Sort), and "my data has a header" is guessed with `looksLikeHeader` and can be changed in the dialog.

**Conditions** (one per column; the text of a cell is what the grid shows, formulas count by their result, numbers by their value):

- `values`: a list of shown texts to keep (capitals do not matter), with a separate "(Blanks)" choice.
- `text`: contains, begins with, ends with, equals; capitals do not matter; an empty cell never matches. Numbers match on the text they show.
- `number`: greater than, at least, less than, at most, equals, does not equal, between (both ends included; the two ends may be typed in either order). Only numbers match, except "does not equal", which also matches text and empty cells (as in Excel).
- `empty` and `notEmpty`. A cell holding an empty formula result or only a format counts as empty.
- An error value (`#DIV/0!` and so on) is text for `values`, `text` and `empty` purposes and never a number.

**On the screen.** Filtered-out rows are not drawn (they take no height, the arrow keys step over them, row numbers keep their real numbers so the gaps show). They are NOT hidden rows: there is no "show again" marker, and Undo does not touch them. A line above the grid says "12 of 40 rows shown" with a Clear button; the header row and every row outside the block stay as they are. A column with a condition shows a small mark in its header. The filter is evaluated again on every change (mine, someone else's, an undo): a row I edit so that it no longer matches disappears when I finish the edit. Opening the menu on a column header or the toolbar button shows: sort A to Z / Z to A (the existing sort), the value list with search, the text and number choices, and Clear for the column. A phone gets the same menu as a dialog.

**What is refused while a filter is on** (the one rule: *nothing is written into a row you cannot see*). Every write passes `toolbarAct`; a pure check (`filterGuard`) reads the finished operations and refuses the WHOLE action, changing nothing, with "Some rows are hidden by the filter. Clear the filter, or work on the rows you can see, and try again." when:

- a cell write changes the VALUE or FORMULA of a cell in a filtered-out row (paste, fill, delete contents, cut, AutoSum, typing into a selection). A write that only changes the format (bold, colour, borders, number format) is allowed on hidden rows too, so formatting a whole column works;
- rows that are filtered out are deleted or restored;
- rows are inserted inside the block (an inserted empty row would vanish at once; add rows below the block, or clear the filter).

**Sort** is allowed: it rearranges the whole block as always (hidden rows are sorted with the others) and the filter is evaluated again on the new order, so the rows you see are in the new order. **Copy** takes only the rows that are shown (as Excel); Cut is refused if any selected row is filtered out. **Fill** and **paste** are refused whole if the target covers a filtered-out row; filling or pasting into a block with nothing filtered out works as before. Hide and show rows work as before and are independent of the filter. Typing in a visible cell always works.

**Undo and Redo** are not held back by the rule: they put back what was there before, even in a row the filter hides (the person asked to go back, and the cells return to exactly their earlier state). **A person who can only read** can filter (it changes nothing). **Header menu:** a menu on the column headers is not built; the toolbar **Filter** button works on the column the cursor is in (on a phone a header tap selects the column first). A key or tap with no button of its own (Delete over a selection, Ctrl+B/I/U) now says why when it was refused.

**Built on 11 Dec 2026** (branch `workspace/filter`): `domain/filter.js`, `ui/filterControl.js`, `ui/filterDialog.js`, a `hiddenIds` argument for `axisLayout`, `grid.setFilter`. No migration.

**Limits.** The value list shows at most 500 distinct texts (the rest are searchable but not listed; the person is told). Evaluating is done in one pass over the block (at most 10,000 rows by 100 columns), never per cell on draw.

**Not built here:** filtering by colour, saving a filter for other people, several filters on one sheet (a new filter on another block replaces the old one, after asking), a date-aware filter (dates are numbers or text until feature 5 settles them).

  database. It hides rows for the person who set it, changes no data, and is not shared; storing it per person in the database would need a new table for little gain. It comes in the next part.
- **Not built:** filter, move rows and columns, sort by colour, sort that changes more than 5,000 cells.

## CSV import and export (feature 5, part 1; 11 Dec 2026; no migration)

Excel files (`.xlsx`) and printing come in later parts. This part is plain CSV only. CSV keeps values only: no formatting, no sheets, no live formulas.

**Date numbers, settled once for the whole module.** A date is a whole number of days since 30 December 1899 (the system Excel and Google Sheets use, so a number pasted from Excel means the same date). A time of day is the fraction of a day. The stored number has no time zone; "today" and "now" (feature 6g) are worked out in Pakistan time. Dates before 1 January 1901 and after 31 December 2199 are not read as dates (this avoids Excel's wrong 29 February 1900). This replaces the PROVISIONAL note in `domain/grid.js`.

**Import goes into a NEW sheet, never over existing cells.** The new sheet is named from the file (a free name; the person may change it in the dialog). If the workbook already has 20 sheets, or the import would take it past 50,000 filled cells, or the file has more than 10,000 rows, 100 columns, a cell longer than 32,767 characters, or is over 5 MB (checked before reading), nothing is imported and the sentence says which limit and by how much. Nothing is ever cut off to make it fit.

**Reading the file.** UTF-8 with or without a BOM; UTF-16 with a BOM; a file that is not valid UTF-8 is read as Windows-1252 (what older Excel calls "CSV") and the dialog says so and warns that Urdu text would not survive that format (save again as "CSV UTF-8"). A file with a zero byte is refused as not a text file. Delimiter: a first line `sep=;` is obeyed; otherwise comma, semicolon, tab or bar, whichever splits the first lines into the most consistent number of columns (comma on a tie). Standard quoting (RFC 4180): quoted fields may hold the delimiter, line breaks and doubled quotes; CRLF, LF and CR all end a row; a quote that is never closed is an error naming the line; short rows are padded; empty lines at the end are dropped, empty lines in the middle stay as empty rows.

**What a field becomes** (one rule list, the same for every cell):

1. An empty field is an empty cell.
2. A field that starts with `=` is TEXT, never a formula. (Importing must not run anything.) If it is edited later it becomes a formula like any typed text.
3. A plain number (`12`, `-3.5`, `.5`, `1,234.50` with the commas in the right places) becomes a number. Kept as TEXT instead: digits with a leading zero (`007`, `03001234567`), 12 or more digits in a row (barcodes, phone and CNIC numbers), more than 15 significant digits, anything with an exponent (`1E5`), a percent sign, a currency word or `(3)`. Spaces around a number are ignored.
4. A date, only if the person chose to read dates (the dialog's choice, default **day/month/year**, the way dates are written in Pakistan; the other choices are month/day/year and "leave dates as text"). Read: `yyyy-mm-dd` (always), and `d/m/yyyy`, `d-m-yyyy`, `d.m.yyyy` in the order chosen; the day, month and year must be a real date. They become a date number with the format `dd/mm/yyyy`. A date with a time of day stays text.
5. Everything else is text exactly as written (not trimmed).
The dialog counts what it will do: "340 rows × 8 columns; 12 dates read; 31 numbers kept as text because they have a leading zero or 12+ digits".

**Sending it.** One batch: add the sheet, add the date format if one is needed, add rows and columns beyond the first 100 × 26 (ids from 1000, at most 1,000 per operation), then the cells in operations of 2,000 each (row by row). A batch is not all-or-nothing, so if it stops half way the screen sends a delete for the new sheet and says so; if even that fails it says the sheet is incomplete and names it. Undo does not cover an import (it ends the Undo history, and says so, like other changes that cannot be undone); delete the new sheet instead.

**Export.** From the toolbar's File menu: the whole used part of the sheet (from A1 to the last filled row and column), or the selected cells. UTF-8 with a BOM (so Excel shows Urdu), commas, CRLF, quotes where needed. A formula cell is written as its result; an error as its text (`#DIV/0!`). A cell with a number format is written as it is shown (so a date reads `05/03/2026` and a price `Rs 1,200.00`); an unformatted number is written in full without an exponent. Text that starts with `=`, `+`, `-` or `@` gets an apostrophe in front so Excel never runs it (the shared writer in `js/shared/csv.js`). Rows a filter hides are left out and the message says how many were; rows hidden by hand are included. A person who can only read may export. The file name is `<workbook> - <sheet>.csv` with anything unsafe removed.

**Not built here:** importing into an existing sheet at the cursor (would overwrite), an import preview grid, other encodings, `.xlsx`, printing.

**Built on 11 Dec 2026** (branch `workspace/csv`): `domain/csv.js`, `ui/csvControl.js`, `ui/csvDialog.js`, a **File** button (menu: import, download the sheet, download the selected cells) in the toolbar group "Import and export". The File button works without a selection and for a person who can only read (the import item is disabled for them, and the control refuses too). A person who cancels the file chooser, or picks nothing, changes nothing.  Export leaves out the rows a filter hides (`getHidden`, from `filterControl.hiddenRows()`).

## Excel files, `.xlsx` (feature 5, part 2; 12 Dec 2026; no migration)

**No third-party library (decision D-79, `docs/DECISIONS.md`).** Reading and writing `.xlsx` is done by about 600 lines of our own pure code (`domain/zip.js`, `domain/xlsx.js`), not a vendored package. Reasons: a full spreadsheet library is large and brings formulas, macros and external links we must not run; D-43 would then need a reviewed bundle of about 1 MB; and the part of the format Sheets can use is small. Unpacking uses the browser's own `DecompressionStream('deflate-raw')` (Chrome, Edge, Firefox, Safari 16.4 and later). If it is missing the import says so in one sentence; export still works (it needs no compression). `domain/xlsx.js` reuses `crc32`, `zipStore`, `xmlText`, `colName` and `sheetName` from `js/shared/xlsx.js` without changing that file.

**Import** (the same File menu item as CSV, now "Import a CSV or Excel file…"; the dialog is told by the file's first bytes, `PK`, not by its name):

- Into a NEW sheet, never over cells, exactly as for CSV (same limits, same naming, same all-or-nothing clean-up). A file with several worksheets: the dialog has a list, the first visible worksheet is chosen; one worksheet is imported per go. Chart sheets and hidden worksheets are listed ("(hidden)") but not chosen first.
- **Values only.** A cell is read as it is TYPED in the file, with none of the CSV guessing: a number is a number, text is text exactly as written (`007` and a 13-digit barcode stay text because they ARE text in the file; a barcode stored as a number is a number, as in Excel). A formula is replaced by the result Excel stored with it; the dialog says how many formulas were turned into values, and a formula with no stored result becomes an empty cell. Booleans become the text TRUE and FALSE. An error cell (`#N/A`) becomes that text. Text starting with `=` stays text. Formatting (bold, colours, widths, merged cells, comments, pictures, charts) is not imported; the dialog says so.
- **Dates.** A number whose cell format is a date format (the built-in date formats and custom formats that contain a day or year code) is a date: it keeps its number and gets the format `dd/mm/yyyy`. A format with only a time (`h:mm`) stays a plain number. A file in the 1904 date system is converted (1,462 days are added) so every date means the same day. No question is asked (the file says what is a date).
- **Safety.** The zip is read strictly: no zip64, no encryption, only "stored" and "deflate", at most 2,000 entries, every size and checksum verified, a file whose parts would unpack to more than 60 MB each or 100 MB together is refused ("too big when unpacked": a zip bomb stops before it fills the phone's memory), names that repeat are refused. The XML is read by a small scanner, never by `DOMParser`: no external entities, no DOCTYPE, no scripts, nothing fetched. Only these parts are opened: workbook, its relations, shared strings, styles and the chosen worksheet. Macros, external links and embedded objects are never opened.
- **Limits:** 5 MB file (before reading), 10,000 rows, 100 columns, 32,767 characters in a cell, as for CSV; "rows" counts to the last row that holds a value.

**Export** ("Download this sheet as Excel" in the File menu): the used part of the active sheet from A1, or only the shown rows when a filter is on (as for CSV). One worksheet named like the sheet. It keeps what a phone user would expect to see in Excel:

- values (numbers as numbers, text as text, formula cells as their RESULT, errors as Excel errors, booleans as booleans) and the number formats number, percent, currency (as `"PKR "#,##0.00`), date (the three patterns);
- bold, italic, underline, strike, font size (px to points), colour, fill, borders (thin, medium, thick), horizontal and vertical alignment, wrap, the fonts of the font library by name, hidden rows and columns, row heights, column widths, frozen rows and columns.
- NOT kept: formulas themselves (Excel gets the results; formulas move across when the function list is settled in feature 6, because newer functions need Excel's `_xlfn.` names), notes, validation, conditional formats (they do not exist yet), merged cells (do not exist yet).
- Text that starts with `=`, `+`, `-` or `@` is written as text (a typed cell, not a formula), so it can never run. Dates before 1 March 1900 are one day off in Excel (Excel's own 1900 error); dates are read from 1901.
- The file name is `<workbook> - <sheet>.xlsx` (same cleaning as CSV).

**Not built here:** importing several worksheets at once, importing formulas or formatting, exporting every sheet of the workbook (only the active sheet is loaded on the screen), `.xls`, `.ods`, printing (part 3).

**Built on 12 Dec 2026** (branch `workspace/xlsx`): `domain/zip.js`, `domain/xlsxRead.js`, `domain/xlsxWrite.js`; `domain/csv.js` gained `readRows`, `summarizeTyped` and `planImportTyped` (an Excel file gives typed rows directly, so none of the CSV guessing applies); the File menu now has "Import a CSV or Excel file…" (the dialog adds a worksheet list for Excel files) and "Download this sheet as Excel". Checked against two other programs' files: Python's openpyxl 3.1.5 (our files open correctly: formats, panes, sizes, dates; its files read correctly, including the 1904 system) and LibreOffice (our file opens and shows what it should; its saved file reads correctly, with the stored formula results). The three real files are in `tests/fixtures/workspace-*.xlsx`. NOT checked: Microsoft Excel itself, Google Sheets, Excel on a phone.

## Print and PDF (feature 5, part 3; 12 Dec 2026; no migration)

**No PDF library.** The page to print is built into its own block, the rest of the app is hidden while the browser prints, and the block is removed afterwards (the same flow as the Audit module, `js/modules/audit/ui/print.js`). The person makes a PDF with the browser's own "Save as PDF" (on a phone: Print, then the share or PDF choice). Nothing is sent anywhere. File menu → **Print or save as PDF…** opens a small dialog.

**What is printed.** The used part of the sheet from A1 (or the selected cells). Left out: rows hidden by hand, rows a filter hides, columns hidden by hand. Cells show as the grid shows them: formula results, number formats (a date as `05/03/2026`, a price as `PKR 1,200.00`), font, size, colour, fill, borders, alignment, wrap and bold, italic, underline, strike. Text that does not fit its column is cut at the cell edge (not spilled into the next cell); a cell with "wrap" grows its row. Urdu and other right-to-left text prints in its own direction.

**The dialog's choices** (all remembered only for this screen, none stored):

- **Orientation:** portrait or landscape, on A4 with 10 mm margins (the named pages `ws-portrait` and `ws-landscape`; a browser that ignores them prints as its print window says, and the person can choose there).
- **Fit to the page width** (on by default): the columns and text are made smaller, never larger, so the widest row fits the printable width (about 718 px portrait, 1,047 px landscape at 96 px per inch). If that would need more than 2.5 times smaller (below 40%), the dialog says so and suggests landscape or printing a selection; it still prints. Off: the real size, wide sheets continue on further pages (across, then down).
- **Row numbers and column letters** (off by default).
- **Gridlines** (on by default): thin grey lines between cells; a cell's own borders always print.
- **Repeat the frozen rows on every page** (on when the sheet has frozen rows).
- **Title line** (on): "<workbook> - <sheet>" and "Printed <date time>" in Pakistan time (Asia/Karachi), above the table.

**Limits.** At most 100,000 printed cells (rows x columns) in one go: more is refused with a sentence that says how many cells and suggests selecting part of the sheet, because the browser cannot lay out more. A selection of one cell prints that cell. An empty sheet or selection says so.

**Safety and CSP.** Only DOM calls and `element.style` (the CSP allows script-set styles); cell text goes in with `textContent` (no innerHTML). Only values that pass the style whitelist (`sanitizeStyle`) reach CSS.

**Not built here:** headers and footers with page numbers (use the browser's), a page-break picker, print areas saved with the workbook, paper sizes other than A4, printing several sheets at once.

**Built on 12 Dec 2026** (branch `workspace/print`): `domain/printLayout.js`, `ui/printControl.js`, `ui/printDialog.js`, the print CSS in `css/workspace.css` (`@media print`, named pages `ws-portrait` and `ws-landscape`), and **Print or save as PDF…** in the File menu. The wide-sheet shrink uses `table.style.zoom` set from script (Chrome, Edge and Safari; Firefox from version 126). A browser that never says "afterprint" leaves the (invisible) block until the next print, which replaces it. NOT checked: a real print window or a saved PDF on any device (layout, page breaks, repeated header rows, Urdu text direction, named pages on Safari and Firefox).

