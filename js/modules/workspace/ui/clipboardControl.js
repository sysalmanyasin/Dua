// Copy, cut and paste on the screen (feature 1). It owns the in-page clipboard (what was copied from a sheet, with formulas and
// formats) and talks to the browser's clipboard for text. All the rules are in domain/clipboard.js; the changes go through the
// same sender as every other toolbar action (`act`). Nothing here writes to the database itself.
//
// Keys (from the grid, not while typing in a cell): Ctrl or Cmd + C, X, V; Ctrl+Shift+V pastes values only; Esc forgets the frame.
// Buttons: Copy, Cut, Paste and Paste special in the toolbar (a phone has no Ctrl key).
import { copyBlock, pasteClip, pasteTable, parseTable } from '../domain/clipboard.js';
import { createSheetCalc } from '../domain/formulas/sheetCalc.js';

const sameText = (a, b) => String(a).replace(/\r\n?/g, '\n').replace(/\n$/, '') === String(b).replace(/\r\n?/g, '\n').replace(/\n$/, '');

// deps: getContext() -> { sheet, range, baseSeq } | null; filter (optional: isOn, hiddenAmong, shown); act(build, options) -> Promise<{ kind, message }>; canEdit(); notify(text);
//       mark(rect | null) draws or removes the frame around what was copied: { sheetId, rowIds, colIds }.
export function createClipboardControl({ getContext, filter = null, act, canEdit, notify, mark }) {
  let clip = null; // what was last copied or cut from a sheet in this page

  async function toSystem(text) {
    try {
      if (!navigator.clipboard?.writeText) return false;
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  // Builds the clip for the selection. Returns it, or null after saying why not.
  function take(cut) {
    const ctx = getContext();
    if (!ctx) {
      notify('Select some cells first.');
      return null;
    }
    let range = ctx.range;
    if (filter?.isOn()) {
      // a filter hides rows: copying takes the rows you can see; cutting would take the hidden ones too, so it is refused
      if (cut && filter.hiddenAmong(range.rowIds).length > 0) {
        notify('Some rows in your selection are hidden by the filter. Clear the filter, or select only rows you can see, to cut.');
        return null;
      }
      range = { ...range, rowIds: filter.shown(range.rowIds) };
      if (range.rowIds.length === 0) {
        notify('Every selected row is hidden by the filter.');
        return null;
      }
    }
    const made = copyBlock(ctx.sheet, range, createSheetCalc(ctx.sheet), { cut });
    if (!made.ok) {
      notify(made.error);
      return null;
    }
    clip = made.clip;
    mark({ sheetId: ctx.sheet.id, rowIds: range.rowIds, colIds: ctx.range.colIds });
    return clip;
  }

  // From the keyboard: the browser gives us the event's clipboard to fill, which needs no permission.
  function onCopyEvent(e, cut) {
    if (cut && !canEdit()) {
      notify('You can view this workbook but not change it.');
      e.preventDefault();
      return;
    }
    const made = take(cut);
    e.preventDefault();
    if (!made) return;
    e.clipboardData?.setData('text/plain', made.text);
    notify(cut ? 'Cut. Select where to paste it.' : 'Copied.');
  }

  // From a button: the browser may refuse to share the text with other apps, but pasting inside this page still works.
  async function copyButton(cut) {
    if (cut && !canEdit()) return notify('You can view this workbook but not change it.');
    const made = take(cut);
    if (!made) return;
    const shared = await toSystem(made.text);
    notify(
      `${cut ? 'Cut' : 'Copied'}.${shared ? '' : ' Your browser did not share it with other apps, but you can paste it here.'}${cut ? ' Select where to paste it.' : ''}`,
    );
  }

  // Pastes `text` (from the system clipboard) or the clip, whichever the text says it is.
  async function paste(text, mode = 'all') {
    if (!canEdit()) return notify('You can view this workbook but not change it.');
    const internal = clip && text !== null && sameText(text, clip.text) ? clip : null;
    const fromPage = internal ?? (text === null ? clip : null);
    if (!fromPage && (text === null || text === '')) return notify('There is nothing to paste.');
    let notes = [];
    let written = 0;
    const out = await act((ctx) => {
      const anchor = { row: ctx.range.r1, col: ctx.range.c1 };
      const target = { rows: ctx.range.rowIds.length, cols: ctx.range.colIds.length };
      const plan = fromPage
        ? pasteClip(ctx.sheet, fromPage, anchor, { mode, target, baseSeq: ctx.baseSeq })
        : pasteTable(ctx.sheet, parseTable(text), anchor, { target, baseSeq: ctx.baseSeq });
      if (plan.ok) {
        notes = plan.notes ?? [];
        written = plan.written ?? 0;
      }
      return plan;
    });
    if (out.kind === 'applied') {
      if (fromPage?.cut) {
        clip = null;
        mark(null);
      }
      notify(
        [written === 0 ? 'Nothing changed.' : `Pasted ${written.toLocaleString('en-US')} cell${written === 1 ? '' : 's'}.`, ...notes].join(
          ' ',
        ),
      );
    } else if (out.message) notify(out.message);
  }

  // The Paste button: read the system clipboard (the browser may ask first), else use what was copied in this page.
  async function pasteButton(mode = 'all') {
    let text = null;
    try {
      if (navigator.clipboard?.readText) text = await navigator.clipboard.readText();
    } catch {
      text = null;
    }
    if (text === null && !clip) {
      return notify('Your browser would not let this page read the clipboard. Press Ctrl+V (or Cmd+V) on the grid instead.');
    }
    return paste(text, mode);
  }

  function onPasteEvent(e, mode = 'all') {
    e.preventDefault();
    const text = e.clipboardData?.getData('text/plain');
    return paste(typeof text === 'string' ? text : null, mode);
  }

  // Wires the keyboard. `host` is the grid's container; keys typed in the cell editor are left to the browser.
  function attach(host) {
    const typing = (e) => ['TEXTAREA', 'INPUT', 'SELECT'].includes(e.target.tagName);
    host.addEventListener('copy', (e) => !typing(e) && onCopyEvent(e, false));
    host.addEventListener('cut', (e) => !typing(e) && onCopyEvent(e, true));
    host.addEventListener('paste', (e) => !typing(e) && onPasteEvent(e));
    host.addEventListener('keydown', (e) => {
      if (typing(e)) return;
      if (e.key === 'Escape' && clip) {
        clip = null;
        mark(null);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'v') {
        // Ctrl+Shift+V: values only. The browser does not fire a paste event for it everywhere, so read the clipboard here.
        e.preventDefault();
        pasteButton('values');
      }
    });
  }

  return {
    attach,
    copy: () => copyButton(false),
    cut: () => copyButton(true),
    paste: (mode) => pasteButton(mode),
    hasClip: () => clip !== null,
    forget() {
      clip = null;
      mark(null);
    },
  };
}
