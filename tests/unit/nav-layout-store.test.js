// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { KEEP_ON_SIGN_OUT, clearLocalWork } from '../../js/core/auth.js';
import { DEFAULT_LAYOUT } from '../../js/shared/navLayout.js';
import { LAYOUT_CACHE_KEY, cachedLayout, loadLayout, saveLayout } from '../../js/shared/navLayoutStore.js';

const saved = { version: 1, groups: [{ id: 'a', name: 'Front', modules: ['home'] }], tabGroups: {}, bar: ['home'] };

// A stand-in for the Supabase client: reads settings.nav_layout, and records the rpc calls.
const client = ({ value, error = null, throws = false, rpcError = null } = {}) => ({
  rpcCalls: [],
  from(table) {
    expect(table).toBe('settings');
    return {
      select: () => ({
        eq: (col, key) => {
          expect([col, key]).toEqual(['key', 'nav_layout']);
          return {
            maybeSingle: async () => {
              if (throws) throw new Error('offline');
              return { data: value === undefined ? null : { value }, error };
            },
          };
        },
      }),
    };
  },
  async rpc(name, args) {
    this.rpcCalls.push([name, args]);
    return { data: null, error: rpcError };
  },
});

beforeEach(() => localStorage.clear());

describe('loadLayout', () => {
  it('returns the saved layout and keeps a copy on the device', async () => {
    const out = await loadLayout(client({ value: saved }));
    expect(out.groups[0].name).toBe('Front');
    expect(JSON.parse(localStorage.getItem(LAYOUT_CACHE_KEY))).toEqual(saved);
  });

  it('returns the defaults when nothing has been saved yet, and forgets an older copy', async () => {
    localStorage.setItem(LAYOUT_CACHE_KEY, JSON.stringify(saved));
    expect(await loadLayout(client({ value: {} }))).toBe(DEFAULT_LAYOUT);
    expect(cachedLayout()).toBe(DEFAULT_LAYOUT);
  });

  it('uses the copy on the device when the read fails or the phone is offline', async () => {
    localStorage.setItem(LAYOUT_CACHE_KEY, JSON.stringify(saved));
    expect((await loadLayout(client({ error: { message: 'x' } }))).groups[0].name).toBe('Front');
    expect((await loadLayout(client({ throws: true }))).groups[0].name).toBe('Front');
  });

  it('uses the defaults when the read fails and there is no copy', async () => {
    expect(await loadLayout(client({ throws: true }))).toBe(DEFAULT_LAYOUT);
  });

  it('ignores a saved value that is not a usable layout', async () => {
    expect(await loadLayout(client({ value: [1, 2] }))).toBe(DEFAULT_LAYOUT);
  });
});

describe('cachedLayout', () => {
  it('returns the defaults when the copy is empty, damaged or not a layout', () => {
    expect(cachedLayout()).toBe(DEFAULT_LAYOUT);
    localStorage.setItem(LAYOUT_CACHE_KEY, '{not json');
    expect(cachedLayout()).toBe(DEFAULT_LAYOUT);
    localStorage.setItem(LAYOUT_CACHE_KEY, '"text"');
    expect(cachedLayout()).toBe(DEFAULT_LAYOUT);
  });

  it('still works when the browser will not let the page use storage', () => {
    const blocked = {
      getItem() {
        throw new Error('blocked');
      },
    };
    expect(cachedLayout(blocked)).toBe(DEFAULT_LAYOUT);
  });
});

describe('saveLayout', () => {
  it('sends the setting key, the cleaned layout and the reason, then updates the copy', async () => {
    const c = client();
    await saveLayout(c, { ...saved, groups: [{ id: 'a', name: '  Front  ', modules: ['home'] }] }, 'Menu layout changed');
    expect(c.rpcCalls).toHaveLength(1);
    const [name, args] = c.rpcCalls[0];
    expect(name).toBe('settings_set');
    expect(args.p_key).toBe('nav_layout');
    expect(args.p_reason).toBe('Menu layout changed');
    expect(args.p_value.groups[0].name).toBe('Front');
    expect(cachedLayout().groups[0].name).toBe('Front');
  });

  it('refuses a layout the app could not use, without calling the database', async () => {
    const c = client();
    await expect(saveLayout(c, { groups: [] }, 'x reason')).rejects.toThrow(/not valid/i);
    expect(c.rpcCalls).toHaveLength(0);
  });

  it('throws the database error and leaves the copy alone when the save fails', async () => {
    const c = client({ rpcError: { message: 'not allowed', code: '42501' } });
    await expect(saveLayout(c, saved, 'Menu layout changed')).rejects.toMatchObject({ code: '42501' });
    expect(localStorage.getItem(LAYOUT_CACHE_KEY)).toBeNull();
  });
});

describe('sign-out', () => {
  it('keeps the menu layout copy, because it belongs to this installation and not to a person', () => {
    expect(KEEP_ON_SIGN_OUT).toContain(LAYOUT_CACHE_KEY);
    localStorage.setItem(LAYOUT_CACHE_KEY, JSON.stringify(saved));
    localStorage.setItem('dua.other', 'x');
    clearLocalWork();
    expect(localStorage.getItem(LAYOUT_CACHE_KEY)).not.toBeNull();
    expect(localStorage.getItem('dua.other')).toBeNull();
  });
});
