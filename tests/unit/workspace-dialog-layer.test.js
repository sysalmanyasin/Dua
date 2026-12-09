import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (f) => readFileSync(new URL(`../../css/${f}`, import.meta.url), 'utf8');
const block = (css, sel) => css.match(new RegExp(`(?:^|\\n)\\s*${sel.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
const z = (css, sel) => Number(block(css, sel).match(/z-index:\s*(\d+)/)?.[1]);

describe('workspace dialogs sit above the app shell', () => {
  const ws = read('workspace.css');
  const shell = read('shell.css');
  const dialog = z(ws, '.ws-backdrop');

  it('has a z-index of its own', () => {
    expect(Number.isFinite(dialog)).toBe(true);
  });
  it('is above the sticky header', () => {
    expect(dialog).toBeGreaterThan(z(shell, '.app-header'));
  });
  it('is above the phone bottom bar, which would otherwise hide the dialog buttons', () => {
    const bar = shell.match(/\.nl-bar\s*\{[^}]*z-index:\s*(\d+)/)?.[1];
    expect(Number(bar)).toBeGreaterThan(0);
    expect(dialog).toBeGreaterThan(Number(bar));
  });
});
