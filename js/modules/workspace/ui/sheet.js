// One open workbook: sheet tabs, the grid, the edit bar for the selected cell, refresh.
// Which workbook is open comes from session storage (the router carries no ids); home.js sets it.
// Cell text and formulas can be edited (ui/cellEditor.js); formulas are calculated by domain/formulas. Sheets can be added,
// renamed, reordered and deleted (ui/sheetManager.js). Formatting and row/column structure arrive in later increments.
import { html, render } from '../../../shared/html.js';
import { newId, normalizeTitle, OPEN_KEY, relativeWhen } from '../domain/documents.js';
import { can, roleLabel } from '../domain/permissions.js';
import { findLiveSheet, liveSheets } from '../domain/spreadsheet.js';
import { addSheetOp, readBatch } from '../domain/sheetManage.js';
import { renameDocument, setDocumentState } from '../data/documents.js';
import { createOperationSender, openWorkbookFull, pullAndApply } from '../data/workbooks.js';
import { createCellEditor } from './cellEditor.js';
import { validateTitle } from '../domain/validation.js';
import { createSheetCalc, linkSheets } from '../domain/formulas/sheetCalc.js';
import { createGridView } from './gridView.js';
import { askText, confirmAction } from './panel.js';
import { createSheetManager } from './sheetManager.js';
import { createSheetTabs } from './sheetTabs.js';
import { createClipboardControl } from './clipboardControl.js';
import { createFillControl } from './fillControl.js';
import { createFindBar } from './findBar.js';
import { createSortControl } from './sortControl.js';
import { askSort } from './sortDialog.js';
import { createFilterControl } from './filterControl.js';
import { askFilter } from './filterDialog.js';
import { createHistory } from './undoHistory.js';
import { showAxis } from '../domain/toolbarOps.js';
import { selectionStats } from '../domain/selectionStats.js';
import { createToolbar } from './toolbar.js';
import { createCsvControl } from './csvControl.js';
import { askImport } from './csvDialog.js';
import { createPrintControl } from './printControl.js';
import { askPrint } from './printDialog.js';
import { clearContents, formatPatch } from '../domain/toolbarOps.js';
import { toolbarState } from '../domain/toolbarState.js';

const STALE_MS = 60000; // coming back to the page after this long refreshes it quietly
const CLOCK_CHECK_MS = 15000; // how often a sheet with TODAY or NOW looks whether the minute has changed
const clockMinute = () => Math.floor(Date.now() / 60000);

function message(el, title, text) {
  render(
    el,
    html`<div class="card">
      <h2>${title}</h2>
      <p class="muted">${text}</p>
      <a class="btn" href="#/workspace">Back to Workspace</a>
    </div>`,
  );
}

export async function mount(el, { measure = null } = {}) {
  const id = sessionStorage.getItem(OPEN_KEY);
  if (!id) return message(el, 'No workbook is open', 'Choose a workbook from your Workspace.');
  render(el, html`<div class="card"><p class="muted" id="ws-loading" role="status">Opening workbook…</p></div>`);
  let opened;
  const startedAt = location.hash;
  try {
    opened = await openWorkbookFull(id, {
      onProgress: ({ loaded }) => {
        const p = el.querySelector('#ws-loading');
        if (p) p.textContent = `Opening workbook… ${loaded.toLocaleString('en-US')} cells`;
      },
    });
  } catch (e) {
    return message(el, 'This workbook could not be opened', e.message);
  }
  if (location.hash !== startedAt) return; // the person left while it was loading

  const s = {
    wb: opened.wb,
    info: opened.info,
    sheetId: null,
    error: '',
    notice: '',
    busy: false,
    syncedAt: Date.now(),
    pendingSheet: null,
  };
  const canEdit = () => can(s.info.role, 'edit', { archived: !!s.info.archived });

  // Rename the workbook (owner). The key is kept until the rename is accepted, so sending the same name again after no answer
  // is the same request and not a second one.
  let pendingRename = null;
  async function renameWorkbook() {
    if (!can(s.info.role, 'rename', { archived: !!s.info.archived })) return;
    const asked = await askText({
      title: 'Rename workbook',
      label: 'Name',
      value: pendingRename?.title ?? s.info.title,
      confirmLabel: 'Rename',
    });
    if (asked === null) return;
    const title = normalizeTitle(asked);
    if (title === s.info.title) return;
    let problem = validateTitle(title);
    if (!problem) {
      if (pendingRename?.title !== title) pendingRename = { title, key: newId() };
      try {
        await renameDocument(id, title, pendingRename.key);
        pendingRename = null;
        s.info.title = title;
        document.title = `${title} · Dua`;
        s.notice = '';
      } catch (e) {
        problem = e.message;
      }
    }
    if (problem) s.notice = `The workbook was not renamed. ${problem}`;
    drawHead();
    drawBanner();
  }

  // Delete the whole workbook (it goes to the Trash; the owner can restore it from the Workspace list). Not while anything typed or sent is waiting.
  async function deleteWorkbook() {
    if (s.info.role !== 'owner') return;
    if (editor.hasUnsaved() || sender.pendingCount() > 0 || s.pendingSheet || s.busy) {
      s.notice = 'Save or cancel what you are typing, and wait for waiting changes to be sent, before deleting this workbook.';
      drawBanner();
      return;
    }
    const sheets = liveSheets(s.wb).length;
    const yes = await confirmAction({
      title: `Delete ${s.info.title}?`,
      message: `This workbook (${sheets} sheet${sheets === 1 ? '' : 's'}) moves to the Trash. People it is shared with can no longer open it. You can bring it back from the Trash tab on the Workspace page.`,
      confirmLabel: 'Delete workbook',
      danger: true,
    });
    if (!yes) return;
    try {
      await setDocumentState(id, 'delete', newId());
      sessionStorage.removeItem(OPEN_KEY);
      location.hash = '#/workspace';
    } catch (e) {
      s.notice = `The workbook was not deleted. ${e.message}`;
      drawBanner();
    }
  }

  render(
    el,
    html`<div class="ws-sheet">
      <div class="ws-sheet-bar">
        <a class="btn btn-ghost btn-sm" href="#/workspace" aria-label="Back to Workspace">‹<span class="ws-back-word"> Workspace</span></a>
        <h2 class="ws-sheet-title ws-grow" id="ws-sheet-title"></h2>
        <span class="status-word ws-role" id="ws-role"></span>
        <span class="status-word" id="ws-save" role="status"></span>
        <button class="btn btn-sm" type="button" data-act="screen" aria-pressed="false" hidden>Full screen</button>
        <details class="ws-more">
          <summary class="btn btn-sm">More</summary>
          <div class="ws-more-list">
            <button class="ws-menu-item" type="button" data-act="rename-workbook" aria-label="Rename this workbook" hidden>Rename</button>
            <button class="ws-menu-item" type="button" data-act="refresh">Refresh</button>
            <div id="ws-owner-actions" hidden>
              <button class="ws-menu-item ws-danger-text" type="button" data-act="delete-workbook">Delete this workbook</button>
            </div>
            <p class="muted ws-sheet-foot" id="ws-foot"></p>
          </div>
        </details>
      </div>
      <div class="ws-toolbar-host" id="ws-toolbar"></div>
      <div class="ws-formula" id="ws-formula"></div>
      <div id="ws-banner" role="status" aria-live="polite"></div>
      <div class="ws-filter-bar" id="ws-filter-bar" role="status" hidden></div>
      <div class="ws-grid-host" id="ws-grid"></div>
      <div class="ws-tabs-row">
        <div class="ws-sheet-tabs ws-grow" id="ws-tabs" role="tablist" aria-label="Sheets"></div>
        <button class="btn btn-sm" type="button" data-act="add-sheet-quick" aria-label="Add a sheet" id="ws-add-sheet">+</button>
        <button class="btn btn-sm" type="button" data-act="manage-sheets">Sheets</button>
        <p class="ws-totals" id="ws-totals" aria-live="polite"></p>
      </div>
    </div>`,
  );
  const $ = (sel) => el.querySelector(sel);
  document.title = `${s.info.title} · Dua`;

  const activeSheet = () => {
    const live = liveSheets(s.wb);
    const sheet = (s.sheetId && findLiveSheet(s.wb, s.sheetId)) || live[0] || null;
    s.sheetId = sheet ? sheet.id : null;
    linkSheets(live);
    return sheet;
  };

  // Calculated results for the sheet on screen. Rebuilt whenever the sheet may have changed (its version moves on every
  // change, ours or anyone's), another sheet is shown, or (TODAY, NOW) the clock has moved to another minute.
  let calcCache = { sheet: null, seq: -1, calc: null };
  const clockMoved = () => calcCache.calc?.usesClock === true && calcCache.calc.minute !== clockMinute();
  function calcFor(sheet) {
    if (!sheet) return null;
    if (calcCache.sheet !== sheet || calcCache.seq !== s.wb.head_seq || clockMoved())
      calcCache = { sheet, seq: s.wb.head_seq, calc: createSheetCalc(sheet) };
    return calcCache.calc;
  }

  const rawSender = createOperationSender({ docId: id });
  // Undo and redo watch every change on its way to the database (see ui/history.js).
  const history = createHistory({ sender: rawSender, getWorkbook: () => s.wb, onChange: () => toolbar?.update({}) });
  const sender = history.sender;
  let toolbar = null; // created after the grid (it needs the grid's selection)
  let inCellBox = null; // the text box over the selected cell; set once the grid exists
  let gridRef = null; // the grid, for the editor's point mode (the editor is created first)
  const editor = createCellEditor($('#ws-formula'), {
    getSheet: activeSheet,
    getHeadSeq: () => s.wb.head_seq,
    sender,
    canEdit,
    getInCell: () => inCellBox,
    gridSize: () => gridRef?.size() ?? { rows: 0, cols: 0 },
    revealCell: (row, col) => gridRef?.revealAt(row, col),
    showRefs: (list) => gridRef?.setPointRefs(list),
    afterMove(dir) {
      const [dRow, dCol] = { down: [1, 0], up: [-1, 0], right: [0, 1], left: [0, -1] }[dir];
      grid.move(dRow, dCol);
      // On a phone keep the keyboard up for the next cell; with a keyboard and mouse the next key starts a new entry.
      if (globalThis.matchMedia?.('(pointer: coarse)').matches) editor.startInCell();
      else grid.focus();
    },
    blocked: () => (s.pendingSheet ? 'A sheet change is waiting to be sent. Try it again or discard it first.' : ''),
    refresh: () => sync(),
    notify(text) {
      s.notice = text;
      drawBanner();
    },
  });

  const grid = createGridView($('#ws-grid'), {
    measure,
    onSelect(info) {
      if (editor.select(info)) return;
      // Typed text on another cell: stay there, and save it first (moving on saves, as in a spreadsheet).
      const c = editor.cell();
      grid.select(c.rowId, c.colId, { reveal: false });
      if (!info || !editor.canCommit()) {
        if (!editor.hasUnsaved()) return;
        s.notice = `Save or cancel your change to ${c.label} first.`;
        drawBanner();
        return;
      }
      editor.commit().then((saved) => {
        if (saved) grid.select(info.rowId, info.colId, { reveal: false });
        else {
          s.notice = `${c.label} was not saved, so you stayed on it. Fix or cancel it, then move on.`;
          drawBanner();
        }
      });
    },
    onActivate(typed) {
      editor.startInCell(typed);
    },
    onClear(range) {
      if (range && range.count > 1) actAndTell((ctx) => clearContents(ctx.sheet, ctx.range, ctx.baseSeq));
      else editor.clear();
    },
    onRange(range) {
      refreshToolbar(range);
    },
    canExtend: () => !editor.hasUnsaved(),
    // typing a formula: a click or tap on a cell puts its reference in, instead of moving (see domain/pointMode.js)
    isPointing: () => editor.pointing(),
    onPoint: ({ at, extend }) => editor.pointTo(at, extend),
    // the small square at the corner of the selection: drag to fill, double-click to fill down to the end of the data beside it
    onUnhide: ({ axis, ids }) => showHidden(axis, ids),
    canFill: () => canEdit() && !editor.hasUnsaved() && !editor.pointing(),
    onFill: ({ dir, count }) => fillControl.fill(dir, count),
    onFillAuto: () => fillControl.auto(),
  });

  inCellBox = grid.inCell;
  gridRef = grid;

  // ── filter (the person's own view; session storage) ──
  const filterControl = createFilterControl({
    bar: $('#ws-filter-bar'),
    getContext: () => makeContext(),
    getSheet: () => activeSheet(),
    workbookId: id,
    storage: (() => {
      try {
        return window.sessionStorage;
      } catch {
        return null;
      }
    })(),
    ask: askFilter,
    notify(text) {
      s.notice = text;
      drawBanner();
    },
    setView: (view) => grid.setFilter(view),
  });

  // ── import and export (CSV) ──
  const fileControl = createCsvControl({
    getWorkbook: () => s.wb,
    getTitle: () => s.info.title,
    getSheet: () => activeSheet(),
    getContext: () => makeContext(),
    getHidden: () => filterControl.hiddenRows(), // a filter's hidden rows are left out of a download
    runBatch: (ops) => runBatch(ops),
    canEdit,
    notify(text) {
      s.notice = text;
      drawBanner();
    },
    ask: askImport,
    selectSheet(id) {
      if (findLiveSheet(s.wb, id)) {
        s.sheetId = id;
        drawAll();
      }
    },
  });

  // ── print or save as PDF ──
  const printControl = createPrintControl({
    getSheet: () => activeSheet(),
    getContext: () => makeContext(),
    getHidden: () => filterControl.hiddenRows(),
    getTitle: () => s.info.title,
    ask: askPrint,
    notify(text) {
      s.notice = text;
      drawBanner();
    },
  });

  // ── the toolbar ──
  const styleAtActive = (sheet, range) => {
    if (!sheet || !range) return {};
    const cell = sheet.cells.get(`${range.active.row}:${range.active.col}`);
    return cell && cell.style_id !== null ? (sheet.styles.get(cell.style_id) ?? {}) : {};
  };
  const makeContext = () => {
    const sheet = activeSheet();
    const range = grid.getRange();
    if (!sheet || !range) return null;
    const activeStyle = styleAtActive(sheet, range);
    return {
      sheet,
      range,
      baseSeq: s.wb.head_seq,
      // ids are never reused and deleted ones are invisible here, so new ones start above the time in seconds (plus a little jitter)
      idSeed: Math.floor(Date.now() / 1000) + Math.floor(Math.random() * 5000),
      activeStyle,
      state: toolbarState(activeStyle),
    };
  };

  // What every toolbar action goes through: commit what is being typed, read the sheet as it is NOW, ask (if the action needs to),
  // build the plan and send it as one batch.
  async function toolbarAct(build, { confirm = null, prepare = null } = {}) {
    if (!canEdit()) return { kind: 'blocked', message: 'You can view this workbook but not change it.' };
    // A second press while the sheet is still refreshing from the first waits for it (up to a few seconds) instead of being refused.
    for (let waited = 0; s.busy && waited < 6000; waited += 25) await new Promise((r) => setTimeout(r, 25));
    if (editor.hasUnsaved() && !(await editor.commit())) {
      return { kind: 'blocked', message: 'Save or cancel the change you are typing first.' };
    }
    let ctx = makeContext();
    if (!ctx) return { kind: 'blocked', message: 'Select a cell first.' };
    if (confirm && !(await confirm(ctx))) return { kind: 'cancelled', message: '' };
    let extra;
    if (prepare) {
      extra = await prepare(ctx);
      if (extra === null || extra === undefined) return { kind: 'cancelled', message: '' };
      ctx = makeContext(); // the sheet may have been refreshed while the person was answering
      if (!ctx) return { kind: 'blocked', message: 'Select a cell first.' };
    }
    const plan = build(ctx, extra);
    if (!plan.ok) return { kind: 'failed', message: plan.error };
    if (plan.ops.length === 0) return { kind: 'applied', message: '' };
    const allowed = filterControl.guard(ctx.sheet, plan.ops); // nothing is written into a row the filter hides
    if (!allowed.ok) return { kind: 'failed', message: allowed.error };
    return runBatch(plan.ops);
  }
  // A key or tap that has no button of its own to report back: say what happened if the action was refused or failed.
  function actAndTell(build) {
    return toolbarAct(build).then((out) => {
      if (out && out.message) {
        s.notice = out.message;
        drawBanner();
      }
      return out;
    });
  }
  // The small marker on a header next to hidden rows or columns
  async function showHidden(axis, ids) {
    const out = await toolbarAct((ctx) => showAxis(ctx.sheet, axis, ids));
    if (out.kind !== 'applied' && out.message) {
      s.notice = out.message;
      drawBanner();
    }
  }
  const sortControl = createSortControl({
    act: toolbarAct,
    getContext: makeContext,
    canEdit,
    ask: askSort,
    notify(text) {
      s.notice = text;
      drawBanner();
    },
  });
  const findHost = document.createElement('div');
  $('#ws-grid').before(findHost);
  const findBar = createFindBar(findHost, {
    getSheet: () => activeSheet(),
    select: (rowId, colId) => grid.select(rowId, colId),
    act: toolbarAct,
    canEdit,
  });
  const fillControl = createFillControl({
    act: toolbarAct,
    canEdit,
    notify(text) {
      s.notice = text;
      drawBanner();
    },
    selectRect: (r1, c1, r2, c2) => grid.selectRect(r1, c1, r2, c2),
  });
  // Copy, cut and paste (the frame around what was copied belongs to one sheet and goes away when the sheet is not shown)
  let copyMark = null;
  const applyMark = () => grid.setCopyRect(copyMark && copyMark.sheetId === activeSheet()?.id ? copyMark : null);
  const clipboard = createClipboardControl({
    getContext: makeContext,
    filter: filterControl,
    act: toolbarAct,
    canEdit,
    notify(text) {
      s.notice = text;
      drawBanner();
    },
    mark(rect) {
      copyMark = rect;
      applyMark();
    },
  });
  // Undo and redo: the reverse of the last change goes through the same checks and the same sender as any change.
  async function stepHistory(fromRedo) {
    if (editor.hasUnsaved() && !(await editor.commit())) {
      s.notice = 'Save or cancel the change you are typing first.';
      drawBanner();
      return;
    }
    if (history.nextIsStructural(fromRedo) && !s.busy && s.pendingSheet === null) await runSync({ silent: true }); // check against what is really there
    const out = await (fromRedo ? history.redo(runBatch) : history.undo(runBatch));
    if (out.sheetId && out.sheetId !== s.sheetId && findLiveSheet(s.wb, out.sheetId)) {
      s.sheetId = out.sheetId;
      drawAll();
    }
    const barrier = history.takeBarrier();
    s.notice = [out.message, barrier].filter(Boolean).join(' ');
    drawBanner();
  }
  const historyControl = {
    undo: () => stepHistory(false),
    redo: () => stepHistory(true),
    canUndo: () => history.canUndo(),
    canRedo: () => history.canRedo(),
    label: (r) => history.nextLabel(r),
  };
  toolbar = createToolbar($('#ws-toolbar'), {
    act: toolbarAct,
    clipboard,
    fill: fillControl,
    sort: sortControl,
    find: findBar,
    filter: filterControl,
    file: fileControl,
    print: printControl,
    history: historyControl,
    ask: askText,
    confirm: confirmAction,
    focusGrid: () => grid.focus(),
    peekSheet: () => activeSheet(),
    setExtendMode: (on) => grid.setExtendMode(on),
    notify(text) {
      s.notice = text;
      drawBanner();
    },
  });
  // Sum, Average and Count of a selection of two or more cells.
  const figure = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 4 });
  function drawTotals(range) {
    const sheet = activeSheet();
    const st = sheet && range && range.count > 1 ? selectionStats(sheet, range, calcFor(sheet), filterControl.hiddenRows()) : null;
    const parts =
      !st || !st.count
        ? []
        : st.numbers
          ? [
              ['Sum', st.sum],
              ['Average', st.average],
              ['Count', st.count],
            ]
          : [['Count', st.count]];
    render($('#ws-totals'), html`${parts.map(([k, v]) => html`<span>${k} <b>${figure(v)}</b></span>`)}`);
  }

  // Whether what is on screen has reached the database.
  function drawSave() {
    const [word, tone] = s.pendingSheet
      ? ['Not sent', 'is-attention']
      : s.busy
        ? ['Working…', 'is-open']
        : editor.hasUnsaved()
          ? ['Unsaved', 'is-attention']
          : ['Saved', 'is-ok'];
    const box = $('#ws-save');
    box.textContent = word;
    box.className = `status-word ${tone}`;
  }

  function refreshToolbar(range = grid.getRange()) {
    drawTotals(range);
    toolbar?.update({ editable: canEdit(), range, style: styleAtActive(activeSheet(), range) });
  }
  clipboard.attach($('#ws-grid')); // Ctrl or Cmd + C, X, V on the grid
  // Ctrl+B, Ctrl+I, Ctrl+U (Cmd on a Mac): bold, italic, underline, as in a spreadsheet (from the grid; while typing in a cell the browser's own shortcut is left alone)
  $('#ws-grid').addEventListener('keydown', (e) => {
    if (e.target.tagName === 'TEXTAREA') return;
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === '=' || e.key === '+')) {
      e.preventDefault(); // Alt+= is AutoSum, as in Excel and Google Sheets
      fillControl.autoSum();
      return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if ((key === 'f' || key === 'h') && !e.shiftKey) {
      e.preventDefault();
      findBar.open();
    } else if (key === 'd' && !e.shiftKey) {
      e.preventDefault();
      fillControl.copy('down');
    } else if (key === 'r' && !e.shiftKey) {
      e.preventDefault();
      fillControl.copy('right');
    } else if (key === 'z' && !e.shiftKey) historyControl.undo();
    else if (key === 'y' || (key === 'z' && e.shiftKey)) historyControl.redo();
    else if (key === 'b') actAndTell((ctx) => formatPatch(ctx.sheet, ctx.range, { weight: ctx.state.bold ? null : 'bold' }, ctx.baseSeq));
    else if (key === 'i') actAndTell((ctx) => formatPatch(ctx.sheet, ctx.range, { italic: ctx.state.italic ? null : true }, ctx.baseSeq));
    else if (key === 'u')
      actAndTell((ctx) => formatPatch(ctx.sheet, ctx.range, { underline: ctx.state.underline ? null : true }, ctx.baseSeq));
    else return;
    e.preventDefault();
  });

  function drawHead() {
    drawSave();
    $('#ws-sheet-title').textContent = s.info.title;
    $('#ws-role').textContent = roleLabel(s.info.role);
    $('[data-act="rename-workbook"]').hidden = !can(s.info.role, 'rename', { archived: !!s.info.archived });
    $('#ws-owner-actions').hidden = s.info.role !== 'owner';
    const when = `Updated ${relativeWhen(new Date(s.syncedAt).toISOString())}.`;
    $('#ws-foot').textContent = s.info.archived
      ? `Archived, so it cannot be changed. ${when}`
      : canEdit()
        ? `Select a cell and type, then press Enter (Tab moves right, Esc cancels). Start with = for a formula. ${when}`
        : `You can view this workbook but not change it. ${when}`;
    $('#ws-add-sheet').hidden = !canEdit();
    const refresh = $('[data-act="refresh"]');
    refresh.disabled = s.busy;
    refresh.textContent = s.busy ? 'Refreshing…' : 'Refresh';
  }

  function drawBanner() {
    const box = $('#ws-banner');
    const parts = [];
    if (s.info.archived) parts.push(html`<p class="ws-banner">This workbook is archived. It cannot be changed.</p>`);
    if (s.error) parts.push(html`<p class="ws-banner ws-banner-warn">${s.error}</p>`);
    else if (s.notice) parts.push(html`<p class="ws-banner">${s.notice}</p>`);
    if (s.pendingSheet) {
      parts.push(
        html`<div class="ws-banner ws-banner-warn">
          <p>
            A sheet change has not been sent yet, because you seem to be offline. Nothing else can be saved until it is sent or discarded.
          </p>
          <button class="btn btn-sm btn-primary" type="button" data-act="retry-sheet" ${s.busy ? 'disabled' : ''}>Try again</button>
          <button class="btn btn-sm" type="button" data-act="discard-sheet" ${s.busy ? 'disabled' : ''}>Discard</button>
        </div>`,
      );
    }
    if (!activeSheet()) {
      parts.push(
        canEdit()
          ? html`<div class="card">
              <p>This workbook has no sheet yet.</p>
              <button class="btn btn-primary" type="button" data-act="add-sheet" ${s.busy ? 'disabled' : ''}>Add a sheet</button>
            </div>`
          : html`<div class="card"><p class="muted">This workbook has no sheet yet.</p></div>`,
      );
    }
    render(box, html`${parts}`);
  }

  function drawTabs() {
    tabs.draw();
  }

  function drawAll() {
    drawHead();
    drawBanner();
    drawTabs();
    const sheetNow = activeSheet();
    grid.setSheet(sheetNow, calcFor(sheetNow), filterControl.evaluate(sheetNow, calcFor(sheetNow)));
    applyMark();
    $('#ws-grid').hidden = !activeSheet();
    manager.redraw();
  }

  async function runSync({ silent = false } = {}) {
    s.busy = true;
    s.notice = '';
    drawHead();
    try {
      const result = await pullAndApply(s.wb, id);
      if (result.status === 'reload') {
        const again = await openWorkbookFull(id);
        s.wb = again.wb;
        s.info = again.info;
        s.notice = 'This workbook was restored or changed a lot, so it was loaded again.';
      }
      s.syncedAt = Date.now();
      s.error = '';
    } catch (e) {
      // A failed refresh never blanks what is on screen.
      if (silent) s.notice = 'Could not refresh. Showing what was loaded earlier.';
      else s.error = e.message;
    }
    s.busy = false;
    drawAll();
  }

  // Refreshes run one after another, so a pull that a save depends on is never skipped because another one was running.
  let chain = Promise.resolve();
  const sync = (options) => {
    s.busy = true; // the button shows it at once
    drawHead();
    chain = chain.then(() => runSync(options));
    return chain;
  };

  // Sends ONE sheet change through the same sender as cell edits. Never while another change is unanswered, because an
  // answer to a resent batch would otherwise be read as the answer to this one.
  // Sends the operations of ONE change as one batch through the same sender as cell edits (an insert and the formulas it rewrites
  // must reach the database together).
  async function runBatch(ops) {
    if (!canEdit()) return { kind: 'blocked', message: 'You can view this workbook but not change it.' };
    if (s.busy) return { kind: 'blocked', message: 'Wait for the refresh to finish, then try again.' };
    if (s.pendingSheet) return { kind: 'blocked', message: 'A sheet change is waiting to be sent. Try it again or discard it first.' };
    if (sender.pendingCount() > 0) return { kind: 'blocked', message: 'Save or cancel your cell change first.' };
    try {
      sender.enqueue(ops.length === 1 ? ops[0] : ops);
    } catch (e) {
      sender.discardAll();
      return { kind: 'failed', message: e.message };
    }
    const ended = history.takeBarrier(); // a change that cannot be undone: the history ends here, and the person is told
    const out = await sendBatch(ops);
    if (ended && out.kind === 'applied') {
      s.notice = ended;
      drawBanner();
    }
    return out;
  }
  const runSheetOp = (op) => runBatch([op].flat());

  async function sendBatch(ops) {
    s.busy = true;
    s.error = '';
    s.notice = '';
    drawHead();
    drawBanner();
    let flushed;
    try {
      flushed = await sender.flush();
    } catch (e) {
      flushed = { status: 'refused', error: e };
    }
    let out = readBatch(flushed, ops);
    s.busy = false;
    if (out.kind === 'offline') {
      s.pendingSheet = { ops }; // kept in the sender and resent with the same ids
      drawAll();
      return out;
    }
    s.pendingSheet = null;
    if (out.kind === 'refused') sender.takeRefused();
    if (out.kind === 'other') out = { kind: 'failed', message: 'The change could not be confirmed. Refresh to see where it stands.' };
    if (out.kind === 'refused') drawAll();
    else await sync(); // applied or not, bring in what the server has now
    return out;
  }

  async function retrySheetOp() {
    if (!s.pendingSheet || s.busy) return;
    const out = await sendBatch(s.pendingSheet.ops);
    if (out.kind === 'applied') s.notice = 'The sheet change was sent.';
    else if (out.kind !== 'offline') s.error = out.message;
    drawBanner();
  }

  function discardSheetOp() {
    sender.discardAll();
    s.pendingSheet = null;
    s.notice = 'Discarded. If that change had already reached the server, Refresh will show it.';
    drawAll();
  }

  async function addFirstSheet() {
    if (s.busy || !canEdit()) return;
    const out = await runSheetOp(addSheetOp('Sheet1'));
    if (out.kind !== 'applied' && out.kind !== 'offline') {
      s.error = out.message || 'The sheet could not be added.';
      drawAll();
    }
  }

  const manager = createSheetManager({
    getSheets: () => liveSheets(s.wb),
    getActiveId: () => activeSheet()?.id ?? null,
    canEdit,
    run: runSheetOp,
    getSeq: () => s.wb.head_seq,
    guardDelete: (sheet) =>
      editor.hasUnsaved() && sheet.id === s.sheetId ? `Save or cancel your change to ${editor.where()} before deleting this sheet.` : '',
    notify(text) {
      s.notice = text;
      drawBanner();
    },
  });

  const tabs = createSheetTabs($('#ws-tabs'), {
    getSheets: () => liveSheets(s.wb),
    getActiveId: () => activeSheet()?.id ?? null,
    canEdit,
    manager,
    notify(text) {
      s.notice = text;
      drawBanner();
    },
  });

  // The browser's own full screen (it hides the address bar). The page layout is already full screen without it.
  const screenButton = $('[data-act="screen"]');
  screenButton.hidden = !document.documentElement.requestFullscreen;
  const showScreenState = () => {
    const on = !!document.fullscreenElement;
    screenButton.textContent = on ? 'Exit full screen' : 'Full screen';
    screenButton.setAttribute('aria-pressed', String(on));
  };
  const toggleScreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      s.notice = 'This browser did not allow full screen. The sheet still fills the page.';
      drawBanner();
    }
  };
  document.addEventListener('fullscreenchange', showScreenState);
  // A phone keyboard covers the page without resizing it, so the sheet is shortened to what is still visible.
  const viewport = window.visualViewport;
  const fitKeyboard = () => {
    // times scale: pinch-zoom also shrinks the visible height, and that is not a keyboard
    const covered = window.innerHeight - viewport.height * viewport.scale > 120;
    const sheetBox = $('.ws-sheet');
    sheetBox.style.maxHeight = covered ? `${Math.round(viewport.height - sheetBox.getBoundingClientRect().top)}px` : '';
  };
  viewport?.addEventListener('resize', fitKeyboard);
  // "Unsaved" follows typing, which redraws nothing else.
  for (const type of ['input', 'keyup', 'click']) el.addEventListener(type, () => queueMicrotask(drawSave));

  el.addEventListener('click', async (e) => {
    if (!e.target.closest('summary')) $('.ws-more').open = false;
    const b = e.target.closest('button');
    if (!b || !el.contains(b)) return;
    if (b.dataset.act === 'screen') toggleScreen();
    else if (b.dataset.act === 'refresh') sync();
    else if (b.dataset.act === 'delete-workbook') deleteWorkbook();
    else if (b.dataset.act === 'rename-workbook') renameWorkbook();
    else if (b.dataset.act === 'add-sheet') addFirstSheet();
    else if (b.dataset.act === 'add-sheet-quick') manager.addSheet();
    else if (b.dataset.act === 'manage-sheets') manager.open();
    else if (b.dataset.act === 'retry-sheet') retrySheetOp();
    else if (b.dataset.act === 'discard-sheet') discardSheetOp();
    else if (b.dataset.sheet) {
      if (editor.hasUnsaved()) {
        s.notice = `Save or cancel your change to ${editor.where()} before switching sheets.`;
        drawBanner();
        return;
      }
      s.sheetId = b.dataset.sheet;
      drawTabs();
      grid.setSheet(activeSheet(), calcFor(activeSheet()));
      applyMark();
    }
  });

  // TODAY and NOW move on by themselves (workspace.formulas.md, "When TODAY and NOW are worked out"). Never under unsaved typing.
  const followClock = () => {
    if (document.visibilityState !== 'visible' || editor.hasUnsaved() || !clockMoved()) return;
    const sheet = activeSheet();
    const calc = calcFor(sheet);
    grid.setSheet(sheet, calc, filterControl.evaluate(sheet, calc));
    applyMark();
  };
  const clockTimer = setInterval(followClock, CLOCK_CHECK_MS);

  const waiting = () => editor.hasUnsaved() || s.pendingSheet !== null || sender.pendingCount() > 0;
  const guard = (e) => {
    if (waiting()) e.preventDefault(); // closing the tab or reloading asks first
  };
  // So does any link that leaves the page (the menu, the bottom bar, "‹ Workspace"): those do not close the tab.
  const onLink = async (e) => {
    const link = e.target.closest?.('a[href^="#/"]');
    if (!link || !waiting() || e.ctrlKey || e.metaKey || e.shiftKey || link.getAttribute('href') === location.hash) return;
    e.preventDefault();
    const message = editor.hasUnsaved() ? `Your change to ${editor.where()} is not saved.` : 'A sheet change has not been sent yet.';
    if (await confirmAction({ title: 'Leave without saving?', message, confirmLabel: 'Leave', danger: true }))
      location.hash = link.getAttribute('href');
  };
  document.addEventListener('click', onLink, true);
  const onVisible = () => {
    followClock();
    if (document.visibilityState === 'visible' && Date.now() - s.syncedAt > STALE_MS) sync({ silent: true });
  };
  const onHash = () => {
    removeEventListener('hashchange', onHash);
    document.removeEventListener('visibilitychange', onVisible);
    removeEventListener('beforeunload', guard);
    document.removeEventListener('click', onLink, true);
    clearInterval(clockTimer);
    document.removeEventListener('fullscreenchange', showScreenState);
    viewport?.removeEventListener('resize', fitKeyboard);
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    tabs.destroy();
    grid.destroy();
  };
  addEventListener('hashchange', onHash);
  document.addEventListener('visibilitychange', onVisible);
  addEventListener('beforeunload', guard);

  drawAll();
  return onHash; // the shell calls this if it stops without the address changing
}
