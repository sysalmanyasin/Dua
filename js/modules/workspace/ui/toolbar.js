// The toolbar above the grid: font, alignment, number format, borders, cells (insert, delete, size) and clear.
// It decides nothing about the database: every action is handed to act(build, options) (ui/sheet.js), which commits any text
// being typed, reads the sheet as it is NOW, calls build(context, extra) for a plan (domain/toolbarOps.js) and sends it.
// What each control shows comes from the active cell (domain/toolbarState.js). Every control that is shown works.
import {
  clearAll,
  clearContents,
  clearFormats,
  bordersFor,
  deleteAxis,
  formatPatch,
  freezeAxes,
  insertAxis,
  hideAxis,
  resizeAxis,
  showAxis,
} from '../domain/toolbarOps.js';
import { FONT_SIZES, FONTS, NUMBER_FORMATS, PALETTE, stepDecimals, toolbarState } from '../domain/toolbarState.js';
import { FONT_STACKS } from '../domain/grid.js';
import { mergePlan } from '../domain/merge.js';

const SVG = 'http://www.w3.org/2000/svg';

function el(tag, className, parent) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  parent?.append(n);
  return n;
}

// A small line drawing. `lines` are [x1, y1, x2, y2] in a 16 x 16 box.
function icon(lines, extra = '') {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const [x1, y1, x2, y2] of lines) {
    const l = document.createElementNS(SVG, 'line');
    for (const [k, v] of Object.entries({ x1, y1, x2, y2, stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round' }))
      l.setAttribute(k, String(v));
    svg.append(l);
  }
  if (extra) {
    const r = document.createElementNS(SVG, 'rect');
    for (const [k, v] of Object.entries({
      x: 2.5,
      y: 2.5,
      width: 11,
      height: 11,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.4,
      'stroke-dasharray': extra,
    }))
      r.setAttribute(k, String(v));
    svg.prepend(r);
  }
  return svg;
}
const ICONS = {
  left: [
    [2, 4, 14, 4],
    [2, 8, 9, 8],
    [2, 12, 12, 12],
  ],
  center: [
    [2, 4, 14, 4],
    [4.5, 8, 11.5, 8],
    [3, 12, 13, 12],
  ],
  right: [
    [2, 4, 14, 4],
    [7, 8, 14, 8],
    [4, 12, 14, 12],
  ],
  top: [
    [2, 2.5, 14, 2.5],
    [8, 5, 8, 13],
    [5.5, 7.5, 8, 5],
    [10.5, 7.5, 8, 5],
  ],
  middle: [
    [2, 8, 14, 8],
    [8, 3, 8, 6],
    [8, 10, 8, 13],
    [6, 5, 8, 6.5],
    [10, 5, 8, 6.5],
    [6, 11, 8, 9.5],
    [10, 11, 8, 9.5],
  ],
  bottom: [
    [2, 13.5, 14, 13.5],
    [8, 3, 8, 11],
    [5.5, 8.5, 8, 11],
    [10.5, 8.5, 8, 11],
  ],
};

// ───────── the popup menus ─────────
let openMenu = null; // { menu, anchor, close }
export function closeMenus() {
  openMenu?.close();
}

// Opens a menu under `anchor`. `fill(menu, close)` adds the contents. It closes on a tap outside, Escape, a resize or a scroll.
function showMenu(anchor, fill, { wide = false } = {}) {
  closeMenus();
  const menu = el('div', wide ? 'ws-menu ws-menu-wide' : 'ws-menu');
  menu.setAttribute('role', 'menu');
  let closed = false;
  const outside = (e) => {
    if (!menu.contains(e.target) && !anchor.contains(e.target)) close();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const items = [...menu.querySelectorAll('button:not(:disabled), input')];
      if (items.length === 0) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement);
      const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
      items[at < 0 ? 0 : next].focus();
    } else if (e.key === 'Tab') close();
  };
  // A page scroll closes the menu (it is fixed on screen and would be left behind). The grid scrolling itself, which it does when
  // it redraws after a change, must not.
  // Scroll events arrive a frame late: the one from the scroll that brought the button into view arrives just after the menu has
  // opened, so the first moments are ignored.
  const openedAt = performance.now();
  const onScroll = (e) => {
    if (performance.now() - openedAt < 300) return;
    if (e.target instanceof Element && e.target.closest('.ws-grid-scroll')) return;
    close();
  };
  function close(refocus = false) {
    if (closed) return;
    closed = true;
    menu.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', close);
    window.removeEventListener('scroll', onScroll, true);
    anchor.setAttribute('aria-expanded', 'false');
    if (openMenu?.menu === menu) openMenu = null;
    if (refocus) anchor.focus();
  }
  fill(menu, close);
  document.body.append(menu);
  // under the button, kept on screen
  const a = anchor.getBoundingClientRect();
  const w = menu.offsetWidth;
  const h = menu.offsetHeight;
  menu.style.left = `${Math.max(4, Math.min(a.left, window.innerWidth - w - 4))}px`;
  menu.style.top = `${a.bottom + h + 8 > window.innerHeight ? Math.max(4, a.top - h - 4) : a.bottom + 4}px`;
  anchor.setAttribute('aria-expanded', 'true');
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', close);
  window.addEventListener('scroll', onScroll, true);
  openMenu = { menu, anchor, close };
  menu.querySelector('button:not(:disabled)')?.focus();
  return close;
}

function menuItem(menu, label, onPick, { disabled = false, checked = null, danger = false } = {}) {
  const b = el('button', danger ? 'ws-menu-item ws-danger-text' : 'ws-menu-item', menu);
  b.type = 'button';
  b.setAttribute('role', checked === null ? 'menuitem' : 'menuitemradio');
  if (checked !== null) b.setAttribute('aria-checked', String(checked));
  b.textContent = (checked === true ? '✓ ' : checked === false ? '\u2003' : '') + label;
  b.disabled = disabled;
  b.addEventListener('click', onPick);
  return b;
}
function menuHeading(menu, text) {
  const h = el('div', 'ws-menu-heading', menu);
  h.textContent = text;
  h.setAttribute('role', 'presentation');
}

// ───────── the toolbar ─────────
// deps: act(build, options) -> Promise<{ kind, message }>; ask({ title, label, value, confirmLabel }) -> string | null;
// confirm({ title, message, confirmLabel, danger }) -> boolean; focusGrid(); setExtendMode(on); notify(text).
export function createToolbar(host, deps) {
  const root = el('div', 'ws-toolbar');
  root.setAttribute('role', 'toolbar');
  root.setAttribute('aria-label', 'Format and edit cells');
  host.replaceChildren(root);
  const controls = []; // { el, refresh(state) }
  let state = { editable: false, range: null, style: {}, view: toolbarState({}) };
  let borderWeight = 'thin';
  let extendOn = false;

  const group = (label) => {
    const g = el('div', 'ws-tb-group', root);
    g.setAttribute('role', 'group');
    g.setAttribute('aria-label', label);
    return g;
  };
  function button(parent, { label, text = null, svg = null, title = label, onClick, toggle = false, menu = false, wideText = false }) {
    const b = el('button', wideText ? 'ws-tb-btn ws-tb-wide' : 'ws-tb-btn', parent);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.title = title;
    if (toggle) b.setAttribute('aria-pressed', 'false');
    if (menu) {
      b.setAttribute('aria-haspopup', 'menu');
      b.setAttribute('aria-expanded', 'false');
    }
    if (svg) b.append(svg);
    if (text !== null) {
      const t = el('span', 'ws-tb-text', b);
      t.textContent = text;
    }
    // Do not take the focus away from the grid while pressing: the cell being edited keeps its cursor.
    b.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') e.preventDefault();
    });
    b.addEventListener('click', () => onClick(b));
    return b;
  }
  const reg = (node, refresh, { readOnlyOk = false, self = false } = {}) => {
    controls.push({ el: node, refresh, readOnlyOk, self });
    return node;
  };
  const done = () => deps.focusGrid();

  async function run(build, options) {
    closeMenus();
    const out = await deps.act(build, options);
    if (out && out.message) deps.notify(out.message);
    done();
    return out;
  }
  const patch = (changes) => (ctx) => formatPatch(ctx.sheet, ctx.range, changes, ctx.baseSeq);

  // ── undo and redo (a phone has no Ctrl key) ──
  const hist = group('History');
  const undoBtn = button(hist, {
    label: 'Undo',
    title: 'Undo the last change (Ctrl+Z)',
    text: 'Undo',
    wideText: true,
    onClick: () => deps.history.undo(),
  });
  const redoBtn = button(hist, { label: 'Redo', title: 'Redo (Ctrl+Y)', text: 'Redo', wideText: true, onClick: () => deps.history.redo() });
  reg(
    undoBtn,
    () => {
      undoBtn.disabled = !state.editable || !deps.history.canUndo();
      undoBtn.title = deps.history.canUndo() ? `Undo ${deps.history.label(false)} (Ctrl+Z)` : 'Nothing to undo';
    },
    { self: true },
  );
  reg(
    redoBtn,
    () => {
      redoBtn.disabled = !state.editable || !deps.history.canRedo();
      redoBtn.title = deps.history.canRedo() ? `Redo ${deps.history.label(true)} (Ctrl+Y)` : 'Nothing to redo';
    },
    { self: true },
  );

  // ── merge ──
  const mergeGroup = group('Merge');
  const mergeBtn = button(mergeGroup, {
    label: 'Merge or unmerge cells',
    title: 'Merge the selected cells, or unmerge a merged cell',
    text: 'Merge',
    wideText: true,
    onClick: () => run((ctx) => mergePlan(ctx.sheet, ctx.range, ctx.baseSeq)),
  });
  reg(mergeBtn, () => {});

  // ── sort (a phone has no right-click) ──
  const sortGroup = group('Sorting');
  const sortBtn = button(sortGroup, {
    label: 'Sort',
    title: 'Sort the rows by a column',
    text: 'Sort ▾',
    wideText: true,
    menu: true,
    onClick: (anchor) =>
      showMenu(anchor, (menu, close) => {
        const go = (fn) => () => {
          close();
          fn();
        };
        menuItem(
          menu,
          'Sort A to Z by this column',
          go(() => deps.sort.quick('asc')),
        );
        menuItem(
          menu,
          'Sort Z to A by this column',
          go(() => deps.sort.quick('desc')),
        );
        menuItem(
          menu,
          'Sort range…',
          go(() => deps.sort.dialog()),
        );
      }),
  });
  reg(sortBtn, () => {});
  const filterBtn = button(sortGroup, {
    label: 'Filter',
    title: 'Show only the rows you want in this column (only on your screen)',
    text: 'Filter',
    wideText: true,
    onClick: () => deps.filter.open(),
  });
  reg(filterBtn, () => {}, { readOnlyOk: true }); // a filter changes only this person's screen, so a reader can use it
  const findBtn = button(sortGroup, {
    label: 'Find and replace',
    title: 'Find and replace (Ctrl+F)',
    text: 'Find',
    wideText: true,
    onClick: () => deps.find.open(),
  });
  reg(findBtn, () => {}, { readOnlyOk: true });

  // ── file: import and export (CSV) ──
  const fileGroup = group('Import and export');
  const fileBtn = button(fileGroup, {
    label: 'File',
    title: 'Import a CSV or Excel file, download this sheet as CSV or Excel, or print it or save it as a PDF',
    text: 'File ▾',
    wideText: true,
    menu: true,
    onClick: (anchor) =>
      showMenu(anchor, (menu, close) => {
        const go = (fn) => () => {
          close();
          fn();
        };
        menuItem(
          menu,
          'Import a CSV or Excel file…',
          go(() => deps.file.importFile()),
          { disabled: !state.editable },
        );
        menuItem(
          menu,
          'Download this sheet as CSV',
          go(() => deps.file.download('sheet')),
        );
        menuItem(
          menu,
          'Download the selected cells as CSV',
          go(() => deps.file.download('selection')),
        );
        menuItem(
          menu,
          'Download this sheet as Excel',
          go(() => deps.file.download('sheet', 'xlsx')),
        );
        menuItem(
          menu,
          'Print or save as PDF…',
          go(() => deps.print.open()),
        );
      }),
  });
  reg(fileBtn, () => {}, { self: true }); // needs no selection, and a reader may export

  // ── fill and AutoSum (a phone has no Ctrl key; the square at the corner of the selection can also be dragged) ──
  const fillGroup = group('Fill');
  const fillDown = button(fillGroup, {
    label: 'Fill down',
    title: 'Copy the top row of the selection down (Ctrl+D)',
    text: 'Fill ↓',
    wideText: true,
    onClick: () => deps.fill.copy('down'),
  });
  const fillRight = button(fillGroup, {
    label: 'Fill right',
    title: 'Copy the left column of the selection to the right (Ctrl+R)',
    text: 'Fill →',
    wideText: true,
    onClick: () => deps.fill.copy('right'),
  });
  const autoSumBtn = button(fillGroup, {
    label: 'AutoSum',
    title: 'Add up the numbers above or to the left (Alt+=)',
    text: 'Σ Sum',
    wideText: true,
    onClick: () => deps.fill.autoSum(),
  });
  for (const b of [fillDown, fillRight, autoSumBtn]) reg(b, () => {});

  // ── clipboard (a phone has no Ctrl key) ──
  const clip = group('Clipboard');
  const copyBtn = button(clip, {
    label: 'Copy',
    title: 'Copy the selected cells (Ctrl+C)',
    text: 'Copy',
    wideText: true,
    onClick: () => deps.clipboard.copy(),
  });
  const cutBtn = button(clip, {
    label: 'Cut',
    title: 'Cut the selected cells (Ctrl+X)',
    text: 'Cut',
    wideText: true,
    onClick: () => deps.clipboard.cut(),
  });
  const pasteBtn = button(clip, {
    label: 'Paste',
    title: 'Paste at the selected cell (Ctrl+V)',
    text: 'Paste',
    wideText: true,
    onClick: () => deps.clipboard.paste('all'),
  });
  const pasteSpecial = button(clip, {
    label: 'Paste special',
    title: 'Paste only the values or only the formats',
    text: 'Paste ▾',
    wideText: true,
    menu: true,
    onClick: (anchor) =>
      showMenu(anchor, (menu, close) => {
        const go = (mode) => () => {
          close();
          deps.clipboard.paste(mode);
        };
        menuItem(menu, 'Values only', go('values'));
        menuItem(menu, 'Formats only', go('formats'));
      }),
  });
  reg(copyBtn, () => {}, { readOnlyOk: true });
  for (const b of [cutBtn, pasteBtn, pasteSpecial]) reg(b, () => {});

  // ── font ──
  const font = group('Text');
  const family = el('select', 'ws-tb-select ws-tb-family', font);
  family.setAttribute('aria-label', 'Font');
  family.title = 'Font';
  for (const f of FONTS) {
    const o = el('option', '', family);
    o.value = f.key ?? '';
    o.textContent = f.label;
    if (f.key) o.style.fontFamily = FONT_STACKS[f.key];
  }
  family.addEventListener('change', () => run(patch({ font: family.value === '' ? null : family.value })));
  reg(family, (s) => {
    family.value = s.view.font ?? '';
  });

  const size = el('select', 'ws-tb-select ws-tb-size', font);
  size.setAttribute('aria-label', 'Text size');
  size.title = 'Text size';
  for (const [value, label] of [['', 'Size'], ...FONT_SIZES.map((n) => [String(n), String(n)])]) {
    const o = el('option', '', size);
    o.value = value;
    o.textContent = label;
  }
  size.addEventListener('change', () => {
    const v = size.value === '' ? null : Number(size.value);
    run(patch({ size: v }));
  });
  reg(size, (s) => {
    size.value = s.style.size ? String(s.style.size) : '';
    if (s.style.size && !FONT_SIZES.includes(s.style.size)) {
      let o = size.querySelector('option[data-odd]');
      if (!o) {
        o = el('option', '', size);
        o.dataset.odd = '1';
      }
      o.value = String(s.style.size);
      o.textContent = String(s.style.size);
      size.value = String(s.style.size);
    }
  });

  const bold = button(font, {
    label: 'Bold',
    title: 'Bold (Ctrl+B)',
    text: 'B',
    toggle: true,
    onClick: () => run((ctx) => formatPatch(ctx.sheet, ctx.range, { weight: ctx.state.bold ? null : 'bold' }, ctx.baseSeq)),
  });
  bold.classList.add('ws-tb-bold');
  reg(bold, (s) => bold.setAttribute('aria-pressed', String(s.view.bold)));
  // italic, underline, strikethrough and wrap toggle a true/false key of the style
  const toggleKey = (parent, { key, label, title, text, className }) => {
    const b = button(parent, {
      label,
      title,
      text,
      toggle: true,
      onClick: () => run((ctx) => formatPatch(ctx.sheet, ctx.range, { [key]: ctx.state[key] ? null : true }, ctx.baseSeq)),
    });
    if (className) b.classList.add(className);
    reg(b, (s) => b.setAttribute('aria-pressed', String(s.view[key])));
    return b;
  };
  toggleKey(font, { key: 'italic', label: 'Italic', title: 'Italic (Ctrl+I)', text: 'I', className: 'ws-tb-italic' });
  toggleKey(font, { key: 'underline', label: 'Underline', title: 'Underline (Ctrl+U)', text: 'U', className: 'ws-tb-underline' });
  toggleKey(font, { key: 'strike', label: 'Strikethrough', title: 'Strikethrough', text: 'S', className: 'ws-tb-strike' });

  // colours: a swatch under a letter (text) or a square (fill); a palette opens under it
  function colourButton(parent, { label, glyph, key }) {
    const b = button(parent, {
      label,
      title: label,
      menu: true,
      onClick: (anchor) =>
        showMenu(
          anchor,
          (menu, close) => {
            const grid = el('div', 'ws-palette', menu);
            for (const row of PALETTE) {
              for (const hex of row) {
                const sw = el('button', 'ws-swatch', grid);
                sw.type = 'button';
                sw.style.backgroundColor = hex;
                sw.setAttribute('aria-label', hex);
                sw.title = hex;
                sw.addEventListener('click', () => {
                  close();
                  run(patch({ [key]: hex }));
                });
              }
            }
            const none = el('button', 'ws-menu-item', menu);
            none.type = 'button';
            none.textContent = key === 'bg' ? 'No fill' : 'Automatic';
            none.addEventListener('click', () => {
              close();
              run(patch({ [key]: null }));
            });
            const custom = el('label', 'ws-menu-item ws-menu-custom', menu);
            custom.append(document.createTextNode('Custom colour '));
            const input = el('input', '', custom);
            input.type = 'color';
            input.value = state.view[key] ?? (key === 'bg' ? '#ffffff' : '#000000');
            input.setAttribute('aria-label', `${label}: custom colour`);
            input.addEventListener('change', () => {
              close();
              run(patch({ [key]: input.value.toLowerCase() }));
            });
          },
          { wide: true },
        ),
    });
    const letter = el('span', 'ws-tb-glyph', b);
    letter.textContent = glyph;
    const bar = el('span', 'ws-tb-swatch', b);
    reg(b, (s) => {
      bar.style.backgroundColor = s.view[key] ?? (key === 'bg' ? 'transparent' : 'currentColor');
    });
    return b;
  }
  colourButton(font, { label: 'Text colour', glyph: 'A', key: 'color' });
  colourButton(font, { label: 'Fill colour', glyph: '▧', key: 'bg' });

  // ── alignment ──
  const align = group('Alignment');
  for (const [key, label] of [
    ['left', 'Align left'],
    ['center', 'Align centre'],
    ['right', 'Align right'],
  ]) {
    const b = button(align, {
      label,
      svg: icon(ICONS[key]),
      toggle: true,
      onClick: () => run((ctx) => formatPatch(ctx.sheet, ctx.range, { halign: ctx.state.halign === key ? null : key }, ctx.baseSeq)),
    });
    reg(b, (s) => b.setAttribute('aria-pressed', String(s.view.halign === key)));
  }
  for (const [key, label] of [
    ['top', 'Align top'],
    ['middle', 'Align middle'],
    ['bottom', 'Align bottom'],
  ]) {
    const b = button(align, {
      label,
      svg: icon(ICONS[key]),
      toggle: true,
      onClick: () => run((ctx) => formatPatch(ctx.sheet, ctx.range, { valign: ctx.state.valign === key ? null : key }, ctx.baseSeq)),
    });
    reg(b, (s) => b.setAttribute('aria-pressed', String(s.view.valign === key)));
  }

  toggleKey(align, {
    key: 'wrap',
    label: 'Wrap text',
    title: 'Wrap text: long text breaks over several lines (make the row taller to see them)',
    text: '↵',
    className: 'ws-tb-wrap',
  });

  // ── numbers ──
  const numbers = group('Numbers');
  const fmt = el('select', 'ws-tb-select ws-tb-format', numbers);
  fmt.setAttribute('aria-label', 'Number format');
  fmt.title = 'Number format';
  for (const f of NUMBER_FORMATS) {
    const o = el('option', '', fmt);
    o.value = f.key;
    o.textContent = f.label;
  }
  const custom = el('option', '', fmt);
  custom.value = 'custom';
  custom.textContent = 'Other';
  custom.hidden = true;
  fmt.addEventListener('change', () => {
    const f = NUMBER_FORMATS.find((x) => x.key === fmt.value);
    if (f) run(patch({ numfmt: f.numfmt }));
  });
  reg(fmt, (s) => {
    fmt.value = s.view.numberFormat;
  });
  const decimals = (label, delta, text) => {
    const b = button(numbers, {
      label,
      text,
      wideText: true,
      onClick: () =>
        run((ctx) => {
          const nf = stepDecimals(ctx.activeStyle, delta);
          return nf ? formatPatch(ctx.sheet, ctx.range, { numfmt: nf }, ctx.baseSeq) : { ok: true, ops: [] };
        }),
    });
    reg(b, (s) => {
      b.disabled = !s.editable || !s.view.canStepDecimals;
    });
  };
  decimals('Fewer decimals', -1, '.0←');
  decimals('More decimals', 1, '.00→');

  // ── borders ──
  const borders = group('Lines around cells');
  const bb = button(borders, {
    label: 'Borders',
    text: 'Borders',
    wideText: true,
    menu: true,
    svg: icon([], '2 0'),
    onClick: (anchor) =>
      showMenu(anchor, (menu, close) => {
        menuHeading(menu, 'Line');
        for (const [w, label] of [
          ['thin', 'Thin'],
          ['medium', 'Medium'],
          ['thick', 'Thick'],
        ]) {
          menuItem(
            menu,
            label,
            () => {
              borderWeight = w;
              close();
              bb.click();
            },
            { checked: borderWeight === w },
          );
        }
        menuHeading(menu, 'Draw');
        for (const [mode, label] of [
          ['all', 'All borders'],
          ['outer', 'Outer border'],
          ['top', 'Top'],
          ['bottom', 'Bottom'],
          ['left', 'Left'],
          ['right', 'Right'],
        ]) {
          menuItem(menu, label, () => {
            close();
            run((ctx) => bordersFor(ctx.sheet, ctx.range, mode, borderWeight, ctx.baseSeq));
          });
        }
        menuItem(menu, 'No borders', () => {
          close();
          run((ctx) => bordersFor(ctx.sheet, ctx.range, 'none', borderWeight, ctx.baseSeq));
        });
      }),
  });
  reg(bb, () => {});

  // ── rows, columns, size, clear ──
  const cells = group('Rows and columns');
  const countOf = (range, axis) => (axis === 'row' ? range.r2 - range.r1 + 1 : range.c2 - range.c1 + 1);
  const noun = (axis, n) => `${axis}${n === 1 ? '' : 's'}`;
  const insert = (axis, where) => (ctx) =>
    insertAxis(
      ctx.sheet,
      axis,
      where === 'before' ? (axis === 'row' ? ctx.range.r1 : ctx.range.c1) : axis === 'row' ? ctx.range.r2 : ctx.range.c2,
      countOf(ctx.range, axis),
      where,
      ctx.baseSeq,
      ctx.idSeed,
    );

  const ins = button(cells, {
    label: 'Insert',
    text: '＋ Insert',
    wideText: true,
    menu: true,
    title: 'Insert rows or columns',
    onClick: (anchor) =>
      showMenu(anchor, (menu, close) => {
        const r = state.range;
        const rn = r ? countOf(r, 'row') : 1;
        const cn = r ? countOf(r, 'col') : 1;
        const go = (axis, where) => () => {
          close();
          run(insert(axis, where));
        };
        menuItem(menu, `${rn === 1 ? 'Row' : `${rn} rows`} above`, go('row', 'before'));
        menuItem(menu, `${rn === 1 ? 'Row' : `${rn} rows`} below`, go('row', 'after'));
        menuItem(menu, `${cn === 1 ? 'Column' : `${cn} columns`} to the left`, go('col', 'before'));
        menuItem(menu, `${cn === 1 ? 'Column' : `${cn} columns`} to the right`, go('col', 'after'));
      }),
  });
  const del = button(cells, {
    label: 'Delete',
    text: '－ Delete',
    wideText: true,
    menu: true,
    title: 'Delete rows or columns',
    onClick: (anchor) =>
      showMenu(anchor, (menu, close) => {
        const r = state.range;
        const rn = r ? countOf(r, 'row') : 1;
        const cn = r ? countOf(r, 'col') : 1;
        const go = (axis) => () => {
          close();
          run(
            (ctx) => {
              const idx = axis === 'row' ? range(ctx.range.r1, ctx.range.r2) : range(ctx.range.c1, ctx.range.c2);
              return deleteAxis(ctx.sheet, axis, idx, ctx.baseSeq);
            },
            {
              confirm: (ctx) => {
                const n = countOf(ctx.range, axis);
                const ids = new Set(axis === 'row' ? ctx.range.rowIds : ctx.range.colIds);
                let filled = 0;
                for (const c of ctx.sheet.cells.values()) {
                  if (ids.has(axis === 'row' ? c.r : c.c) && (c.value !== null || c.formula !== null)) filled += 1;
                }
                return deps.confirm({
                  title: `Delete ${n} ${noun(axis, n)}?`,
                  message: `${filled === 0 ? 'They are empty.' : `They hold ${filled} filled cell${filled === 1 ? '' : 's'}.`} Formulas that point at ${n === 1 ? 'it' : 'them'} will show #REF!. This cannot be undone from here.`,
                  confirmLabel: `Delete ${noun(axis, n)}`,
                  danger: true,
                });
              },
            },
          );
        };
        menuItem(menu, `Delete ${rn === 1 ? 'row' : `${rn} rows`}`, go('row'), { danger: true });
        menuItem(menu, `Delete ${cn === 1 ? 'column' : `${cn} columns`}`, go('col'), { danger: true });
      }),
  });
  const sizeBtn = button(cells, {
    label: 'Row height and column width',
    text: 'Size',
    wideText: true,
    svg: icon([
      [2, 8, 14, 8],
      [2, 5, 2, 11],
      [14, 5, 14, 11],
      [5, 6, 2, 8],
      [5, 10, 2, 8],
      [11, 6, 14, 8],
      [11, 10, 14, 8],
    ]),
    menu: true,
    title: 'Row height and column width',
    onClick: (anchor) =>
      showMenu(anchor, (menu, close) => {
        const resize = (axis) => () => {
          close();
          run(
            (ctx, px) => {
              const ids = axis === 'row' ? ctx.range.rowIds : ctx.range.colIds;
              return resizeAxis(ctx.sheet, axis, Object.fromEntries(ids.map((id) => [id, px])));
            },
            {
              prepare: async (ctx) => {
                const ids = axis === 'row' ? ctx.range.rowIds : ctx.range.colIds;
                const sizes = axis === 'row' ? ctx.sheet.row_sizes : ctx.sheet.col_sizes;
                const now = sizes?.[ids[0]] ?? (axis === 'row' ? 28 : 96);
                for (;;) {
                  const text = await deps.ask({
                    title: axis === 'row' ? 'Row height' : 'Column width',
                    label: `${axis === 'row' ? 'Height' : 'Width'} in pixels (10 to 2000)`,
                    value: String(now),
                    confirmLabel: 'Set',
                    maxLength: 4,
                  });
                  if (text === null) return null;
                  const px = Number(text.trim());
                  if (Number.isInteger(px) && px >= 10 && px <= 2000) return px;
                }
              },
            },
          );
        };
        menuItem(menu, 'Row height…', resize('row'));
        menuItem(menu, 'Column width…', resize('col'));
        const hide = (axis) => () => {
          close();
          run((ctx) => hideAxis(ctx.sheet, axis, axis === 'row' ? ctx.range.rowIds : ctx.range.colIds));
        };
        const show = (axis) => () => {
          close();
          run((ctx) => showAxis(ctx.sheet, axis, null));
        };
        menuHeading(menu, 'Hide and show');
        menuItem(menu, 'Hide selected rows', hide('row'));
        menuItem(menu, 'Hide selected columns', hide('col'));
        menuItem(menu, 'Show all hidden rows', show('row'));
        menuItem(menu, 'Show all hidden columns', show('col'));
      }),
  });
  const clear = button(cells, {
    label: 'Clear',
    text: '⌫ Clear',
    wideText: true,
    menu: true,
    title: 'Clear cells',
    onClick: (anchor) =>
      showMenu(anchor, (menu, close) => {
        const go = (fn) => () => {
          close();
          run((ctx) => fn(ctx.sheet, ctx.range, ctx.baseSeq));
        };
        menuItem(menu, 'Clear contents', go(clearContents));
        menuItem(menu, 'Clear formats', go(clearFormats));
        menuItem(menu, 'Clear all', go(clearAll));
      }),
  });
  for (const b of [ins, del, sizeBtn, clear]) reg(b, () => {});

  // ── frozen panes ──
  const view = group('View');
  const freeze = button(view, {
    label: 'Freeze panes',
    title: 'Freeze rows and columns so they stay in view while the rest scrolls',
    text: '❄ Freeze',
    wideText: true,
    menu: true,
    onClick: (anchor) =>
      showMenu(anchor, (menu, close) => {
        const sheet = deps.peekSheet?.();
        const r = state.range;
        if (sheet) {
          menuHeading(
            menu,
            `${sheet.frozen_rows} row${sheet.frozen_rows === 1 ? '' : 's'} and ${sheet.frozen_cols} column${sheet.frozen_cols === 1 ? '' : 's'} frozen`,
          );
        }
        const go = (rows, cols) => () => {
          close();
          run((ctx) => freezeAxes(ctx.sheet, rows(ctx), cols(ctx)));
        };
        menuItem(
          menu,
          'Freeze rows above and columns left of the selection',
          go(
            (c) => c.range.r1,
            (c) => c.range.c1,
          ),
          { disabled: !r || (r.r1 === 0 && r.c1 === 0) },
        );
        menuItem(
          menu,
          'Freeze the top row',
          go(
            () => 1,
            (c) => c.sheet.frozen_cols,
          ),
        );
        menuItem(
          menu,
          'Freeze the first column',
          go(
            (c) => c.sheet.frozen_rows,
            () => 1,
          ),
        );
        menuItem(
          menu,
          'Unfreeze',
          go(
            () => 0,
            () => 0,
          ),
        );
      }),
  });
  reg(freeze, () => {});

  // ── selecting (for a finger: there is no Shift key) ──
  const select = group('Selection');
  const ext = button(select, {
    label: 'Select a range',
    title: 'Select a range: tap this, then tap the far corner of the cells',
    text: '▭ Range',
    wideText: true,
    toggle: true,
    onClick: () => {
      extendOn = !extendOn;
      deps.setExtendMode(extendOn);
      ext.setAttribute('aria-pressed', String(extendOn));
      if (extendOn) deps.notify('Tap the last cell of the range.');
      done();
    },
  });
  reg(ext, () => ext.setAttribute('aria-pressed', String(extendOn)));

  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

  // ── keeping the controls in step with the selection ──
  function refresh() {
    const view = toolbarState(state.style);
    state.view = view;
    const usable = state.editable && state.range !== null;
    for (const c of controls) {
      c.el.disabled = c.self ? false : c.readOnlyOk ? state.range === null : !usable && c.el !== ext;
      c.refresh({ ...state, view });
    }
    root.classList.toggle('is-disabled', !usable);
    root.title = state.editable ? '' : 'You can view this workbook but not change it.';
  }

  // Arrow keys move between the controls (a toolbar is one tab stop).
  root.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const items = [...root.querySelectorAll('button:not(:disabled), select:not(:disabled)')];
    const at = items.indexOf(document.activeElement);
    if (at < 0) return;
    e.preventDefault();
    const next =
      e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (at + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  });

  return {
    // state: { editable, range (the grid's range info or null), style (the active cell's style) }
    update(next) {
      state = { ...state, ...next };
      refresh();
    },
    // The facts the actions need that the screen does not pass (what the controls showed when pressed).
    view: () => toolbarState(state.style),
    destroy() {
      closeMenus();
      root.remove();
    },
  };
}
