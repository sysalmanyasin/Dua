// @vitest-environment jsdom
// The Workspace list: delete (to the Trash), archive and restore, from the row (feature: delete any workbook).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  listDocuments: vi.fn(),
  createDocument: vi.fn(),
  listFolders: vi.fn(),
  listUserState: vi.fn(),
  saveFolder: vi.fn(),
  setDocumentFlags: vi.fn(),
  setDocumentState: vi.fn(),
  searchNotes: vi.fn(),
  confirmAction: vi.fn(),
  askText: vi.fn(),
}));
vi.mock('../../js/modules/workspace/data/documents.js', () => ({
  listDocuments: m.listDocuments,
  createDocument: m.createDocument,
  listFolders: m.listFolders,
  listUserState: m.listUserState,
  saveFolder: m.saveFolder,
  setDocumentFlags: m.setDocumentFlags,
  setDocumentState: m.setDocumentState,
}));
vi.mock('../../js/modules/workspace/data/notes.js', () => ({ searchNotes: m.searchNotes }));
vi.mock('../../js/modules/workspace/data/workbooks.js', () => ({ createOperationSender: vi.fn() }));
vi.mock('../../js/modules/workspace/ui/panel.js', () => ({ confirmAction: m.confirmAction, askText: m.askText }));

import { mount } from '../../js/modules/workspace/ui/home.js';

const doc = (id, over = {}) => ({
  id,
  kind: 'workbook',
  title: `Book ${id}`,
  my_role: 'owner',
  owner_name: 'Owner',
  updated_at: new Date().toISOString(),
  archived_at: null,
  deleted_at: null,
  head_version: 1,
  member_count: 1,
  ...over,
});
let host;
let live; // what the server holds now, as the list RPC would return it per scope
const settle = () => new Promise((r) => setTimeout(r, 0));
const act = (id, name) => host.querySelector(`[data-doc="${id}"][data-doc-act="${name}"]`);
const notice = () => host.querySelector('.ws-banner')?.textContent.replace(/\s+/g, ' ').trim() ?? '';
const rowOf = (id) => host.querySelector(`[data-open="${id}"]`)?.closest('li') ?? null;
const flush = async () => {
  for (let i = 0; i < 4; i += 1) await settle();
};

beforeEach(async () => {
  host = document.createElement('div');
  document.body.append(host);
  live = [
    doc('w1'),
    doc('n1', { kind: 'note', title: 'My note' }),
    doc('s1', { title: 'Theirs', my_role: 'viewer', owner_name: 'Someone' }),
    doc('a1', { title: 'Old', archived_at: '2026-12-01T00:00:00Z' }),
  ];
  Object.values(m).forEach((f) => f.mockReset());
  m.listDocuments.mockImplementation(async ({ scope }) =>
    live
      .filter((d) => (scope === 'trash' ? d.deleted_at : !d.deleted_at && (scope !== 'archived' || d.archived_at)))
      .map((d) => ({ ...d })),
  );
  m.listFolders.mockResolvedValue([]);
  m.listUserState.mockResolvedValue([]);
  m.searchNotes.mockResolvedValue([]);
  m.setDocumentState.mockImplementation(async (id, action) => {
    const d = live.find((x) => x.id === id);
    if (action === 'delete') d.deleted_at = '2026-12-04T00:00:00Z';
    if (action === 'undelete') d.deleted_at = null;
    if (action === 'archive') d.archived_at = '2026-12-04T00:00:00Z';
    if (action === 'unarchive') d.archived_at = null;
    return { id, archived: !!d.archived_at, deleted: !!d.deleted_at };
  });
  m.confirmAction.mockResolvedValue(true);
  await mount(host, { ctx: { permissions: ['workspace.use', 'workspace.create'] } });
});
afterEach(() => host.remove());

describe('buttons on a row', () => {
  it('the owner gets Archive and Delete on every workbook and note; someone it is shared with gets nothing', () => {
    expect(act('w1', 'archive')).not.toBeNull();
    expect(act('w1', 'delete')).not.toBeNull();
    expect(act('n1', 'delete')).not.toBeNull();
    expect(rowOf('s1').querySelector('[data-doc-act]')).toBeNull();
  });
  it('an archived document offers Unarchive instead of Archive', () => {
    expect(act('a1', 'unarchive')).not.toBeNull();
    expect(act('a1', 'archive')).toBeNull();
  });
  it('the buttons name the document for a screen reader', () => {
    expect(act('w1', 'delete').getAttribute('aria-label')).toBe('Delete Book w1');
  });
});

describe('delete', () => {
  it('asks first, says what happens, then moves the workbook to the Trash and offers Undo', async () => {
    act('w1', 'delete').click();
    await flush();
    expect(m.confirmAction).toHaveBeenCalledTimes(1);
    const asked = m.confirmAction.mock.calls[0][0];
    expect(asked).toMatchObject({ title: 'Delete Book w1?', confirmLabel: 'Delete', danger: true });
    expect(asked.message).toContain('workbook moves to the Trash');
    expect(asked.message).toContain('shared with can no longer open it');
    expect(m.setDocumentState).toHaveBeenCalledWith('w1', 'delete', expect.stringMatching(/^[0-9a-f-]{36}$/));
    expect(rowOf('w1')).toBeNull(); // gone from the list
    expect(notice()).toContain('Book w1 is in the Trash.');
    expect(act('w1', 'undelete')).not.toBeNull(); // the Undo button
  });
  it('Undo brings it straight back', async () => {
    act('w1', 'delete').click();
    await flush();
    act('w1', 'undelete').click();
    await flush();
    expect(m.setDocumentState).toHaveBeenLastCalledWith('w1', 'undelete', expect.any(String));
    expect(rowOf('w1')).not.toBeNull();
    expect(notice()).toContain('Book w1 is back.');
  });
  it('changing your mind in the dialog changes nothing and sends nothing', async () => {
    m.confirmAction.mockResolvedValue(false);
    act('w1', 'delete').click();
    await flush();
    expect(m.setDocumentState).not.toHaveBeenCalled();
    expect(rowOf('w1')).not.toBeNull();
  });
  it('a note says "note" in the dialog', async () => {
    act('n1', 'delete').click();
    await flush();
    expect(m.confirmAction.mock.calls[0][0].message).toContain('note moves to the Trash');
  });
  it('a refusal by the database is shown, and nothing is claimed deleted', async () => {
    m.setDocumentState.mockRejectedValue(new Error('not allowed'));
    act('w1', 'delete').click();
    await flush();
    expect(host.querySelector('.note-error').textContent).toContain('not allowed');
    expect(notice()).toBe('');
    expect(rowOf('w1')).not.toBeNull();
  });
  it('a second press while the first is still being sent does nothing more', async () => {
    let release;
    m.setDocumentState.mockImplementationOnce(() => new Promise((r) => (release = r)));
    act('w1', 'archive').click();
    await settle();
    act('w1', 'archive').click();
    await settle();
    expect(m.setDocumentState).toHaveBeenCalledTimes(1);
    release({ id: 'w1', archived: true, deleted: false });
    await flush();
  });
  it('each delete uses its own operation key, so a second delete is not mistaken for a repeat of the first', async () => {
    act('w1', 'delete').click();
    await flush();
    act('n1', 'delete').click();
    await flush();
    const keys = m.setDocumentState.mock.calls.map((c) => c[2]);
    expect(new Set(keys).size).toBe(2);
  });
});

describe('Trash', () => {
  async function openTrash() {
    host.querySelector('[data-scope="trash"]').click();
    await flush();
  }
  it('shows deleted documents with Restore only (no Delete, no way to open them)', async () => {
    act('w1', 'delete').click();
    await flush();
    await openTrash();
    expect(rowOf('w1')).not.toBeNull();
    expect(act('w1', 'undelete').textContent.trim()).toBe('Restore');
    expect(act('w1', 'delete')).toBeNull();
    expect(host.querySelector('[data-open="w1"]').disabled).toBe(true);
  });
  it('Restore puts it back in the list', async () => {
    act('w1', 'delete').click();
    await flush();
    await openTrash();
    act('w1', 'undelete').click();
    await flush();
    expect(rowOf('w1')).toBeNull(); // no longer in the Trash
    host.querySelector('[data-scope="all"]').click();
    await flush();
    expect(rowOf('w1')).not.toBeNull();
  });
  it('changing tab clears the old message', async () => {
    act('w1', 'delete').click();
    await flush();
    expect(notice()).not.toBe('');
    await openTrash();
    expect(notice()).toBe('');
  });
});

describe('archive', () => {
  it('archives with an Undo, and unarchives', async () => {
    act('w1', 'archive').click();
    await flush();
    expect(m.confirmAction).not.toHaveBeenCalled(); // archiving loses nothing
    expect(m.setDocumentState).toHaveBeenLastCalledWith('w1', 'archive', expect.any(String));
    expect(notice()).toContain('Book w1 is archived');
    act('w1', 'unarchive').click();
    await flush();
    expect(m.setDocumentState).toHaveBeenLastCalledWith('w1', 'unarchive', expect.any(String));
    expect(notice()).toContain('Book w1 is unarchived.');
  });
});
