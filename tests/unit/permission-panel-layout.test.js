// @vitest-environment jsdom
// The shared permission panel's layout: a head that scrolls away (role choice, filters) and one slim find row that stays pinned
// (search, save status, error). Also Users & Access: Permissions open inside that person's own row.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountPermissionPanel } from '../../js/shared/permissionPanel.js';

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
const { html } = await import('../../js/shared/html.js');

const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise((r) => setTimeout(r, 0));
};
const click = (sel) => document.querySelector(sel).dispatchEvent(new MouseEvent('click', { bubbles: true }));

const permissions = [
  { key: 'audit.count', description: 'Count assigned audit items' },
  { key: 'audit.assign', description: 'Assign audit counters' },
];
const rolePerms = [{ role: 'junior', perm_key: 'audit.count' }];

describe('panel layout', () => {
  let root;
  beforeEach(() => {
    root = document.createElement('div');
    document.body.replaceChildren(root);
  });
  const panel = (extra = {}) =>
    mountPermissionPanel(root, { permissions, role: 'junior', rolePerms, overrides: [], save: async () => {}, ...extra });

  it('the head holds the bar and the filters; the find row holds search, status and the message, and is not inside the head', () => {
    panel({ bar: html`<div class="pg-top" data-bar>role</div>` });
    const head = root.querySelector('.pg > .pg-head');
    const find = root.querySelector('.pg > .pg-find');
    expect(head.querySelector('[data-bar]')).not.toBeNull();
    expect(head.querySelector('[data-pg-meta]')).not.toBeNull();
    expect(head.contains(find)).toBe(false);
    expect(find.querySelector('.pg-search')).not.toBeNull();
    expect(find.querySelector('.pg-status[role="status"]')).not.toBeNull();
    expect(find.querySelector('[data-pg-msg]')).not.toBeNull();
    expect(root.querySelector('.pg-bar')).toBeNull();
    expect(head.querySelector('.pg-search, .pg-status')).toBeNull();
  });

  it('writes the save status into the find row', async () => {
    panel();
    const b = root.querySelector('input[data-key="audit.assign"]');
    b.checked = true;
    b.dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    expect(root.querySelector('.pg-find .pg-status').textContent).toBe('Saved');
  });

  it('a failed save un-ticks the box and the message appears inside the find row', async () => {
    panel({
      save: async () => {
        throw new Error('x');
      },
      formatError: () => 'Could not save that.',
    });
    const b = root.querySelector('input[data-key="audit.assign"]');
    b.checked = true;
    b.dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    expect(root.querySelector('input[data-key="audit.assign"]').checked).toBe(false);
    const msg = root.querySelector('.pg-find [data-pg-msg]');
    expect(msg.hidden).toBe(false);
    expect(msg.textContent).toBe('Could not save that.');
  });
});

describe('panel stylesheet', () => {
  const css = readFileSync('css/permissions.css', 'utf8');
  const block = (sel) => {
    const m = css.match(new RegExp(`(?:^|[\\s,}])${sel.replace(/[.[\]()]/g, '\\$&')}\\s*(?:,[^{]*)?\\{([^}]*)\\}`, 'm'));
    return m ? m[1] : '';
  };
  it('the find row is sticky under the shell header', () => {
    expect(block('.pg-find')).toMatch(/position:\s*sticky/);
    // 70px is the fallback when the shell publishes no --stick-top; --ax-notice-h keeps it below a pinned Users & Access notice.
    expect(block('.pg-find')).toMatch(/top:\s*calc\(var\(--stick-top,\s*70px\)/);
  });
  it.each(['.pg-search', '.pg .pg-chip', '.pg .btn-sm', '.pg-top select'])('%s is a 44 px target', (sel) => {
    expect(css).toMatch(new RegExp(`${sel.replace(/[.[\]]/g, '\\$&')}[^{]*\\{[^}]*min-height:\\s*44px`));
  });
  it('the checkbox is 28 px square so its focus ring has room', () => {
    expect(block(".pg .pg-item input[type='checkbox']")).toMatch(/width:\s*28px/);
    expect(block(".pg .pg-item input[type='checkbox']")).toMatch(/height:\s*28px/);
  });
  it('a hidden message stays hidden even though .note sets display', () => {
    expect(css).toMatch(/\.pg\s+\[hidden\]\s*\{[^}]*display:\s*none/);
  });
});

describe('Users & Access: the panel opens in the person’s own row', () => {
  beforeEach(async () => {
    Object.values(api).forEach((f) => f.mockReset());
    const people = [
      { user_id: 'u1', username: 'owner', role_template: 'admin', disabled_at: null, staff: { full_name: 'Fazal Din' } },
      { user_id: 'u3', username: 'ayesha', role_template: 'junior', disabled_at: null, staff: { full_name: 'Ayesha Khan' } },
      { user_id: 'u4', username: 'zara', role_template: 'senior', disabled_at: null, staff: { full_name: 'Zara Ali' } },
    ];
    api.listPeople.mockImplementation(async () => people.map((p) => ({ ...p })));
    api.lockedUsernames.mockResolvedValue([]);
    api.listPermissionCatalog.mockResolvedValue({ permissions, rolePerms });
    api.listUserPermissions.mockResolvedValue([]);
    api.listAllUserPermissions.mockResolvedValue([]);
    api.setRole.mockResolvedValue({ error: null });
    document.body.replaceChildren();
    const el = document.createElement('div');
    document.body.append(el);
    await mount(el, { ctx: {} });
    await settle();
  });
  const mountIn = () => [...document.querySelectorAll('[data-pg-mount]')].map((m) => m.closest('li.ax-row')?.dataset.person);

  it('tapping Permissions puts the panel inside that person’s row and nowhere else', async () => {
    click('[data-act="perms"][data-id="u3"]');
    await settle();
    expect(mountIn()).toEqual(['u3']);
    expect(document.querySelector('li[data-person="u3"] .ax-panel .pg')).not.toBeNull();
    expect(document.querySelector('[data-act="perms"][data-id="u3"]').getAttribute('aria-expanded')).toBe('true');
  });

  it('opening a second person closes the first', async () => {
    click('[data-act="perms"][data-id="u3"]');
    await settle();
    click('[data-act="perms"][data-id="u4"]');
    await settle();
    expect(mountIn()).toEqual(['u4']);
  });

  it('tapping the same Permissions again closes it', async () => {
    click('[data-act="perms"][data-id="u3"]');
    await settle();
    click('[data-act="perms"][data-id="u3"]');
    await settle();
    expect(document.querySelectorAll('[data-pg-mount]')).toHaveLength(0);
  });

  it('changing the role keeps the same person open', async () => {
    click('[data-act="perms"][data-id="u3"]');
    await settle();
    const sel = document.querySelector('select[data-act="role"]');
    sel.value = 'senior';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(api.setRole).toHaveBeenCalledWith('u3', 'senior');
    expect(mountIn()).toEqual(['u3']);
  });
});
