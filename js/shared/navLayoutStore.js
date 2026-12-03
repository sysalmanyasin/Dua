// Reads and saves the shared menu layout (settings key `nav_layout`) and keeps a copy on this device, so the menu draws at once on
// the next start and still works offline (Emergency Billing). The client is passed in, so this file does not depend on the core.
import { one } from './query.js';
import { DEFAULT_LAYOUT, resolveLayout, validateLayout } from './navLayout.js';

export const LAYOUT_CACHE_KEY = 'dua.navLayout';
export const LAYOUT_EVENT = 'dua:navlayout'; // fired on window after a save, with the saved layout in event.detail, so an open menu redraws
const KEY = 'nav_layout';

const read = (storage) => {
  try {
    return storage?.getItem(LAYOUT_CACHE_KEY) ?? null;
  } catch {
    return null; // storage can be blocked (private window, cleared site data)
  }
};
const write = (storage, value) => {
  try {
    if (value === null) storage?.removeItem(LAYOUT_CACHE_KEY);
    else storage?.setItem(LAYOUT_CACHE_KEY, JSON.stringify(value));
  } catch {
    // the copy is a convenience only
  }
};

// The layout copied on this device, or the defaults. Instant and never throws.
export function cachedLayout(storage = globalThis.localStorage) {
  const text = read(storage);
  if (text === null) return DEFAULT_LAYOUT;
  try {
    return resolveLayout(JSON.parse(text));
  } catch {
    return DEFAULT_LAYOUT;
  }
}

// The saved layout from the database. If the read fails (offline, or the setting does not exist yet) the copy on this device is used.
export async function loadLayout(client, storage = globalThis.localStorage) {
  let row;
  try {
    row = await one(client.from('settings').select('value').eq('key', KEY).maybeSingle());
  } catch {
    return cachedLayout(storage);
  }
  if (!row) {
    write(storage, null); // the setting is not there: nothing saved, so forget any older copy
    return DEFAULT_LAYOUT;
  }
  write(storage, row.value);
  return resolveLayout(row.value);
}

// Saves through settings_set, which needs the owner's settings permission and records who changed it and why.
export async function saveLayout(client, layout, reason, storage = globalThis.localStorage) {
  const clean = validateLayout(layout);
  if (!clean) throw new Error('The menu layout is not valid, so it was not saved.');
  await one(client.rpc('settings_set', { p_key: KEY, p_value: clean, p_reason: reason }));
  write(storage, clean);
  if (typeof window !== 'undefined' && typeof CustomEvent === 'function')
    window.dispatchEvent(new CustomEvent(LAYOUT_EVENT, { detail: clean }));
}
