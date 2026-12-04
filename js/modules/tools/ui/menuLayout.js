// Menu layout editor (Tools tab, for people who may manage settings). The owner arranges the side menu groups, which modules sit in
// each, how a module's pages are grouped, and the four phone bottom-bar slots. Edits are kept in this screen until "Save changes";
// saving writes the shared setting and the open menu redraws at once. The layout only arranges: it never adds a page or gives access.
import { html, render } from '../../../shared/html.js';
import { sectionLabel } from '../../../shared/ui.js';
import { toast } from '../../../shared/toast.js';
import { navLinks } from '../../../core/registry.js';
import { BAR_SLOTS, DEFAULT_LAYOUT, MAX_GROUPS, MAX_NAME, barSlots, groupNav } from '../../../shared/navLayout.js';
import { loadMenuLayout, saveMenuLayout } from '../data/api.js';
import {
  addGroup,
  addTabGroup,
  deleteGroup,
  deleteTabGroup,
  moveGroup,
  moveModule,
  moveTab,
  moveTabGroup,
  placeModule,
  placeTab,
  renameGroup,
  renameTabGroup,
  setBarSlot,
} from '../domain/menuLayout.js';

const copy = (v) => JSON.parse(JSON.stringify(v));
const DEFAULT_REASON = 'Menu layout changed';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const opt = (value, label, selected) => html`<option value="${value}" ${selected ? 'selected' : ''}>${label}</option>`;

// Moves one place among the entries that are on screen. A saved layout can also name modules or pages this person cannot see; those
// are stepped over, so a click always moves something visible.
function hop(layout, id, delta, isShown, listOf, move) {
  let out = layout;
  for (let guard = 0; guard < 200; guard++) {
    const before = listOf(out);
    const i = before.indexOf(id);
    const next = move(out, id, delta);
    const j = listOf(next).indexOf(id);
    if (i < 0 || j === i) return out; // at the end of the list
    out = next;
    if (isShown(before[j])) return out;
  }
  return out;
}

// host: where to draw. modules: the modules this person may open (from the shell). Returns a function that stops the editor.
export function mountMenuLayout(host, { modules }) {
  const menuModules = modules.filter((m) => !m.nav?.hidden);
  const titles = new Map(menuModules.map((m) => [m.id, m.title]));
  const title = (id) => titles.get(id) ?? id;
  const shown = (id) => titles.has(id);
  const links = navLinks(modules);
  const state = {
    status: 'loading',
    baseline: null,
    draft: null,
    reason: DEFAULT_REASON,
    newGroup: '',
    newTab: {},
    open: new Set(),
    error: '',
    saving: false,
  };
  let stopped = false;
  let focus = null;

  const dirty = () => state.draft && !same(state.draft, state.baseline);
  const edit = (next, keepFocus) => {
    state.draft = next;
    state.error = '';
    focus = keepFocus ?? null;
    draw();
  };

  const moduleRow = (id, groupId, groups) =>
    html`<div class="tl-item">
      <span class="tl-title">${title(id)}</span>
      <span class="tl-btns">
        <button type="button" class="btn btn-sm" data-act="mod-up" data-id="${id}" aria-label="Move ${title(id)} up">↑</button>
        <button type="button" class="btn btn-sm" data-act="mod-down" data-id="${id}" aria-label="Move ${title(id)} down">↓</button>
        <select data-act="mod-move" data-id="${id}" aria-label="Group for ${title(id)}">
          ${groups.map((g) => opt(g.id, g.name, g.id === groupId))}${opt('', 'More (no group)', groupId === null)}
        </select>
      </span>
    </div>`;

  const groupBlock = (g, groups) => {
    const mine = g.modules.filter(shown);
    return html`<div class="tl-group">
      <div class="tl-head">
        <input
          class="tl-name"
          data-act="group-name"
          data-id="${g.id}"
          value="${g.name}"
          maxlength="${MAX_NAME}"
          aria-label="Name of group ${g.name}"
        />
        <span class="tl-btns">
          <button type="button" class="btn btn-sm" data-act="group-up" data-id="${g.id}" aria-label="Move group ${g.name} up">↑</button>
          <button type="button" class="btn btn-sm" data-act="group-down" data-id="${g.id}" aria-label="Move group ${g.name} down">↓</button>
          <button type="button" class="btn btn-sm" data-act="group-delete" data-id="${g.id}" aria-label="Delete group ${g.name}">
            Delete
          </button>
        </span>
      </div>
      ${mine.length === 0 ? html`<p class="muted small">Nothing in this group, so it is not shown in the menu.</p>` : mine.map((m) => moduleRow(m, g.id, groups))}
    </div>`;
  };

  const tabSection = (m) => {
    const pages = m.routes.filter((r) => r.title);
    if (m.hub || pages.length < 2) return '';
    const byPath = new Map(pages.map((r) => [r.path, r]));
    const list = state.draft.tabGroups[m.id] ?? [];
    const listed = new Set(list.flatMap((t) => t.paths));
    const loose = pages.filter((r) => !listed.has(r.path));
    const pageRow = (r, current) =>
      html`<div class="tl-item">
        <span class="tl-title">${r.title}</span>
        <span class="tl-btns">
          <button
            type="button"
            class="btn btn-sm"
            data-act="tab-up"
            data-mod="${m.id}"
            data-path="${r.path}"
            aria-label="Move ${r.title} up"
          >
            ↑
          </button>
          <button
            type="button"
            class="btn btn-sm"
            data-act="tab-down"
            data-mod="${m.id}"
            data-path="${r.path}"
            aria-label="Move ${r.title} down"
          >
            ↓
          </button>
          <select data-act="tab-move" data-mod="${m.id}" data-path="${r.path}" aria-label="Page group for ${r.title}">
            ${list.map((t, i) => opt(String(i), t.name, i === current))}${opt('', 'No group', current === null)}
          </select>
        </span>
      </div>`;
    return html`<details class="tl-module" data-mod="${m.id}" ${state.open.has(m.id) ? 'open' : ''}>
      <summary>${m.title} <span class="muted small">${list.length === 0 ? 'no page groups' : `${list.length} page groups`}</span></summary>
      ${list.map(
        (t, i) =>
          html`<div class="tl-group">
            <div class="tl-head">
              <input
                class="tl-name"
                data-act="tg-name"
                data-mod="${m.id}"
                data-i="${i}"
                value="${t.name}"
                maxlength="${MAX_NAME}"
                aria-label="Name of page group ${t.name}"
              />
              <span class="tl-btns">
                <button
                  type="button"
                  class="btn btn-sm"
                  data-act="tg-up"
                  data-mod="${m.id}"
                  data-i="${i}"
                  aria-label="Move page group ${t.name} up"
                >
                  ↑
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  data-act="tg-down"
                  data-mod="${m.id}"
                  data-i="${i}"
                  aria-label="Move page group ${t.name} down"
                >
                  ↓
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  data-act="tg-delete"
                  data-mod="${m.id}"
                  data-i="${i}"
                  aria-label="Delete page group ${t.name}"
                >
                  Delete
                </button>
              </span>
            </div>
            ${t.paths.filter((p) => byPath.has(p)).map((p) => pageRow(byPath.get(p), i))}
          </div>`,
      )}
      ${
        loose.length === 0
          ? ''
          : html`<div class="tl-group">
              <p class="tl-sub">Not in a group (shown first, with no label)</p>
              ${loose.map((r) => pageRow(r, null))}
            </div>`
      }
      ${
        list.length >= MAX_GROUPS
          ? ''
          : html`<div class="tl-add">
              <input
                data-act="tg-new"
                data-mod="${m.id}"
                value="${state.newTab[m.id] ?? ''}"
                maxlength="${MAX_NAME}"
                placeholder="New page group"
                aria-label="New page group for ${m.title}"
              />
              <button type="button" class="btn btn-sm" data-act="tg-add" data-mod="${m.id}">Add</button>
            </div>`
      }
    </details>`;
  };

  function draw() {
    if (stopped) return;
    if (state.status === 'loading')
      return render(
        host,
        html`${sectionLabel('Menu layout')}
          <p class="muted">Loading…</p>`,
      );
    if (state.status === 'error') {
      return render(
        host,
        html`${sectionLabel('Menu layout')}
          <p class="note note-error" role="alert">Could not load the menu layout. Reload and try again.</p>`,
      );
    }
    const d = state.draft;
    const loose = menuModules.filter((m) => !d.groups.some((g) => g.modules.includes(m.id)));
    const slots = Array.from({ length: BAR_SLOTS }, (_, i) => d.bar[i] ?? '');
    const preview = groupNav(links, d);
    const bar = barSlots(links, d);
    render(
      host,
      html`${sectionLabel('Menu layout')}
        <section class="card tl-editor">
          <p class="muted small">
            Arrange the side menu and the phone's bottom bar. This only changes the order and the names: it never gives anyone access to a
            page. Nothing changes for anyone until you press Save changes.
          </p>

          <h4 class="tl-h">Menu groups</h4>
          ${d.groups.map((g) => groupBlock(g, d.groups))}
          ${
            loose.length === 0
              ? ''
              : html`<div class="tl-group">
                  <p class="tl-sub">More (modules in no group)</p>
                  ${loose.map((m) => moduleRow(m.id, null, d.groups))}
                </div>`
          }
          ${
            d.groups.length >= MAX_GROUPS
              ? html`<p class="muted small">The menu can have up to ${MAX_GROUPS} groups.</p>`
              : html`<div class="tl-add">
                  <input
                    data-act="group-new"
                    value="${state.newGroup}"
                    maxlength="${MAX_NAME}"
                    placeholder="New group name"
                    aria-label="New group name"
                  />
                  <button type="button" class="btn btn-sm" data-act="group-add">Add group</button>
                </div>`
          }

          <h4 class="tl-h">Phone bottom bar</h4>
          <p class="muted small">Up to four modules. A slot left empty is filled with the next module in the menu.</p>
          <div class="tl-bar">
            ${slots.map(
              (id, i) =>
                html`<label class="field"
                  ><span>Slot ${i + 1}</span>
                  <select data-act="bar-slot" data-slot="${i}">
                    ${opt('', 'Next in menu', id === '')}${menuModules.map((m) => opt(m.id, m.title, m.id === id))}
                  </select></label
                >`,
            )}
          </div>

          <h4 class="tl-h">Page groups inside a module</h4>
          <p class="muted small">The pages across the top of a module can be grouped under labels, such as Daily and Reports.</p>
          ${menuModules.map(tabSection)}

          <h4 class="tl-h">Preview</h4>
          <ul class="tl-preview">
            ${preview.map((g) => html`<li><strong>${g.name}</strong> ${g.links.map((l) => l.title).join(', ')}</li>`)}
            <li><strong>Phone bar</strong> ${bar.map((l) => l.title).join(', ')}, More</li>
          </ul>

          ${state.error ? html`<p class="note note-error" role="alert">${state.error}</p>` : ''}
          <div class="tl-save">
            <label class="field"
              ><span>Reason (kept in the change history)</span>
              <input data-act="reason" value="${state.reason}" maxlength="120" />
            </label>
            <div class="actions">
              <button type="button" class="btn btn-primary" data-act="save" ${dirty() && !state.saving ? '' : 'disabled'}>
                ${state.saving ? 'Saving…' : 'Save changes'}
              </button>
              <button type="button" class="btn" data-act="discard" ${dirty() ? '' : 'disabled'}>Discard edits</button>
              <button type="button" class="btn btn-ghost" data-act="reset">Reset to default layout</button>
            </div>
            ${dirty() ? html`<p class="muted small" role="status">You have changes that are not saved yet.</p>` : ''}
          </div>
        </section>`,
    );
    if (focus) {
      host.querySelector(focus)?.focus();
      focus = null;
    }
  }

  // Selector that finds the same control again after the screen is redrawn.
  const sameControl = (el) =>
    `[data-act="${el.dataset.act}"]${['id', 'mod', 'path', 'i', 'slot'].map((k) => (el.dataset[k] === undefined ? '' : `[data-${k}="${el.dataset[k]}"]`)).join('')}`;

  async function save() {
    const reason = state.reason.trim();
    if (reason.length < 3) {
      state.error = 'Say why in a few words, so the change history makes sense later.';
      return draw();
    }
    state.saving = true;
    state.error = '';
    draw();
    try {
      await saveMenuLayout(state.draft, reason);
      state.baseline = copy(state.draft);
      state.reason = DEFAULT_REASON;
      toast('Menu layout saved');
    } catch {
      state.error = 'Could not save the menu layout. Your changes are still here. Check the connection and try again.';
    }
    state.saving = false;
    draw();
  }

  const onClick = (e) => {
    const el = e.target.closest('button[data-act]');
    if (!el || !host.contains(el)) return;
    const { act, id, mod, path } = el.dataset;
    const i = Number(el.dataset.i);
    const d = state.draft;
    const keep = sameControl(el);
    const modList = (l) => l.groups.find((g) => g.modules.includes(id))?.modules ?? [];
    const pathList = (l) => l.tabGroups[mod]?.find((t) => t.paths.includes(path))?.paths ?? [];
    const pageShown = (p) => modules.find((m) => m.id === mod)?.routes.some((r) => r.path === p && r.title);
    switch (act) {
      case 'group-up':
        return edit(moveGroup(d, id, -1), keep);
      case 'group-down':
        return edit(moveGroup(d, id, 1), keep);
      case 'group-delete':
        return edit(deleteGroup(d, id));
      case 'group-add':
        state.newGroup = '';
        return edit(addGroup(d, host.querySelector('[data-act="group-new"]')?.value ?? ''), '[data-act="group-new"]');
      case 'mod-up':
        return edit(hop(d, id, -1, shown, modList, moveModule), keep);
      case 'mod-down':
        return edit(hop(d, id, 1, shown, modList, moveModule), keep);
      case 'tg-up':
        return edit(moveTabGroup(d, mod, i, -1), keep);
      case 'tg-down':
        return edit(moveTabGroup(d, mod, i, 1), keep);
      case 'tg-delete':
        return edit(deleteTabGroup(d, mod, i));
      case 'tg-add': {
        const input = host.querySelector(`[data-act="tg-new"][data-mod="${mod}"]`);
        state.newTab[mod] = '';
        return edit(addTabGroup(d, mod, input?.value ?? ''), `[data-act="tg-new"][data-mod="${mod}"]`);
      }
      case 'tab-up':
        return edit(
          hop(d, path, -1, pageShown, pathList, (l, p, dl) => moveTab(l, mod, p, dl)),
          keep,
        );
      case 'tab-down':
        return edit(
          hop(d, path, 1, pageShown, pathList, (l, p, dl) => moveTab(l, mod, p, dl)),
          keep,
        );
      case 'reset':
        state.newGroup = '';
        return edit(copy(DEFAULT_LAYOUT));
      case 'discard':
        return edit(copy(state.baseline));
      case 'save':
        return save();
      default:
    }
  };

  const onChange = (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !host.contains(el)) return;
    const { act, id, mod, path } = el.dataset;
    const d = state.draft;
    const v = el.value;
    switch (act) {
      case 'group-name':
        return edit(renameGroup(d, id, v), sameControl(el));
      case 'tg-name':
        return edit(renameTabGroup(d, mod, Number(el.dataset.i), v), sameControl(el));
      case 'mod-move':
        return edit(placeModule(d, id, v === '' ? null : v), sameControl(el));
      case 'tab-move':
        return edit(placeTab(d, mod, path, v === '' ? null : Number(v)), sameControl(el));
      case 'bar-slot':
        return edit(setBarSlot(d, Number(el.dataset.slot), v), sameControl(el));
      default:
    }
  };

  // Typing in the "new" boxes and the reason box is remembered without redrawing, so the cursor stays where it is.
  const onInput = (e) => {
    const { act, mod } = e.target.dataset ?? {};
    if (act === 'group-new') state.newGroup = e.target.value;
    else if (act === 'tg-new') state.newTab[mod] = e.target.value;
    else if (act === 'reason') state.reason = e.target.value;
  };

  // A module's page groups stay open or closed as the owner left them when the screen is redrawn.
  const onToggle = (e) => {
    const d = e.target;
    if (!d.classList?.contains('tl-module')) return;
    if (d.open) state.open.add(d.dataset.mod);
    else state.open.delete(d.dataset.mod);
  };

  host.addEventListener('click', onClick);
  host.addEventListener('change', onChange);
  host.addEventListener('input', onInput);
  host.addEventListener('toggle', onToggle, true); // toggle does not bubble
  draw();
  loadMenuLayout().then(
    (layout) => {
      state.baseline = copy(layout);
      state.draft = copy(layout);
      state.status = 'ready';
      draw();
    },
    () => {
      state.status = 'error';
      draw();
    },
  );

  return () => {
    stopped = true;
    host.removeEventListener('click', onClick);
    host.removeEventListener('change', onChange);
    host.removeEventListener('input', onInput);
    host.removeEventListener('toggle', onToggle, true);
  };
}
