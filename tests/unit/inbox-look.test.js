import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// css/inbox.css is entirely the Inbox redesign: shared tokens only, the ib- prefix, no fades, nothing reaching another page.
const read = (f) => readFileSync(f, 'utf8');
const walk = (d) =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.js') ? [`${d}/${e.name}`] : [],
  );
const CSS = read('css/inbox.css');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const source = walk('js').map(read).join('\n');
const classesIn = (css) => [...new Set([...strip(css).matchAll(/\.(ib-[a-z0-9_-]+)/g)].map((m) => m[1]))];
const used = (c) => new RegExp(`(?<![\\w-])${c}(?![\\w-])`).test(source);

describe('Inbox CSS uses tokens only', () => {
  it('has no print rule', () => expect(CSS).not.toMatch(/@media print|@page/));
  it('has no all-caps labels', () => expect(CSS).not.toMatch(/text-transform:/));
  it('has no gradients', () => expect(CSS).not.toMatch(/linear-gradient|radial-gradient/));
  it('has no colour literals', () => expect(CSS.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([]));
  it('has no pill radius', () => expect(CSS).not.toMatch(/border-radius:\s*99+px/));
  it('sets type sizes from the scale only', () => expect(CSS.match(/font-size:\s*[\d.]+(rem|px|em)/g) ?? []).toEqual([]));
  it('uses no retired aliases', () => expect(CSS).not.toMatch(/--blue-|--navy-|var\(--radius\)|var\(--amber\)/));
  it('fades nothing with opacity (it lowers contrast)', () => expect(CSS).not.toMatch(/opacity:/));
  it('never clips a message', () => expect(CSS).not.toMatch(/text-overflow|line-clamp/));
});

describe('Inbox CSS stays inside its own root', () => {
  it('every selector starts at .ib or the page container that holds it', () => {
    const selectors = [...strip(CSS).matchAll(/([^{}]+)\{/g)]
      .map((m) => m[1].trim())
      .filter((s) => s && !s.startsWith('@'))
      .flatMap((s) => s.split(',').map((x) => x.trim()));
    expect(selectors.filter((s) => !/^\.ib(-|\b)/.test(s) && s !== '.tk-page:has(.ib-app)')).toEqual([]);
  });
  it('has no dead ib- class: each one appears in the markup', () => {
    expect(classesIn(CSS).filter((c) => !used(c))).toEqual([]);
  });
});

describe('Inbox markup', () => {
  const src = read('js/modules/inbox/ui/page.js');
  it('has no inline style attribute (the production CSP blocks it) and never writes innerHTML', () => {
    expect(src).not.toMatch(/\sstyle="/);
    expect(src).not.toMatch(/innerHTML/);
  });
  it('uses no Task Master class, so Task pages cannot change the Inbox', () => expect(src).not.toMatch(/\btk-(?!page)/));
  it('says a new message in a word as well as a rule', () => expect(src).toContain('status-word is-open">New'));
});
