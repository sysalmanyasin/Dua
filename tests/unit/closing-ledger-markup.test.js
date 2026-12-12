// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '../../js/shared/html.js';
import { statusWord, longFigure } from '../../js/modules/closing/ui/parts.js';

// The production CSP (style-src 'self') refuses every inline style attribute, so the progress bar read 100% on every
// section and the column counts were never applied. The ledger now draws both with classes only.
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

describe('Closing ledger markup draws without inline styles', () => {
  it('leaves no style attribute on any of the 14 sections', async () => {
    await ledger();
    for (let i = 0; i < 14; i += 1) {
      await goTo(i);
      expect(el.querySelectorAll('[style]'), `section ${i + 1}`).toHaveLength(0);
    }
  });
  it('fills one progress tick per section up to the one you are on (the position, not 100%)', async () => {
    await ledger();
    const ticks = () => [...el.querySelectorAll('.cls-progress > i')];
    expect(ticks()).toHaveLength(14);
    expect(ticks().filter((t) => t.classList.contains('is-on'))).toHaveLength(1);
    await goTo(2);
    expect(ticks().filter((t) => t.classList.contains('is-on'))).toHaveLength(3);
    await goTo(0);
    expect(ticks().filter((t) => t.classList.contains('is-on'))).toHaveLength(1);
  });
  it('keys the three-figure MEDIQ table to a class, not a style attribute', async () => {
    await ledger();
    await goTo(1);
    expect(el.querySelector('.cls-table.cls-cols-3')).not.toBeNull();
  });
});

describe('Closing UI helpers', () => {
  it('statusWord draws the shared status-word with its tone', () => {
    const host = document.createElement('div');
    render(host, statusWord('▼ Less', 'bad'));
    const span = host.querySelector('.status-word');
    expect(span.className).toBe('status-word is-bad');
    expect(span.textContent).toBe('▼ Less');
  });
  it('longFigure steps a figure down above 12 characters', () => {
    expect(longFigure('987,654,321.50')).toBe('is-long');
    expect(longFigure('−730,603,520.00')).toBe('is-long');
    expect(longFigure('1,234.00')).toBe('');
    expect(longFigure('')).toBe('');
    expect(longFigure(undefined)).toBe('');
  });
});
