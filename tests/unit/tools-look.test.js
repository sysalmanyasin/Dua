import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Tools look guard: the module's stylesheet uses the shared tokens only, stays inside its own classes, and its markup obeys the CSP.
const read = (f) => readFileSync(f, 'utf8');
const css = read('css/tools.css').replace(/\/\*[\s\S]*?\*\//g, '');
const ui = readdirSync('js/modules/tools/ui').filter((n) => n.endsWith('.js'));
const selectors = [...css.matchAll(/(?:^|[}{])\s*([^{}@]+?)\s*\{/g)].flatMap((m) => m[1].split(',').map((s) => s.trim()));
const rule = (sel) =>
  css.match(new RegExp(`(?:^|[}{,])\\s*${sel.replace(/[.[\]()*+?]/g, '\\$&')}\\s*(?:,[^{}]*)?\\{([^}]*)\\}`))?.[1] ?? '';

describe('Tools CSS uses tokens only', () => {
  it('has no colour literals, gradients, capitals or pill radii', () => {
    expect(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsl\(/g) ?? []).toEqual([]);
    expect(css).not.toMatch(/gradient|text-transform:\s*uppercase|border-radius:\s*99+px/);
  });
  it('takes type sizes from the scale', () => expect(css.match(/font-size:\s*[\d.]+(rem|px|em)/g) ?? []).toEqual([]));
  it('styles only Tools classes', () => {
    expect(selectors.filter((s) => !/^\.(tc(-|\b)|tl-|alert-body|alerts-older)/.test(s))).toEqual([]);
  });
  it('the shared stylesheet no longer carries Tools rules', () =>
    expect(read('css/components.css')).not.toMatch(/alert-body|alerts-older/));
});

describe('Tools layout guards', () => {
  it('hidden really hides (status words set their own display)', () => expect(rule('.tc [hidden]')).toMatch(/display:\s*none !important/));
  it('long text wraps anywhere instead of widening the page', () => {
    expect(rule('.tc')).toMatch(/overflow-wrap:\s*anywhere/);
    expect(rule('.alert-body pre')).toMatch(/white-space:\s*pre-wrap/);
  });
  it('controls are at least 44px', () => {
    expect(rule('.tc .btn')).toMatch(/min-height:\s*44px/);
    expect(rule('.tc .btn')).toMatch(/min-width:\s*44px/);
    for (const s of ['.tc summary', '.tc-line']) expect(rule(s), s).toMatch(/min-height:\s*44px/);
  });
  it('every fold shows that it opens and closes', () => {
    expect(rule('.tc summary::before')).toMatch(/content:\s*'▸'/);
    expect(rule('.tc details[open] > summary::before')).toMatch(/content:\s*'▾'/);
  });
  it('lays its own folds out, so the global `details > summary` grid in sales.css cannot push the title aside', () => {
    expect(rule('.tc summary')).toMatch(/display:\s*flex/);
    expect(rule('.tc summary')).toMatch(/justify-content:\s*flex-start/);
  });
  it('figures use the mono face', () => expect(rule('.tc-fig')).toMatch(/var\(--mono\)/));
  it('the verdict rule is 3px', () => expect(rule('.tc-verdict')).toMatch(/border-left:\s*3px solid/));
  it('a jumped-to heading clears the pinned header', () => expect(rule('.tc-head')).toMatch(/scroll-margin-top:[^;]*--stick-top/));
});

describe('Tools markup', () => {
  for (const f of ui) {
    it(`${f} has no inline style, innerHTML or borrowed sales chip`, () => {
      expect(read(`js/modules/tools/ui/${f}`)).not.toMatch(/\sstyle="|innerHTML|kchip/);
    });
  }
  it('offers no restore, backup or sync action', () => {
    expect(ui.map((f) => read(`js/modules/tools/ui/${f}`)).join('')).not.toMatch(
      /data-act="[^"]*(restore|backup|sync)|>\s*(Restore now|Back up now|Sync now)/i,
    );
  });
});
