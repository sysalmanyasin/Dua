import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(path, 'utf8');

describe('application-wide teal theme', () => {
  const tokens = read('css/tokens.css');
  const home = read('css/home.css');
  const base = read('css/base.css');
  const components = read('css/components.css');
  const index = read('index.html');

  it('uses teal tokens for primary and the charts', () => {
    expect(tokens).toContain('--primary: var(--teal-700)');
    expect(tokens).not.toMatch(/--(blue-(?!50)|navy-)\d+:/); // the old blue and navy names are gone (only --blue-50 stays, for Workspace)
    expect(tokens).toContain('--chart-sales: var(--teal-600)');
    expect(tokens).toContain('--chart-negative: var(--danger)');
  });

  it('follows system dark mode by default', () => {
    expect(base).toContain('color-scheme: light;');
    expect(tokens).toContain('@media (prefers-color-scheme: dark)');
    expect(tokens).toContain(":root:not([data-theme='light'])");
    expect(tokens).toContain(":root[data-theme='dark']");
    expect(tokens).toContain('color-scheme: dark;');
  });

  it('loads Home after tokens and before mobile overrides', () => {
    const links = [...index.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)];
    const paths = links.map((match) => match[1]);
    expect(paths.indexOf('css/tokens.css')).toBeGreaterThanOrEqual(0);
    expect(paths.indexOf('css/home.css')).toBeGreaterThan(paths.indexOf('css/tokens.css'));
    expect(paths.indexOf('css/responsive-fixes.css')).toBeGreaterThan(paths.indexOf('css/home.css'));
  });

  it('colours Home from the shared tokens only: no per-area variables, no hex, no hero gradient card', () => {
    expect(home).not.toMatch(/--h-[a-z]+/);
    expect(home).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(home).not.toMatch(/gradient/);
  });

  it('uses global tokens for shared surfaces and status bar', () => {
    expect(components).toContain('background: var(--teal-950);\n  color: #fff;\n  height: 32px;'); // Dispensary Register: a solid ink strip, no gradient
    expect(base).toContain('background: var(--bg)');
    expect(base).toContain('color: var(--text)');
  });
});
