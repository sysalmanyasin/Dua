import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { todayPkt } from '../../../shared/format.js';
import { amountInWords } from '../domain/amount-in-words.js';
import { calculateInvoice, lineTotalPaisa, toPaisa } from '../domain/calculations.js';
import { validateInvoiceHeader, validateLine } from '../domain/validation.js';
import { templateForBusiness } from '../domain/templates.js';
import * as api from '../data/api.js';
import { renderInvoice } from './renderers.js';
import { printInvoice } from './print.js';
import { NAMES, businessSegments, statusWord } from './parts.js';

const blankLine = () => ({ description: '', quantity: '1', unitPrice: '0.00', productId: '' });
const escErr = (e) => e?.message || 'The operation could not be completed. Check your connection and access.';
const fmt = (p) => (p / 100).toFixed(2);

export async function mount(el) {
  const state = {
    businessId: 'bs-mart',
    pendingBusiness: '',
    invoiceNumber: '',
    invoiceDate: todayPkt(),
    lines: [blankLine()],
    discount: '0.00',
    cash: '',
    change: '',
    cashier: '',
    customer: '',
    shift: '',
    time: '',
    products: [],
    busy: false,
    key: crypto.randomUUID(),
    saved: null,
    error: '',
  };
  async function loadProducts() {
    try {
      state.products = await api.listProducts(state.businessId);
    } catch {
      state.products = [];
    }
  }
  const header = () => ({ businessId: state.businessId, invoiceNumber: state.invoiceNumber, invoiceDate: state.invoiceDate });
  function totals() {
    const lines = state.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice }));
    return calculateInvoice(lines, state.businessId === 'best-choice-store' ? toPaisa(state.discount || '0') : 0);
  }
  const compute = () => {
    try {
      return { result: totals(), calcError: '' };
    } catch (e) {
      return { result: null, calcError: e.message };
    }
  };
  // Display only. When the net payable has paisa the saved total cannot exist, but the person still sees what they typed add up to;
  // Save stays refused until calculateInvoice accepts it.
  function roughNet() {
    try {
      const sub = state.lines.reduce((sum, l) => sum + lineTotalPaisa(l.quantity, toPaisa(l.unitPrice)), 0);
      const net = sub - (state.businessId === 'best-choice-store' ? toPaisa(state.discount || '0') : 0);
      return net >= 0 && Number.isSafeInteger(net) ? net : null;
    } catch {
      return null;
    }
  }
  function lineFigure(l) {
    try {
      return `Rs. ${fmt(lineTotalPaisa(l.quantity, toPaisa(l.unitPrice)))}`;
    } catch {
      return 'Rs. —';
    }
  }
  // Anything typed that a change of business would throw away (the invoice number and date are kept).
  const hasTyped = () =>
    state.lines.some((l) => l.description.trim() || l.quantity !== '1' || l.unitPrice !== '0.00') ||
    state.discount !== '0.00' ||
    [state.cash, state.change, state.cashier, state.customer, state.shift, state.time].some((v) => v.trim());

  // The register: the figure, its words, any reason it cannot be saved, and Save, kept together so the total is never apart from Save.
  function registerView() {
    const { result, calcError } = compute();
    const best = state.businessId === 'best-choice-store';
    const rough = result ? null : roughNet();
    // The label never changes: the redraw finds the focused button again by its text, so a changed label would drop keyboard focus.
    const unsavable = state.busy || !result;
    return html`<div class="idk-net-box">
        <span class="ledger-total-label">Net payable</span>
        <div class="ledger-total idk-net">
          ${result ? `Rs. ${fmt(result.grandTotalPaisa)}` : rough === null ? 'Rs. —' : `Rs. ${fmt(rough)}`}
        </div>
      </div>
      <div class="idk-act">
        ${
          state.saved
            ? statusWord('ok', '✓', 'Saved')
            : html`<button class="btn btn-primary" data-act="save" aria-disabled="${unsavable ? 'true' : 'false'}">Save invoice</button>`
        }
      </div>
      <div class="idk-extra">
        ${
          result
            ? html`${best ? html`<p class="idk-sub"><span>Subtotal Rs. ${fmt(result.subtotalPaisa)}</span><span>Discount Rs. ${fmt(result.discountPaisa)}</span></p>` : ''}
                <p class="idk-words">${amountInWords(result.grandTotalPaisa)}</p>`
            : html`<p class="note note-error">${calcError}</p>`
        }
        ${state.busy ? html`<p class="note idk-saving">Saving…</p>` : ''}
        ${state.error ? html`<p class="note note-error" role="alert">${state.error}</p>` : ''}
      </div>
      ${
        state.saved
          ? html`<div class="idk-btns">
              <button class="btn btn-primary" data-act="print">Print invoice</button><button class="btn" data-act="new">New invoice</button>
            </div>`
          : ''
      }`;
  }
  function drawRegister() {
    const box = el.querySelector('#id-total-preview');
    if (box) render(box, registerView());
    for (const [i, l] of state.lines.entries()) {
      const out = el.querySelector(`[data-line-total="${i}"]`);
      if (out) out.textContent = lineFigure(l);
    }
  }
  function draw() {
    const best = state.businessId === 'best-choice-store';
    render(
      el,
      html`<div class="idk">
        ${hero({ label: 'Invoice Desk', title: 'New Invoice', sub: 'Choose the business, enter the invoice number exactly as printed, and review before saving.' })}
        <div class="idk-create">
          <div class="idk-main">
            <section class="card">
              ${businessSegments(state.businessId)}
              ${
                state.pendingBusiness
                  ? html`<div class="idk-confirm note-info" role="group" aria-label="Change business">
                      <p>
                        Switch to ${NAMES[state.pendingBusiness]}? The items and receipt fields you typed will be cleared. The invoice
                        number and date stay.
                      </p>
                      <div class="actions">
                        <button class="btn btn-primary" data-act="switch-business">Switch to ${NAMES[state.pendingBusiness]}</button
                        ><button class="btn" data-act="keep-business">Keep ${NAMES[state.businessId]}</button>
                      </div>
                    </div>`
                  : ''
              }
              <div class="idk-fields">
                <label class="field"
                  ><span>Invoice number (keeps leading zeros)</span
                  ><input id="invoice-number" maxlength="120" value="${state.invoiceNumber}" autocomplete="off"
                /></label>
                <label class="field"><span>Invoice date</span><input id="invoice-date" type="date" value="${state.invoiceDate}" /></label>
              </div>
            </section>
            <section class="card">
              <div class="idk-head">
                <h2>Items</h2>
                <button class="btn btn-sm" data-act="add">Add item</button>
              </div>
              ${state.lines.map(
                (line, i) =>
                  html`<div class="idk-line" data-line="${i}">
                    <label class="field idk-desc"
                      ><span>Description</span
                      ><input data-field="description" value="${line.description}" list="id-products" autocomplete="off"
                    /></label>
                    <label class="field idk-qty"
                      ><span>Qty</span><input data-field="quantity" inputmode="decimal" value="${line.quantity}"
                    /></label>
                    <label class="field idk-price"
                      ><span>Unit price</span><input data-field="unitPrice" inputmode="decimal" value="${line.unitPrice}"
                    /></label>
                    <div class="idk-ltot">
                      <span class="idk-cap">Line total</span><span class="idk-fig" data-line-total="${i}">${lineFigure(line)}</span>
                    </div>
                    <button class="btn btn-sm idk-remove" data-act="remove" data-index="${i}" ${state.lines.length === 1 ? 'disabled' : ''}>
                      Remove
                    </button>
                  </div>`,
              )}
              <datalist id="id-products">${state.products.map((p) => html`<option value="${p.name}"></option>`)}</datalist>
            </section>
            ${
              best
                ? html`<section class="card">
                    <label class="field"
                      ><span>Discount (PKR)</span><input id="discount" inputmode="decimal" value="${state.discount}"
                    /></label>
                  </section>`
                : ''
            }
            <section class="card">
              <h2>Receipt fields</h2>
              <div class="idk-fields">
                ${state.businessId !== 'best-choice-store' ? html`<label class="field"><span>Cash received</span><input id="cash" inputmode="decimal" value="${state.cash}" /></label><label class="field"><span>Change</span><input id="change" inputmode="decimal" value="${state.change}" /></label>` : html`<label class="field"><span>Customer</span><input id="customer" value="${state.customer}" /></label><label class="field"><span>Shift</span><input id="shift" value="${state.shift}" /></label>`}
                ${state.businessId === 'safari-book-land' ? html`<label class="field"><span>Cashier</span><input id="cashier" value="${state.cashier}" /></label><label class="field"><span>Time</span><input id="time" value="${state.time}" placeholder="16:35:22 PM" /></label>` : ''}
                ${state.businessId === 'bs-mart' ? html`<label class="field"><span>Cashier</span><input id="cashier" value="${state.cashier}" /></label><label class="field"><span>Shift</span><input id="shift" value="${state.shift}" /></label><label class="field"><span>Time</span><input id="time" value="${state.time}" placeholder="16:45:40 PM" /></label>` : ''}
                ${best ? html`<label class="field"><span>Time</span><input id="time" value="${state.time}" placeholder="17:42:15 PM" /></label>` : ''}
              </div>
            </section>
          </div>
          <div class="idk-rail">
            <section class="idk-register" id="id-total-preview" aria-label="Invoice total" aria-live="polite">${registerView()}</section>
            ${
              state.saved
                ? html`<section class="card idk-saved">
                    <h2 id="idk-saved-h" tabindex="-1">Invoice saved</h2>
                    <p class="muted small">Internal record: ${state.saved.id}</p>
                    <div id="id-preview"></div>
                  </section>`
                : ''
            }
          </div>
        </div>
      </div>`,
    );
    if (state.saved) render(el.querySelector('#id-preview'), renderInvoice(state.saved));
  }
  el.addEventListener('input', (e) => {
    const t = e.target;
    if (t.closest('[data-line]')) {
      const i = Number(t.closest('[data-line]').dataset.line);
      if (t.dataset.field) {
        state.lines[i][t.dataset.field] = t.value;
        if (t.dataset.field === 'description') state.lines[i].productId = '';
      }
    } else if (t.id === 'invoice-number') state.invoiceNumber = t.value;
    else if (t.id === 'invoice-date') state.invoiceDate = t.value;
    else if (t.id === 'discount') state.discount = t.value;
    else if (t.id === 'cash') state.cash = t.value;
    else if (t.id === 'change') state.change = t.value;
    else if (t.id === 'cashier') state.cashier = t.value;
    else if (t.id === 'customer') state.customer = t.value;
    else if (t.id === 'shift') state.shift = t.value;
    else if (t.id === 'time') state.time = t.value;
    else return;
    state.saved = null;
    state.error = '';
    state.pendingBusiness = '';
    state.key = crypto.randomUUID();
    el.querySelector('.idk-saved')?.remove();
    el.querySelector('.idk-confirm')?.remove();
    drawRegister();
  });
  async function switchBusiness(id) {
    state.businessId = id;
    state.pendingBusiness = '';
    state.lines = [blankLine()];
    state.discount = '0.00';
    state.cash = '';
    state.change = '';
    state.cashier = '';
    state.customer = '';
    state.shift = '';
    state.time = '';
    state.saved = null;
    state.error = '';
    state.key = crypto.randomUUID();
    await loadProducts();
    draw();
  }
  el.addEventListener('change', async (e) => {
    if (e.target.name === 'business') {
      const next = e.target.value;
      if (next === state.businessId) return;
      if (hasTyped()) {
        // Ask first: the radio snaps back on the redraw and nothing is cleared until the person agrees.
        state.pendingBusiness = next;
        draw();
        el.querySelector('[data-act="keep-business"]')?.focus();
      } else await switchBusiness(next);
    }
    if (e.target.matches('[data-field="description"]')) {
      const line = e.target.closest('[data-line]');
      const i = Number(line.dataset.line);
      const p = state.products.find((x) => x.name.toLowerCase() === e.target.value.trim().toLowerCase());
      if (p) {
        state.lines[i].productId = p.id;
        state.lines[i].unitPrice = Number(p.suggested_price).toFixed(2);
        draw();
      }
    }
  });
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    // aria-disabled keeps the button focusable, so a guard stands in for the native disabled attribute.
    if (b.getAttribute('aria-disabled') === 'true') return;
    if (b.dataset.act === 'add') {
      state.lines.push(blankLine());
      state.saved = null;
      state.key = crypto.randomUUID();
      draw();
    }
    if (b.dataset.act === 'remove') {
      state.lines.splice(Number(b.dataset.index), 1);
      state.saved = null;
      state.key = crypto.randomUUID();
      draw();
    }
    if (b.dataset.act === 'switch-business') await switchBusiness(state.pendingBusiness);
    if (b.dataset.act === 'keep-business') {
      state.pendingBusiness = '';
      draw();
      el.querySelector('input[name="business"]:checked')?.focus();
    }
    if (b.dataset.act === 'new') {
      state.invoiceNumber = '';
      state.lines = [blankLine()];
      state.discount = '0.00';
      state.cash = '';
      state.change = '';
      state.cashier = '';
      state.customer = '';
      state.shift = '';
      state.time = '';
      state.saved = null;
      state.key = crypto.randomUUID();
      draw();
      el.querySelector('#invoice-number')?.focus();
    }
    if (b.dataset.act === 'print') {
      printSaved();
    }
    if (b.dataset.act === 'save') await save();
  });
  function printSaved() {
    printInvoice(state.saved);
  }
  async function save() {
    if (state.busy) return;
    const errors = validateInvoiceHeader(header());
    for (const [i, line] of state.lines.entries())
      Object.assign(errors, Object.fromEntries(Object.entries(validateLine(line)).map(([k, v]) => [`line${i}.${k}`, v])));
    let result;
    try {
      result = totals();
    } catch (e) {
      state.error = e.message;
      draw();
      return;
    }
    if (Object.keys(errors).length) {
      state.error = Object.values(errors)[0];
      draw();
      return;
    }
    state.busy = true;
    state.error = '';
    draw();
    const template = templateForBusiness(state.businessId);
    const payload = {
      business_id: state.businessId,
      invoice_number: state.invoiceNumber,
      invoice_date: state.invoiceDate,
      template_id: template.id,
      template_version: template.version,
      amount_words: amountInWords(result.grandTotalPaisa),
      discount: fmt(result.discountPaisa),
      printed_fields: {
        cash: state.cash,
        change: state.change,
        cashier: state.cashier,
        customer: state.customer,
        shift: state.shift,
        time: state.time,
      },
    };
    const lines = result.lines.map((l) => ({
      product_id: state.lines[result.lines.indexOf(l)]?.productId || null,
      description: l.description.trim(),
      quantity: String(l.quantity),
      unit_price: fmt(l.unitPricePaisa),
    }));
    try {
      const { data, error } = await api.saveInvoice(payload, lines, state.key);
      if (error) throw error;
      const saved = await api.getInvoice(data);
      state.saved = saved;
      state.busy = false;
      draw();
      el.querySelector('#idk-saved-h')?.focus();
    } catch (e) {
      state.busy = false;
      state.error = escErr(e);
      draw();
    }
  }
  await loadProducts();
  draw();
}
