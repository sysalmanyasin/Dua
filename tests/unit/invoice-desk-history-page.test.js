// @vitest-environment jsdom
// Invoice Desk "Invoice History" page with the data layer mocked (Audit 0): filters, paging, errors, and reopening a saved snapshot.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../js/modules/invoice-desk/data/api.js', () => ({ listInvoices: vi.fn(), getInvoice: vi.fn() }));
const api = await import('../../js/modules/invoice-desk/data/api.js');
const { mount } = await import('../../js/modules/invoice-desk/ui/history.js');

let el;
const tick = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const row = (i, extra = {}) => ({
  id: `id-${i}`,
  business_id: 'bs-mart',
  invoice_number: `000${i}`,
  invoice_date: '2026-11-20',
  template_id: 'bs-mart-v1',
  template_version: 1,
  grand_total: '301.00',
  ...extra,
});
const FULL = {
  id: 'id-1',
  business_id: 'bs-mart',
  invoice_number: '0001',
  invoice_date: '2026-11-20',
  template_id: 'bs-mart-v1',
  template_version: 1,
  subtotal: '301.00',
  discount: '0.00',
  grand_total: '301.00',
  amount_words: 'Three Hundred One Pakistani Rupees Only',
  printed_fields: {},
  lines: [{ id: 'l1', description: 'Test book A', quantity: '2', unit_price: '150.50', line_total: '301.00', display_order: 1 }],
};
const text = () => el.textContent.replace(/\s+/g, ' ');
const click = async (act) => {
  el.querySelector(`[data-act="${act}"]`).click();
  await tick();
};
async function open() {
  el = document.createElement('div');
  document.body.append(el);
  await mount(el);
  await tick();
}
beforeEach(() => {
  api.listInvoices.mockReset().mockResolvedValue([row(1), row(2)]);
  api.getInvoice.mockReset().mockResolvedValue(FULL);
  window.print = vi.fn();
});
afterEach(() => {
  el?.remove();
  document.body.innerHTML = '';
  document.body.className = '';
});

describe('Invoice History: loading and filters', () => {
  it('loads the first 100 invoices with no filter and lists them', async () => {
    await open();
    expect(api.listInvoices).toHaveBeenCalledWith({ businessId: null, from: null, to: null, search: '', offset: 0, limit: 100 });
    expect(text()).toContain('Saved invoices (2)');
    expect(text()).toContain('#0001');
    expect(text()).toContain('B.S Mart');
    expect(text()).not.toContain('bs-mart-v1'); // the raw template id is not row noise
    expect(text()).toContain('Rs. 301');
  });
  it('shows a plain message when nothing matches', async () => {
    api.listInvoices.mockResolvedValue([]);
    await open();
    expect(text()).toContain('No invoices match these filters.');
  });
  it('Search sends the chosen business, dates and number, and starts again at the first page', async () => {
    await open();
    el.querySelector('#business').value = 'safari-book-land';
    el.querySelector('#business').dispatchEvent(new Event('change', { bubbles: true }));
    for (const [id, v] of [
      ['from', '2026-11-01'],
      ['to', '2026-11-30'],
    ]) {
      el.querySelector(`#${id}`).value = v;
      el.querySelector(`#${id}`).dispatchEvent(new Event('change', { bubbles: true }));
    }
    el.querySelector('#search').value = '00';
    el.querySelector('#search').dispatchEvent(new Event('input', { bubbles: true }));
    expect(api.listInvoices).toHaveBeenCalledTimes(1); // nothing is fetched until Search is pressed
    await click('search');
    expect(api.listInvoices).toHaveBeenLastCalledWith({
      businessId: 'safari-book-land',
      from: '2026-11-01',
      to: '2026-11-30',
      search: '00',
      offset: 0,
      limit: 100,
    });
  });
  it('keeps the typed filters after the list reloads', async () => {
    await open();
    el.querySelector('#search').value = '77';
    el.querySelector('#search').dispatchEvent(new Event('input', { bubbles: true }));
    await click('search');
    expect(el.querySelector('#search').value).toBe('77');
  });
  it('a load error shows its message and an empty list instead of breaking the page', async () => {
    api.listInvoices.mockRejectedValue(new Error('permission denied'));
    await open();
    expect(el.querySelector('.note-error').textContent).toContain('permission denied');
    expect(text()).toContain('Saved invoices (0)');
  });
});

describe('Invoice History: paging', () => {
  it('Previous is disabled on the first page and Next only when a full page of 100 came back', async () => {
    await open();
    const off = (a) => el.querySelector(`[data-act="${a}"]`).getAttribute('aria-disabled') === 'true';
    expect(off('prev')).toBe(true);
    expect(off('next')).toBe(true);
    el.remove();
    api.listInvoices.mockResolvedValue(Array.from({ length: 100 }, (_, i) => row(i)));
    await open();
    expect(el.querySelector('[data-act="next"]').getAttribute('aria-disabled')).toBe('false');
  });
  it('pressing Next onto the last page keeps keyboard focus on Next (aria-disabled, not disabled)', async () => {
    api.listInvoices.mockResolvedValueOnce(Array.from({ length: 100 }, (_, i) => row(i)));
    await open();
    api.listInvoices.mockResolvedValue([row(100)]);
    el.querySelector('[data-act="next"]').focus();
    await click('next');
    const next = el.querySelector('[data-act="next"]');
    expect(next.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(next);
    const calls = api.listInvoices.mock.calls.length;
    await click('next');
    expect(api.listInvoices.mock.calls.length).toBe(calls);
  });
  it('Next moves 100 forward, Previous moves back, and never below zero', async () => {
    api.listInvoices.mockResolvedValue(Array.from({ length: 100 }, (_, i) => row(i)));
    await open();
    await click('next');
    expect(api.listInvoices).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 100 }));
    await click('next');
    expect(api.listInvoices).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 200 }));
    await click('prev');
    expect(api.listInvoices).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 100 }));
    await click('prev');
    await click('prev');
    expect(api.listInvoices).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 0 }));
  });
  it('a new Search goes back to the first page', async () => {
    api.listInvoices.mockResolvedValue(Array.from({ length: 100 }, (_, i) => row(i)));
    await open();
    await click('next');
    await click('search');
    expect(api.listInvoices).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 0 }));
  });
});

describe('Invoice History: reopening a saved invoice', () => {
  it('Open shows the saved snapshot and Close hides it', async () => {
    await open();
    el.querySelector('[data-act="open"]').click();
    await tick();
    expect(api.getInvoice).toHaveBeenCalledWith('id-1');
    expect(text()).toContain('Historical invoice');
    expect(el.querySelector('#id-history-preview').textContent).toContain('Test book A');
    await click('close');
    expect(el.querySelector('#id-history-preview')).toBeNull();
  });
  it('a failure to open shows the message and leaves the list', async () => {
    api.getInvoice.mockRejectedValue(new Error('row not found'));
    await open();
    el.querySelector('[data-act="open"]').click();
    await tick();
    expect(el.querySelector('.note-error').textContent).toContain('row not found');
    expect(el.querySelector('#id-history-preview')).toBeNull();
    expect(text()).toContain('Saved invoices (2)');
  });
  it('Print prints the saved snapshot through the print area, then cleans up after printing', async () => {
    await open();
    el.querySelector('[data-act="open"]').click();
    await tick();
    await click('print');
    expect(window.print).toHaveBeenCalledTimes(1);
    expect(document.body.classList.contains('printing-invoice')).toBe(true);
    expect(document.getElementById('print-root').textContent).toContain('Test book A');
    window.dispatchEvent(new Event('afterprint'));
    expect(document.body.classList.contains('printing-invoice')).toBe(false);
    expect(document.getElementById('print-root').textContent).toBe('');
  });
});

describe('Invoice History: find and reopen without losing your place', () => {
  it('Enter in the number box searches, from the first page', async () => {
    await open();
    el.querySelector('#search').value = '0002';
    el.querySelector('#search').dispatchEvent(new Event('input', { bubbles: true }));
    el.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await tick();
    expect(api.listInvoices).toHaveBeenLastCalledWith(expect.objectContaining({ search: '0002', offset: 0 }));
  });
  it('the Search button is a submit button, so it and Enter share one path', async () => {
    await open();
    expect(el.querySelector('[data-act="search"]').type).toBe('submit');
    el.querySelector('[data-act="search"]').click();
    await tick();
    expect(api.listInvoices).toHaveBeenCalledTimes(2);
  });
  it('each row is one button naming the number, business, date and total', async () => {
    await open();
    const btn = el.querySelector('[data-act="open"]');
    expect(btn.tagName).toBe('BUTTON');
    expect(btn.textContent.replace(/\s+/g, ' ')).toMatch(/#0001.*Rs\. 301.*B\.S Mart/);
  });
  it('shows which rows are on screen, and a pager above and (past ten rows) below the list', async () => {
    api.listInvoices.mockResolvedValue(Array.from({ length: 100 }, (_, i) => row(i)));
    await open();
    expect(el.querySelectorAll('.idk-pager')).toHaveLength(2);
    expect(el.querySelector('.idk-range').textContent).toBe('1 to 100');
    await click('next');
    expect(el.querySelector('.idk-range').textContent).toBe('101 to 200');
  });
  it('opening moves focus to the preview heading and marks the open row with a word and a mark', async () => {
    await open();
    el.querySelector('[data-act="open"]').click();
    await tick();
    expect(document.activeElement.id).toBe('idk-preview-h');
    const open1 = el.querySelector('[data-act="open"][data-id="id-1"]');
    expect(open1.getAttribute('aria-current')).toBe('true');
    expect(open1.textContent).toContain('Viewing');
  });
  it('Close puts focus back on the row it came from', async () => {
    await open();
    api.getInvoice.mockResolvedValue({ ...FULL, id: 'id-2' });
    el.querySelector('[data-act="open"][data-id="id-2"]').click();
    await tick();
    await click('close');
    expect(document.activeElement).toBe(el.querySelector('[data-act="open"][data-id="id-2"]'));
  });
  it('the search, the page and the preview all survive opening, closing and printing', async () => {
    api.listInvoices.mockResolvedValue(Array.from({ length: 100 }, (_, i) => row(i)));
    await open();
    el.querySelector('#search').value = '00';
    el.querySelector('#search').dispatchEvent(new Event('input', { bubbles: true }));
    await click('search');
    await click('next');
    const calls = api.listInvoices.mock.calls.length;
    el.querySelector('[data-act="open"]').click();
    await tick();
    await click('print');
    await click('close');
    expect(api.listInvoices.mock.calls.length).toBe(calls); // nothing was reloaded
    expect(el.querySelector('#search').value).toBe('00');
    expect(el.querySelector('.idk-range').textContent).toBe('101 to 200');
  });
  it('an empty result offers to clear the filters, and clearing reloads everything', async () => {
    await open();
    el.querySelector('#search').value = 'zzz';
    el.querySelector('#search').dispatchEvent(new Event('input', { bubbles: true }));
    api.listInvoices.mockResolvedValue([]);
    await click('search');
    expect(text()).toContain('No invoices match these filters.');
    api.listInvoices.mockResolvedValue([row(1)]);
    await click('clear');
    expect(api.listInvoices).toHaveBeenLastCalledWith({ businessId: null, from: null, to: null, search: '', offset: 0, limit: 100 });
    expect(el.querySelector('#search').value).toBe('');
  });
  it('the page title is the tab name', async () => {
    await open();
    expect(el.querySelector('h1, .htitle, .hero')?.textContent).toContain('History');
  });
});
