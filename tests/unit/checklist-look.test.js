// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const template = {
  sections: [
    { id: 's1', number_label: '1', title: 'Branch', group_no: null, sort: 1, kind: 'items', active: true },
    { id: 'stocks', number_label: '2', title: 'Stocks and sales', group_no: null, sort: 2, kind: 'fixed', active: true },
    { id: 'notes', number_label: '3', title: 'Notes', group_no: null, sort: 3, kind: 'fixed', active: true },
  ],
  items: [
    {
      key: 's1_1',
      section_id: 's1',
      no: '1',
      label: 'Branch:',
      default_value: 'Bahria Town',
      dropdown_key: null,
      optional: false,
      active: true,
      sort: 1,
    },
  ],
  dropdowns: {},
  competitorDefaults: [],
};
const api = {
  loadTemplate: vi.fn(async () => template),
  lastMeta: vi.fn(async () => ({ branch: 'Bahria Town', prepared_by: 'Tester', designation: 'Co Manager', contact: '0300' })),
  getDay: vi.fn(async () => null),
  saveDay: vi.fn(async () => ({ data: { version: 1, updated_at: 'x' }, error: null })),
  resetDay: vi.fn(async () => ({ error: null })),
  logSend: vi.fn(async () => ({ error: null })),
  setDropdown: vi.fn(async () => ({ error: null })),
  checklistAutofill: vi.fn(async () => null),
};
vi.mock('../../js/modules/sales/data/checklistApi.js', () => api);
vi.mock('../../js/shared/mailDialog.js', () => ({ openMailDialog: vi.fn() }));
vi.mock('../../js/core/gmail.js', () => ({ gmailAvailable: () => true }));

let el;
const q = (s) => el.querySelector(s);
async function open(perms = ['checklist.fill', 'checklist.view']) {
  const { mount } = await import('../../js/modules/sales/ui/checklist.js');
  await mount(el, { ctx: { permissions: perms } });
  await vi.advanceTimersByTimeAsync(0);
}
beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="page"></div>';
  el = document.getElementById('page');
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe('Daily Check List in the register look', () => {
  it('reads "N of M sections complete" and exposes the same figure to assistive tech as a progress bar', async () => {
    await open();
    const bar = q('.cl-progress [role="progressbar"]');
    expect(bar).not.toBeNull();
    const total = el.querySelectorAll('.cl-sec').length;
    expect(bar.getAttribute('aria-valuemax')).toBe(String(total));
    const done = Number(q('#cl-plabel').textContent.match(new RegExp(`^(\\d+) of ${total} sections complete$`))[1]);
    expect(bar.getAttribute('aria-valuenow')).toBe(String(done));
    expect(q('#cl-fill').style.width).toBe(`${Math.round((done / total) * 100)}%`);
  });

  it('gives the toolbar plain sentence-case labels, with no emoji glyphs', async () => {
    await open();
    const labels = [...el.querySelectorAll('.cl-tr .btn')].map((b) => b.textContent.trim());
    expect(labels).toEqual(['Next incomplete', 'Reset day', 'Preview', 'Copy', 'Print', 'Email', 'Send via Gmail']);
    expect(q('.cl-tr').textContent).not.toMatch(/[↓↺👁⧉🖶✉]/u);
    expect(q('.cl-tr .btn-primary').textContent.trim()).toBe('Send via Gmail');
  });

  it('shows worked-out figures as read-only figures that keyboard users do not tab through', async () => {
    await open();
    const ro = [...el.querySelectorAll('.cl-stat.ro input')];
    expect(ro.length).toBeGreaterThanOrEqual(4);
    for (const i of ro) {
      expect(i.readOnly).toBe(true);
      expect(i.getAttribute('aria-readonly')).toBe('true');
      expect(i.tabIndex).toBe(-1);
    }
  });

  it('numbers the sections in the rail, in order, because they are a sequence', async () => {
    await open();
    const nums = [...el.querySelectorAll('.cl-rail-link .rn')].map((n) => n.textContent);
    expect(nums.length).toBe(el.querySelectorAll('.cl-sec').length);
    expect(nums[0]).toBe('1');
    expect([...el.querySelectorAll('.cl-sec .cl-num')].map((n) => n.textContent)).toEqual(nums);
  });

  it('keeps the snapshot bar at the bottom of the page, lifted above the phone bottom bar', () => {
    const css = readFileSync('css/checklist.css', 'utf8');
    expect(css).toMatch(/\.cl-snap\s*\{[^}]*position:\s*sticky[^}]*bottom:\s*0/);
    expect(css).toMatch(/@media \(max-width: 640px\)\s*\{[^@]*\.cl-snap\s*\{[^}]*bottom:\s*calc\([^)]*64px/);
  });
});

describe('Check List paper is frozen', () => {
  const FIXTURE = 'tests/fixtures/checklist-paper-blocks.css';
  function balanced(css, from) {
    let depth = 0;
    let i = css.indexOf('{', from);
    do {
      depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
      i += 1;
    } while (depth > 0 && i < css.length);
    return i;
  }
  it('keeps the report preview and every print rule of css/checklist.css exactly as it was', () => {
    const css = readFileSync('css/checklist.css', 'utf8');
    const spans = [];
    for (const m of css.matchAll(/@media print|@page/g)) spans.push([m.index, balanced(css, m.index)]);
    for (const m of css.matchAll(/\/\* paper:begin[\s\S]*?\/\* paper:end \*\//g)) spans.push([m.index, m.index + m[0].length]);
    spans.sort((a, b) => a[0] - b[0]);
    expect(spans.map(([a, b]) => css.slice(a, b)).join('\n\n') + '\n').toBe(readFileSync(FIXTURE, 'utf8'));
  });
});
