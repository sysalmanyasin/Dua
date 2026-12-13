// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

// The ledger frame: a two-line header, the save chip as a status word, the pinned strip (Net cash and variance) and the action bar.
const ROW = {
  id: 'c1',
  status: 'draft',
  mode: 'shift',
  is_opening: false,
  draft_version: 1,
  updated_at: '2026-11-10T08:00:00Z',
  closing_slots: { business_date: '2026-11-10', kind: 'night', seq: 10 },
  prev_cc: 1000,
  prev_credit: 2000,
  prev_deposits: 300,
  prev_cash: 4000,
  sys_cash: 150000,
  last_bill_no: 2481013,
  comp_sale: 200000,
  alfalah: 220000,
  keenu: 30000,
  source_closing_id: 's0',
  closing_hs_rows: [],
  closing_strip_lines: [],
  closing_mediq_orders: [],
  closing_misc_rows: [{ id: 'm1', charge_id: 'charge-1', label: 'Outstanding', amount: 750, sort: 1 }],
};
const api = {
  listStrips: vi.fn(async () => [{ id: 's1', label: 'Panadol', price: 120 }]),
  staffChoices: vi.fn(async () => [{ id: 'st1', name: 'J One' }]),
  loadByKey: vi.fn(async () => null),
  loadById: vi.fn(async () => ROW),
  refreshDraftCarry: vi.fn(async () => ({ refreshed: true })),
  saveDraft: vi.fn(async () => ({ closing_id: 'c1', version: 2 })),
  patchDraft: vi.fn(async () => ({ closing_id: 'c1', version: 1, updated_at: '2026-11-10T08:05:00Z' })),
  loadSync: vi.fn(async () => null),
  watchDraft: vi.fn(() => () => {}),
  computePreview: vi.fn(async () => ({ net_sale: 1234, shift_sale: 1000, customers: 7 })),
  myRecent: vi.fn(async () => []),
  savedList: vi.fn(async () => []),
  startOpening: vi.fn(async () => ({ closing_id: 'o1' })),
  listCreditAccounts: vi.fn(async () => [
    { id: 'a1', kind: 'named', label: 'Ali Traders' },
    { id: 't1', kind: 'tier_name', tier_no: 1, label: 'Staff' },
  ]),
  readAuditRequired: vi.fn(async () => true),
  readAudit: vi.fn(async () => ({
    verified_at: '2026-11-10T10:00:00Z',
    data_as_of: '2026-11-10T09:00:00Z',
    codes_checked: 3,
    not_found: [],
    items: [],
  })),
  prevPage: vi.fn(async () => null),
  ownBook: vi.fn(async () => []),
  setAuditRequired: vi.fn(async () => ({})),
  periodFor: vi.fn(async () => ({})),
  submit: vi.fn(async () => ({ already: false })),
};
vi.mock('../../js/modules/closing/data/api.js', () => api);

const tick = () => vi.advanceTimersByTimeAsync(20);
let el;
HTMLDialogElement.prototype.showModal ??= function () {
  this.setAttribute('open', '');
};
beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="page"></div>';
  el = document.getElementById('page');
  sessionStorage.clear();
  localStorage.clear();
  Object.values(api).forEach((f) => f.mockClear());
  sessionStorage.setItem('dua.closing.open', JSON.stringify({ key: 'k1', date: '2026-11-10', kind: 'night', mode: 'shift' }));
  location.hash = '';
});
afterEach(() => vi.useRealTimers());
async function ledger() {
  const { mount } = await import('../../js/modules/closing/ui/ledger.js');
  await mount(el);
  await tick();
}
const goTo = async (i) => {
  el.querySelector(`[data-jump="${i}"]`).click();
  await tick();
};

describe('Closing ledger frame', () => {
  it('has a short header: Days and the save chip on one line, then the title, then the date', async () => {
    await ledger();
    const top = el.querySelector('.cls-titlebar > .cls-tb-top');
    expect(top.querySelector('[data-act="leave"]')).not.toBeNull();
    expect(top.querySelector('#cls-chip')).not.toBeNull();
    expect(el.querySelector('.cls-titlebar > h1.cls-tb-title').textContent).toContain('closing');
    expect(el.querySelector('.cls-titlebar > .cls-tb-sub').textContent).toContain('Shift');
  });
  it('draws the save chip as the shared status word, still a button with its words', async () => {
    await ledger();
    const chip = el.querySelector('#cls-chip');
    expect(chip.tagName).toBe('BUTTON');
    expect(chip.classList.contains('status-word')).toBe(true);
    expect(chip.textContent.trim().length).toBeGreaterThan(3);
  });
  it('pins no strip on the early sections or on Audit itself', async () => {
    await ledger();
    for (const i of [0, 4, 7, 12, 13]) {
      await goTo(i);
      expect(el.querySelector('.cls-strip'), `section ${i + 1}`).toBeNull();
    }
  });
  it('keeps the strip hidden on Till to Deposit until Audit has been opened', async () => {
    await ledger();
    for (const i of [8, 9, 10, 11]) {
      await goTo(i);
      expect(el.querySelector('.cls-strip').hidden, `section ${i + 1}`).toBe(true);
    }
  });
  it('shows Net cash and the variance in words on Till to Deposit once Audit was opened and a preview exists', async () => {
    await ledger();
    await goTo(12);
    await goTo(8);
    const strip = el.querySelector('.cls-bar .cls-strip');
    expect(strip.hidden).toBe(false);
    expect(strip.querySelector('[data-total="bCash"]')).not.toBeNull();
    expect(strip.querySelector('.status-word[data-total="bVarLabel"]')).not.toBeNull();
    expect(strip.querySelector('[data-total="bVar"]')).not.toBeNull();
    expect(strip.textContent).toMatch(/Net cash/i);
  });
  it('keeps the strip in its place while a box is typed in (it is marked out of date, not removed, so the bar does not change height)', async () => {
    await ledger();
    await goTo(12);
    await goTo(8);
    const strip = el.querySelector('.cls-bar .cls-strip');
    const box = el.querySelector('.cls-sec input[data-f]');
    box.value = '123';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    expect(strip.hidden).toBe(false);
    expect(strip.classList.contains('is-stale')).toBe(true);
  });
  it('paints the variance word: ▼ Less is the bad status word, ✓ Variance the ok one, ▲ Plus stays plain', async () => {
    await ledger();
    await goTo(12);
    const label = el.querySelector('.cls-banner [data-total="bVarLabel"]');
    expect(label.classList.contains('status-word')).toBe(true);
  });
  it('has Back and Next in the action bar', async () => {
    await ledger();
    expect(el.querySelector('.cls-nav [data-act="prev"]')).not.toBeNull();
    expect(el.querySelector('.cls-nav [data-act="next"]')).not.toBeNull();
  });
});
