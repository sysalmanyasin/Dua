import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(path, 'utf8');

describe('application-wide teal theme', () => {
  const tokens = read('css/tokens.css');
  const home = read('css/home.css');
  const base = read('css/base.css');
  const components = read('css/components.css');
  const index = read('index.html');

  it('uses teal tokens for primary and legacy colours', () => {
    expect(tokens).toContain('--primary: var(--teal-700)');
    expect(tokens).toContain('--blue-700: var(--teal-700)');
    expect(tokens).toContain('--navy-950: var(--teal-950)');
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

  it('keeps Home accents teal and has no hero gradient card', () => {
    expect(home).toContain('--h-sales: var(--teal-600)');
    expect(home).toContain('--h-cust: var(--teal-800)');
    expect(home).not.toContain('--h-hero');
    expect(home).not.toContain('--h-sales: #2563eb');
    expect(home).not.toContain('--h-cust: #7c3aed');
    expect(home).not.toContain('--h-hero-a: #0b2f4f');
  });

  it('uses global tokens for shared surfaces and status bar', () => {
    expect(components).toContain('background: var(--teal-950);\n  color: #fff;\n  height: 32px;'); // Dispensary Register: a solid ink strip, no gradient
    expect(base).toContain('background: var(--bg)');
    expect(base).toContain('color: var(--text)');
  });
});
