// Colour theme: Light, Dark or System (follow the phone). A device setting kept in localStorage (`dua.theme`), applied as
// `data-theme` on <html>. js/theme-boot.js does the same thing before the first paint so there is no flash; keep the two in step.
export const THEME_KEY = 'dua.theme';
export const THEMES = Object.freeze(['light', 'dark', 'system']);
export const THEME_LABEL = Object.freeze({ light: 'Light', dark: 'Dark', system: 'System' });
// The browser's address bar colour follows the header.
export const THEME_COLOR = Object.freeze({ light: '#ffffff', dark: '#122123' });

export function readTheme(storage = globalThis.localStorage) {
  try {
    const v = storage?.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system'; // storage can be blocked
  }
}

const prefersDark = () => globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches === true;

// Shows the theme on the page. `system` removes the override so the stylesheet's own prefers-color-scheme rule decides.
export function applyTheme(mode, doc = globalThis.document) {
  if (!doc) return;
  if (mode === 'light' || mode === 'dark') doc.documentElement.setAttribute('data-theme', mode);
  else doc.documentElement.removeAttribute('data-theme');
  const dark = mode === 'dark' || (mode !== 'light' && prefersDark());
  doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? THEME_COLOR.dark : THEME_COLOR.light);
}

// Chooses a theme: remembers it on this device and shows it now. Anything but light or dark means system.
export function setTheme(mode, storage = globalThis.localStorage, doc = globalThis.document) {
  const next = mode === 'light' || mode === 'dark' ? mode : 'system';
  try {
    if (next === 'system') storage?.removeItem(THEME_KEY);
    else storage?.setItem(THEME_KEY, next);
  } catch {
    // the choice still applies until the page is reloaded
  }
  applyTheme(next, doc);
  return next;
}
