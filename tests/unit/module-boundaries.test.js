// Architecture guard (audit R4): a module must not import another module's code. Shared code lives in js/shared/. The only
// allowed edges are listed here on purpose; adding one is a Foundation decision (docs/MODULES.md), not a quiet import.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const MODULES = 'js/modules';
const ALLOWED = new Set([
  // Home is the page that gathers what the other modules report, so it may read their pure domain code.
  'home -> sales',
  'home -> tasks',
  'home -> inbox',
  'home -> audit', // the Open for review cards reuse Audit's pure round-card helpers (0423)
  // Emergency Billing sells from Inventory's on-device product copy by design (docs/modules/ebill.md).
  'ebill -> inventory',
  // Home's Quick product search reads that same single on-device product copy rather than keeping a second one.
  'home -> inventory',
  // AGICO reads the portal's claim files with Workspace's pure .xlsx reader (docs/modules/agico-claims.md).
  'agico-claims -> workspace',
]);

const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : [];
  });

export function crossModuleImports() {
  const found = [];
  for (const file of walk(MODULES)) {
    const from = file.split(sep)[2];
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
      const target = normalize(join(dirname(file), m[1]));
      if (!target.startsWith(MODULES + sep)) continue;
      const to = target.split(sep)[2];
      if (to !== from) found.push({ file, edge: `${from} -> ${to}`, target });
    }
  }
  return found;
}

describe('module boundaries', () => {
  const found = crossModuleImports();
  it('no module imports another module except the listed edges', () => {
    const bad = found.filter((f) => !ALLOWED.has(f.edge)).map((f) => `${f.file} imports ${f.target}`);
    expect(bad).toEqual([]);
  });
  it('every listed edge is still in use, so the list cannot go stale', () => {
    const used = new Set(found.map((f) => f.edge));
    expect([...ALLOWED].filter((e) => !used.has(e))).toEqual([]);
  });
  it('the allowed edges never form a cycle', () => {
    const rev = [...ALLOWED].map((e) => e.split(' -> ').reverse().join(' -> '));
    expect(rev.filter((e) => ALLOWED.has(e))).toEqual([]);
  });
});
