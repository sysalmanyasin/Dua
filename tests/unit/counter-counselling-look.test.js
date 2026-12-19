import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// css/counter-counselling.css is being redrawn screen by screen. Rules between legacy:begin and legacy:end still serve screens that have not
// moved yet; a rule is deleted from there when its screen moves, and the fence disappears with the last screen. Everything after
// legacy:end is the redesign: shared tokens only, the cc- prefix, no fades, no clipped names.
const read = (f) => readFileSync(f, 'utf8');
const walk = (d) =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.js') ? [`${d}/${e.name}`] : [],
  );
const CSS = read('css/counter-counselling.css');
const END = '/* legacy:end */';
const hasFence = CSS.includes(END);
const fresh = hasFence ? CSS.slice(CSS.indexOf(END) + END.length) : CSS;
const legacy = hasFence ? CSS.slice(CSS.indexOf('/* legacy:begin'), CSS.indexOf(END)) : '';
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const source = walk('js').map(read).join('\n');
const classesIn = (css) => [...new Set([...strip(css).matchAll(/\.(cc-[a-z0-9_-]+)/g)].map((m) => m[1]))];
const used = (c) => new RegExp(`(?<![\\w-])${c}(?![\\w-])`).test(source);

describe('Counter Counselling CSS (redesign region) uses tokens only', () => {
  it('has no print rule', () => expect(fresh).not.toMatch(/@media print|@page/));
  it('has no all-caps labels', () => expect(fresh).not.toMatch(/text-transform:/));
  it('has no gradients', () => expect(fresh).not.toMatch(/linear-gradient|radial-gradient/));
  it('has no colour literals', () => expect(fresh.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([]));
  it('has no pill radius', () => expect(fresh).not.toMatch(/border-radius:\s*99+px/));
  it('sets type sizes from the scale only', () => expect(fresh.match(/font-size:\s*[\d.]+(rem|px|em)/g) ?? []).toEqual([]));
  it('uses no retired colour aliases', () => expect(fresh).not.toMatch(/--blue-|--navy-|var\(--radius\)/));
  it('fades nothing with opacity (it lowers contrast)', () => expect(fresh).not.toMatch(/opacity:/));
  it('never clips a company name to a prefix', () => expect(fresh).not.toMatch(/text-overflow|line-clamp/));
});

describe('Counter Counselling CSS stays inside its own prefix', () => {
  it('every selector starts with .cc', () => {
    const selectors = [...strip(CSS).matchAll(/([^{}]+)\{/g)]
      .map((m) => m[1].trim())
      .filter((s) => s && !s.startsWith('@'))
      .flatMap((s) => s.split(',').map((x) => x.trim()));
    expect(selectors.filter((s) => !/^\.cc(-|\b)/.test(s))).toEqual([]);
  });
  it('has no dead cc- class (legacy or redesign): each one appears in the markup', () => {
    expect(classesIn(CSS).filter((c) => !used(c))).toEqual([]);
  });
});

describe('Counter Counselling CSS marks', () => {
  it('draws the two shift marks as different shapes (Morning rounded square, Evening diamond)', () => {
    expect(fresh).toMatch(/\.cc-mark-morning\s*\{[^}]*border-radius/);
    expect(fresh).toMatch(/\.cc-mark-evening\s*\{[^}]*rotate\(45deg\)/);
  });
});

describe('Counter Counselling UI markup', () => {
  const dir = 'js/modules/counter-counselling/ui';
  for (const n of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    it(`${n} has no inline style attribute (the production CSP blocks it) and never writes innerHTML`, () => {
      const src = read(`${dir}/${n}`);
      expect(src).not.toMatch(/\sstyle="/);
      expect(src).not.toMatch(/innerHTML/);
    });
  }
});

describe('Legacy fence', () => {
  it('holds only classes some screen still uses', () => {
    expect(classesIn(legacy).filter((c) => !used(c))).toEqual([]);
  });
});
