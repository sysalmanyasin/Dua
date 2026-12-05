// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startShell } from '../../js/core/shell.js';

vi.mock('../../js/core/auth.js', () => ({ signOut: vi.fn() }));

const page = () => async () => ({ mount: (el) => (el.textContent = 'page') });
const mod = (id, title, order, routes, extra = {}) => ({
  id,
  title,
  icon: 'shield',
  nav: { order },
  permission: extra.permission ?? null,
  ...extra,
  routes: routes.map(([path, t]) => ({ path, title: t, load: page() })),
});
const manifests = [
  { ...mod('home', 'Home', 0, [['/home', undefined]]), core: true, icon: 'home' },
  mod('sales', 'Sales', 10, [
    ['/sales/dashboard', 'Dashboard'],
    ['/sales/entry', 'Add Entry'],
    ['/sales/report', 'Sale Report'],
    ['/sales/targets', 'Targets'],
  ]),
  mod('closing', 'Closing', 20, [['/closing', 'Closing']], { permission: 'closing.enter_own' }),
  mod('inventory', 'Inventory', 40, [['/inventory', 'Overview']]),
  mod('access', 'Users & Access', 90, [['/access', 'Users & Access']], { permission: 'users.manage' }),
  mod('newmod', 'Brand New', 95, [
    ['/newmod', 'Brand New'],
    ['/newmod/two', 'Second'],
  ]),
];
const ctx = (permissions) => ({ full_name: 'Ali', role: 'junior', permissions, modules_disabled: [] });
const tick = () => new Promise((r) => setTimeout(r, 20));
const text = (els) => [...els].map((e) => e.textContent.trim());

let root;
let stop;
const start = async (c, options) => {
  stop = startShell(root, c, manifests, options);
  await tick();
};
afterEach(() => stop?.());
beforeEach(async () => {
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app');
  location.hash = '';
  await tick();
});

describe('grouped side menu', () => {
  it('shows labelled groups in layout order, only for modules the person may open, and no fixed WORKSPACE heading', async () => {
    await start(ctx(['closing.enter_own']));
    expect(text(root.querySelectorAll('#global-nav .side-nav-heading'))).toEqual(['Today', 'Sell', 'Stock', 'Money & People', 'More']);
    expect(root.querySelector('#global-nav').textContent).not.toContain('WORKSPACE');
    const sell = [...root.querySelectorAll('#global-nav a.side-link')].map((a) => a.dataset.module);
    expect(sell).toEqual(['home', 'sales', 'inventory', 'closing', 'newmod']);
  });

  it('puts a module the layout does not know in a More group, so it never disappears', async () => {
    await start(ctx([]));
    const headings = [...root.querySelectorAll('#global-nav .side-nav-heading')];
    const more = headings.find((h) => h.textContent === 'More');
    expect(more.nextElementSibling.dataset.module).toBe('newmod');
  });

  it('hides a group when the person may open nothing in it', async () => {
    await start(ctx([]));
    expect(text(root.querySelectorAll('#global-nav .side-nav-heading'))).not.toContain('Money & People');
    expect(text(root.querySelectorAll('#global-nav .side-nav-heading'))).not.toContain('Admin & Tools');
  });

  it('uses the layout the owner saved once it has loaded, and shows names as text', async () => {
    const saved = {
      version: 1,
      groups: [{ id: 'a', name: '<b>Front</b> desk', modules: ['sales', 'home'] }],
      tabGroups: {},
      bar: ['sales'],
    };
    await start(ctx([]), { loadLayout: async () => saved });
    await tick();
    const heading = root.querySelector('#global-nav .side-nav-heading');
    expect(heading.textContent).toBe('<b>Front</b> desk');
    expect(heading.querySelector('b')).toBeNull();
    expect(root.querySelector('#global-nav a.side-link').dataset.module).toBe('sales');
  });

  it('keeps working with the default layout when the saved layout cannot be loaded', async () => {
    await start(ctx([]), { loadLayout: async () => Promise.reject(new Error('offline')) });
    await tick();
    expect(text(root.querySelectorAll('#global-nav .side-nav-heading'))).toContain('Sell');
  });
});

describe('layout saved on the Tools page', () => {
  it('redraws the open menu at once, without a reload', async () => {
    await start(ctx([]));
    const saved = { version: 1, groups: [{ id: 'a', name: 'Front desk', modules: ['sales'] }], tabGroups: {}, bar: ['sales'] };
    window.dispatchEvent(new CustomEvent('dua:navlayout', { detail: saved }));
    expect(root.querySelector('#global-nav .side-nav-heading').textContent).toBe('Front desk');
  });

  it('stops listening once the shell is stopped', async () => {
    await start(ctx([]));
    stop();
    stop = undefined;
    expect(() => window.dispatchEvent(new CustomEvent('dua:navlayout', { detail: { groups: [] } }))).not.toThrow();
  });
});

describe('grouped sub-tabs', () => {
  it('labels each run of pages and leaves a page the layout does not mention first, unlabelled', async () => {
    await start(ctx([]));
    location.hash = '#/sales/entry';
    await tick();
    const bar = root.querySelector('#subtabs');
    expect(text(bar.querySelectorAll('.nl-tabgroup'))).toEqual(['Daily', 'Reports', 'Setup']);
    const order = [...bar.children].map((c) => c.textContent.trim());
    expect(order).toEqual(['‹ Home', 'Daily', 'Dashboard', 'Add Entry', 'Reports', 'Sale Report', 'Setup', 'Targets']);
    expect(bar.querySelector('.nav-sub[aria-current="true"]').textContent).toBe('Add Entry');
  });

  it('shows no labels for a module with no tab groups', async () => {
    await start(ctx([]));
    location.hash = '#/newmod';
    await tick();
    expect(root.querySelector('#subtabs').hidden).toBe(false);
    expect(text(root.querySelectorAll('#subtabs .nav-sub'))).toEqual(['‹ Home', 'Brand New', 'Second']);
    expect(root.querySelectorAll('#subtabs .nl-tabgroup')).toHaveLength(0);
  });
});

describe('phone bottom bar', () => {
  it('has at most four module links plus a More button, and marks the page you are on', async () => {
    await start(ctx(['closing.enter_own']));
    location.hash = '#/sales/entry';
    await tick();
    const bar = root.querySelector('nav.nl-bar');
    const links = [...bar.querySelectorAll('a.nl-bar-link')];
    expect(links.map((a) => a.dataset.module)).toEqual(['home', 'sales', 'closing', 'inventory']);
    expect(bar.querySelector('a[aria-current="page"]').dataset.module).toBe('sales');
    const more = bar.querySelector('button[data-action="menu"]');
    expect(more.textContent).toContain('More');
  });

  it('opens the full grouped menu from More', async () => {
    await start(ctx([]));
    root.querySelector('nav.nl-bar button[data-action="menu"]').click();
    expect(root.querySelector('.app-shell').classList.contains('nav-open')).toBe(true);
  });

  it('replaces a module the person cannot open with the next one', async () => {
    await start(ctx([])); // no closing permission
    const links = [...root.querySelectorAll('nav.nl-bar a.nl-bar-link')].map((a) => a.dataset.module);
    expect(links).toEqual(['home', 'sales', 'inventory', 'newmod']);
  });
});

describe('colour theme switch', () => {
  it('shows Light, Dark and System in the menu, marks the current one, and changes the theme when pressed', async () => {
    await start(ctx([]));
    const buttons = [...root.querySelectorAll('#global-nav [data-theme-set]')];
    expect(buttons.map((b) => b.textContent.trim())).toEqual(['Light', 'Dark', 'System']);
    expect(root.querySelector('[data-theme-set="system"]').getAttribute('aria-pressed')).toBe('true');
    root.querySelector('[data-theme-set="dark"]').click();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('dua.theme')).toBe('dark');
    expect(root.querySelector('[data-theme-set="dark"]').getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector('[data-theme-set="system"]').getAttribute('aria-pressed')).toBe('false');
    root.querySelector('[data-theme-set="system"]').click();
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });
});
