// @vitest-environment jsdom
// Invoice Desk "Create Invoice" page with the data layer mocked (Audit 0): what the person sees, what Save sends, and how retries behave.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { amountInWords } from '../../js/modules/invoice-desk/domain/amount-in-words.js';

vi.mock('../../js/modules/invoice-desk/data/api.js', () => ({
  listProducts: vi.fn(),
  saveInvoice: vi.fn(),
  getInvoice: vi.fn(),
  listInvoices: vi.fn(),
  listInvoicesPaged: vi.fn(),
  saveProduct: vi.fn(),
}));
const api = await import('../../js/modules/invoice-desk/data/api.js');
const { mount } = await import('../../js/modules/invoice-desk/ui/create.js');

let el;
const tick = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const type = (selector, value, root = el) => {
  const node = root.querySelector(selector);
  node.value = value;
  node.dispatchEvent(new Event('input', { bubbles: true }));
};
const typeLine = (i, field, value) => type(`[data-line="${i}"] [data-field="${field}"]`, value);
const text = () => el.textContent.replace(/\s+/g, ' ');
// The business is a radio group now (the template choice), not a select.
const pick = async (id) => {
  const radio = el.querySelector(`input[name="business"][value="${id}"]`);
  radio.checked = true;
  radio.dispatchEvent(new Event('change', { bubbles: true }));
  await tick();
};
const chosen = () => el.querySelector('input[name="business"]:checked').value;
// Save uses aria-disabled (plus a guard) so it keeps keyboard focus while it is unavailable.
const saveBlocked = () => el.querySelector('[data-act="save"]').getAttribute('aria-disabled') === 'true';
const SAVED = {
  id: 'inv-1',
  business_id: 'bs-mart',
  invoice_number: '00123',
  invoice_date: '2026-11-20',
  grand_total: '301.00',
  subtotal: '301.00',
  discount: '0.00',
  amount_words: 'x',
  lines: [],
  printed_fields: {},
  template_id: 'bs-mart-v1',
  template_version: 1,
};

async function open() {
  el = document.createElement('div');
  document.body.append(el);
  await mount(el);
  await tick();
}
async function fillValid() {
  type('#invoice-number', '00123');
  typeLine(0, 'description', '  Test book A  ');
  typeLine(0, 'quantity', '2');
  typeLine(0, 'unitPrice', '150.50');
}
const save = async () => {
  el.querySelector('[data-act="save"]').click();
  await tick();
};

beforeEach(() => {
  api.listProducts.mockReset().mockResolvedValue([]);
  api.saveInvoice.mockReset().mockResolvedValue({ data: 'inv-1', error: null });
  api.getInvoice.mockReset().mockResolvedValue(SAVED);
});
afterEach(() => {
  el?.remove();
  document.body.innerHTML = '';
});

describe('Create Invoice page: first view', () => {
  it("opens on B.S Mart with one blank line and loads that business's products", async () => {
    await open();
    expect(chosen()).toBe('bs-mart');
    expect(el.querySelectorAll('input[name="business"]')).toHaveLength(3);
    expect(el.querySelector('#business')).toBeNull();
    expect(el.querySelectorAll('[data-line]')).toHaveLength(1);
    expect(api.listProducts).toHaveBeenCalledWith('bs-mart');
    expect(el.querySelector('[data-act="remove"]').getAttribute('aria-disabled')).toBe('true');
    expect(el.querySelector('#discount')).toBeNull();
  });
  it('still opens when the products cannot be loaded', async () => {
    api.listProducts.mockRejectedValue(new Error('offline'));
    await open();
    expect(el.querySelectorAll('[data-line]')).toHaveLength(1);
    expect(el.querySelectorAll('#id-products option')).toHaveLength(0);
  });
});

describe('Create Invoice page: totals', () => {
  it('shows the total and the amount in words for the lines', async () => {
    await open();
    typeLine(0, 'quantity', '2');
    typeLine(0, 'unitPrice', '150.50');
    el.querySelector('[data-act="add"]').click();
    typeLine(1, 'quantity', '1.5');
    typeLine(1, 'unitPrice', '10');
    el.querySelector('[data-act="add"]').click(); // redraws, so the totals are recalculated
    expect(text()).toMatch(/Net payable\s*Rs\. 316\.00/);
    expect(text()).toContain(amountInWords(31600));
  });
  // KI-11 (closed 29 Nov 2026): the total section had no id, so typing never refreshed it. It now has id="id-total-preview"; this test guards it.
  it('the live total follows typing without needing any other click (KI-11)', async () => {
    await open();
    typeLine(0, 'quantity', '2');
    typeLine(0, 'unitPrice', '150.50');
    expect(text()).toMatch(/Net payable\s*Rs\. 301\.00/);
  });
  it('what the page shows after typing and the next redraw is correct (and Save recalculates regardless)', async () => {
    await open();
    typeLine(0, 'quantity', '2');
    typeLine(0, 'unitPrice', '150.50');
    el.querySelector('[data-act="add"]').click();
    expect(text()).toMatch(/Net payable\s*Rs\. 301\.00/);
  });
  it('a bad quantity shows the reason and disables Save', async () => {
    await open();
    el.querySelector('[data-act="add"]').click();
    typeLine(1, 'quantity', 'abc');
    el.querySelector('[data-act="add"]').click();
    expect(el.querySelector('.note-error')).not.toBeNull();
    expect(saveBlocked()).toBe(true);
  });
  it('the discount field exists only for Best Choice Store, and it is taken off the subtotal', async () => {
    await open();
    await pick('best-choice-store');
    expect(api.listProducts).toHaveBeenLastCalledWith('best-choice-store');
    expect(el.querySelector('#discount')).not.toBeNull();
    typeLine(0, 'quantity', '2');
    typeLine(0, 'unitPrice', '150.50');
    type('#discount', '1.00');
    el.querySelector('[data-act="add"]').click();
    expect(text()).toMatch(/Net payable\s*Rs\. 300\.00/);
  });
  it('a discount larger than the subtotal is refused and cannot be saved', async () => {
    await open();
    await pick('best-choice-store');
    typeLine(0, 'quantity', '1');
    typeLine(0, 'unitPrice', '10');
    type('#discount', '50');
    el.querySelector('[data-act="add"]').click();
    expect(saveBlocked()).toBe(true);
  });
  it('switching business with nothing typed switches at once', async () => {
    await open();
    await pick('safari-book-land');
    expect(chosen()).toBe('safari-book-land');
    expect(el.querySelector('.idk-confirm')).toBeNull();
    expect(api.listProducts).toHaveBeenLastCalledWith('safari-book-land');
  });
  it('switching business with items typed asks first, and keeps everything until the person agrees (call 3)', async () => {
    await open();
    type('#invoice-number', '00123');
    typeLine(0, 'description', 'Old');
    await pick('safari-book-land');
    expect(el.querySelector('.idk-confirm')).not.toBeNull();
    expect(chosen()).toBe('bs-mart'); // the radio snaps back
    expect(el.querySelector('[data-field="description"]').value).toBe('Old');
    expect(document.activeElement.dataset.act).toBe('keep-business'); // the safe answer has focus
    el.querySelector('[data-act="switch-business"]').click();
    await tick();
    expect(chosen()).toBe('safari-book-land');
    expect(el.querySelector('[data-field="description"]').value).toBe('');
    expect(el.querySelector('#invoice-number').value).toBe('00123'); // number and date stay
  });
  it('"Keep" leaves the business and the typed items alone; typing elsewhere withdraws the question', async () => {
    await open();
    typeLine(0, 'description', 'Old');
    await pick('best-choice-store');
    el.querySelector('[data-act="keep-business"]').click();
    expect(chosen()).toBe('bs-mart');
    expect(el.querySelector('[data-field="description"]').value).toBe('Old');
    expect(el.querySelector('.idk-confirm')).toBeNull();
    await pick('best-choice-store');
    type('#invoice-number', '9');
    expect(el.querySelector('.idk-confirm')).toBeNull();
  });
});

describe('Create Invoice page: saving', () => {
  it('sends exactly what was typed, with the amount in words made from the same total', async () => {
    await open();
    await fillValid();
    await save();
    expect(api.saveInvoice).toHaveBeenCalledTimes(1);
    const [payload, lines, key] = api.saveInvoice.mock.calls[0];
    expect(payload).toMatchObject({
      business_id: 'bs-mart',
      invoice_number: '00123',
      template_id: 'bs-mart-v1',
      template_version: 1,
      discount: '0.00',
    });
    expect(payload.amount_words).toBe(amountInWords(30100));
    expect(lines).toEqual([{ product_id: null, description: 'Test book A', quantity: '2', unit_price: '150.50' }]);
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(api.getInvoice).toHaveBeenCalledWith('inv-1');
    expect(text()).toContain('Invoice saved');
    expect(el.querySelector('[data-act="print"]')).not.toBeNull();
  });
  it('keeps the invoice number as text, leading zeros included', async () => {
    await open();
    await fillValid();
    await save();
    expect(api.saveInvoice.mock.calls[0][0].invoice_number).toBe('00123');
  });
  it.each([
    ['an empty invoice number', () => typeLine(0, 'description', 'x'), 'invoice'],
    ['a blank description', () => type('#invoice-number', '1'), 'description'],
  ])('refuses %s before calling the server and says why', async (_n, setup) => {
    await open();
    setup();
    await save();
    expect(api.saveInvoice).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
  });
  it('a failed save shows the message, keeps the typed data, and a retry sends the SAME key (so it cannot duplicate)', async () => {
    api.saveInvoice.mockResolvedValueOnce({ data: null, error: { message: 'network down' } });
    await open();
    await fillValid();
    await save();
    expect(el.querySelector('[role="alert"]').textContent).toContain('network down');
    expect(el.querySelector('#invoice-number').value).toBe('00123');
    expect(saveBlocked()).toBe(false);
    await save();
    expect(api.saveInvoice).toHaveBeenCalledTimes(2);
    expect(api.saveInvoice.mock.calls[1][2]).toBe(api.saveInvoice.mock.calls[0][2]);
    expect(text()).toContain('Invoice saved');
  });
  it('editing anything after a failed attempt starts a new key', async () => {
    api.saveInvoice.mockResolvedValueOnce({ data: null, error: { message: 'x' } });
    await open();
    await fillValid();
    await save();
    // 4 x 150.50 = 602.00 (a whole-rupee total; invoice totals with paisa are refused, so 3 x 150.50 would not reach a second save)
    typeLine(0, 'quantity', '4');
    await save();
    expect(api.saveInvoice.mock.calls[1][2]).not.toBe(api.saveInvoice.mock.calls[0][2]);
  });
  it('a net payable with paisa shows the reason beside the figure and disables Save (whole rupees only)', async () => {
    await open();
    typeLine(0, 'quantity', '3');
    typeLine(0, 'unitPrice', '150.50');
    expect(text()).toContain('Net payable must be a whole number of rupees');
    expect(text()).toMatch(/Net payable\s*Rs\. —/); // the figure is only ever the domain's answer; the reason is beside it
    expect(saveBlocked()).toBe(true);
  });
  it('a product picked from the list brings its suggested price and its id into the payload', async () => {
    api.listProducts.mockResolvedValue([{ id: 'p-9', name: 'Test Pen', suggested_price: '25' }]);
    await open();
    type('#invoice-number', '77');
    const d = el.querySelector('[data-field="description"]');
    d.value = 'test pen';
    d.dispatchEvent(new Event('input', { bubbles: true }));
    d.dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    expect(el.querySelector('[data-field="unitPrice"]').value).toBe('25.00');
    await save();
    expect(api.saveInvoice.mock.calls[0][1][0]).toMatchObject({ product_id: 'p-9', unit_price: '25.00' });
  });
  it('typing in the description of a picked product forgets the product link', async () => {
    api.listProducts.mockResolvedValue([{ id: 'p-9', name: 'Test Pen', suggested_price: '25' }]);
    await open();
    type('#invoice-number', '77');
    const d = el.querySelector('[data-field="description"]');
    d.value = 'Test Pen';
    d.dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    typeLine(0, 'description', 'Test Pen special');
    await save();
    expect(api.saveInvoice.mock.calls[0][1][0].product_id).toBeNull();
  });
  it('New invoice clears the form for the next one', async () => {
    await open();
    await fillValid();
    await save();
    el.querySelector('[data-act="new"]').click();
    expect(el.querySelector('#invoice-number').value).toBe('');
    expect(el.querySelector('.idk-saved')).toBeNull();
    expect(chosen()).toBe('bs-mart');
  });
  it('New invoice keeps the business that was chosen (call 4)', async () => {
    await open();
    await pick('safari-book-land');
    await fillValid();
    api.getInvoice.mockResolvedValue({ ...SAVED, business_id: 'safari-book-land', template_id: 'safari-book-land-v1' });
    await save();
    el.querySelector('[data-act="new"]').click();
    expect(chosen()).toBe('safari-book-land');
  });
  it('after a save the register says Saved and offers Print and New; focus moves to the saved heading', async () => {
    await open();
    await fillValid();
    await save();
    const reg = el.querySelector('#id-total-preview');
    expect(reg.textContent).toContain('Saved');
    expect(reg.querySelector('[data-act="print"]')).not.toBeNull();
    expect(reg.querySelector('[data-act="new"]')).not.toBeNull();
    expect(reg.querySelector('[data-act="save"]')).toBeNull();
    expect(document.activeElement.id).toBe('idk-saved-h');
  });
  it('only the net figure is a live region, so typing does not make a screen reader read Save, the buttons and the errors again', async () => {
    await open();
    const live = [...el.querySelectorAll('[aria-live]')];
    expect(live).toHaveLength(1);
    expect(live[0].textContent).toMatch(/Net payable/);
    expect(live[0].querySelector('button, [role="alert"]')).toBeNull();
  });
  it('Add item moves focus to the new line; Remove of the last pressed line keeps focus on a line, never on the page', async () => {
    await open();
    el.querySelector('[data-act="add"]').click();
    expect(document.activeElement).toBe(el.querySelectorAll('.idk-desc input')[1]);
    el.querySelectorAll('[data-act="remove"]')[1].click();
    expect(el.querySelectorAll('[data-line]')).toHaveLength(1);
    expect(document.activeElement).toBe(el.querySelector('.idk-desc input'));
  });
  it('the only Remove is aria-disabled, stays focusable and does nothing when pressed', async () => {
    await open();
    const rm = el.querySelector('[data-act="remove"]');
    rm.focus();
    rm.click();
    expect(el.querySelectorAll('[data-line]')).toHaveLength(1);
    expect(document.activeElement).toBe(rm);
  });
  it('a double tap on Save sends ONE request: the second tap meets a button that is aria-disabled', async () => {
    let release;
    api.saveInvoice.mockReset().mockReturnValue(new Promise((r) => (release = r)));
    await open();
    await fillValid();
    el.querySelector('[data-act="save"]').click();
    el.querySelector('[data-act="save"]').click(); // a fresh lookup, as a second finger would hit the redrawn button
    await tick();
    expect(api.saveInvoice).toHaveBeenCalledTimes(1);
    expect(el.querySelector('#id-total-preview').textContent).toContain('Saving…');
    expect(saveBlocked()).toBe(true);
    release({ data: 'inv-1', error: null });
    await tick();
    expect(api.saveInvoice).toHaveBeenCalledTimes(1);
  });
  it('an unavailable Save does nothing when pressed and keeps keyboard focus', async () => {
    await open(); // blank: the figure is fine but the number is empty, so make the total invalid instead
    typeLine(0, 'quantity', 'abc');
    const btn = el.querySelector('[data-act="save"]');
    btn.focus();
    btn.click();
    await tick();
    expect(api.saveInvoice).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(el.querySelector('[data-act="save"]'));
  });
  it('a failed save leaves focus on Save so a retry is one key press away', async () => {
    api.saveInvoice.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    await open();
    await fillValid();
    el.querySelector('[data-act="save"]').focus();
    await save();
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(document.activeElement).toBe(el.querySelector('[data-act="save"]'));
  });
});

describe('Create Invoice page: the register', () => {
  it('keeps the total, its words and Save in one element', async () => {
    await open();
    typeLine(0, 'unitPrice', '300');
    const reg = el.querySelector('#id-total-preview');
    expect(reg.querySelector('.ledger-total').textContent).toContain('Rs. 300.00');
    expect(reg.querySelector('.idk-words').textContent).toBe(amountInWords(30000));
    expect(reg.querySelector('[data-act="save"]')).not.toBeNull();
  });
  it('shows the subtotal and discount only for Best Choice Store', async () => {
    await open();
    expect(el.querySelector('.idk-sub')).toBeNull();
    await pick('best-choice-store');
    typeLine(0, 'unitPrice', '300');
    type('#discount', '50');
    expect(el.querySelector('.idk-sub').textContent).toMatch(/Subtotal Rs\. 300\.00\s*Discount Rs\. 50\.00/);
  });
  it("shows each line's own total and follows typing", async () => {
    await open();
    typeLine(0, 'quantity', '2.5');
    typeLine(0, 'unitPrice', '100');
    expect(el.querySelector('[data-line-total="0"]').textContent).toBe('Rs. 250.00');
    typeLine(0, 'quantity', 'x');
    expect(el.querySelector('[data-line-total="0"]').textContent).toBe('Rs. —');
  });
});
