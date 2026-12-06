// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startShell } from '../../js/core/shell.js';

vi.mock('../../js/core/auth.js', () => ({ signOut: vi.fn() }));

const page = () => async () => ({ mount: (el) => (el.textContent = 'page') });
const manifests = [
  {
    id: 'home',
    title: 'Home',
    icon: 'home',
    core: true,
    nav: { order: 0 },
    permission: null,
    routes: [{ path: '/home', title: 'Home', load: page() }],
  },
  {
    id: 'sales',
    title: 'Sales',
    icon: 'chart',
    nav: { order: 10 },
    permission: null,
    routes: [
      { path: '/sales', title: 'Index', load: page() },
      { path: '/sales/entry', title: 'Add Entry', load: page() },
    ],
  },
];
const ctx = { full_name: 'Owner', username: 'owner', role: 'admin', permissions: [], modules_disabled: [] };
const tick = () => new Promise((r) => setTimeout(r, 20));
const value = () => document.documentElement.style.getPropertyValue('--stick-top');

let stop;
let proto;
beforeEach(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  location.hash = '';
  await tick();
  proto = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  // jsdom has no layout: give the header and the tab strip the heights they have on a phone.
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() {
      return this.id === 'subtabs' ? 46 : this.classList.contains('app-header') ? 70 : 0;
    },
  });
});
afterEach(() => {
  stop?.();
  if (proto) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', proto);
  else delete HTMLElement.prototype.offsetHeight;
});

describe('shell publishes --stick-top', () => {
  it('sits under the header alone on Home, which has no page tabs', async () => {
    stop = startShell(document.getElementById('app'), ctx, manifests);
    await tick();
    expect(value()).toBe('78px');
  });
  it('drops under the page tabs on a module page', async () => {
    stop = startShell(document.getElementById('app'), ctx, manifests);
    await tick();
    location.hash = '#/sales/entry';
    await tick();
    expect(document.getElementById('subtabs').hidden).toBe(false);
    expect(value()).toBe('124px');
  });
  it('is removed when the shell stops', async () => {
    stop = startShell(document.getElementById('app'), ctx, manifests);
    await tick();
    stop();
    stop = null;
    expect(value()).toBe('');
  });
});
