import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Users & Access and the shared permission panel share one stylesheet, css/permissions.css. It has no printed paper, so there are no
// paper fences: the whole file must use the shared tokens only. ALLOWED lists files not converted yet (emptied in Task 7).
const FILES = ['css/permissions.css'];
const ALLOWED = ['css/permissions.css'];

const read = (f) => readFileSync(f, 'utf8');

describe('Access CSS has no paper', () => {
  for (const file of FILES) {
    it(`${file} has no print rule, page rule or paper region`, () => {
      expect(read(file)).not.toMatch(/@media print|@page|paper:begin/);
    });
  }
});

describe('Access CSS uses tokens only', () => {
  for (const file of FILES) {
    const run = ALLOWED.includes(file) ? it.skip : it;
    const css = existsSync(file) ? read(file) : '';
    run(`${file} has no all-caps labels`, () => expect(css).not.toMatch(/text-transform:\s*uppercase/));
    run(`${file} has no gradients`, () => expect(css).not.toMatch(/linear-gradient|radial-gradient/));
    run(`${file} has no colour literals`, () => expect(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([]));
    run(`${file} has no pill radius`, () => expect(css).not.toMatch(/border-radius:\s*99+px/));
    run(`${file} sets type sizes from the scale only`, () => expect(css.match(/font-size:\s*[\d.]+(rem|px|em)/g) ?? []).toEqual([]));
    run(`${file} uses no retired colour aliases`, () => expect(css).not.toMatch(/--blue-|--navy-/));
  }
});

describe('Access UI markup', () => {
  const dir = 'js/modules/access/ui';
  const files = [
    ...readdirSync(dir)
      .filter((n) => n.endsWith('.js'))
      .map((n) => `${dir}/${n}`),
    'js/shared/permissionPanel.js',
  ];
  for (const f of files) {
    it(`${f} has no inline style attribute (the production CSP blocks it)`, () => {
      expect(read(f)).not.toMatch(/\sstyle="/);
    });
    it(`${f} never writes innerHTML (only the html template escapes)`, () => {
      expect(read(f)).not.toMatch(/innerHTML/);
    });
  }
});
