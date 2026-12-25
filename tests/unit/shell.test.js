// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startShell } from '../../js/core/shell.js';
import { signOut } from '../../js/core/auth.js';

vi.mock('../../js/core/auth.js', () => ({ signOut: vi.fn() }));

const loads = { home: 0, closing: 0, access: 0, broken: 0, ebill: 0 };
const page = (name) => async () => {
  loads[name]++;
  return { mount: (el) => (el.textContent = `page:${name}`) };
};
const manifests = [
  {
    id: 'home',
    title: 'Home',
    icon: 'home',
    core: true,
    nav: { order: 0 },
    permission: null,
    routes: [{ path: '/home', load: page('home') }],
  },
  {
    id: 'closing',
    title: 'Closing',
    icon: 'shield',
    nav: { order: 20 },
    permission: 'closing.enter_own',
    routes: [{ path: '/closing', load: page('closing') }],
  },
  {
    id: 'ebill',
    title: 'Emergency Billing',
    icon: 'shield',
    nav: { order: 70 },
    permission: null,
    routes: [
      { path: '/ebill', title: 'Emergency POS', load: page('ebill') },
      { path: '/ebill/wide', fullScreen: true, load: page('ebill') },
    ],
  },
  {
    id: 'access',
    title: 'Users & Access',
    icon: 'users',
    nav: { order: 90 },
    permission: 'users.manage',
    routes: [{ path: '/access', load: page('access') }],
  },
  {
    id: 'broken',
    title: 'Broken',
    icon: 'shield',
    nav: { order: 50 },
    permission: null,
    routes: [
      {
        path: '/broken',
        load: async () => {
          loads.broken++;
          throw new Error('module exploded');
        },
      },
    ],
  },
];
const junior = { full_name: 'Ali Khan', username: 'ali', role: 'junior', permissions: ['closing.enter_own'], modules_disabled: [] };
const admin = {
  full_name: 'Owner',
  username: 'owner',
  role: 'admin',
  permissions: ['closing.enter_own', 'users.manage'],
  modules_disabled: [],
};
const tick = () => new Promise((r) => setTimeout(r, 20));

let root;
let stop;
afterEach(() => stop?.());
beforeEach(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app');
  location.hash = '';
  await tick(); // let the previous test's hashchange fire before this test's shell starts listening
  Object.keys(loads).forEach((k) => (loads[k] = 0));
});

describe('app shell', () => {
  it('someone with a single module still lands on Home', async () => {
    const one = manifests
      .filter((m) => m.id === 'home' || m.id === 'closing')
      .map((m) => ({ ...m, routes: m.routes.map((r) => ({ ...r, title: m.title })) }));
    stop = startShell(root, junior, one);
    await tick();
    expect(location.hash).toBe('#/home');
    expect(root.querySelector('.nav-home')).toBeNull();
    expect(loads.home).toBe(1); // landing does not load Home twice
  });
  it('with several modules Home stays the landing page and the status bar shows only there', async () => {
    const titled = manifests.map((m) => ({ ...m, routes: m.routes.map((r) => ({ ...r, title: m.title })) }));
    stop = startShell(root, admin, titled);
    await tick();
    expect(location.hash).toBe('#/home');
    expect(root.querySelector('#status-bar').hidden).toBe(false);
    location.hash = '#/closing';
    await tick();
    expect(root.querySelector('#status-bar').hidden).toBe(true);
  });

  it('hides the global sidebar on Emergency Billing and keeps a working way to reopen it', async () => {
    stop = startShell(root, admin, manifests);
    await tick();
    expect(root.querySelector('.app-shell').classList.contains('ebill-mode')).toBe(false);
    location.hash = '#/ebill';
    await tick();
    const app = root.querySelector('.app-shell');
    const menu = root.querySelector('[data-action="menu"]');
    expect(app.classList.contains('ebill-mode')).toBe(true);
    expect(menu.getAttribute('aria-label')).toBe('Open navigation');
    menu.click();
    expect(app.classList.contains('nav-open')).toBe(true);
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    location.hash = '#/home';
    await tick();
    expect(app.classList.contains('ebill-mode')).toBe(false);
    expect(app.classList.contains('nav-open')).toBe(false);
  });

  it('the stop function removes the Escape-key listener, so starting the shell again does not stack handlers', async () => {
    const added = [];
    const removed = [];
    const add = root.addEventListener.bind(root);
    const remove = root.removeEventListener.bind(root);
    root.addEventListener = (type, fn, ...rest) => (type === 'keydown' && added.push(fn), add(type, fn, ...rest));
    root.removeEventListener = (type, fn, ...rest) => (type === 'keydown' && removed.push(fn), remove(type, fn, ...rest));
    const stopShell = startShell(root, admin, manifests);
    await tick();
    stopShell();
    expect(added).toHaveLength(1);
    expect(removed).toEqual(added);
  });

  it('a hub module whose visible pages have no title still opens instead of throwing', async () => {
    const hub = [
      manifests[0],
      {
        id: 'hubby',
        title: 'Hubby',
        icon: 'shield',
        hub: true,
        nav: { order: 10 },
        permission: null,
        routes: [{ path: '/hubby', load: page('closing') }],
      },
    ];
    stop = startShell(root, admin, hub);
    await tick();
    location.hash = '#/hubby';
    await tick();
    expect(root.querySelector('#content').textContent).toContain('page:closing');
  });

  it('a junior sees only permitted modules and the owner-only module is not routable', async () => {
    stop = startShell(root, junior, manifests);
    await tick();
    location.hash = '#/access';
    await tick();
    expect(root.querySelector('#content').textContent).toContain('Not found');
    expect(loads.access).toBe(0); // the module's code was never even requested
  });

  it('the owner sees the access module', async () => {
    stop = startShell(root, admin, manifests);
    await tick();
    location.hash = '#/access';
    await tick();
    expect(loads.access).toBe(1);
    expect(root.querySelector('a.brand-lockup[href="#/home"]')).not.toBeNull(); // a way back to Home inside a module
    expect(root.querySelector('.nav-home, .workspace-crumb')).toBeNull(); // no extra Home link or breadcrumb row
  });

  it('module code loads only when its page is opened', async () => {
    stop = startShell(root, admin, manifests);
    await tick();
    expect(loads).toMatchObject({ home: 1, closing: 0, access: 0 });
    location.hash = '#/closing';
    await tick();
    expect(loads.closing).toBe(1);
    expect(root.querySelector('#content').textContent).toBe('page:closing');
  });

  it('a switched-off module disappears and cannot be opened', async () => {
    stop = startShell(root, { ...admin, modules_disabled: ['closing'] }, manifests);
    await tick();
    location.hash = '#/closing';
    await tick();
    expect(loads.closing).toBe(0);
  });

  it('a module that crashes shows a message and the rest of the app keeps working', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stop = startShell(root, admin, manifests);
    await tick();
    location.hash = '#/broken';
    await tick();
    expect(root.querySelector('#content').textContent).toContain('could not load');
    location.hash = '#/home';
    await tick();
    expect(root.querySelector('#content').textContent).toBe('page:home');
  });

  it('each page gets its own container, so old handlers cannot run on the next page', async () => {
    const hosts = [];
    const m = [
      {
        id: 'a',
        title: 'A',
        icon: 'home',
        core: true,
        nav: { order: 0 },
        permission: null,
        routes: [
          { path: '/home', load: async () => ({ mount: (el) => hosts.push(el) }) },
          { path: '/other', load: async () => ({ mount: (el) => hosts.push(el) }) },
        ],
      },
    ];
    stop = startShell(root, junior, m);
    await tick();
    location.hash = '#/other';
    await tick();
    expect(hosts.length).toBeGreaterThanOrEqual(2);
    expect(new Set(hosts).size).toBe(hosts.length); // never the same container twice
    expect(hosts.at(-1).isConnected).toBe(true);
    for (const old of hosts.slice(0, -1)) expect(old.isConnected).toBe(false);
  });

  it('with no Home module, lands on the first module even when none of its routes has a title', async () => {
    const m = [
      { id: 'a', title: 'A', icon: 'home', nav: { order: 0 }, permission: null, routes: [{ path: '/other', load: page('closing') }] },
    ];
    stop = startShell(root, junior, m);
    await tick();
    expect(location.hash).toBe('#/other');
  });

  it('user-supplied names are escaped in the shell', async () => {
    stop = startShell(root, { ...junior, full_name: '<img src=x onerror=alert(1)>' }, manifests);
    await tick();
    expect(root.querySelector('img:not(.hdr-logo)')).toBeNull();
    expect(root.querySelector('.who strong').textContent).toBe('<img src=x onerror=alert(1)>');
  });

  describe('Sign out button', () => {
    const staff = { ...junior, permissions: ['closing.enter_own', 'attendance.check_in'] };
    const owner = { ...admin, permissions: ['closing.enter_own', 'users.manage', 'attendance.check_in'] };
    const inTheApp = () => (globalThis.Capacitor = { isNativePlatform: () => true });
    afterEach(() => delete globalThis.Capacitor);
    const button = () => root.querySelector('[data-action="signout"]');

    it('is gone for staff who check in by phone, inside the app', async () => {
      inTheApp();
      stop = startShell(root, staff, manifests);
      await tick();
      expect(button()).toBeNull();
      expect(root.querySelector('.who').textContent).toContain('Ali Khan'); // the rest of the header is intact
    });
    it('stays for the owner inside the app, even though the owner can check in too', async () => {
      inTheApp();
      stop = startShell(root, owner, manifests);
      await tick();
      expect(button()).not.toBeNull();
    });
    it('stays on the web for staff who check in', async () => {
      stop = startShell(root, staff, manifests);
      await tick();
      expect(button()).not.toBeNull();
    });
    it('stays inside the app for someone who does not check in by phone', async () => {
      inTheApp();
      stop = startShell(root, junior, manifests);
      await tick();
      expect(button()).not.toBeNull();
    });
    it('still signs out when it is shown', async () => {
      vi.mocked(signOut).mockClear();
      stop = startShell(root, staff, manifests);
      await tick();
      button().click();
      expect(signOut).toHaveBeenCalledTimes(1);
    });
  });
});

describe('page cleanup contract: mount() may return a function', () => {
  const events = [];
  const withCleanup = (name, { delay = 0, throws = false } = {}) => ({
    id: name,
    title: name,
    icon: 'shield',
    nav: { order: 10 },
    permission: null,
    routes: [
      {
        path: `/${name}`,
        title: name,
        load: async () => ({
          mount: async (el) => {
            events.push(`mount:${name}`);
            el.textContent = `page:${name}`;
            if (delay) await new Promise((r) => setTimeout(r, delay));
            return () => {
              events.push(`cleanup:${name}`);
              if (throws) throw new Error('boom');
            };
          },
        }),
      },
    ],
  });
  const homeOnly = manifests[0];
  beforeEach(() => (events.length = 0));
  const go = async (hash) => {
    location.hash = hash;
    await tick();
  };

  it('runs the cleanup when the person leaves for another page, before the next page starts', async () => {
    stop = startShell(root, admin, [homeOnly, withCleanup('aa'), withCleanup('bb')]);
    await tick();
    await go('#/aa');
    expect(events).toEqual(['mount:aa']);
    await go('#/bb');
    expect(events).toEqual(['mount:aa', 'cleanup:aa', 'mount:bb']);
  });
  it('runs it once only, and not again when the shell stops later', async () => {
    const stopShell = startShell(root, admin, [homeOnly, withCleanup('aa')]);
    await tick();
    await go('#/aa');
    await go('#/home');
    expect(events.filter((e) => e === 'cleanup:aa')).toHaveLength(1);
    stopShell();
    expect(events.filter((e) => e === 'cleanup:aa')).toHaveLength(1);
  });
  it('runs the current page\u2019s cleanup when the shell is stopped (sign-out)', async () => {
    const stopShell = startShell(root, admin, [homeOnly, withCleanup('aa')]);
    await tick();
    await go('#/aa');
    stopShell();
    expect(events).toEqual(['mount:aa', 'cleanup:aa']);
  });
  it('runs it when the person goes to a page that does not exist', async () => {
    stop = startShell(root, admin, [homeOnly, withCleanup('aa')]);
    await tick();
    await go('#/aa');
    await go('#/nowhere');
    expect(events).toEqual(['mount:aa', 'cleanup:aa']);
    expect(root.querySelector('#content').textContent).toContain('Not found');
  });
  it('a cleanup that throws does not stop navigation', async () => {
    stop = startShell(root, admin, [homeOnly, withCleanup('aa', { throws: true }), withCleanup('bb')]);
    await tick();
    await go('#/aa');
    await go('#/bb');
    expect(events).toEqual(['mount:aa', 'cleanup:aa', 'mount:bb']);
    expect(root.querySelector('#content').textContent).toContain('page:bb');
  });
  it('a page that is still starting when the person moves on is cleaned up as soon as it finishes', async () => {
    stop = startShell(root, admin, [homeOnly, withCleanup('slow', { delay: 60 }), withCleanup('bb')]);
    await tick();
    location.hash = '#/slow';
    await new Promise((r) => setTimeout(r, 30)); // mounting, not finished
    await go('#/bb');
    await new Promise((r) => setTimeout(r, 80));
    expect(events).toContain('cleanup:slow');
    expect(root.querySelector('#content').textContent).toContain('page:bb');
  });
  it('a page that returns nothing, or something that is not a function, is unaffected', async () => {
    const odd = {
      id: 'odd',
      title: 'odd',
      icon: 'shield',
      nav: { order: 10 },
      permission: null,
      routes: [
        {
          path: '/odd',
          title: 'odd',
          load: async () => ({ mount: (el) => ((el.textContent = 'page:odd'), { stop: () => events.push('called') }) }),
        },
      ],
    };
    stop = startShell(root, admin, [homeOnly, odd, withCleanup('bb')]);
    await tick();
    await go('#/odd');
    await go('#/bb');
    expect(events).toEqual(['mount:bb']); // the object with a stop() is not called
  });

  it('gives a fullScreen route the whole page and puts the menus back after it', async () => {
    stop = startShell(root, admin, manifests);
    await tick();
    const app = root.querySelector('.app-shell');
    location.hash = '#/ebill/wide';
    await tick();
    expect(app.classList.contains('full-page')).toBe(true);
    location.hash = '#/closing';
    await tick();
    expect(app.classList.contains('full-page')).toBe(false);
    location.hash = '#/ebill/wide';
    await tick();
    location.hash = '#/nothing-here';
    await tick();
    expect(app.classList.contains('full-page')).toBe(false);
  });
});
