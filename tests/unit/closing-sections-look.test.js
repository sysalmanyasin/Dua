// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

// The ledger sections: ruled sums, calculated figures that step down when long, quiet headings, the reconciliation block.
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


const type = async (selector, value) => {
  const i = el.querySelector(selector);
  i.value = value;
  i.dispatchEvent(new Event('input', { bubbles: true }));
  await tick();
};

describe('Closing ledger sections', () => {
  it('draws every section sum as the shared ledger total with its label, and no solid total block', async () => {
    await ledger();
    for (let i = 0; i < 14; i++) {
      await goTo(i);
      expect(el.querySelector('.cls-total'), `section ${i + 1} has no solid block`).toBeNull();
    }
    await goTo(0);
    const sum = el.querySelector('[data-total="returns"]').closest('.ledger-total');
    expect(sum).not.toBeNull();
    expect(sum.classList.contains('cls-sum')).toBe(true);
    expect(sum.querySelector('.ledger-total-label').textContent).toBe('Total Returns');
  });
  it('marks the net lines as the bigger sums', async () => {
    await ledger();
    await goTo(2);
    expect(el.querySelector('[data-total="netSale"]').closest('.ledger-total').classList.contains('cls-sum-net')).toBe(true);
    await goTo(12);
    expect(el.querySelector('[data-total="netCash"]').closest('.ledger-total').classList.contains('cls-sum-net')).toBe(true);
  });
  it('keeps one heading per section for screen readers but draws none, and no section emoji or numbered title', async () => {
    await ledger();
    for (let i = 0; i < 14; i++) {
      await goTo(i);
      const h = el.querySelector('.cls-sec h2');
      expect(h, `section ${i + 1}`).not.toBeNull();
      expect(h.classList.contains('cls-sr'), `section ${i + 1} heading is read, not drawn`).toBe(true);
      expect(h.textContent).not.toMatch(/^\d+\s*·/);
      expect(el.querySelector('.cls-grid').textContent, `section ${i + 1}`).not.toMatch(/📋/);
    }
  });
  it('steps a long calculated figure down as it is typed, and back up when it is short again', async () => {
    await ledger();
    await goTo(8);
    await type('[data-f="till.0"]', '987654321');
    const total = el.querySelector('[data-total="till"]');
    expect(total.textContent.length).toBeGreaterThan(12);
    expect(total.classList.contains('is-long')).toBe(true);
    await type('[data-f="till.0"]', '2');
    expect(total.classList.contains('is-long')).toBe(false);
  });
  it('steps a long Extra and a long strip line down too, and draws them already stepped when they open that long', async () => {
    await ledger();
    await goTo(1);
    el.querySelector('[data-act="add"][data-list="mediq"]').click();
    await tick();
    const row = el.querySelector('.cls-table.cls-cols-3 .cls-trow:not(.is-head)');
    const collected = row.querySelector('[data-k="collected"]');
    collected.value = '987654321987';
    collected.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    expect(row.querySelector('[data-extra]').classList.contains('is-long')).toBe(true);
    await goTo(4);
    const qty = el.querySelector('[data-list="strips"][data-k="qty"]');
    qty.value = '987654321';
    qty.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    expect(el.querySelector('[data-line]').classList.contains('is-long')).toBe(true);
    await goTo(3);
    await goTo(4);
    expect(el.querySelector('[data-line]').classList.contains('is-long')).toBe(true);
  });
  it('shows the carried-forward figures read-only', async () => {
    await ledger();
    await goTo(2);
    const carried = [...el.querySelectorAll('.is-carried')];
    expect(carried.length).toBeGreaterThan(0);
    for (const c of carried) expect(c.readOnly).toBe(true);
  });
  it('draws the reconciliation as one block: Net cash as the ledger total, the variance as a status word', async () => {
    await ledger();
    await goTo(12);
    const block = el.querySelector('.cls-banner');
    expect(block.querySelector('.ledger-total [data-total="bCash"]')).not.toBeNull();
    expect(block.querySelector('.status-word[data-total="bVarLabel"]')).not.toBeNull();
    expect(block.querySelector('[data-total="bVar"]')).not.toBeNull();
    expect(block.querySelector('[data-total="bTarget"]')).not.toBeNull();
  });
  it('has no inline style in any section, with a 60-character name in a row', async () => {
    await ledger();
    await goTo(3);
    el.querySelector('[data-act="add"][data-list="hs"]')?.click();
    await tick();
    const name = el.querySelector('[data-list="hs"][data-k="label"]');
    if (name) {
      name.value = 'A very long name for a head-sale line that goes on and on x';
      name.dispatchEvent(new Event('input', { bubbles: true }));
    }
    expect(el.querySelectorAll('[style]')).toHaveLength(0);
  });
});
