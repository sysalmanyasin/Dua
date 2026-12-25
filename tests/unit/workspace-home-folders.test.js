// @vitest-environment jsdom
// The Workspace list opens on "Not in a folder", with Notes and Sheets as two closed cards.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ listDocuments: vi.fn(), listFolders: vi.fn(), listUserState: vi.fn() }));
vi.mock('../../js/modules/workspace/data/documents.js', () => ({
  ...m,
  createDocument: vi.fn(),
  saveFolder: vi.fn(),
  setDocumentFlags: vi.fn(),
  setDocumentState: vi.fn(),
}));
vi.mock('../../js/modules/workspace/data/notes.js', () => ({ searchNotes: vi.fn(async () => []) }));
vi.mock('../../js/modules/workspace/data/workbooks.js', () => ({ createOperationSender: vi.fn() }));

import { mount } from '../../js/modules/workspace/ui/home.js';

const doc = (id, kind) => ({ id, kind, title: id, my_role: 'owner', updated_at: new Date().toISOString() });
let host;
const groups = () => [...host.querySelectorAll('details.ws-group')];
const titles = () => [...host.querySelectorAll('[data-open]')].map((b) => b.dataset.open);
const chip = (id) => host.querySelector(`.pill[data-folder="${id}"]`);

beforeEach(async () => {
  document.body.replaceChildren((host = document.createElement('div')));
  m.listDocuments.mockResolvedValue([doc('loose-note', 'note'), doc('loose-sheet', 'workbook'), doc('filed-sheet', 'workbook')]);
  m.listFolders.mockResolvedValue([{ id: 'f1', name: 'Audit Data' }]);
  m.listUserState.mockResolvedValue([{ document_id: 'filed-sheet', folder_id: 'f1' }]);
  await mount(host, { ctx: { permissions: ['workspace.create'] } });
});

describe('the workspace list', () => {
  it('opens on documents that are not in a folder', () => {
    expect(chip('none').getAttribute('aria-pressed')).toBe('true');
    expect(titles()).toEqual(['loose-note', 'loose-sheet']);
  });
  it('shows Notes and Sheets as closed cards with a count, in every folder', () => {
    for (const id of ['none', 'f1', '']) {
      chip(id).click();
      expect(groups().map((g) => g.querySelector('summary b').textContent)).toEqual(['Notes', 'Sheets']);
      expect(groups().every((g) => !g.open)).toBe(true);
    }
    expect(groups().map((g) => g.querySelector('summary span').textContent)).toEqual(['1', '2']);
  });
  it('keeps a card open when the list is redrawn', () => {
    groups()[1].querySelector('summary').click();
    chip('f1').click();
    expect(groups().map((g) => g.open)).toEqual([false, true]);
  });
  it('searches every folder and opens the cards so results are seen', async () => {
    vi.useFakeTimers();
    const q = host.querySelector('#ws-q');
    q.value = 'sheet';
    q.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(400);
    expect(titles()).toContain('filed-sheet');
    expect(groups().every((g) => g.open)).toBe(true);
    vi.useRealTimers();
  });
});
