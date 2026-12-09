import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Audit paper (the print root and every print rule) is frozen: it is what people print from Review, Final and Reports.
// tests/fixtures/audit-paper-blocks.css is a copy of those parts of css/audit.css taken before the redesign.
// Everything else in css/audit.css uses the shared tokens only. ALLOWED lists files not converted yet; the last Audit task empties it.
const FILES = ['css/audit.css'];
const ALLOWED = [];

function balanced(css, from) {
  let depth = 0;
  let i = css.indexOf('{', from);
  do {
    depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
    i += 1;
  } while (depth > 0 && i < css.length);
  return i;
}
// [start, end) of every @media print block, @page rule and paper:begin ... paper:end region.
function frozenSpans(css) {
  const spans = [];
  for (const m of css.matchAll(/@media print|@page/g)) spans.push([m.index, balanced(css, m.index)]);
  for (const m of css.matchAll(/\/\* paper:begin[\s\S]*?\/\* paper:end \*\//g)) spans.push([m.index, m.index + m[0].length]);
  return spans.sort((a, b) => a[0] - b[0]);
}
const frozenParts = (css) => frozenSpans(css).map(([a, b]) => css.slice(a, b));
function outsideFrozen(css) {
  let out = '';
  let at = 0;
  for (const [a, b] of frozenSpans(css)) {
    if (a >= at) out += css.slice(at, a);
    at = Math.max(at, b);
  }
  return out + css.slice(at);
}

describe('Audit paper is frozen', () => {
  it('keeps every print rule and paper region of css/audit.css exactly as it was', () => {
    const now = frozenParts(readFileSync('css/audit.css', 'utf8')).join('\n\n') + '\n';
    expect(now).toBe(readFileSync('tests/fixtures/audit-paper-blocks.css', 'utf8'));
  });
  it('still has the print-root paper region', () => {
    expect(readFileSync('css/audit.css', 'utf8').match(/\/\* paper:begin/g)).toHaveLength(1);
  });
  it('the splitter keeps what is outside a paper region and a print block', () => {
    const css = 'a{color:#fff}/* paper:begin x */.p{color:#000}/* paper:end */b{color:red}@media print{.x{color:#000}}c{margin:0}';
    expect(outsideFrozen(css)).toBe('a{color:#fff}b{color:red}c{margin:0}');
  });
});

describe('Audit CSS uses tokens only', () => {
  for (const file of FILES) {
    const run = ALLOWED.includes(file) ? it.skip : it;
    const css = outsideFrozen(readFileSync(file, 'utf8'));
    run(`${file} has no all-caps labels`, () => expect(css).not.toMatch(/text-transform:\s*uppercase/));
    run(`${file} has no gradients`, () => expect(css).not.toMatch(/linear-gradient|radial-gradient/));
    run(`${file} has no colour literals`, () => expect(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([]));
  }
});

describe('Audit shell and shared parts', () => {
  const full = readFileSync('css/audit.css', 'utf8');
  const open = outsideFrozen(full);
  it('has no module accent colour left', () => expect(full).not.toMatch(/--aud-/));
  it('keeps the ledger total ruled with a hairline above and a double rule below', () => {
    const body = open.match(/\.aud \.aud-total \{([^}]*)\}/)?.[1] ?? '';
    expect(body).toMatch(/border-top:\s*1px solid var\(--control-border\)/);
    expect(body).toMatch(/border-bottom:\s*4px double var\(--control-border\)/);
  });
  it('defines each tab-frame and status selector once', () => {
    for (const sel of [".aud .aud-wtab[aria-current='page']", ".aud .aud-screen[aria-current='page']"]) {
      expect(open.split(sel + ' {').length - 1).toBe(1);
    }
  });
  it('pins the step bar under the page tabs', () => {
    expect(open).toMatch(/\.aud-stepbar \{[^}]*top:\s*var\(--stick-top, 0px\)/);
  });
  it('mutes a figure nobody has counted yet instead of colouring it', () => {
    expect(open).toMatch(/\.aud \.aud-dim\.aud-diff-bad[^{]*\{[^}]*color:\s*var\(--text-muted\)/);
  });
  it('no Audit page passes a label to the page header', () => {
    for (const f of readdirSync('js/modules/audit/ui')) {
      if (f.endsWith('.js')) expect(readFileSync(`js/modules/audit/ui/${f}`, 'utf8'), f).not.toMatch(/hero\(\{[^}]*label:/s);
    }
  });
});

describe('Audit Overview and Tools', () => {
  const open = outsideFrozen(readFileSync('css/audit.css', 'utf8'));
  it('makes only the count in progress a teal row', () => {
    expect(open).toMatch(/\.aud \.aud-action\[data-live\] \{[^}]*background:\s*var\(--primary\)/);
    expect(open).not.toMatch(/\.aud-action-(individual|count|expiry)/);
  });
  it('leaves the colour of buttons inside section heads to the button', () => {
    expect(open).not.toMatch(/\.aud-section-head\s*>\s*a\s*\{[^}]*color/);
  });
  it('does not stack a line break under a pending item title', () => {
    expect(open).toMatch(/\.aud \.aud-pending li br \{[^}]*display:\s*none/);
  });
});

describe('Audit set-up pages', () => {
  const open = outsideFrozen(readFileSync('css/audit.css', 'utf8'));
  it('keeps a row status word and its button on one line, right-aligned', () => {
    expect(open).toMatch(/\.aud \.aud-list li > \.aud-actions \{[^}]*flex-wrap:\s*nowrap/);
  });
  it('writes engagement and round status as a state-coloured word, not a pill', () => {
    for (const f of ['engagements.js', 'engagement.js']) {
      expect(readFileSync(`js/modules/audit/ui/${f}`, 'utf8'), f).toMatch(/class="aud-badge aud-badge-\$\{/);
    }
    expect(open).not.toMatch(/border-radius:\s*999px/);
  });
});

describe('Audit counting screen', () => {
  const open = outsideFrozen(readFileSync('css/audit.css', 'utf8'));
  it('keeps a value such as (₨ 1,237.50) on one line and lets its column grow for a huge one', () => {
    expect(open).toMatch(/\.aud \.aud-diff-rs \{[^}]*white-space:\s*nowrap/);
    expect(open).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) 3\.2rem 4\.9rem minmax\(4\.6rem, max-content\)/);
  });
});

describe('Audit Review, Final and Reports', () => {
  const open = outsideFrozen(readFileSync('css/audit.css', 'utf8'));
  it('stacks a table row into labelled lines on a phone', () => {
    const phone = open.match(/@media \(max-width: 520px\) \{[\s\S]*?\.aud \.aud-stack[\s\S]*?\n\}/)?.[0] ?? '';
    expect(phone).toMatch(/\.aud \.aud-stack td::before \{[^}]*content:\s*attr\(data-label\)/);
  });
});

describe('Audit people, expiry and team pages', () => {
  const open = outsideFrozen(readFileSync('css/audit.css', 'utf8'));
  it('has one status-word style: no chip rules remain', () => {
    expect(open).not.toMatch(/\.aud-chip(?![a-z-]*s\b)/);
  });
  it('colours the expiry and access status words by what they mean', () => {
    expect(open).toMatch(/\.aud \.aud-badge-near[^{]*\{[^}]*attention/);
    expect(open).toMatch(/\.aud \.aud-badge-sold[^{]*\{[^}]*--ok/);
    expect(open).toMatch(/\.aud \.aud-badge-discarded[^{]*\{[^}]*--danger/);
    expect(open).toMatch(/\.aud \.aud-badge-full[^{]*\{[^}]*--ok/);
    expect(open).toMatch(/\.aud \.aud-badge-partial[^{]*\{[^}]*attention/);
  });
  it('has no .aud-chip class in any Audit screen file', () => {
    for (const f of readdirSync('js/modules/audit/ui'))
      expect(readFileSync(`js/modules/audit/ui/${f}`, 'utf8'), f).not.toMatch(/aud-chip(?!s)/);
  });
});

describe('Audit review fixes: bottom bar, focus ring, scanner frame, long counts', () => {
  const open = outsideFrozen(readFileSync('css/audit.css', 'utf8'));
  it('lifts the counting n-left bar above the phone bottom bar', () => {
    expect(open).toMatch(
      /@media \(max-width: 640px\) \{[\s\S]*?\.aud \.aud-sticky \{[^}]*bottom: calc\(56px \+ env\(safe-area-inset-bottom/,
    );
  });
  it('draws the focus ring on the teal live row in a colour that shows against teal', () => {
    expect(open).toMatch(/\.aud \.aud-action\[data-live\]:focus-visible \{[^}]*outline-color: var\(--primary-text\)/);
  });
  it('draws the scanner frame in a colour that stays light in both themes', () => {
    const rule = open.match(/\.aud-scan-view::after \{[^}]*\}/)[0];
    expect(rule).not.toContain('var(--surface)');
    expect(rule).toContain('var(--teal-50)');
  });
  it('lets a long system quantity wrap inside its own column instead of running into the count box', () => {
    expect(open).toMatch(/\.aud \.aud-sys \{[^}]*overflow-wrap: anywhere/);
    expect(open).toMatch(/\.aud \.aud-sys\.is-long \{[^}]*font-size: var\(--fs-0\)/);
    expect(open).toMatch(/grid-template-columns: minmax\(0, 1fr\) 3\.2rem 4\.9rem/);
  });
});
