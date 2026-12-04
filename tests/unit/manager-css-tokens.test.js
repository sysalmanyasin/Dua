import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The Manager stylesheets use the shared design tokens only: no colour literals, no tracked all-caps labels, no gradients.
// Printed output is exempt (paper is frozen). ALLOWED lists the files not converted yet; each Manager task removes its file.
const FILES = ['css/manager.css', 'css/manager-dashboard.css'];
const ALLOWED = ['css/manager.css', 'css/manager-dashboard.css'];

// Drops every @media print { ... } block (balanced braces).
function withoutPrint(css) {
  let out = '';
  let i = 0;
  while (i < css.length) {
    const at = css.indexOf('@media print', i);
    if (at === -1) return out + css.slice(i);
    out += css.slice(i, at);
    let depth = 0;
    let j = css.indexOf('{', at);
    do {
      depth += css[j] === '{' ? 1 : css[j] === '}' ? -1 : 0;
      j++;
    } while (depth > 0 && j < css.length);
    i = j;
  }
  return out;
}

describe('Manager CSS uses tokens only', () => {
  for (const file of FILES) {
    const run = ALLOWED.includes(file) ? it.skip : it;
    const css = withoutPrint(readFileSync(file, 'utf8'));
    run(`${file} has no all-caps labels`, () => expect(css).not.toMatch(/text-transform:\s*uppercase/));
    run(`${file} has no gradients`, () => expect(css).not.toMatch(/linear-gradient|radial-gradient/));
    run(`${file} has no colour literals`, () => expect(css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]));
  }

  it('the print stripper removes a print block and keeps the rest', () => {
    const css = 'a{color:#fff}@media print{.x{color:#000}.y{margin:0}}b{color:red}';
    expect(withoutPrint(css)).toBe('a{color:#fff}b{color:red}');
  });
});
