// @vitest-environment jsdom
// Users & Access, By permission: the holders' names are the bold line (6 at most, then "and N more"), a disabled holder says so,
// and every person under an opened permission has a word and a separate mark. The data and the filters are the same as before.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
const { mount } = await import('../../js/modules/access/ui/page.js');

const norm = (s) => s.replace(/\s+/g, ' ').trim();
const settle = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise((r) => setTimeout(r, 0));
};
const click = (sel) => document.querySelector(sel).dispatchEvent(new MouseEvent('click', { bubbles: true }));

// 30 staff: 20 juniors (the role that holds inventory.view) and 10 seniors who do not. The first junior alphabetically is disabled.
const staff = [
  ...Array.from({ length: 20 }, (_, i) => ({
    user_id: `j${i}`,
    username: `j${i}`,
    role_template: 'junior',
    disabled_at: i === 0 ? '2026-12-01T00:00:00Z' : null,
    staff: { full_name: `${String.fromCharCode(65 + i)}${i === 19 ? 'x'.repeat(60) : 'name'}` },
  })),
  ...Array.from({ length: 10 }, (_, i) => ({
    user_id: `s${i}`,
    username: `s${i}`,
    role_template: 'senior',
    disabled_at: null,
    staff: { full_name: `Senior ${i}` },
  })),
];
const people = [{ user_id: 'o', username: 'owner', role_template: 'admin', disabled_at: null, staff: { full_name: 'Owner' } }, ...staff];
const permissions = [
  { key: 'inventory.view', description: 'See stock' },
  { key: 'inventory.edit', description: 'Change stock' },
  { key: 'mgmt.salary', description: 'Salary' },
];
const rolePerms = [{ role: 'junior', perm_key: 'inventory.view' }];

beforeEach(async () => {
  Object.values(api).forEach((f) => f.mockReset());
  api.listPeople.mockImplementation(async () => people.map((p) => ({ ...p })));
  api.lockedUsernames.mockResolvedValue([]);
  api.listPermissionCatalog.mockResolvedValue({ permissions, rolePerms });
  // s0 is blocked from nothing; j5 has a personal block on inventory.view.
  api.listAllUserPermissions.mockResolvedValue([{ user_id: 'j5', perm_key: 'inventory.view', effect: 'deny' }]);
  document.body.replaceChildren();
  const el = document.createElement('div');
  document.body.append(el);
  await mount(el, { ctx: {} });
  click('[data-pm="view"][data-view="permission"]');
  await settle();
  click('[data-pm="group"][data-group="inventory"]');
  await settle();
});

const item = (key) => document.querySelector(`[data-pm="perm"][data-key="${key}"]`);

describe('By permission', () => {
  it('names at most 6 holders, then how many more; the figure reads 19/30', () => {
    const who = item('inventory.view').querySelector('.pm-who');
    expect(norm(who.textContent)).toBe('Aname (disabled), Bname, Cname, Dname, Ename, Gname, and 13 more');
    expect(item('inventory.view').querySelector('.pm-count').textContent).toBe('19/30');
    expect(item('inventory.view').querySelector('.pm-count').getAttribute('aria-label')).toBe('19 of 30 allowed');
  });

  it('says Nobody, quietly, when nobody holds it', () => {
    const who = item('inventory.edit').querySelector('.pm-who');
    expect(who.textContent.trim()).toBe('Nobody');
    expect(who.classList.contains('pm-none')).toBe(true);
    expect(item('inventory.edit').querySelector('.pm-count').textContent).toBe('0/30');
  });

  it('a very long holder name wraps instead of widening the page', () => {
    const css = readFileSync('css/permissions.css', 'utf8');
    expect(css).toMatch(/\.pm-who\s*\{[^}]*overflow-wrap:\s*anywhere/);
    expect(css).toMatch(/\.pm-pname\s*\{[^}]*(overflow-wrap:\s*anywhere|min-width:\s*0)/);
  });

  it('opened, every person has a word and a separate mark; a blocked person also says Custom: blocked', async () => {
    click('[data-pm="perm"][data-key="inventory.view"]');
    await settle();
    const rows = [...document.querySelectorAll('.pm-people .pm-person')];
    expect(rows).toHaveLength(30);
    const states = rows.map((r) => norm(r.querySelector('.pm-state').textContent));
    expect(states.filter((s) => s === '✓ Allowed')).toHaveLength(19);
    expect(states.filter((s) => s === '– Not allowed')).toHaveLength(11);
    for (const r of rows) expect(r.querySelector('.pm-state [aria-hidden="true"]')).not.toBeNull();
    const blocked = rows.find((r) => r.textContent.includes('Fname'));
    expect(norm(blocked.querySelector('.pg-tag-deny').textContent)).toBe('Custom: blocked');
    expect(norm(blocked.querySelector('.pm-state').textContent)).toBe('– Not allowed');
    expect(item('inventory.view').getAttribute('aria-expanded')).toBe('true');
  });

  it('marks a disabled person under the open permission too', async () => {
    click('[data-pm="perm"][data-key="inventory.view"]');
    await settle();
    expect(norm(document.querySelector('.pm-people .pm-person').textContent)).toContain('disabled');
  });

  it('keeps the chips pressed state and counts', () => {
    const chips = [...document.querySelectorAll('[data-pm="filter"]')];
    expect(chips.map((c) => c.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false']);
    expect(chips.map((c) => norm(c.textContent))).toEqual(['All 3', 'Someone has it 1', 'Nobody 2', 'Custom 1']);
  });
});

describe('By permission stylesheet', () => {
  const css = readFileSync('css/permissions.css', 'utf8');
  const pm = css.slice(css.indexOf('"By permission" view'));
  it('the chips are 44 px', () => {
    // The By permission chips sit in .pm, outside the panel's .pg, so the rule has to name both.
    expect(css).toMatch(/\.pg \.pg-chip,\s*\.pm \.pg-chip\s*\{[^}]*min-height:\s*44px/);
  });
  it('the figure is mono and is not a pill', () => {
    expect(css).toMatch(/\.pm-count\s*\{[^}]*font-family:\s*var\(--mono\)/);
    expect(css).not.toMatch(/999px/);
  });
  it('the custom tags get their marks from CSS, so the texts stay as they were', () => {
    expect(css).toMatch(/\.pg-tag-grant::before\s*\{[^}]*content:\s*'✓/);
    expect(css).toMatch(/\.pg-tag-deny::before\s*\{[^}]*content:\s*'✕/);
  });
  it('the holders line is the bold one and the pm rules use tokens only', () => {
    expect(pm).toMatch(/\.pm-who\s*\{[^}]*font-weight:\s*(600|700)/);
    expect(pm).not.toMatch(/font-size:\s*[\d.]+rem/);
  });
});
