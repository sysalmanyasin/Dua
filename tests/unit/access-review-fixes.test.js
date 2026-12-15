// @vitest-environment jsdom
// Whole-branch review findings, each pinned: a pinned notice must not hide the panel's find row, a locked owner says so in words,
// leaving the PIN dialog while a save is in flight must not lose the outcome, buttons name their person, and the row keeps room
// for the name on a tablet.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '../../js/shared/html.js';

const api = vi.hoisted(() => ({
  listPeople: vi.fn(),
  lockedUsernames: vi.fn(),
  listPermissionCatalog: vi.fn(),
  listUserPermissions: vi.fn(),
  listAllUserPermissions: vi.fn(),
  setPin: vi.fn(),
  unlock: vi.fn(),
  setDisabled: vi.fn(),
  setRole: vi.fn(),
  setPermission: vi.fn(),
}));
vi.mock('../../js/modules/access/data/api.js', () => api);
HTMLDialogElement.prototype.showModal ??= function () {
  this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close ??= function () {
  this.removeAttribute('open');
  this.dispatchEvent(new Event('close'));
};
const { personStates, personRow } = await import('../../js/modules/access/ui/parts.js');
const { mount } = await import('../../js/modules/access/ui/page.js');

const norm = (s) => s.replace(/\s+/g, ' ').trim();
const settle = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise((r) => setTimeout(r, 0));
};
const click = (sel) => document.querySelector(sel).dispatchEvent(new MouseEvent('click', { bubbles: true }));
const css = readFileSync('css/permissions.css', 'utf8');

const people = [
  { user_id: 'u1', username: 'owner', role_template: 'admin', disabled_at: null, staff: { full_name: 'Fazal Din' } },
  { user_id: 'u2', username: 'bilal', role_template: 'senior', disabled_at: null, staff: { full_name: 'Bilal Ahmed' } },
  { user_id: 'u3', username: 'ayesha', role_template: 'junior', disabled_at: null, staff: { full_name: 'Ayesha Khan' } },
];
const permissions = [{ key: 'audit.count', description: 'Count' }];

beforeEach(async () => {
  Object.values(api).forEach((f) => f.mockReset());
  api.listPeople.mockImplementation(async () => people.map((p) => ({ ...p })));
  api.lockedUsernames.mockResolvedValue(['bilal']);
  api.listPermissionCatalog.mockResolvedValue({ permissions, rolePerms: [] });
  api.listUserPermissions.mockResolvedValue([]);
  api.listAllUserPermissions.mockResolvedValue([]);
  api.unlock.mockResolvedValue({ ok: true, body: {} });
  document.body.replaceChildren();
  const el = document.createElement('div');
  document.body.append(el);
  await mount(el, { ctx: {} });
  await settle();
});

describe('review: a pinned notice does not hide the panel find row', () => {
  it('the find row sits below the notice: its top adds the notice height', () => {
    expect(css).toMatch(/\.pg-find\s*\{[^}]*top:\s*calc\(var\(--stick-top,\s*70px\)\s*\+\s*var\(--ax-notice-h,\s*0px\)\)/);
  });
  it('the page publishes the notice height while a notice shows and clears it when it goes', async () => {
    const root = () => document.querySelector('.ax');
    const h = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(52);
    click('[data-act="unlock"]');
    await settle();
    expect(root().style.getPropertyValue('--ax-notice-h')).toBe('52px');
    click('[data-act="dismiss"]');
    await settle();
    expect(root().style.getPropertyValue('--ax-notice-h')).toBe('');
    h.mockRestore();
  });
});

describe('review: a locked owner is not shown by colour alone', () => {
  it('personStates keeps the owner word and adds Locked', () => {
    const o = { role_template: 'admin', disabled_at: null };
    expect(personStates(o, false)).toEqual(['owner']);
    expect(personStates(o, true)).toEqual(['owner', 'locked']);
  });
  it('the owner row then says Locked in a bad status word, still with no buttons', () => {
    const ul = document.createElement('ul');
    render(ul, personRow(people[0], { locked: true, open: false }));
    const row = ul.querySelector('li');
    expect(norm(row.textContent)).toContain('Owner account');
    expect(norm(row.querySelector('.status-word.is-bad').textContent)).toBe('! Locked');
    expect(row.querySelectorAll('button')).toHaveLength(0);
  });
});

describe('review: leaving the PIN dialog while the save is in flight', () => {
  const open = async () => {
    document.querySelector('[data-act="setpin"][data-id="u3"]').focus();
    click('[data-act="setpin"][data-id="u3"]');
    await settle();
  };
  const submit = () => {
    const f = document.querySelector('form[data-form="setpin"]');
    f.elements.pin.value = '1357';
    f.elements.pin2.value = '1357';
    f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  };
  it('Escape is refused and the buttons are off while saving, then the dialog closes and the notice shows', async () => {
    let done;
    api.setPin.mockReturnValue(new Promise((r) => (done = r)));
    await open();
    submit();
    await settle();
    const dlg = document.querySelector('dialog');
    const esc = new Event('cancel', { cancelable: true });
    dlg.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    expect([...dlg.querySelectorAll('button')].every((b) => b.disabled)).toBe(true);
    done({ ok: true, body: {} });
    await settle();
    expect(document.querySelector('dialog')).toBeNull();
    expect(norm(document.body.textContent)).toContain('New PIN saved. The old one no longer works.');
    expect(document.activeElement).toBe(document.querySelector('[data-act="setpin"][data-id="u3"]'));
  });
  it('after a refusal the buttons work again and Escape closes', async () => {
    api.setPin.mockResolvedValue({ ok: false, body: { message: 'Choose a PIN that is not a year.' } });
    await open();
    submit();
    await settle();
    const dlg = document.querySelector('dialog');
    expect([...dlg.querySelectorAll('button')].some((b) => b.disabled)).toBe(false);
    const esc = new Event('cancel', { cancelable: true });
    dlg.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(false);
  });
});

describe('review: buttons name their person', () => {
  it('each row action says whose it is, and keeps its visible word at the start', () => {
    const b = (act) => document.querySelector(`[data-act="${act}"][data-id="u3"]`);
    expect(b('setpin').getAttribute('aria-label')).toBe('Set PIN for Ayesha Khan');
    expect(b('perms').getAttribute('aria-label')).toBe('Permissions for Ayesha Khan');
    expect(b('disable').getAttribute('aria-label')).toBe('Disable Ayesha Khan');
    expect(document.querySelector('[data-act="unlock"][data-id="u2"]').getAttribute('aria-label')).toBe('Unlock Bilal Ahmed');
  });
});

describe('review: the three-column row waits for a wide screen', () => {
  it('the row uses its two-line layout until 900 px, so a name keeps room', () => {
    const m = css.match(/@media \(min-width: (\d+)px\) \{\s*\.ax-row \{/);
    expect(Number(m[1])).toBeGreaterThanOrEqual(900);
  });
});
