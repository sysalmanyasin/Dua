// Starts the service worker (sw.js) for every screen, not only Emergency Billing, so repeat visits open from the saved copy.
// Registration waits until the first screen has loaded and the browser is idle, so the worker's first download of the app files
// never competes with the page the person is waiting for. When the worker reports newer files, a small notice offers a reload; it
// never reloads by itself, because someone may be in the middle of typing a form.
import { actionToast } from '../shared/toast.js';

const IDLE_FALLBACK_MS = 3000;
let noticeShown = false;

export function showUpdateNotice({ reload = () => globalThis.location.reload() } = {}) {
  if (noticeShown) return false;
  noticeShown = true;
  actionToast('A newer version of Dua is ready.', 'Reload', reload);
  return true;
}

export async function registerWorker({
  nav = globalThis.navigator,
  base = globalThis.document?.baseURI,
  onUpdate = showUpdateNotice,
} = {}) {
  if (!nav?.serviceWorker || !base) return { supported: false };
  try {
    nav.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type === 'UPDATED') onUpdate();
    });
    await nav.serviceWorker.register(new URL('sw.js', base).href);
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
