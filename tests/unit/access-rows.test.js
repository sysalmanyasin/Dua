// @vitest-environment jsdom
// Users & Access person rows: the state is a word with a separate mark, the one filled button is the one the state calls for, and
// Disable is never filled or red. Also the page-level behaviour of the new list (locked first, summary line, Done on the notice).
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
const { personRow, stateWords, notice } = await import('../../js/modules/access/ui/parts.js');
const { mount } = await import('../../js/modules/access/ui/page.js');

const norm = (s) => s.replace(/\s+/g, ' ').trim();
const settle = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise((r) => setTimeout(r, 0));
};
const person = (over = {}) => ({
  user_id: 'u9',
  username: 'ayesha',
  role_template: 'junior',
  disabled_at: null,
  staff: { full_name: 'Ayesha Khan' },
  ...over,
});
const draw = (safe) => {
  const ul = document.createElement('ul');
  render(ul, safe);
  return ul.querySelector('li');
};
const labels = (row) => [...row.querySelectorAll('button')].map((b) => norm(b.textContent));

describe('person rows', () => {
  it('a locked row says Locked in a bad status word, with the mark apart, and leads with the one filled Unlock', () => {
    const row = draw(personRow(person(), { locked: true, open: false }));
    expect(row.classList.contains('ax-row')).toBe(true);
    expect(row.classList.contains('is-locked')).toBe(true);
    const word = row.querySelector('.status-word.is-bad');
    expect(norm(word.textContent)).toBe('! Locked');
    expect(word.querySelector('[aria-hidden="true"]').textContent).toBe('!');
    const buttons = [...row.querySelectorAll('button')];
    expect(buttons[0].dataset.act).toBe('unlock');
    expect(buttons[0].classList.contains('btn-primary')).toBe(true);
    expect(row.querySelectorAll('.btn-primary')).toHaveLength(1);
    expect(labels(row)).toEqual(['Unlock', 'Permissions', 'Set PIN', 'Disable']);
  });

  it('an active row says Active with a tick, has no filled button, and ends with a quiet Disable', () => {
    const row = draw(personRow(person(), { locked: false, open: false }));
    expect(norm(row.querySelector('.ax-state').textContent)).toBe('✓ Active');
    expect(row.querySelector('.ax-state [aria-hidden="true"]').textContent).toBe('✓');
    expect(row.querySelector('.btn-primary')).toBeNull();
    expect(labels(row)).toEqual(['Permissions', 'Set PIN', 'Disable']);
    const last = [...row.querySelectorAll('button')].at(-1);
    expect(last.dataset.act).toBe('disable');
    expect(last.classList.contains('btn-ghost')).toBe(true);
    expect(last.classList.contains('btn-primary')).toBe(false);
    expect(last.classList.contains('is-bad')).toBe(false);
  });

  it('a disabled row says Disabled with a cross and leads with an outlined Enable', () => {
    const row = draw(personRow(person({ disabled_at: '2026-12-01T00:00:00Z' }), { locked: false, open: false }));
    expect(row.classList.contains('is-disabled')).toBe(true);
    expect(norm(row.querySelector('.status-word.is-bad').textContent)).toBe('✕ Disabled');
    const first = row.querySelector('button');
    expect(first.dataset.act).toBe('enable');
    expect(first.classList.contains('btn-primary')).toBe(false);
    expect(row.querySelector('.btn-primary')).toBeNull();
  });

  it('a disabled and locked row shows both words, still offers Unlock, and fills nothing', () => {
    const row = draw(personRow(person({ disabled_at: '2026-12-01T00:00:00Z' }), { locked: true, open: false }));
    expect(row.querySelectorAll('.status-word')).toHaveLength(2);
    expect(norm(row.textContent)).toMatch(/Disabled/);
    expect(norm(row.textContent)).toMatch(/Locked/);
    expect(row.querySelector('[data-act="unlock"]')).not.toBeNull();
    expect(row.querySelector('.btn-primary')).toBeNull();
  });

  it('the owner row says Owner account and has no buttons', () => {
    const row = draw(personRow(person({ role_template: 'admin', username: 'owner' }), { locked: false, open: false }));
    expect(norm(row.textContent)).toContain('Owner account');
    expect(row.querySelectorAll('button')).toHaveLength(0);
  });

  it('keeps the data hooks and marks the Permissions button open', () => {
    const closed = draw(personRow(person(), { locked: false, open: false }));
    expect(closed.querySelector('[data-act="perms"]').dataset.id).toBe('u9');
    expect(closed.querySelector('[data-act="perms"]').getAttribute('aria-expanded')).toBe('false');
    expect(closed.querySelector('[data-pg-mount]')).toBeNull();
    const open = draw(personRow(person(), { locked: false, open: true }));
    expect(open.querySelector('[data-act="perms"]').getAttribute('aria-expanded')).toBe('true');
    expect(open.querySelector('.ax-panel[data-pg-mount]')).not.toBeNull();
  });

  it('escapes a hostile name', () => {
    const row = draw(personRow(person({ staff: { full_name: '<img src=x onerror=alert(1)>' } }), { locked: false, open: false }));
    expect(row.querySelector('img')).toBeNull();
    expect(row.querySelector('.ax-name').textContent).toBe('<img src=x onerror=alert(1)>');
  });
});

describe('stateWords and notice', () => {
  it('draws a word and a separate mark for every state', () => {
    const el = document.createElement('div');
    render(el, stateWords(['disabled', 'locked']));
    expect(norm(el.textContent)).toBe('✕ Disabled ! Locked');
    expect(el.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2);
  });
  it('a success notice is a note-info with a tick and a Done button; an error is a note-error alert', () => {
    const host = document.createElement('div');
    render(host, notice({ kind: 'ok', text: 'Unlocked.', dismissible: true }));
    const n = host.querySelector('.ax-notice.note-info');
    expect(n.getAttribute('role')).toBe('status');
    expect(n.querySelector('[aria-hidden="true"]').textContent).toBe('✓');
    expect(n.querySelector('[data-act="dismiss"]').textContent.trim()).toBe('Done');
    render(host, notice({ kind: 'error', text: 'Nope.', dismissible: false }));
    const e = host.querySelector('.ax-notice.note-error');
    expect(e.getAttribute('role')).toBe('alert');
    expect(e.querySelector('[aria-hidden="true"]').textContent).toBe('!');
    expect(e.querySelector('button')).toBeNull();
  });
});

describe('the page list', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    Object.values(api).forEach((f) => f.mockReset());
    const people = [
      { user_id: 'u1', username: 'owner', role_template: 'admin', disabled_at: null, staff: { full_name: 'Fazal Din' } },
      { user_id: 'u3', username: 'ayesha', role_template: 'junior', disabled_at: null, staff: { full_name: 'Ayesha Khan' } },
      { user_id: 'u2', username: 'bilal', role_template: 'senior', disabled_at: null, staff: { full_name: 'Bilal Ahmed' } },
      { user_id: 'u4', username: 'zara', role_template: 'junior', disabled_at: '2026-12-01T00:00:00Z', staff: { full_name: 'Zara' } },
    ];
    api.listPeople.mockImplementation(async () => people.map((p) => ({ ...p })));
    api.lockedUsernames.mockResolvedValue(['bilal', 'zara']);
    api.listPermissionCatalog.mockResolvedValue({ permissions: [], rolePerms: [] });
    api.listUserPermissions.mockResolvedValue([]);
    api.listAllUserPermissions.mockResolvedValue([]);
    api.unlock.mockResolvedValue({ ok: true, body: {} });
    document.body.replaceChildren();
    const el = document.createElement('div');
    document.body.append(el);
    await mount(el, { ctx: {} });
    await settle();
  });

  it('floats the locked person first and keeps the rest in order', () => {
    const names = [...document.querySelectorAll('.ax-row .ax-name')].map((n) => n.textContent);
    expect(names).toEqual(['Bilal Ahmed', 'Fazal Din', 'Ayesha Khan', 'Zara']);
    expect(document.querySelector('.ax-row').classList.contains('is-locked')).toBe(true);
  });

  it('shows the summary line without the owner', () => {
    expect(norm(document.querySelector('.ax-summary').textContent)).toBe('3 people · 2 locked · 1 disabled');
  });

  it('Done dismisses the notice after an unlock', async () => {
    document.querySelector('[data-act="unlock"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(document.querySelector('.ax-notice.note-info')).not.toBeNull();
    document.querySelector('[data-act="dismiss"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(document.querySelector('.ax-notice')).toBeNull();
  });

  it('the page sits inside one .ax root', () => {
    expect(document.querySelector('.ax .hero')).not.toBeNull();
    expect(document.querySelectorAll('.ax')).toHaveLength(1);
  });
});

describe('the stylesheet rules that carry the layout', () => {
  const css = readFileSync('css/permissions.css', 'utf8');
  const block = (sel) => {
    const m = css.match(new RegExp(`${sel.replace(/[.[\]]/g, '\\$&')}\\s*\\{([^}]*)\\}`));
    return m ? m[1] : '';
  };
  it('a name wraps and may shrink, so 60 unbroken characters do not push the state off screen', () => {
    expect(block('.ax-name')).toMatch(/overflow-wrap:\s*anywhere/);
    expect(block('.ax-name')).toMatch(/min-width:\s*0/);
  });
  it('the notice is pinned under the header', () => {
    expect(block('.ax-notice')).toMatch(/position:\s*sticky/);
    expect(block('.ax-notice')).toMatch(/top:\s*var\(--stick-top/);
  });
  it('the By person / By permission tabs are 44 px tall', () => {
    expect(block('.ax .tabs-seg .tab')).toMatch(/min-height:\s*44px/);
  });
  it('a locked row has a 3 px danger rule on the start edge', () => {
    expect(block('.ax-row.is-locked')).toMatch(/border-inline-start:\s*3px solid var\(--danger\)/);
  });
  it('action buttons are 44 px tall', () => {
    expect(block('.ax-actions .btn')).toMatch(/min-height:\s*44px/);
  });
});
