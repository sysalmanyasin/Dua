import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// css/tasks.css holds two things. The OLD rules are fenced by legacy:begin and legacy:end: Home and the Inbox still draw with them, so a
// test freezes them against tests/fixtures/tasks-legacy-blocks.css. Everything after legacy:end is the Task Master redesign: shared tokens
// only, and every rule scoped under a Task page root so the Inbox, which uses the same mountScreen, cannot be reached.
const read = (f) => readFileSync(f, 'utf8');
const CSS = read('css/tasks.css');
const BEGIN = /\/\* legacy:begin[^*]*\*\//;
const END = '/* legacy:end */';

const legacyStart = CSS.search(BEGIN);
const legacy = legacyStart < 0 ? null : CSS.slice(CSS.indexOf('*/', legacyStart) + 2, CSS.indexOf(END));
const fresh = CSS.includes(END) ? CSS.slice(CSS.indexOf(END) + END.length) : '';

describe('Tasks CSS keeps the old rules for Home and the Inbox untouched', () => {
  it('has the legacy fences', () => {
    expect(legacyStart).toBeGreaterThanOrEqual(0);
    expect(CSS).toContain(END);
  });
  it('the fenced rules equal the frozen copy', () => {
    expect(existsSync('tests/fixtures/tasks-legacy-blocks.css')).toBe(true);
    expect(legacy?.trim()).toBe(read('tests/fixtures/tasks-legacy-blocks.css').trim());
  });
});

describe('Tasks CSS (redesign region) uses tokens only', () => {
  it('has no print rule or paper region', () => expect(fresh).not.toMatch(/@media print|@page|paper:begin/));
  it('has no all-caps labels', () => expect(fresh).not.toMatch(/text-transform:/));
  it('has no gradients', () => expect(fresh).not.toMatch(/linear-gradient|radial-gradient/));
  it('has no colour literals', () => expect(fresh.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([]));
  it('has no pill radius', () => expect(fresh).not.toMatch(/border-radius:\s*99+px/));
  it('sets type sizes from the scale only', () => expect(fresh.match(/font-size:\s*[\d.]+(rem|px|em)/g) ?? []).toEqual([]));
  it('uses no retired colour aliases', () => expect(fresh).not.toMatch(/--blue-|--navy-|var\(--radius\)/));
  it('fades nothing with opacity (it lowers contrast)', () => expect(fresh).not.toMatch(/opacity:/));
});

describe('Tasks CSS (redesign region) cannot reach the Inbox or Home', () => {
  const ROOTS = ['.tk-app', '.tk-mine', '.tk-manage', '.tk-guide', '.tk-page:has(.tk-app)'];
  it('every selector starts at a Task page root', () => {
    const bare = fresh.replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...bare.matchAll(/([^{}]+)\{/g)]
      .map((m) => m[1].trim())
      .filter((s) => s && !s.startsWith('@'))
      .flatMap((s) => s.split(',').map((x) => x.trim()));
    expect(
      selectors.filter((s) => !ROOTS.some((r) => s === r || s.startsWith(`${r} `) || s.startsWith(`${r}.`) || s.startsWith(`${r}:`))),
    ).toEqual([]);
  });
});

describe('Tasks CSS has no dead classes', () => {
  const walk = (d) =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.js') ? [`${d}/${e.name}`] : [],
    );
  const source = walk('js').map(read).join('\n');
  const classes = [...new Set([...fresh.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.(tk-[a-z0-9_-]+)/g)].map((m) => m[1]))];
  it('every tk- class in the redesign region appears in the markup', () => {
    expect(classes.filter((c) => !new RegExp(`(?<![\\w-])${c}(?![\\w-])`).test(source))).toEqual([]);
  });
});

describe('Tasks UI markup', () => {
  const dir = 'js/modules/tasks/ui';
  for (const n of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    it(`${n} has no inline style attribute (the production CSP blocks it) and never writes innerHTML`, () => {
      const src = read(`${dir}/${n}`);
      expect(src).not.toMatch(/\sstyle="/);
      expect(src).not.toMatch(/innerHTML/);
    });
  }
});

describe('Tasks CSS shows only the fields of the chosen repeat', () => {
  for (const kind of ['weekly', 'monthly', 'nth_week']) {
    it(`reveals the ${kind} fields from the chosen option`, () => {
      expect(fresh).toContain(`select[name='kind'] option[value='${kind}']:checked`);
    });
  }
  it('hides the kind-specific fields until then', () => {
    expect(fresh.replace(/\s+/g, ' ')).toMatch(
      /\.tk-only-weekly,\s*\.tk-app \.tk-only-monthly,\s*\.tk-app \.tk-only-nth_week\s*\{\s*display: none/,
    );
  });
});

describe('Tasks CSS marks are decorative', () => {
  it('reads every mark added with content as nothing, because the word beside it carries the meaning', () => {
    const plain = [...fresh.matchAll(/content:\s*'([^']+)';/g)].map((m) => m[1]);
    expect(plain.length).toBeGreaterThan(0);
    for (const mark of plain) expect(fresh).toContain(`content: '${mark}' / '';`);
  });
});
