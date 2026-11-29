import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(path, 'utf8');

describe('application-wide teal theme', () => {
  const tokens = read('css/tokens.css');
  const home = read('css/home.css');
  const base = read('css/base.css');
  const components = read('css/components.css');
  const index = read('index.html');

  it('uses one central teal brand palette and semantic chart tokens', () => {
    expect(tokens).toContain('--primary: var(--teal-700)');
    expect(tokens).toContain('--blue-700: var(--teal-700)');
    expect(tokens).toContain('--navy-950: var(--teal-950)');
    expect(tokens).toContain('--chart-sales: var(--teal-600)');
    expect(tokens).toContain('--chart-negative: var(--danger)');
  });

  it('uses the operating-system colour scheme by default and supports explicit dark mode', () => {
    expect(base).toContain('color-scheme: light;');
    expect(tokens).toContain('@media (prefers-color-scheme: dark)');
    expect(tokens).toContain(':root:not([data-theme=\'light\'])');
    expect(tokens).toContain(':root[data-theme=\'dark\']');
    expect(tokens).toContain('color-scheme: dark;');
  });

  it('loads the Home dashboard after the global tokens and before responsive overrides', () => {
    const links = [...index.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
    expect(links.indexOf('css/tokens.css')).toBeGreaterThanOrEqual(0);
    expect(links.indexOf('css/home.css')).toBeGreaterThan(links.indexOf('css/tokens.css'));
    expect(links.indexOf('css/responsive-fixes.css')).toBeGreaterThan(links.indexOf('css/home.css'));
  });

  it('uses teal-based Home hero and KPI accents rather than the previous blue/purple brand accents', () => {
    expect(home).toContain('--h-sales: var(--teal-600)');
    expect(home).toContain('--h-cust: var(--teal-800)');
    expect(home).toContain('--h-hero-a: var(--teal-950)');
    expect(home).not.toContain('--h-sales: #2563eb');
    expect(home).not.toContain('--h-cust: #7c3aed');
    expect(home).not.toContain('--h-hero-a: #0b2f4f');
  });

  it('keeps shared status bar and base surfaces tied to global tokens', () => {
    expect(components).toContain('linear-gradient(90deg, var(--teal-950), var(--teal-800))');
    expect(base).toContain('background: var(--bg)');
    expect(base).toContain('color: var(--text)');
  });
});
