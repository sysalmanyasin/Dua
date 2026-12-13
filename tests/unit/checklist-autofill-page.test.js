// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Invented figures only. Today in Pakistan is 11 Mar 2031, 11:00 AM.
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
const feed = (over = {}) => ({
  date: '2031-03-11',
  saleDate: '2031-03-10',
  asOf: '2031-03-11T05:00:00Z',
  fields: {
    s_cashsale: 118500,
    s_cashreturn: 1500,
    s_creditsale: 6200,
    s_creditreturn: 801,
    s_receive: 401,
    s_closing: 255000,
    s_negstock: -50,
    ...over.fields,
  },
  sources: {
    sales: { status: 'ok', netMatches: true, netDiff: -0.55, updatedAt: '2031-03-11T03:00:00Z' },
    receive: { status: 'ok', strCount: 1 },
    stock: { status: 'ok', syncedAt: '2031-03-11T04:30:00Z', ageMinutes: 90 },
    ...over.sources,
  },
});
const api = {
  loadTemplate: vi.fn(async () => template),
  lastMeta: vi.fn(async () => ({ branch: 'Bahria Town', prepared_by: 'Tester', designation: 'Co Manager', contact: '0300' })),
  getDay: vi.fn(async () => null),
  saveDay: vi.fn(async () => ({ data: { version: 1, updated_at: 'x' }, error: null })),
  resetDay: vi.fn(async () => ({ error: null })),
  logSend: vi.fn(async () => ({ error: null })),
  setDropdown: vi.fn(async () => ({ error: null })),
  checklistAutofill: vi.fn(async () => feed()),
};
vi.mock('../../js/modules/sales/data/checklistApi.js', () => api);
vi.mock('../../js/shared/mailDialog.js', () => ({ openMailDialog: vi.fn() }));
vi.mock('../../js/core/gmail.js', () => ({ gmailAvailable: () => true }));

let el;
const FILL = ['checklist.fill', 'checklist.view'];
const q = (sel) => el.querySelector(sel);
const type = (node, value) => {
  node.value = value;
  node.dispatchEvent(new Event('input', { bubbles: true }));
};
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
async function open(perms = FILL) {
  const { mount } = await import('../../js/modules/sales/ui/checklist.js');
  await mount(el, { ctx: { permissions: perms } });
  await tick();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2031-03-11T06:00:00Z'));
  document.body.innerHTML = '<div id="page"></div>';
  el = document.getElementById('page');
  localStorage.clear();
  Object.values(api).forEach((f) => f.mockClear());
  api.getDay.mockImplementation(async () => null);
  api.checklistAutofill.mockImplementation(async () => feed());
  api.saveDay.mockImplementation(async () => ({ data: { version: 1, updated_at: 'x' }, error: null }));
});
afterEach(() => vi.useRealTimers());

describe('Stocks Report auto-fill on the check list page', () => {
  it('fills the empty figures when a new day opens, tags each with its source and time, and saves nothing by itself', async () => {
    await open();
    expect(api.checklistAutofill).toHaveBeenCalledWith('2031-03-11');
    expect(q('[data-f="s_cashsale"]').value).toBe('118500');
    expect(q('[data-f="s_creditreturn"]').value).toBe('801');
    expect(q('[data-f="s_receive"]').value).toBe('401');
    expect(q('[data-f="s_closing"]').value).toBe('255000');
    expect(q('[data-f="s_negstock"]').value).toBe('-50');
    expect(q('#cl-tag-s_cashsale').textContent).toBe('From system · as of 8:00 AM');
    expect(q('#cl-tag-s_receive').textContent).toBe('From system · as of 10:00 AM');
    expect(q('#cl-tag-s_closing').textContent).toBe('From system · as of 9:30 AM');
    expect(q('#cl-tag-s_closing').hidden).toBe(false);
    expect(q('[data-f="s_closing"]').getAttribute('aria-describedby')).toBe('cl-tag-s_closing');
    expect(api.saveDay).not.toHaveBeenCalled();
    expect(el.textContent).not.toContain('entered by hand for now');
    expect(el.textContent).toContain('not an end-of-day count');
  });

  it('works the totals out from the filled figures', async () => {
    await open();
    expect(q('[data-ro="nettotal"]').value).toBe('124,700');
    expect(q('[data-ro="totalhand"]').value).toBe('379,700'); // closing 255,000 + net 124,700
    expect(q('[data-ro="opening"]').value).toBe('379,299'); // total in hand minus the 401 received
    expect(q('[data-ro="returntotal"]').value).toBe('2,301');
  });

  it('saves the filled figures with the day on the next edit', async () => {
    await open();
    type(q('[data-f="c_cash"]'), '600');
    await tick(900);
    expect(api.saveDay).toHaveBeenCalledTimes(1);
    const saved = api.saveDay.mock.calls[0][1];
    expect(saved.s_cashsale).toBe('118500');
    expect(saved.s_closing).toBe('255000');
    expect(saved.c_cash).toBe('600');
  });

  it('marks a figure as edited, with what the system said, once the person types over it', async () => {
    await open();
    type(q('[data-f="s_cashsale"]'), '118000');
    expect(q('#cl-tag-s_cashsale').textContent).toBe('Edited · system: 118,500');
    expect(q('#cl-tag-s_cashsale').dataset.state).toBe('edited');
    type(q('[data-f="s_cashsale"]'), '118500');
    expect(q('#cl-tag-s_cashsale').textContent).toBe('From system · as of 8:00 AM');
  });

  it('never overwrites a figure already on a saved day, and offers the difference on Refresh', async () => {
    api.getDay.mockImplementation(async () => ({
      day: { version: 4, branch: 'Bahria Town', s_cashsale: '118000' },
      answers: {},
      competitors: [],
    }));
    await open();
    expect(q('[data-f="s_cashsale"]').value).toBe('118000');
    expect(q('[data-f="s_receive"]').value).toBe('401'); // an empty one is filled
    expect(q('#cl-auto-msgs .diff')).toBeNull(); // a plain open reports no differences
    q('#cl-autofill').click();
    await tick();
    expect(q('[data-f="s_cashsale"]').value).toBe('118000');
    expect(q('#cl-auto-msgs .diff').textContent).toContain('you have 118,000; the system now says 118,500');
    q('[data-act="usesys"]').click();
    await tick(900);
    expect(q('[data-f="s_cashsale"]').value).toBe('118500');
    expect(q('#cl-auto-msgs .diff')).toBeNull();
    expect(api.saveDay).toHaveBeenCalled();
    expect(api.saveDay.mock.calls.at(-1)[1].s_cashsale).toBe('118500');
  });

  it('Refresh updates a figure that is still the system\u2019s and leaves an edited one alone', async () => {
    await open();
    type(q('[data-f="s_cashsale"]'), '118000');
    api.checklistAutofill.mockImplementation(async () => feed({ fields: { s_closing: 250000, s_cashsale: 118600 } }));
    q('#cl-autofill').click();
    await tick();
    expect(q('[data-f="s_closing"]').value).toBe('250000');
    expect(q('[data-f="s_cashsale"]').value).toBe('118000');
    expect(q('#cl-auto-msgs .diff').textContent).toContain('the system now says 118,600');
    await tick(900);
    expect(api.saveDay).toHaveBeenCalled();
  });

  it('says why a source gave nothing and still fills the others', async () => {
    api.checklistAutofill.mockImplementation(async () =>
      feed({
        fields: { s_cashsale: undefined, s_cashreturn: undefined, s_creditsale: undefined, s_creditreturn: undefined },
        sources: { sales: { status: 'missing', reason: 'Sale report for 10 Mar not entered yet' } },
      }),
    );
    await open();
    expect(q('#cl-auto-msgs').textContent).toContain('Sale report for 10 Mar not entered yet');
    expect(q('[data-f="s_cashsale"]').value).toBe('');
    expect(q('#cl-tag-s_cashsale').hidden).toBe(true);
    expect(q('[data-f="s_receive"]').value).toBe('401');
  });

  it('still opens, by hand, when the system call fails', async () => {
    api.checklistAutofill.mockRejectedValue(new Error('network'));
    await open();
    expect(q('[data-f="s_cashsale"]').value).toBe('');
    expect(q('#cl-auto-msgs').textContent).toContain('System figures could not be loaded');
    type(q('[data-f="s_cashsale"]'), '1000');
    expect(q('[data-ro="nettotal"]').value).toBe('1,000');
  });

  it('asks again for the new date when the date changes', async () => {
    await open();
    const d = q('#cl-date');
    d.value = '2031-03-09';
    d.dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    expect(api.checklistAutofill).toHaveBeenLastCalledWith('2031-03-09');
  });

  it('shows nothing and asks nothing when the person may only view', async () => {
    await open(['checklist.view']);
    expect(api.checklistAutofill).not.toHaveBeenCalled();
    expect(q('#cl-autofill')).toBeNull();
    expect(q('[data-f="s_cashsale"]').value).toBe('');
  });
});
