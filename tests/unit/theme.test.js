// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { THEME_COLOR, THEME_KEY, applyTheme, readTheme, setTheme } from '../../js/shared/theme.js';
import { KEEP_ON_SIGN_OUT, clearLocalWork } from '../../js/core/auth.js';

const html = () => document.documentElement;
const meta = () => document.querySelector('meta[name="theme-color"]').getAttribute('content');
const dark = (on) => {
  window.matchMedia = () => ({ matches: on });
};

beforeEach(() => {
  localStorage.clear();
  html().removeAttribute('data-theme');
  document.head.innerHTML = '<meta name="theme-color" content="#000000" />';
  dark(false);
});

describe('theme setting', () => {
  it('is System until a choice is saved, and ignores anything it does not know', () => {
    expect(readTheme()).toBe('system');
    localStorage.setItem(THEME_KEY, 'purple');
    expect(readTheme()).toBe('system');
  });

  it('saves Light or Dark on this device and shows it at once', () => {
    expect(setTheme('dark')).toBe('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    expect(html().getAttribute('data-theme')).toBe('dark');
    expect(meta()).toBe(THEME_COLOR.dark);
    expect(setTheme('light')).toBe('light');
    expect(html().getAttribute('data-theme')).toBe('light');
    expect(meta()).toBe(THEME_COLOR.light);
  });

  it('System forgets the choice and lets the phone decide', () => {
    setTheme('dark');
    dark(true);
    expect(setTheme('system')).toBe('system');
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(html().hasAttribute('data-theme')).toBe(false);
    expect(meta()).toBe(THEME_COLOR.dark);
  });

  it('treats an unknown mode as System', () => {
    expect(setTheme('nonsense')).toBe('system');
  });

  it('still works when storage is blocked', () => {
    const blocked = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('blocked');
      },
      removeItem() {
        throw new Error('blocked');
      },
    };
    expect(readTheme(blocked)).toBe('system');
    expect(setTheme('dark', blocked)).toBe('dark');
    expect(html().getAttribute('data-theme')).toBe('dark');
  });

  it('applies a mode without saving it', () => {
    applyTheme('dark');
    expect(html().getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
  });

  it('is kept when the person signs out, because it belongs to the device', () => {
    expect(KEEP_ON_SIGN_OUT).toContain(THEME_KEY);
    localStorage.setItem(THEME_KEY, 'dark');
    localStorage.setItem('dua.other', 'x');
    clearLocalWork();
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    expect(localStorage.getItem('dua.other')).toBeNull();
  });
});

describe('boot script (runs before the first paint)', () => {
  const run = () => new Function(readFileSync('js/theme-boot.js', 'utf8'))();

  it('applies a saved Dark choice and the matching browser colour', () => {
    localStorage.setItem(THEME_KEY, 'dark');
    run();
    expect(html().getAttribute('data-theme')).toBe('dark');
    expect(meta()).toBe(THEME_COLOR.dark);
  });

  it('leaves the page to the system when nothing is saved', () => {
    dark(true);
    run();
    expect(html().hasAttribute('data-theme')).toBe(false);
    expect(meta()).toBe(THEME_COLOR.dark);
  });

  it('does not throw when storage is blocked', () => {
    const real = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('blocked');
      },
    });
    expect(run).not.toThrow();
    Object.defineProperty(window, 'localStorage', real);
  });

  it('is loaded first in the page head, before any stylesheet', () => {
    const page = readFileSync('index.html', 'utf8');
    expect(page.indexOf('js/theme-boot.js')).toBeGreaterThan(-1);
    expect(page.indexOf('js/theme-boot.js')).toBeLessThan(page.indexOf('rel="stylesheet"'));
  });
});
