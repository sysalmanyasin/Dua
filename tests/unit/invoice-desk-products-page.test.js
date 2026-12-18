// @vitest-environment jsdom
// Invoice Desk "Product Suggestions" page with the data layer mocked (Audit 0): add, edit, activate/deactivate, validation and retry keys.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../js/modules/invoice-desk/data/api.js', () => ({ listProducts: vi.fn(), saveProduct: vi.fn() }));
const api = await import('../../js/modules/invoice-desk/data/api.js');
const { mount } = await import('../../js/modules/invoice-desk/ui/products.js');

let el;
const tick = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const P1 = { id: 'p1', business_id: 'bs-mart', name: 'Test Pen', suggested_price: '25', active: true };
const P2 = { id: 'p2', business_id: 'bs-mart', name: 'Test Old Ruler', suggested_price: '10.5', active: false };
const type = (id, value) => {
  const n = el.querySelector(`#${id}`);
  n.value = value;
  n.dispatchEvent(new Event('input', { bubbles: true }));
};
const click = async (selector) => {
  el.querySelector(selector).click();
  await tick();
};
const text = () => el.textContent.replace(/\s+/g, ' ');
async function open() {
  el = document.createElement('div');
  document.body.append(el);
  await mount(el);
  await tick();
}
beforeEach(() => {
  api.listProducts.mockReset().mockResolvedValue([P1, P2]);
  api.saveProduct.mockReset().mockResolvedValue({ data: 'p-new', error: null });
});
afterEach(() => {
  el?.remove();
  document.body.innerHTML = '';
});

describe('Products page: list', () => {
  it('lists active and inactive products of the chosen business with their status', async () => {
    await open();
    expect(api.listProducts).toHaveBeenCalledWith('bs-mart', { includeInactive: true });
    expect(text()).toContain('Products (2)');
    expect(text()).toContain('Test Pen Rs. 25.00 ✓ Active');
    expect(text()).toContain('Test Old Ruler Rs. 10.50 – Inactive');
    expect(el.querySelector('[data-id="p2"][data-act="toggle"]').textContent).toBe('Activate');
    expect(el.querySelector('[data-id="p1"][data-act="toggle"]').textContent).toBe('Deactivate');
  });
  it('a load error shows its message and an empty list', async () => {
    api.listProducts.mockRejectedValue(new Error('permission denied'));
    await open();
    expect(el.querySelector('.note-error').textContent).toContain('permission denied');
    expect(text()).toContain('Products (0)');
  });
  it('changing the business reloads that business and clears a half-typed form', async () => {
    await open();
    type('name', 'Half typed');
    const radio = el.querySelector('input[name="business"][value="safari-book-land"]');
    radio.checked = true;
    radio.dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    expect(api.listProducts).toHaveBeenLastCalledWith('safari-book-land', { includeInactive: true });
    expect(el.querySelector('#name').value).toBe('');
    expect(el.querySelector('#price').value).toBe('0.00');
  });
});

describe('Products page: add and edit', () => {
  it('adds a product with a trimmed name, the price as typed, and the chosen business', async () => {
    await open();
    type('name', '  Test Gel Pen  ');
    type('price', '30.5');
    await click('[data-act="save"]');
    const [product, key] = api.saveProduct.mock.calls[0];
    expect(product).toEqual({ id: null, business_id: 'bs-mart', name: 'Test Gel Pen', suggested_price: '30.5', active: true });
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(api.listProducts).toHaveBeenCalledTimes(2); // reloaded after saving
    expect(el.querySelector('#name').value).toBe('');
  });
  it.each([
    ['an empty name', '   ', '10'],
    ['a negative price', 'Test', '-1'],
    ['a price with 3 decimals', 'Test', '1.234'],
    ['a price with letters', 'Test', 'abc'],
    ['a price with a leading zero', 'Test', '007'],
    ['an empty price', 'Test', ''],
  ])('refuses %s without calling the server', async (_n, name, price) => {
    await open();
    type('name', name);
    type('price', price);
    await click('[data-act="save"]');
    expect(api.saveProduct).not.toHaveBeenCalled();
    expect(el.querySelector('.note-error').textContent).toContain('valid non-negative price');
  });
  it('accepts 0, 0.5 and 100.25 as prices', async () => {
    for (const price of ['0', '0.5', '100.25']) {
      await open();
      type('name', 'Test');
      type('price', price);
      await click('[data-act="save"]');
      el.remove();
    }
    expect(api.saveProduct).toHaveBeenCalledTimes(3);
  });
  it('Edit loads the product into the form and Save updates that product by id', async () => {
    await open();
    await click('[data-id="p1"][data-act="edit"]');
    expect(text()).toContain('Edit product');
    expect(el.querySelector('#name').value).toBe('Test Pen');
    expect(el.querySelector('#price').value).toBe('25.00');
    type('price', '27');
    await click('[data-act="save"]');
    expect(api.saveProduct.mock.calls[0][0]).toMatchObject({ id: 'p1', name: 'Test Pen', suggested_price: '27' });
  });
  it('Clear leaves edit mode and empties the form', async () => {
    await open();
    await click('[data-id="p1"][data-act="edit"]');
    await click('[data-act="clear"]');
    expect(text()).toContain('Add product');
    expect(el.querySelector('#name').value).toBe('');
  });
  // OWNER DECISION (29 Nov 2026, closes KI-12): editing an inactive product and saving it makes it active again. Intended behaviour. Original note: the form has no Active control and Save always sends active: true, so editing an inactive
  // product and saving it switches it back on. The owner confirmed this is the wanted behaviour, so this test now guards it.
  it('editing an inactive product and saving it reactivates it (KI-12: confirmed intended by the owner)', async () => {
    await open();
    await click('[data-id="p2"][data-act="edit"]');
    await click('[data-act="save"]');
    expect(api.saveProduct.mock.calls[0][0]).toMatchObject({ id: 'p2', active: true });
  });
  it('a failed save shows the message and keeps what was typed; the retry uses the SAME key', async () => {
    api.saveProduct.mockResolvedValueOnce({ data: null, error: { message: 'network down' } });
    await open();
    type('name', 'Test Gel Pen');
    type('price', '30');
    await click('[data-act="save"]');
    expect(el.querySelector('.note-error').textContent).toContain('network down');
    expect(el.querySelector('#name').value).toBe('Test Gel Pen');
    expect(el.querySelector('[data-act="save"]').getAttribute('aria-disabled')).toBe('false');
    await click('[data-act="save"]');
    expect(api.saveProduct).toHaveBeenCalledTimes(2);
    expect(api.saveProduct.mock.calls[1][1]).toBe(api.saveProduct.mock.calls[0][1]);
  });
  it('a save error is gone once a retry succeeds', async () => {
    api.saveProduct.mockResolvedValueOnce({ data: null, error: { message: 'network down' } });
    await open();
    type('name', 'Test Gel Pen');
    type('price', '30');
    await click('[data-act="save"]');
    expect(el.querySelector('.note-error')).not.toBeNull();
    await click('[data-act="save"]');
    expect(el.querySelector('.note-error')).toBeNull();
  });
  it('a double tap on Deactivate sends ONE request', async () => {
    let release;
    api.saveProduct.mockImplementation(() => new Promise((r) => (release = r)));
    await open();
    const btn = el.querySelector('[data-id="p1"][data-act="toggle"]');
    btn.click();
    btn.click();
    await tick();
    expect(api.saveProduct).toHaveBeenCalledTimes(1);
    release({ data: 'p1', error: null });
    await tick();
  });
  it('editing the form after a failure starts a new key', async () => {
    api.saveProduct.mockResolvedValueOnce({ data: null, error: { message: 'x' } });
    await open();
    type('name', 'Test');
    type('price', '30');
    await click('[data-act="save"]');
    type('price', '31');
    await click('[data-act="save"]');
    expect(api.saveProduct.mock.calls[1][1]).not.toBe(api.saveProduct.mock.calls[0][1]);
  });
});

describe('Products page: activate and deactivate', () => {
  it('Deactivate sends the same product with active false, and a fresh key', async () => {
    await open();
    await click('[data-id="p1"][data-act="toggle"]');
    const [product, key] = api.saveProduct.mock.calls[0];
    expect(product).toEqual({ id: 'p1', business_id: 'bs-mart', name: 'Test Pen', suggested_price: '25', active: false });
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(api.listProducts).toHaveBeenCalledTimes(2);
  });
  it('Activate sends active true', async () => {
    await open();
    await click('[data-id="p2"][data-act="toggle"]');
    expect(api.saveProduct.mock.calls[0][0]).toMatchObject({ id: 'p2', active: true });
  });
  it('a failed toggle shows the message and leaves the list as it was', async () => {
    api.saveProduct.mockResolvedValue({ data: null, error: { message: 'not allowed' } });
    await open();
    await click('[data-id="p1"][data-act="toggle"]');
    expect(el.querySelector('.note-error').textContent).toContain('not allowed');
    expect(text()).toContain('Test Pen Rs. 25.00 ✓ Active');
    expect(api.listProducts).toHaveBeenCalledTimes(1);
  });
});

describe('Products page: marks, focus and the reactivation note', () => {
  it('every product carries a status word AND a mark, not colour alone', async () => {
    await open();
    const words = [...el.querySelectorAll('.idk-prow .status-word')].map((n) => n.textContent.replace(/\s+/g, ' ').trim());
    expect(words).toEqual(['✓ Active', '– Inactive']);
    expect(el.querySelector('.idk-prow.is-inactive .idk-pname').textContent).toBe('Test Old Ruler');
  });
  it('editing an inactive product says that saving makes it active again (KI-12)', async () => {
    await open();
    await click('[data-id="p1"][data-act="edit"]');
    expect(el.querySelector('.idk-react')).toBeNull();
    await click('[data-id="p2"][data-act="edit"]');
    expect(el.querySelector('.idk-react').textContent).toContain('makes it active again');
    await click('[data-act="clear"]');
    expect(el.querySelector('.idk-react')).toBeNull();
  });
  it('Edit brings focus to the name box, because the form is above the list', async () => {
    await open();
    await click('[data-id="p1"][data-act="edit"]');
    expect(document.activeElement.id).toBe('name');
  });
  it("after Deactivate, focus returns to that product's button even though its word changed", async () => {
    await open();
    api.listProducts.mockResolvedValue([{ ...P1, active: false }, P2]);
    await click('[data-id="p1"][data-act="toggle"]');
    expect(document.activeElement).toBe(el.querySelector('[data-id="p1"][data-act="toggle"]'));
    expect(document.activeElement.textContent).toBe('Activate');
  });
  it('a list error appears at the list, where the person is looking', async () => {
    api.saveProduct.mockResolvedValue({ data: null, error: { message: 'not allowed' } });
    await open();
    await click('[data-id="p1"][data-act="toggle"]');
    expect(el.querySelector('.idk-prow')?.closest('section').querySelector('.note-error').textContent).toContain('not allowed');
  });
  it('says so when a business has no products yet', async () => {
    api.listProducts.mockResolvedValue([]);
    await open();
    expect(text()).toContain('No products yet for this business');
  });
  it('the page title is the tab name', async () => {
    await open();
    expect(el.querySelector('.hero')?.textContent).toContain('Products');
  });
});
