// Starts the service worker (sw.js) for every screen, not only Emergency Billing, so repeat visits open from the saved copy.
// Registration waits until the first screen has loaded and the browser is idle, so the worker's first download of the app files
// never competes with the page the person is waiting for. When a newer build has been downloaded and is waiting, a small notice offers
// a reload; it never reloads by itself, because someone may be in the middle of typing a form.
import { actionToast } from '../shared/toast.js';

const IDLE_FALLBACK_MS = 3000;
const UPDATE_EVERY_MS = 10 * 60_000; // while the app is open, look for a newer build when it comes back to the front, at most this often
let noticeShown = false;

export function showUpdateNotice({ reload = () => globalThis.location.reload() } = {}) {
  if (noticeShown) return false;
  noticeShown = true;
  actionToast('A newer version of Dua is ready.', 'Reload', reload);
  return true;
}

/** Let the waiting build take over, then reload once it has. With nothing waiting this is just a reload. */
export function applyUpdate(reg, container = globalThis.navigator?.serviceWorker, reload = () => globalThis.location.reload()) {
  if (!reg?.waiting || !container) return reload();
  let done = false;
  container.addEventListener('controllerchange', () => {
    if (done) return;
    done = true;
    reload();
  });
  reg.waiting.postMessage({ type: 'SKIP_WAITING' });
}

// Installed apps are the ones worth protecting: ask the browser not to clear the saved copy (Emergency Billing depends on it).
async function keepStorage(nav, win) {
  try {
    if (!nav.storage?.persist || (await nav.storage.persisted?.())) return;
    if (win?.matchMedia?.('(display-mode: standalone)')?.matches) await nav.storage.persist();
  } catch {
    // best effort only
  }
}

export async function registerWorker({
  nav = globalThis.navigator,
  base = globalThis.document?.baseURI,
  onUpdate = showUpdateNotice,
  win = globalThis.window,
} = {}) {
  if (!nav?.serviceWorker || !base) return { supported: false };
  try {
    const container = nav.serviceWorker;
    // Older workers announce newer files this way.
    container.addEventListener('message', (e) => {
      if (e.data?.type === 'UPDATED') onUpdate();
    });
    // updateViaCache 'none': the browser always asks the server whether sw.js changed, never its own cache.
    const reg = await container.register(new URL('sw.js', base).href, { updateViaCache: 'none' });
    if (reg?.addEventListener) {
      const ready = () => onUpdate({ reload: () => applyUpdate(reg, container) });
      // a first install has no controller yet, so there is nothing to reload into
      if (reg.waiting && container.controller) ready();
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && container.controller) ready();
        });
      });
      const doc = win?.document;
      let last = Date.now();
      doc?.addEventListener?.('visibilitychange', () => {
        if (doc.visibilityState !== 'visible' || Date.now() - last < UPDATE_EVERY_MS) return;
        last = Date.now();
        reg.update().catch(() => {});
      });
    }
    keepStorage(nav, win);
    return { supported: true };
  } catch {
    return { supported: false, failed: true }; // the app works the same without it, only slower on a repeat visit
  }
}

// Called once at start-up; returns at once.
export function registerWorkerWhenIdle({ win = globalThis.window, register = registerWorker } = {}) {
  if (!win) return;
  const go = () => {
    if (typeof win.requestIdleCallback === 'function') win.requestIdleCallback(() => register(), { timeout: IDLE_FALLBACK_MS });
    else win.setTimeout(() => register(), IDLE_FALLBACK_MS);
  };
  if (win.document?.readyState === 'complete') go();
  else win.addEventListener('load', go, { once: true });
}
