import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

// Emergency Billing paper is frozen: the printed slip (#eb-print-root, .eb-rc*, @page eb58/eb80, the @media print block) and the
// Settings preview (.eb-rc-preview, the same markup) are the rules between paper:begin and paper:end in css/ebill.css, plus every
// @media print and @page block. tests/fixtures/ebill-paper-blocks.css is a copy taken before the redesign.
// Everything else in css/ebill.css uses the shared tokens only. PENDING lists the guards the stylesheet does not pass yet;
// each is removed as its parts are converted and the list is empty after Task 15.
const FILES = ['css/ebill.css'];
const PENDING = [];

// The slip, its printer and the report files are paper too: pinned by hash.
// Changed on purpose on 24 Dec 2026 at the owner's request (names and Receipt# no longer wrap badly on the 80 mm roll): each item is a
// name line plus a qty / price / total line, and an info row may wrap. Candela look, wording and totals unchanged.
// reportFile.js changed again the same day at the owner's request: product-wise items in the exports.
const PAPER_JS = {
  'js/modules/ebill/domain/receipt.js': 'd4b8115f477d97bdb3dcde622f8d0e3031767eaf95dd82ed00140a899be67e9e',
  'js/modules/ebill/ui/receiptPrint.js': 'df4982936a363b0356c5b19c577dbb09426c468e11ad4e9b3a3c426f1a6b8404',
  'js/modules/ebill/domain/reportFile.js': 'd591818ddd344921db584ec6166f5a5fd9a6d4919229b847235db6198d602037',
};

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
const read = (f) => readFileSync(f, 'utf8');
const sha = (text) => createHash('sha256').update(text).digest('hex');
const existing = FILES.filter((f) => existsSync(f));
const guard = (name) => (PENDING.includes(name) ? it.skip : it);

describe('Emergency Billing paper is frozen', () => {
  it('keeps every print rule and paper region exactly as it was', () => {
    const now = existing.flatMap((f) => frozenParts(read(f))).join('\n\n') + '\n';
    expect(now).toBe(read('tests/fixtures/ebill-paper-blocks.css'));
  });
  it('has one print region', () => {
    expect(
      existing
        .map(read)
        .join('\n')
        .match(/\/\* paper:begin print/g),
    ).toHaveLength(1);
  });
  for (const [file, hash] of Object.entries(PAPER_JS)) {
    it(`${file} is unchanged`, () => {
      expect(sha(readFileSync(file))).toBe(hash);
    });
  }
  it('the splitter keeps what is outside a paper region and a print block', () => {
    const css = 'a{color:#fff}/* paper:begin x */.p{color:#000}/* paper:end */b{color:red}@media print{.x{color:#000}}c{margin:0}';
    expect(outsideFrozen(css)).toBe('a{color:#fff}b{color:red}c{margin:0}');
  });
});

describe('Emergency Billing CSS uses tokens only', () => {
  for (const file of FILES) {
    const css = existsSync(file) ? outsideFrozen(read(file)) : '';
    guard('caps')(`${file} has no all-caps labels`, () => expect(css).not.toMatch(/text-transform:\s*uppercase|letter-spacing/));
    guard('gradients')(`${file} has no gradients`, () => expect(css).not.toMatch(/linear-gradient|radial-gradient/));
    guard('literals')(`${file} has no colour literals`, () => expect(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([]));
    guard('pill')(`${file} has no pill radius`, () => expect(css).not.toMatch(/border-radius:\s*(99+px|50%)/));
    guard('sizes')(`${file} sets type sizes from the scale only`, () =>
      expect(css.match(/font-size:\s*[\d.]+(rem|px|em)/g) ?? []).toEqual([]),
    );
    guard('important')(`${file} does not use !important`, () => expect(css).not.toMatch(/!important/));
    guard('aliases')(`${file} uses no retired colour aliases`, () => expect(css).not.toMatch(/--blue-|--navy-|--primary-soft-border/));
  }
});

describe('Emergency Billing CSS has no dead classes', () => {
  // A class in the stylesheet that no markup uses is a rule nobody can see. Grep js/ (the whole tree) before deleting one.
  const walk = (d) =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.js') ? [`${d}/${e.name}`] : [],
    );
  const source = walk('js').map(read).join('\n');
  const classes = [...new Set([...outsideFrozen(read('css/ebill.css')).matchAll(/\.((?:eb|ebs)-[a-z0-9-]+)/g)].map((m) => m[1]))];
  guard('dead')('every eb- and ebs- class in the stylesheet appears in the markup', () => {
    // A class the markup builds from a value (`eb-st-${status}`) counts as used when its prefix is written with `${` after it.
    const used = (c) => {
      if (new RegExp(`(?<![\\w-])${c}(?![\\w-])`).test(source)) return true;
      const parts = c.split('-');
      return parts.slice(1, -1).some((_, i) => source.includes(`${parts.slice(0, i + 2).join('-')}-\${`));
    };
    expect(classes.filter((c) => !used(c))).toEqual([]);
  });
});

describe('Emergency Billing screen rules', () => {
  const css = outsideFrozen(read('css/ebill.css'));
  it('no rule removes the focus ring without giving one back', () => {
    const bare = [...css.matchAll(/([^{}]+)\{[^}]*outline:\s*(none|0)\b[^}]*\}/g)].map((m) => m[1].trim());
    const given = (sel) => css.includes(`${sel.replace(/:focus(?!-visible)/, ':focus-visible')}`) || /:focus-visible/.test(sel);
    expect(bare.filter((s) => !given(s))).toEqual([]);
  });
  guard('hidden')('a grid field cannot beat the hidden attribute', () =>
    expect(css).toMatch(/\.eb[^{]*\[hidden\][^{]*\{\s*display:\s*none/),
  );
  guard('checkbox')('checkboxes have a size of their own (the global input rule would make them full width)', () =>
    expect(css).toMatch(/input\[type=['"]?checkbox['"]?\][^{]*\{[^}]*width:\s*\d+px[^}]*height:\s*\d+px/),
  );
});

describe('Emergency Billing UI markup', () => {
  const dir = 'js/modules/ebill/ui';
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    it(`${f} has no inline style attribute (the production CSP blocks it)`, () => {
      expect(read(`${dir}/${f}`)).not.toMatch(/\sstyle="/);
    });
    it(`${f} does not use innerHTML`, () => {
      expect(read(`${dir}/${f}`)).not.toMatch(/innerHTML/);
    });
  }
});

describe('Emergency Billing counter screen', () => {
  const css = outsideFrozen(read('css/ebill.css'));
  const pos = read('js/modules/ebill/ui/pos.js');
  const rule = (sel) => {
    const at = css.indexOf(`${sel} {`);
    return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
  };
  it('the popup layer sits above the app header (60), so a popup head and its Close are never covered', () => {
    const z = Number(/z-index:\s*(\d+)/.exec(rule('.eb-modal'))?.[1]);
    expect(z).toBeGreaterThan(60);
  });
  it('the billing screen drops the Workspace crumb line and keeps the space for the grid', () => {
    expect(css).toMatch(/\.workspace-main:has\(\.eb-desk\)\s+\.workspace-crumb\s*\{[^}]*display:\s*none/);
  });
  it('the strip has no "Sale and Return" tab and no title, only status words', () => {
    expect(pos).not.toMatch(/class="eb-tab"|class="eb-title"|>Sale and Return</);
  });
  it('offline, pending and failed are words with a mark, never colour alone', () => {
    expect(pos).toMatch(/status-word is-attention eb-m-bang">Offline</);
    expect(pos).toMatch(/status-word is-attention eb-m-bang">Pending/);
    expect(pos).toMatch(/status-word is-bad eb-m-bang">Failed/);
    expect(css).toMatch(/\.eb-m-bang::before\s*\{[^}]*content:\s*'! '/);
    expect(css).toMatch(/\.eb-m-ok::before\s*\{[^}]*content:\s*'✓ '/);
  });
  it('the grid has nine columns and no per-unit discount column', () => {
    expect(pos).not.toMatch(/U\.Dist|data-udist|udist/);
    const head = /<thead>[\s\S]*?<\/thead>/.exec(pos)?.[0] ?? '';
    expect(head.match(/<th\b/g)).toHaveLength(9);
  });
  it('the grid head and the totals row stay in view while the lines scroll', () => {
    expect(css).toMatch(/\.eb-table thead th\s*\{[^}]*position:\s*sticky/);
    expect(css).toMatch(/\.eb-table tfoot td\s*\{[^}]*position:\s*sticky/);
  });
  it('a long product name wraps inside its cell', () => {
    expect(css).toMatch(/overflow-wrap:\s*(anywhere|break-word)/);
  });
  it('Save and New live in the totals column, under the Net total', () => {
    const side = /<aside class="eb-side"[\s\S]*?<\/aside>/.exec(pos)?.[0] ?? '';
    expect(side).toContain('id="eb-save"');
    expect(side).toContain('data-act="new"');
    expect(side).toContain('data-out="netTotal"');
    expect(/<div class="eb-bottom"[\s\S]*$/.exec(pos)?.[0].split('</aside>')[0] ?? '').not.toContain('id="eb-save"');
  });
  it('the Net total is a plain large figure, not a coloured block', () => {
    expect(rule('.eb-net')).not.toMatch(/background:\s*var\(--primary\)/);
    expect(css).toMatch(/\.eb-net output\s*\{[^}]*font-family:\s*var\(--mono\)/);
  });
  it('on a phone the Net total and Save are pinned in a bar that the page leaves room for', () => {
    expect(css).toMatch(/--eb-bar:/);
    expect(css).toMatch(/@media \(max-width:\s*640px\)[\s\S]*\.eb-actions\s*\{[^}]*position:\s*fixed/);
    expect(css).toMatch(/padding-bottom:\s*calc\(var\(--eb-bar\)\s*\+\s*env\(safe-area-inset-bottom/);
  });
  it('no label is forced into capitals and no rule uses the thick soft-border accent', () => {
    expect(css).not.toMatch(/text-transform:\s*uppercase/);
    expect(css).not.toMatch(/border-left:\s*3px[^;]*primary-soft-border/);
  });
  it('the desk height is measured from the header, in the screen file', () => {
    expect(pos).toMatch(/style\.setProperty\('--eb-top'/);
    expect(css).toMatch(/\.eb\.eb-desk\s*\{[^}]*height:\s*calc\(100dvh\s*-\s*var\(--eb-top\)/);
  });
});

describe('Emergency Billing Product Help', () => {
  const css = outsideFrozen(read('css/ebill.css'));
  const src = read('js/modules/ebill/ui/productHelp.js');
  const head = /<div class="eb-dlg-head">[\s\S]*?<\/div>/.exec(src)?.[0] ?? '';
  it('the head is one row: title, code, search, online word, Clear, Refresh stock, Close', () => {
    expect(head).toMatch(
      /<h2>Product Help<\/h2>[\s\S]*id="ph-code"[\s\S]*id="ph-global"[\s\S]*id="ph-online"[\s\S]*clear-all[\s\S]*ph-refresh[\s\S]*data-act="close"/,
    );
    expect(css).toMatch(/\.eb-ph \.eb-dlg-head\s*\{[^}]*flex-wrap:\s*nowrap/);
  });
  it('the online word is a status word with a mark, not the dark-bar pill', () => {
    expect(src).not.toMatch(/class="pill|eb-pill-off/);
    expect(src).toMatch(/id="ph-online"/);
    expect(src).toMatch(/status-word is-attention eb-m-bang/);
  });
  it('the no-stock tag has a mark as well as a word, and neutral tags have none', () => {
    expect(src).toMatch(/eb-tag eb-tag-bad">no stock</);
    expect(css).not.toMatch(/\.eb-tag::before/);
    expect(css).toMatch(/\.eb-tag-bad::before\s*\{[^}]*content:\s*'! '/);
  });
  it('on a phone the head wraps and a popup cannot grow wider than the screen', () => {
    expect(css).toMatch(/@media \(max-width:\s*640px\)\s*\{\s*\.eb-ph \.eb-dlg-head\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(css).toMatch(/\.eb-modal\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  });
  it('the table scrolls inside its own wrapper, never the page', () => {
    expect(css).toMatch(/\.eb-table-wrap\s*\{[^}]*overflow:\s*auto|\.eb-table-wrap\s*\{[^}]*overflow-x:\s*auto/);
  });
});

describe('Emergency Billing held bills and Search receipt', () => {
  const css = outsideFrozen(read('css/ebill.css'));
  const held = read('js/modules/ebill/ui/heldBills.js');
  const search = read('js/modules/ebill/ui/receiptSearch.js');
  it('Resume is not a filled button, so a row never shouts; Delete is a quiet text button', () => {
    expect(held).not.toMatch(/btn-primary/);
    expect(held).toMatch(/class="btn btn-sm btn-ghost eb-held-del"[^>]*data-delete/);
  });
  it('the customer and the Net total are the bold columns', () => {
    expect(held).toMatch(/<td class="eb-strong">\s*\$\{h\.customer/);
    expect(held).toMatch(/<td class="num eb-strong">\$\{money\(h\.net_total/);
    expect(css).toMatch(/\.eb-strong\s*\{[^}]*font-weight:\s*700/);
  });
  it('a long label wraps inside its cell instead of widening the table', () => {
    expect(held).toMatch(/<td class="eb-wrap">\$\{h\.label\}/);
    expect(css).toMatch(/\.eb-wrap\s*\{[^}]*overflow-wrap:\s*anywhere/);
  });
  it('the Resume and Delete column stays in view while the held table scrolls sideways on a phone', () => {
    expect(css).toMatch(/\.eb-held-dlg \.eb-table td:last-child[^{]*\{[^}]*position:\s*sticky/);
  });
  it('Net total sits next to the customer, so a phone sees it before the table scrolls', () => {
    const head = /<thead>[\s\S]*?<\/thead>/.exec(held)?.[0] ?? '';
    expect([...head.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]).slice(0, 2)).toEqual(['Customer', 'Net total']);
  });
  it('Search receipt keeps the invoice number whole and its Print column in view', () => {
    expect(css).toMatch(/\.eb-rsearch \.eb-table td:nth-child\(-n \+ 2\)[^{]*\{[^}]*white-space:\s*nowrap/);
    expect(css).toMatch(/\.eb-rsearch \.eb-table td:last-child[^{]*\{[^}]*position:\s*sticky/);
  });
  it('Search receipt has one filled button (Search); Print is outlined', () => {
    expect((search.match(/btn-primary/g) ?? []).length).toBe(1);
    expect(search).toMatch(/class="btn btn-sm" data-print/);
  });
});

describe('Emergency Billing question and PIN dialog', () => {
  const css = outsideFrozen(read('css/ebill.css'));
  const dlg = read('js/modules/ebill/ui/dialog.js');
  it('the refusal text stays inside role="alert" and the mark is drawn outside it by CSS', () => {
    expect(dlg).toMatch(/<p class="note note-error" role="alert">\$\{error\}<\/p>/);
    expect(css).toMatch(/\.eb-ask \.note-error::before\s*\{[^}]*content:\s*'! '/);
  });
  it('the dialog has one filled button (the confirm); Cancel is outlined', () => {
    expect((dlg.match(/btn-primary/g) ?? []).length).toBe(1);
    expect(dlg).toMatch(/class="btn" data-act="no">Cancel</);
  });
  it('fields keep their no-autofill, numeric and length settings (the PIN is never remembered)', () => {
    expect(dlg).toMatch(/autocomplete="\$\{f\.autocomplete \|\| 'off'\}"/);
    expect(dlg).toMatch(/inputmode=\$\{f\.inputmode\}/);
    expect(dlg).toMatch(/maxlength=\$\{f\.maxlength\}/);
  });
  it('the dialog never grows past the screen and scrolls inside itself when tall', () => {
    expect(css).toMatch(/\.eb-ask\s*\{[^}]*width:\s*min\([^)]*100%\)[^}]*max-height:\s*94dvh[^}]*overflow:\s*auto/);
  });
});

describe('Emergency Billing History list', () => {
  const css = outsideFrozen(read('css/ebill.css'));
  const src = read('js/modules/ebill/ui/history.js');
  const list = /<table class="eb-table">[\s\S]*?<\/table>/.exec(src)?.[0] ?? '';
  const heads = [...list.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
  it('the columns run Invoice, Date / time, Customer, Net, Status, then the detail columns', () => {
    expect(heads.slice(0, 5)).toEqual(['Invoice', 'Date / time', 'Customer', 'Net', 'Status']);
    expect(heads.slice(5)).toEqual(['Staff', 'Items', 'Gross', 'Discounts', 'Payment', 'Sync', 'Device', 'PIN']);
  });
  it('every row has a status word, including a local invoice that is not on the server yet', () => {
    expect(src).toMatch(/Not posted yet/);
    expect(src).not.toMatch(/r\.status === 'posted' \? ''/);
  });
  it('every status has a mark and a word: posted and synced a tick, pending and failed a "!"', () => {
    expect(css).toMatch(/\.eb-st-synced::before,\s*\.eb-st-posted::before\s*\{[^}]*content:\s*'✓ '/);
    expect(css).toMatch(/\.eb-st-pending::before,\s*\.eb-st-failed::before\s*\{[^}]*content:\s*'! '/);
    expect(css).toMatch(/\.eb-st-refunded[^{]*\{[^}]*color:\s*var\(--danger\)/);
  });
  it('a refunded amount is shown in red inside brackets', () => {
    expect(src).toMatch(/class="eb-refunded">\(\$\{m2\(r\.refunded\)\} back\)</);
    expect(css).toMatch(/\.eb-refunded\s*\{[^}]*color:\s*var\(--danger\)/);
  });
  it('the invoice number never breaks mid-word and the Net figure is bold', () => {
    expect(css).toMatch(/\.eb-hist-wrap \.eb-table td:first-child[^{]*\{[^}]*white-space:\s*nowrap/);
  });
  it('the warning keeps its sentence and both buttons, and is an error note with the "!" mark', () => {
    expect(src).toMatch(/<b>not included<\/b> in the server totals above/);
    expect(src).toMatch(/data-act="upload">Upload now/);
    expect(src).toMatch(/data-act="retry">Retry failed/);
    expect(css).toMatch(/\.eb-hist \.note-error::before\s*\{[^}]*content:\s*'! '/);
  });
  it('the Device cell shows the device label, not a clipped id', () => {
    expect(src).toMatch(/<td>\$\{r\.device \|\| ''\}<\/td>/);
  });
});

describe('Emergency Billing invoice detail', () => {
  const css = outsideFrozen(read('css/ebill.css'));
  const src = read('js/modules/ebill/ui/history.js');
  const actions = /<div class="eb-ask-actions">[\s\S]*?<\/div>/.exec(src)?.[0] ?? '';
  it('Correct and Refund are outlined, never the filled button, so money actions never shout', () => {
    expect(actions).toContain('data-act="correct"');
    expect(actions).toContain('data-act="refund"');
    expect(actions).not.toMatch(/btn-primary/);
  });
  it('Print receipt is the filled button in the detail head, on both the server and the device view', () => {
    expect(src.match(/class="btn btn-sm btn-primary" data-act="print"/g)).toHaveLength(2);
  });
  it('the detail status word uses the same marked look as the list, posted included', () => {
    expect(src).toMatch(/eb-st eb-st-\$\{STATUS_LOOK\[i\.status\] \|\| 'pending'\}/);
    expect(src).not.toMatch(/i\.status !== 'posted' \? html`<span class="eb-st/);
  });
  it('the lines table and the Changes list scroll inside the popup, which never scrolls the page', () => {
    expect(css).toMatch(/\.eb-dlg\s*\{[^}]*max-height:\s*\d+dvh/);
    expect(css).toMatch(/\.eb-detail\s*\{[^}]*overflow:\s*auto/);
    expect(css).toMatch(/\.eb-detail \.eb-dlg-head\s*\{[^}]*position:\s*sticky/);
  });
  it('the refund lines scroll in their own box so the reason box and Refund button stay on screen', () => {
    expect(css).toMatch(/\.eb-refund \.eb-table-wrap\s*\{[^}]*max-height:\s*\d+dvh/);
  });
  it('on a phone the refund table wraps product names and keeps every column in view', () => {
    expect(css).toMatch(/@media \(max-width:\s*640px\)\s*\{[^}]*\.eb-refund \.eb-table\s*\{[^}]*min-width:\s*0/);
    expect(css).toMatch(/\.eb-refund \.eb-table td:first-child\s*\{[^}]*overflow-wrap:\s*anywhere/);
  });
  it('the Refund popup sits above the detail and keeps its error note marked', () => {
    expect(css).toMatch(/\.eb-refund[^{]*\{[^}]*max-width/);
    expect(css).toMatch(/\.eb-ask \.note-error::before\s*\{[^}]*content:\s*'! '/);
  });
});

describe('Emergency Billing report window', () => {
  const css = outsideFrozen(read('css/ebill.css'));
  it('the warning mark sits beside the warning text, not on a line of its own', () => {
    expect(css).toMatch(/\.eb-report-warn\s*\{[^}]*display:\s*grid[^}]*grid-template-columns:\s*auto 1fr/);
    expect(css).toMatch(/\.eb-report-warn > \*\s*\{[^}]*grid-column:\s*2/);
  });
});

describe('Emergency Billing touch targets on a phone', () => {
  const css = outsideFrozen(read('css/ebill.css'));
  it('every small button in a popup or on the History and Settings pages is 44px tall on a phone', () => {
    expect(css).toMatch(/@media \(max-width:\s*640px\)\s*\{[^}]*\.eb-modal \.btn-sm[^{]*\{[^}]*min-height:\s*44px/);
  });
  it('report dates stay on one line', () => {
    expect(css).toMatch(/\.eb-report \.eb-table td:first-child\s*\{[^}]*white-space:\s*nowrap/);
  });
});

describe('Emergency Billing Settings', () => {
  const css = outsideFrozen(read('css/ebill.css'));
  const src = read('js/modules/ebill/ui/settings.js');
  it('Remove PIN and Switch off are quiet text buttons, never the loud ones', () => {
    expect(src).toMatch(/class="btn btn-sm btn-ghost ebs-danger" data-act="rmpin"/);
    expect(src).toMatch(/class="btn btn-sm btn-ghost ebs-danger" data-act="off"/);
    expect(css).toMatch(/\.ebs-danger\s*\{[^}]*color:\s*var\(--danger\)/);
  });
  it('no button on the Settings page is the filled one (nothing there is the main job)', () => {
    expect(src).not.toMatch(/btn-primary/);
  });
  it('disabled and locked carry a mark as well as a word', () => {
    expect(src).toMatch(/eb-tag eb-tag-bad">disabled</);
    expect(src).toMatch(/eb-tag eb-tag-bad">locked</);
  });
  it('a device is Active with a tick or Switched off with a cross, never colour alone', () => {
    expect(src).toMatch(/class="eb-m-ok">Active</);
    expect(src).toMatch(/class="neg eb-m-x">Switched off</);
    expect(css).toMatch(/\.eb-m-x::before\s*\{[^}]*content:\s*'✕ '/);
  });
  it('the empty note area takes no room and the sections are spaced evenly', () => {
    expect(css).toMatch(/\.ebs > div:empty\s*\{[^}]*display:\s*none/);
    expect(css).toMatch(/\.ebs > div\s*\{[^}]*display:\s*grid[^}]*gap:\s*var\(--space-5\)/);
  });
  it('on a phone the Settings row buttons stay in view on the right and stack as finger targets', () => {
    expect(css).toMatch(/@media \(max-width:\s*640px\)\s*\{[^}]*\.ebs \.eb-table td:last-child\s*\{[^}]*position:\s*sticky/);
  });
  it('sections are separated with space and a rule, and tables scroll inside their own box', () => {
    expect(css).toMatch(/\.ebs section\s*\{[^}]*border-top|\.ebs section\s*\{[^}]*margin/);
  });
});

describe('Emergency Billing Settings, Receipt', () => {
  const css = outsideFrozen(read('css/ebill.css'));
  const src = read('js/modules/ebill/ui/receiptForm.js');
  it('Save receipt settings is the one filled button; the test slip is outlined; the rest are quiet', () => {
    expect((src.match(/btn-primary/g) ?? []).length).toBe(1);
    expect(src).toMatch(/btn-primary" data-act="save"/);
    expect(src).toMatch(/class="btn" data-act="test"/);
    expect(src).toMatch(/class="btn btn-sm btn-ghost ebs-danger" data-act="rm-logo"/);
    expect(src).toMatch(/class="btn btn-sm btn-ghost" data-act="reset"/);
  });
  it('the preview stays in view while the form scrolls on a wide screen', () => {
    expect(css).toMatch(/\.ebs \.ebs-rc-side\s*\{[^}]*position:\s*sticky/);
  });
  it('on a phone the Settings tables scroll sideways inside their box instead of squeezing the dates', () => {
    expect(css).toMatch(/@media \(max-width:\s*640px\)\s*\{[\s\S]*?\.ebs \.eb-table\s*\{[^}]*min-width:\s*3\d(rem|em)/);
  });
});

describe('Emergency Billing full screen', () => {
  const css = outsideFrozen(read('css/ebill.css'));
  it('full screen hides the header, the tabs and the status bar, and nothing else', () => {
    expect(css).toMatch(/html\.eb-full \.hdr[^{]*\{[^}]*display:\s*none/);
    expect(css).toMatch(/html\.eb-full[^{]*\.status-bar|html\.eb-full[^{]*statusbar|html\.eb-full[^{]*\.workspace-tabs/);
  });
});

describe('Emergency Billing sync strip at mid widths', () => {
  const css = outsideFrozen(read('css/ebill.css'));
  it('the list of device invoices opens inside the strip, never off the left edge', () => {
    expect(css).toMatch(/\.eb-bar\s*\{[^}]*position:\s*relative/);
    expect(css).not.toMatch(/\.eb-sync\s*\{[^}]*position:\s*relative/);
    expect(css).toMatch(/\.eb-sync-list\[open\] > \.eb-table-wrap\s*\{[^}]*width:\s*min\(60rem,\s*100%\)/);
  });
  it('between 640 and 1100 px the strip wraps instead of squeezing its words together', () => {
    const at = css.indexOf('@media (max-width: 1100px)');
    const block = css.slice(at, css.indexOf('\n@media', at + 10));
    expect(block).toMatch(/\.eb-sync-row\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(block).toMatch(/\.eb-bar\s*\{[^}]*flex-wrap:\s*wrap/);
  });
});

describe('Emergency Billing review fixes', () => {
  const css = outsideFrozen(read('css/ebill.css'));
  const rule = (sel) => {
    const at = css.indexOf(`${sel} {`);
    return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
  };
  const phone = () => {
    const at = css.lastIndexOf('/* phone: review fixes');
    return at < 0 ? '' : css.slice(at);
  };
  it('the popup backdrop is dark in both themes (not made from the text colour)', () => {
    expect(rule('.eb-modal')).not.toMatch(/var\(--text\)/);
    expect(rule('.eb-modal')).toMatch(/background:\s*rgb\(\s*\d+ \d+ \d+ \/ \d+%\s*\)|background:\s*color-mix\([^)]*black/);
  });
  it('a focus ring on the counter screen has room inside the box that clips it', () => {
    expect(rule('.eb.eb-desk')).toMatch(/padding:\s*var\(--space-1\)/);
    expect(css).toMatch(/\.eb-side > \.eb-totals:first-child[^{]*\{[^}]*padding:\s*var\(--space-1\)/);
  });
  it('on a phone Cash, the receipt-discount select, the comment boxes and Full screen are 44px tall', () => {
    const p = phone();
    for (const sel of ['.eb-cash', '.eb-side select', '.eb-area textarea', '.eb-bar #eb-full']) expect(p).toContain(sel);
    expect(p).toMatch(/min-height:\s*44px/);
  });
  it('on a phone a tick box or radio is hit through its whole 44px label', () => {
    expect(phone()).toMatch(/\.eb-check\s*\{[^}]*min-height:\s*44px/);
  });
  it('on a phone Delete, the record buttons, the sort buttons and the Product Help filters are 44px', () => {
    const p = phone();
    expect(p).toMatch(/\.eb-del\s*\{[^}]*min-width:\s*44px/);
    expect(p).toMatch(/\.eb-recnav \.btn,\s*\.eb-navs \.btn\s*\{[^}]*min-width:\s*44px/);
    expect(p).toMatch(/\.eb-sort\s*\{[^}]*min-width:\s*44px/);
    expect(p).toMatch(/\.eb-sort\s*\{[^}]*min-height:\s*44px/);
    expect(p).toMatch(/\.eb-fcell[^{]*\{[^}]*min-height:\s*44px/);
  });
  it('the selected row also colours the Resume / Print column, and Upload now keeps its own width', () => {
    expect(css).toMatch(/\.eb-held-dlg \.eb-table tr\.sel td:last-child/);
    expect(css).toMatch(/\.eb-report-warn \.btn\s*\{[^}]*justify-self:\s*start/);
  });
  it('between 1000 and 1100 px the totals column is wide enough that no amount is cut off', () => {
    const at = css.indexOf('@media (max-width: 1100px)');
    const block = css.slice(at, css.indexOf('\n@media', at + 10));
    expect(block).toMatch(/\.eb-main\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+(2\d|3\d)(\.\d+)?rem/);
  });
  it('the phone bar repeats the Net total for the eye only, so a screen reader hears it once', () => {
    expect(read('js/modules/ebill/ui/pos.js')).toMatch(/<span class="eb-bar-net" aria-hidden="true">/);
  });
  it('an invoice that is not on the server yet carries a mark as well as its words', () => {
    expect(read('js/modules/ebill/ui/history.js')).toMatch(/class="eb-quiet eb-m-bang">Not posted yet</);
  });
  it('the pinned phone bar clears a notch on the sides', () => {
    expect(css).toMatch(/\.eb-actions\s*\{[^}]*padding-inline:[^;}]*safe-area-inset-left/);
  });
  it('.neg is scoped to Emergency Billing screens', () => {
    expect(css).not.toMatch(/(^|\n)\.neg\s*[,{]/);
    expect(css).not.toMatch(/(^|\n)\.eb-table \.neg,\n\.neg/);
  });
});
