// Permission-aware application shell with persistent global navigation.
import { html, render } from '../shared/html.js';
import { icon } from '../shared/icons.js';
import { BRAND } from './config.js';
import { log } from './logger.js';
import { isUsable, routesFor, resolveModules, navLinks } from './registry.js';
import { startBell } from './bell.js';
import { startRouter } from './router.js';
import { startStatusBar } from './statusbar.js';
import { startTrackingBanner } from './trackingBanner.js';
import { signOut } from './auth.js';
import { signOutHidden } from './native.js';
import { DEFAULT_LAYOUT, barSlots, groupNav, groupTabs } from '../shared/navLayout.js';
import { LAYOUT_EVENT, cachedLayout } from '../shared/navLayoutStore.js';
import { THEMES, THEME_LABEL, readTheme, setTheme } from '../shared/theme.js';
import { watchStickTop } from './stickTop.js';
import { focusPageHeading, statusRegion } from '../shared/a11y.js';
import { initToasts } from '../shared/toast.js';
const ROLE_LABEL = { admin: 'Owner / Manager', senior: 'Senior staff', junior: 'Junior staff' };
const titled = (m) => m.routes.filter((r) => r.title);
const moduleIcon = (m) =>
  m.icon ??
  { home: 'home', sales: 'chart', manager: 'users', inventory: 'shield', closing: 'chart', access: 'shield', tools: 'menu' }[m.id] ??
  'shield';
// The side menu, in the groups of the menu layout (the owner can change them on the Tools page).
function navigation(modules, activeId, activePath = '', layout = DEFAULT_LAYOUT) {
  const links = navLinks(modules);
  const own = links.find((l) => l.extra && l.moduleId === activeId && l.path === activePath); // an extra link owns its own page
  const isActive = (l) => l.moduleId === activeId && (l.extra ? l === own : !own);
  const item = (l) =>
    html`<a
      class="side-link ${isActive(l) ? 'is-active' : ''}"
      href="#${l.path}"
      data-module="${l.moduleId}"
      data-link="${l.key}"
      aria-current="${isActive(l) ? 'page' : 'false'}"
      ><span class="side-icon">${icon(l.icon ?? moduleIcon(modules.find((m) => m.id === l.moduleId)))}</span
      ><span class="side-label">${l.title}</span><span class="side-chevron">›</span></a
    >`;
  return html`${groupNav(links, layout).map(
      (g) =>
        html`<div class="side-nav-heading">${g.name}</div>
          ${g.links.map(item)}`,
    )}
    <div class="side-nav-footer">
      <div class="theme-switch" role="group" aria-label="Colour theme">
        ${THEMES.map(
          (t) =>
            html`<button type="button" class="theme-opt" data-theme-set="${t}" aria-pressed="${String(t === readTheme())}">
              ${THEME_LABEL[t]}
            </button>`,
        )}
      </div>
    </div>`;
}
// The phone's bottom bar: up to four modules, then More, which opens the full menu.
function bottomBar(modules, activeId, layout = DEFAULT_LAYOUT) {
  const links = barSlots(navLinks(modules), layout);
  return html`${links.map(
      (l) =>
        html`<a
          class="nl-bar-link ${l.moduleId === activeId ? 'is-active' : ''}"
          href="#${l.path}"
          data-module="${l.moduleId}"
          aria-current="${l.moduleId === activeId ? 'page' : 'false'}"
          ><span class="nl-bar-icon">${icon(l.icon ?? moduleIcon(modules.find((m) => m.id === l.moduleId)))}</span
          ><span class="nl-bar-label">${l.title}</span></a
        >`,
    )}<button class="nl-bar-link" type="button" data-action="menu">
      <span class="nl-bar-icon">${icon('menu')}</span><span class="nl-bar-label">More</span>
    </button>`;
}
// options.loadLayout (optional): async () => layout. The menu first draws from the copy kept on this device, then redraws when the
// shared layout arrives. If it fails, the menu keeps what it has.
export function startShell(root, ctx, manifests, options = {}) {
  const modules = resolveModules(manifests, { permissions: ctx.permissions, disabled: ctx.modules_disabled });
  let layout = cachedLayout();
  let current = null; // { mod, route } of the page on screen
  let alive = true;
  const routes = routesFor(modules);
  const home = modules.find((m) => m.id === 'home');
  const first = modules.find((m) => m.id !== 'home');
  const hash = location.hash.replace(/^#/, '');
  // Landing page. replaceState (not location.hash) so the router does not see a second navigation and load the page twice.
  const land = (path) => path && history.replaceState(null, '', `#${path}`);
  if (!hash || hash === '/' || hash === '/home') {
    if (!home && first) land((titled(first)[0] ?? first.routes[0])?.path);
    else if (!hash || hash === '/') land('/home');
  }
  render(
    root,
    html`<div class="app app-shell">
      <button class="skip-link" type="button" data-action="skip">Skip to main content</button>
      <div class="status-bar" id="status-bar"></div>
      <header class="hdr app-header">
        <button
          class="mobile-menu-btn"
          type="button"
          data-action="menu"
          aria-label="Open navigation"
          aria-expanded="false"
          aria-controls="app-sidebar"
        >
          ${icon('menu')}
        </button>
        <a class="brand-lockup" href="#/home" aria-label="Dua home"
          ><img class="hdr-logo" src="assets/icon.svg" width="38" height="38" alt="" /><span class="hdr-title"
            ><strong>Dua</strong><span>${BRAND.branch}</span></span
          ></a
        >
        <div class="header-context"><span class="context-dot"></span><span id="hdr-sub">${BRAND.title}</span></div>
        <div class="hdr-right">
          <span class="bell-slot" id="bell-slot" hidden></span>
          <div class="who"><strong>${ctx.full_name}</strong><span>${ROLE_LABEL[ctx.role] ?? ctx.role}</span></div>
          ${signOutHidden(ctx) ? '' : html`<button class="btn btn-ghost btn-sm" data-action="signout">${icon('logout')}<span>Sign out</span></button>`}
        </div>
      </header>
      <div class="app-workspace">
        <div class="nav-scrim" data-action="close-menu"></div>
        <aside class="app-sidebar" id="app-sidebar" aria-label="Main navigation">
          <div class="sidebar-top">
            <span class="sidebar-caption"></span
            ><button class="sidebar-close" data-action="close-menu" aria-label="Close navigation">×</button>
          </div>
          <nav class="global-nav" id="global-nav">${navigation(modules, '', '', layout)}</nav>
        </aside>
        <section class="workspace-main">
          <div class="tracking-banner" id="tracking-banner" role="status" hidden></div>
          <div class="workspace-crumb" id="workspace-crumb"><span>Workspace</span><span>/</span><strong>Home</strong></div>
          <nav class="tabs sub" id="subtabs" aria-label="Pages" hidden></nav>
          <main class="content" id="content" tabindex="-1"></main>
        </section>
      </div>
      <nav class="nl-bar" id="nl-bar" aria-label="Quick navigation">${bottomBar(modules, '', layout)}</nav>
    </div>`,
  );
  const content = root.querySelector('#content'),
    subtabs = root.querySelector('#subtabs'),
    menuButton = root.querySelector('[data-action="menu"]');
  const sidebar = root.querySelector('#app-sidebar');
  const narrow = typeof matchMedia === 'function' ? matchMedia('(max-width: 850px)') : null;
  let opener = null; // the button that opened the menu, so focus can go back to it
  // A menu that slides off screen (the phone layout, or Emergency Billing) must not stay in the tab order or be read out while closed.
  const syncSidebar = () => {
    const open = root.querySelector('.app-shell').classList.contains('nav-open');
    const offScreen = (narrow?.matches ?? false) || root.querySelector('.app-shell').classList.contains('ebill-mode');
    sidebar.inert = offScreen && !open;
  };
  const setMenu = (open) => {
    const shell = root.querySelector('.app-shell');
    if (shell.classList.contains('nav-open') === open) return syncSidebar();
    shell.classList.toggle('nav-open', open);
    menuButton?.setAttribute('aria-expanded', String(open));
    menuButton?.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
    syncSidebar();
    if (open) sidebar.querySelector('.side-link.is-active, .side-link')?.focus({ preventScroll: true });
    else if (sidebar.contains(document.activeElement) || document.activeElement === document.body) {
      (opener ?? menuButton)?.focus({ preventScroll: true });
      opener = null;
    }
  };
  narrow?.addEventListener?.('change', syncSidebar);
  syncSidebar();
  root.onclick = (e) => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'signout') signOut();
    if (action === 'skip') focusPageHeading(content);
    if (action === 'menu') {
      opener = e.target.closest('[data-action]');
      setMenu(true);
    }
    if (action === 'close-menu') setMenu(false);
    const pick = e.target.closest('[data-theme-set]');
    if (pick) {
      const mode = setTheme(pick.dataset.themeSet);
      root.querySelectorAll('[data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === mode)));
    }
    if (e.target.closest('.side-link')) setMenu(false);
  };
  const onKeydown = (e) => {
    if (e.key === 'Escape') setMenu(false);
  };
  root.addEventListener('keydown', onKeydown); // removed again in the stop function below: the shell is started again after every sign-in
  const off = new Set(ctx.modules_disabled ?? []);
  const pillOwners = manifests.filter((m) => m.status && isUsable(m, new Set(ctx.permissions), off));
  const bellOwner = modules.find((m) => m.bell);
  const bell = startBell(root.querySelector('#bell-slot'), bellOwner);
  const stopStatus = startStatusBar(root.querySelector('#status-bar'), ctx, pillOwners);
  const stopTracking = startTrackingBanner(root.querySelector('#tracking-banner'), ctx);
  // Draws the parts of the frame that depend on where the person is and on the menu layout: the side menu, the phone's bottom bar and
  // the page tabs (in labelled groups). It runs on every page change, and again when the shared layout arrives.
  const paintChrome = (mod, route) => {
    render(root.querySelector('#global-nav'), navigation(modules, mod?.id ?? '', route?.path ?? '', layout));
    render(root.querySelector('#nl-bar'), bottomBar(modules, mod?.id ?? '', layout));
    if (!mod) return;
    const pages = titled(mod),
      onHome = mod.id === 'home';
    const homeLink = home && !onHome ? html`<a class="nav-sub nav-home" href="#/home">‹ Home</a>` : '';
    subtabs.hidden = true; // the sub-tabs are shown below, once this page's links are known
    if (onHome) return;
    const hubBack =
      mod.hub && pages[0] && route.path !== pages[0].path ? html`<a class="nav-sub" href="#${pages[0].path}">← ${pages[0].title}</a>` : '';
    const runs = groupTabs(mod.id, pages, layout).map(
      (run) =>
        html`${run.name ? html`<span class="nl-tabgroup">${run.name}</span>` : ''}${run.routes.map((r) => html`<a class="nav-sub" href="#${r.path}" data-path="${r.path}">${r.title}</a>`)}`,
    );
    render(subtabs, html`${homeLink}${mod.hub ? hubBack : runs}`);
    subtabs.hidden = !(homeLink || hubBack || (!mod.hub && pages.length > 1));
    subtabs.querySelectorAll('.nav-sub[data-path]').forEach((l) => l.setAttribute('aria-current', String(l.dataset.path === route.path)));
  };
  // Pinned bars on a page (a running total) sit under the page tabs: the real offset is published as --stick-top, kept current as the tabs wrap.
  const stick = watchStickTop(document, root.querySelector('.app-header'), subtabs);
  const drawChrome = (mod, route) => {
    paintChrome(mod, route);
    stick.refresh();
  };
  if (options.loadLayout) {
    Promise.resolve()
      .then(options.loadLayout)
      .then((fresh) => {
        if (!alive || !fresh) return;
        layout = fresh;
        drawChrome(current?.mod ?? null, current?.route ?? null);
      })
      .catch(() => {}); // offline or not allowed: keep the menu as it is
  }
  // The owner saved a new layout on the Tools page: show it now, without a reload.
  const onLayout = (e) => {
    if (!alive || !e.detail) return;
    layout = e.detail;
    drawChrome(current?.mod ?? null, current?.route ?? null);
  };
  window.addEventListener(LAYOUT_EVENT, onLayout);
  let token = 0;
  let firstPage = true; // the first page on screen is not a navigation, so it does not take focus
  initToasts();
  statusRegion();
  // Page cleanup contract: a page's mount() may return a function. The shell calls it exactly once, when the person leaves the page
  // (another route, not-found, or the shell stopping), so a page can switch off its timers and window listeners there. A page that
  // returns nothing is unaffected. Only a returned FUNCTION counts; anything else is ignored.
  let endPage = () => {};
  const runCleanup = (fn, module) => {
    try {
      fn();
    } catch (err) {
      log.error('page cleanup failed', { module, message: String(err?.message ?? err) });
    }
  };
  const keepCleanup = (fn, module) => {
    let done = false;
    endPage = () => {
      if (done) return;
      done = true;
      endPage = () => {};
      runCleanup(fn, module);
    };
  };
  const stopRouter = startRouter(
    () => routes,
    async (route) => {
      endPage(); // the page being left switches itself off before the next one starts
      const mine = ++token,
        mod = modules.find((m) => m.id === route.moduleId);
      const appShell = root.querySelector('.app-shell');
      appShell.classList.toggle('ebill-mode', mod.id === 'ebill');
      appShell.classList.toggle('full-page', route.fullScreen === true);
      setMenu(false);
      syncSidebar();
      root.querySelector('#hdr-sub').textContent = mod.title;
      render(
        root.querySelector('#workspace-crumb'),
        html`<span>Workspace</span><span>/</span><strong>${route.title ?? mod.title}</strong>`,
      );
      root.querySelector('#status-bar').hidden = mod.id !== 'home';
      current = { mod, route };
      drawChrome(mod, route);
      document.title = `${route.title ?? mod.title} · Dua`;
      bell.retitle();
      bell.refresh();
      content.setAttribute('aria-busy', 'true');
      render(content, html`<p class="muted">Loading…</p>`);
      try {
        const page = await route.load();
        if (mine !== token) return;
        const host = document.createElement('div');
        host.className = 'page';
        content.replaceChildren(host);
        const cleanup = await page.mount(host, { ctx, route, modules });
        if (mine === token) {
          content.removeAttribute('aria-busy');
          // After a navigation, a screen reader starts at the top of the new page (its heading).
          if (!firstPage) focusPageHeading(host);
          firstPage = false;
        }
        if (typeof cleanup === 'function') {
          if (mine === token) keepCleanup(cleanup, mod.id);
          else runCleanup(cleanup, mod.id); // the person moved on while this page was still starting: it is already off screen
        }
      } catch (err) {
        log.error('module failed', { module: mod.id, message: String(err?.message ?? err) });
        if (mine === token) content.removeAttribute('aria-busy');
        if (mine === token)
          render(
            content,
            html`<div class="card">
              <h2>This section could not load</h2>
              <p class="muted">The rest of the app still works. Try again, or tell the owner.</p>
            </div>`,
          );
      }
    },
    (path) => {
      endPage();
      root.querySelector('.app-shell').classList.remove('full-page');
      token++; // a page still loading must not replace this message
      content.removeAttribute('aria-busy');
      firstPage = false;
      render(
        content,
        html`<div class="card">
          <h2>Not found</h2>
          <p class="muted">There is nothing at ${path ?? 'that address'}, or you do not have access.</p>
          <a class="btn" href="#/home">Go home</a>
        </div>`,
      );
    },
  );
  return () => {
    alive = false;
    window.removeEventListener(LAYOUT_EVENT, onLayout);
    root.removeEventListener('keydown', onKeydown);
    stopRouter();
    endPage();
    stopStatus();
    stopTracking();
    bell.stop();
    stick.stop();
  };
}
