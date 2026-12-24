// Workspace home: your notes and notes shared with you, search, personal folders, and the way into a note.
import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { roleLabel } from '../domain/permissions.js';
import { cleanQuery, kindLabel, newId, nextCursor, OPEN_KEY, relativeWhen } from '../domain/documents.js';
import {
  createDocument,
  listDocuments,
  listFolders,
  listUserState,
  saveFolder,
  setDocumentFlags,
  setDocumentState,
} from '../data/documents.js';
import { searchNotes } from '../data/notes.js';
import { buildOp } from '../domain/spreadsheet.js';
import { createOperationSender } from '../data/workbooks.js';
import { askText, confirmAction } from './panel.js';

export function openDocument(id, kind = 'note') {
  sessionStorage.setItem(OPEN_KEY, id);
  location.hash = kind === 'note' ? '#/workspace/note' : kind === 'workbook' ? '#/workspace/sheet' : '#/workspace';
}

const SCOPES = [
  ['all', 'All'],
  ['mine', 'Mine'],
  ['shared', 'Shared with me'],
  ['archived', 'Archived'],
  ['trash', 'Trash'],
];

export async function mount(el, { ctx } = {}) {
  const canCreate = new Set(ctx?.permissions ?? []).has('workspace.create');
  const s = {
    scope: 'all',
    query: '',
    folder: 'none',
    open: new Set(), // the Notes and Sheets cards the person has opened; closed until then
    docs: [],
    more: false,
    textHits: [],
    folders: [],
    flags: new Map(),
    loading: true,
    error: '',
    busy: false,
    known: new Map(), // every document seen so far, by id (a deleted one has left the list but Undo still needs its name)
    notice: null, // { text, undo: documentId | null } after a delete, archive or restore
  };
  let searchTimer = null;
  let token = 0;

  render(
    el,
    html`${hero({ label: 'Dua Workspace', title: 'Notes and sheets', sub: 'Write notes, share them with colleagues, and find them again.' })}
      <section class="card ws-home">
        <div class="ws-toolbar-row">
          <button class="btn btn-primary" data-act="new-workbook" ${canCreate ? '' : 'disabled'}>New workbook</button>
          <button class="btn" data-act="new-note" ${canCreate ? '' : 'disabled'}>New note</button>
          <button class="btn btn-ghost" data-act="new-folder">New folder</button>
          <span class="ws-grow"></span>
          <label class="field ws-search"
            ><span class="ws-sr">Search</span><input id="ws-q" type="search" placeholder="Search your documents" autocomplete="off"
          /></label>
        </div>
        ${canCreate ? '' : html`<p class="muted">You can open what is shared with you. Ask the owner if you need to create your own notes.</p>`}
        <div id="ws-tabs" class="tabs-seg" role="tablist" aria-label="Which documents"></div>
        <div id="ws-folders" class="ws-chips" aria-label="Folders"></div>
        <div id="ws-list" aria-live="polite"></div>
      </section>`,
  );
  const $ = (sel) => el.querySelector(sel);

  // A search looks in every folder, so a filed document is never reported as missing.
  const rowsInFolder = () => {
    if (!s.folder || s.query) return s.docs;
    return s.docs.filter((d) => {
      const f = s.flags.get(d.id)?.folder_id ?? null;
      return s.folder === 'none' ? f === null : f === s.folder;
    });
  };

  function drawTabs() {
    render(
      $('#ws-tabs'),
      html`${SCOPES.map(([k, label]) => html`<button class="tab" role="tab" data-scope="${k}" aria-selected="${s.scope === k}">${label}</button>`)}`,
    );
    const chips = [['none', 'Not in a folder'], ['', 'Every folder'], ...s.folders.map((f) => [f.id, f.name])];
    render(
      $('#ws-folders'),
      html`${chips.map(([id, name]) => html`<button class="pill ${s.folder === id ? 'is-active' : ''}" data-folder="${id}" aria-pressed="${s.folder === id}">${name}</button>`)}`,
    );
  }

  function docRow(d) {
    const flag = s.flags.get(d.id);
    const owner = d.my_role === 'owner';
    const folderPick = s.folders.length
      ? html`<label class="ws-inline"
          ><span>Folder</span
          ><select data-move="${d.id}" aria-label="Folder for ${d.title}">
            <option value="">No folder</option>
            ${s.folders.map((f) => html`<option value="${f.id}" ${flag?.folder_id === f.id ? 'selected' : ''}>${f.name}</option>`)}
          </select></label
        >`
      : '';
    const ownerActions =
      owner && !d.deleted_at
        ? html`<button class="ws-menu-item" data-doc-act="${d.archived_at ? 'unarchive' : 'archive'}" data-doc="${d.id}">
              ${d.archived_at ? 'Unarchive' : 'Archive'}</button
            ><button class="ws-menu-item ws-danger-text" data-doc-act="delete" data-doc="${d.id}" aria-label="Delete ${d.title}">
              Delete
            </button>`
        : '';
    return html`<li class="ws-row ws-doc">
      <button class="ws-open" data-open="${d.id}" data-kind="${d.kind}" ${d.deleted_at ? 'disabled' : ''}>
        <strong>${d.title}</strong>
        <span class="muted">${owner ? 'You' : d.owner_name} · edited ${relativeWhen(d.updated_at)}</span>
      </button>
      <span class="status-word">${roleLabel(d.my_role)}</span>
      ${owner && d.deleted_at ? html`<button class="btn btn-sm" data-doc-act="undelete" data-doc="${d.id}">Restore</button>` : ''}
      ${
        ownerActions || folderPick
          ? html`<details class="ws-more">
              <summary class="btn btn-sm btn-ghost" aria-label="More for ${d.title}">⋯</summary>
              <div class="ws-more-list">${folderPick}${ownerActions}</div>
            </details>`
          : ''
      }
    </li>`;
  }

  const groupCard = (kind, label, docs) =>
    html`<details class="ws-group" data-kind="${kind}" ${s.query || s.open.has(kind) ? 'open' : ''}>
      <summary><b>${label}</b><span>${docs.length}${s.more ? '+' : ''}</span></summary>
      ${
        docs.length
          ? html`<ul class="ws-list">
              ${docs.map(docRow)}
            </ul>`
          : html`<p class="muted">No ${label.toLowerCase()} here.</p>`
      }
    </details>`;

  function drawList() {
    const rows = rowsInFolder();
    const hits = s.textHits.filter((h) => !s.docs.some((d) => d.id === h.document_id));
    render(
      $('#ws-list'),
      html`${s.error ? html`<p class="note-error" role="alert">${s.error}</p>` : ''}
      ${
        s.notice
          ? html`<p class="ws-banner" role="status">
              ${s.notice.text}
              ${s.notice.undo ? html`<button class="btn btn-sm" data-doc-act="${s.notice.undoAct}" data-doc="${s.notice.undo}">Undo</button>` : ''}
            </p>`
          : ''
      }
      ${s.loading ? html`<p class="muted">Loading…</p>` : ''}
      ${!s.loading && !rows.length && !hits.length && !s.error ? html`<p class="muted">${s.query ? 'Nothing matches that search.' : s.scope === 'trash' ? 'The trash is empty.' : 'No documents here yet.'}</p>` : ''}
      ${
        rows.length
          ? [
              ['note', 'Notes'],
              ['workbook', 'Sheets'],
            ].map(([kind, label]) =>
              groupCard(
                kind,
                label,
                rows.filter((d) => d.kind === kind),
              ),
            )
          : ''
      }
      ${s.more ? html`<button class="btn btn-sm" data-act="more">Show more</button>` : ''}
      ${
        hits.length
          ? html`<h3 class="sec-label">Also found in note text</h3>
              <ul class="ws-list">
                ${hits.map(
                  (h) =>
                    html`<li class="ws-row ws-doc">
                      <button class="ws-open" data-open="${h.document_id}" data-kind="note">
                        <strong>${h.title}</strong><span class="muted">${h.excerpt}</span>
                      </button>
                      <span class="pill">${roleLabel(h.my_role)}</span>
                    </li>`,
                )}
              </ul>`
          : ''
      }`,
    );
  }

  async function load({ append = false } = {}) {
    const mine = ++token;
    s.loading = true;
    s.error = '';
    drawList();
    try {
      const after = append ? nextCursor(s.docs) : null;
      const [rows, hits] = await Promise.all([
        listDocuments({ scope: s.scope, query: s.query || null, after, limit: 50 }),
        s.query.length >= 2 && s.scope !== 'trash' ? searchNotes(s.query).catch(() => []) : Promise.resolve([]),
      ]);
      if (mine !== token) return;
      s.docs = append ? [...s.docs, ...rows] : rows;
      for (const d of rows) s.known.set(d.id, d);
      s.more = rows.length === 50;
      s.textHits = hits;
    } catch (e) {
      if (mine !== token) return;
      s.error = e.message;
    }
    s.loading = false;
    drawList();
  }

  async function loadOrganisation() {
    try {
      const [folders, state] = await Promise.all([listFolders(), listUserState()]);
      s.folders = folders;
      s.flags = new Map(state.map((r) => [r.document_id, r]));
    } catch {
      // Folders are a convenience: the list still works without them.
    }
    drawTabs();
    drawList();
  }

  // Delete (to the Trash), archive, and the ways back. The database lets only the owner do these; the buttons only appear for the owner.
  async function changeDocument(id, act) {
    const d = s.docs.find((x) => x.id === id) ?? s.known.get(id);
    if (!d || s.busy) return;
    const what = kindLabel(d.kind).toLowerCase();
    if (act === 'delete') {
      const yes = await confirmAction({
        title: `Delete ${d.title}?`,
        message: `This ${what} moves to the Trash. People it is shared with can no longer open it. You can bring it back from the Trash tab, or press Undo right away.`,
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!yes) return;
    }
    s.busy = true;
    s.error = '';
    let failed = '';
    try {
      await setDocumentState(id, act, newId());
      s.notice =
        act === 'delete'
          ? { text: `${d.title} is in the Trash.`, undo: id, undoAct: 'undelete' }
          : act === 'undelete'
            ? { text: `${d.title} is back.`, undo: null }
            : act === 'archive'
              ? { text: `${d.title} is archived. It can be read but not changed.`, undo: id, undoAct: 'unarchive' }
              : { text: `${d.title} is unarchived.`, undo: null };
    } catch (err) {
      s.notice = null;
      failed = err.message;
    }
    s.busy = false;
    await load();
    if (failed) {
      s.error = failed;
      drawList();
    }
  }
  el.addEventListener('click', async (e) => {
    const menu = e.target.closest('details.ws-more');
    for (const other of el.querySelectorAll('details.ws-more[open]')) if (other !== menu) other.open = false;
    const card = e.target.closest('summary')?.parentElement;
    if (card?.matches('.ws-group')) {
      // read before the browser flips it
      if (card.open) s.open.delete(card.dataset.kind);
      else s.open.add(card.dataset.kind);
      return;
    }
    const b = e.target.closest('button');
    if (!b || !el.contains(b)) return;
    if (b.dataset.scope) {
      s.scope = b.dataset.scope;
      s.notice = null;
      drawTabs();
      load();
    } else if (b.dataset.folder !== undefined && b.matches('.pill')) {
      s.folder = b.dataset.folder;
      drawTabs();
      drawList();
    } else if (b.dataset.docAct) {
      await changeDocument(b.dataset.doc, b.dataset.docAct);
    } else if (b.dataset.open) {
      openDocument(b.dataset.open, b.dataset.kind);
    } else if (b.dataset.act === 'more') {
      load({ append: true });
    } else if (b.dataset.act === 'new-note' && !s.busy) {
      s.busy = true;
      b.disabled = true;
      try {
        const doc = await createDocument({ id: newId(), kind: 'note', title: 'Untitled note', key: newId() });
        openDocument(doc.id, 'note');
        return;
      } catch (err) {
        s.error = err.message;
        drawList();
      }
      s.busy = false;
      b.disabled = !canCreate;
    } else if (b.dataset.act === 'new-workbook' && !s.busy) {
      s.busy = true;
      b.disabled = true;
      try {
        const doc = await createDocument({ id: newId(), kind: 'workbook', title: 'Untitled workbook', key: newId() });
        // A new workbook starts with no sheet. Try to add the first one now; if that fails the workbook still opens and
        // offers "Add a sheet" itself.
        try {
          const sender = createOperationSender({ docId: doc.id });
          sender.enqueue(buildOp('add_sheet', { sheet_id: newId(), name: 'Sheet1' }));
          await sender.flush();
        } catch {
          // handled on the workbook page
        }
        openDocument(doc.id, 'workbook');
        return;
      } catch (err) {
        s.error = err.message;
        drawList();
      }
      s.busy = false;
      b.disabled = !canCreate;
    } else if (b.dataset.act === 'new-folder') {
      const name = await askText({ title: 'New folder', label: 'Folder name', confirmLabel: 'Create', maxLength: 80 });
      if (!name) return;
      try {
        await saveFolder({ name, key: newId() });
        await loadOrganisation();
      } catch (err) {
        s.error = err.message;
        drawList();
      }
    }
  });
  el.addEventListener('change', async (e) => {
    const sel = e.target.closest('select[data-move]');
    if (!sel) return;
    const id = sel.dataset.move;
    const prev = s.flags.get(id);
    try {
      await setDocumentFlags(id, { folderId: sel.value || null, pinned: !!prev?.pinned, offline: !!prev?.offline_pinned });
      s.flags.set(id, { ...(prev ?? { document_id: id }), folder_id: sel.value || null });
    } catch (err) {
      s.error = err.message;
    }
    drawList();
    // Arrow keys change a closed select one step at a time, so keep the menu open where the person was.
    const again = el.querySelector(`select[data-move="${id}"]`);
    if (again) {
      again.closest('details').open = true;
      again.focus();
    }
  });
  // Escape shuts an open "⋯" menu and puts focus back on its button.
  el.addEventListener('keydown', (e) => {
    const menu = e.key === 'Escape' && e.target.closest('details.ws-more[open]');
    if (!menu) return;
    menu.open = false;
    menu.querySelector('summary').focus();
  });
  $('#ws-q').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      s.query = cleanQuery(e.target.value);
      load();
    }, 300);
  });
  // Leaving the page cancels a pending search.
  addEventListener('hashchange', () => clearTimeout(searchTimer), { once: true });

  drawTabs();
  await Promise.all([load(), loadOrganisation()]);
}
