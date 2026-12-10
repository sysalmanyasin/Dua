// The sheet tabs under the grid, and the gestures on them: click to open a sheet, double-click (or F2) to rename it in place,
// right-click, long-press or the context-menu key for a menu (Rename, Move left, Move right, Delete). Every change goes through the
// sheet manager (ui/sheetManager.js), which owns the confirmations and the operation sender; this file only draws and listens.
// All text is set with textContent. Position is set through the DOM style API (the page refuses inline style attributes).
import { LONG_PRESS_MS, movedTooFar, tabMenuItems } from '../domain/tabMenu.js';
import { MAX_NAME } from '../domain/sheetManage.js';

// getSheets() -> live sheets in order; getActiveId(); canEdit(); manager -> createSheetManager(...); notify(text).
export function createSheetTabs(bar, { getSheets, getActiveId, canEdit, manager, notify = () => {} }) {
  let menu = null; // { node, id, opener }
  let renaming = null; // { id, input }
  let press = null; // { id, x, y, timer }
  let swallowClick = false;

  const tabOf = (id) => [...bar.querySelectorAll('.ws-tab')].find((b) => b.dataset.sheet === id) ?? null;

  function draw() {
    if (renaming) {
      if (getSheets().some((s) => s.id === renaming.id)) return; // never redraw under a box being typed in
      renaming = null;
    }
    if (menu && !getSheets().some((s) => s.id === menu.id)) closeMenu(false);
    const live = getSheets();
    const current = getActiveId();
    bar.hidden = live.length === 0;
    bar.replaceChildren(
      ...live.map((sh) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = sh.id === current ? 'ws-tab is-active' : 'ws-tab';
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', sh.id === current ? 'true' : 'false');
        if (canEdit()) b.setAttribute('aria-haspopup', 'menu');
        b.dataset.sheet = sh.id;
        b.textContent = sh.name;
        return b;
      }),
    );
  }

  // ── rename in place ──
  function startRename(id) {
    const tab = tabOf(id);
    const sheet = getSheets().find((s) => s.id === id);
    if (!tab || !sheet || !canEdit() || renaming) return;
    closeMenu(false);
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'ws-tab-input';
    input.value = sheet.name;
    input.maxLength = MAX_NAME;
    input.setAttribute('aria-label', `Rename ${sheet.name}`);
    input.autocomplete = 'off';
    input.spellcheck = false;
    tab.replaceWith(input);
    renaming = { id, input };
    input.focus();
    input.select();
    let done = false;
    const finish = async (commit, fromBlur) => {
      if (done) return;
      if (commit) {
        const r = await manager.renameTo(id, input.value);
        if (!r.ok) {
          if (fromBlur) {
            notify(`The sheet was not renamed. ${r.reason}`);
          } else {
            notify(r.reason); // a bad name: keep the box open so nothing typed is lost
            input.focus();
            return;
          }
        }
      }
      done = true;
      renaming = null;
      draw();
    };
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true, false);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finish(false, false);
      }
    });
    input.addEventListener('blur', () => finish(true, true));
  }

  // ── the menu ──
  function closeMenu(returnFocus = true) {
    if (!menu) return;
    const { node, id } = menu;
    menu = null;
    node.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', menuKeys, true);
    if (returnFocus) tabOf(id)?.focus();
  }
  function outside(e) {
    if (menu && !menu.node.contains(e.target)) closeMenu(false);
  }
  function menuKeys(e) {
    if (!menu) return;
    const items = [...menu.node.querySelectorAll('button:not(:disabled)')];
    const at = items.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length) items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    }
  }

  function openMenu(id, x, y) {
    if (!canEdit()) return;
    closeMenu(false);
    const unsavedReason = manager.guardDelete(getSheets().find((s) => s.id === id) ?? {});
    const items = tabMenuItems(getSheets(), id, { canEdit: canEdit(), unsavedReason });
    if (items.length === 0) return;
    const node = document.createElement('div');
    node.className = 'ws-tab-menu';
    node.setAttribute('role', 'menu');
    node.setAttribute('aria-label', `${getSheets().find((s) => s.id === id)?.name ?? 'Sheet'} tab`);
    for (const item of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = item.act === 'delete' ? 'ws-tab-menu-item ws-danger-text' : 'ws-tab-menu-item';
      b.setAttribute('role', 'menuitem');
      b.dataset.tabAct = item.act;
      b.textContent = item.label;
      b.disabled = !item.enabled;
      node.append(b);
      if (item.reason) {
        const why = document.createElement('p');
        why.className = 'ws-tab-menu-why';
        why.textContent = item.reason;
        node.append(why);
      }
    }
    node.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-tab-act]');
      if (!b || b.disabled) return;
      const act = b.dataset.tabAct;
      closeMenu(false);
      if (act === 'rename') startRename(id);
      else if (act === 'duplicate') manager.duplicateSheet(id);
      else if (act === 'delete') manager.deleteSheet(id);
      else if (act === 'earlier') manager.moveSheet(id, -1);
      else if (act === 'later') manager.moveSheet(id, 1);
    });
    document.body.append(node);
    menu = { node, id };
    // beside the finger or pointer, kept inside the screen
    const w = node.offsetWidth || 200;
    const h = node.offsetHeight || 200;
    const maxX = Math.max((globalThis.innerWidth || 400) - w - 8, 8);
    const maxY = Math.max((globalThis.innerHeight || 600) - h - 8, 8);
    node.style.left = `${Math.min(Math.max(x, 8), maxX)}px`;
    node.style.top = `${Math.min(Math.max(y - h, 8), maxY)}px`; // above the tabs, which sit at the bottom
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', menuKeys, true);
    node.querySelector('button:not(:disabled)')?.focus();
  }

  const idOf = (e) => e.target.closest?.('.ws-tab')?.dataset.sheet ?? null;

  bar.addEventListener('contextmenu', (e) => {
    const id = idOf(e);
    if (!id || !canEdit()) return;
    e.preventDefault();
    openMenu(id, e.clientX, e.clientY);
  });
  bar.addEventListener('dblclick', (e) => {
    const id = idOf(e);
    if (id && canEdit()) {
      e.preventDefault();
      startRename(id);
    }
  });
  bar.addEventListener('keydown', (e) => {
    const id = idOf(e);
    if (!id || !canEdit() || e.target.tagName === 'INPUT') return;
    if (e.key === 'F2') {
      e.preventDefault();
      startRename(id);
    } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault();
      const box = e.target.getBoundingClientRect();
      openMenu(id, box.left, box.top);
    }
  });
  // A finger held on a tab (it fires contextmenu on some phones, not all: both are handled and the menu opens once).
  bar.addEventListener('pointerdown', (e) => {
    const id = idOf(e);
    if (!id || !canEdit() || e.pointerType === 'mouse') return;
    cancelPress();
    press = {
      id,
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        const at = press;
        press = null;
        if (!at) return;
        swallowClick = true; // the lift of the finger must not also open the sheet
        openMenu(at.id, at.x, at.y);
      }, LONG_PRESS_MS),
    };
  });
  bar.addEventListener('pointermove', (e) => {
    if (press && movedTooFar(e.clientX - press.x, e.clientY - press.y)) cancelPress();
  });
  function cancelPress() {
    if (press) clearTimeout(press.timer);
    press = null;
  }
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) bar.addEventListener(type, cancelPress);
  bar.addEventListener(
    'click',
    (e) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.stopPropagation();
      e.preventDefault();
    },
    true,
  );

  // Leaving the screen: the menu lives on the page, outside the sheet, so it must be taken away with it.
  function destroy() {
    cancelPress();
    closeMenu(false);
  }

  return { draw, destroy, startRename, openMenu, closeMenu, isRenaming: () => renaming !== null, isMenuOpen: () => menu !== null };
}
