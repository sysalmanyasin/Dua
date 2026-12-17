import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import * as api from '../data/api.js';
import { businessSegments, statusWord } from './parts.js';

export async function mount(el) {
  const s = {
    businessId: 'bs-mart',
    rows: [],
    name: '',
    price: '0.00',
    editing: null,
    editingActive: true,
    error: '',
    listError: '',
    busy: false,
    key: crypto.randomUUID(),
  };
  async function load() {
    try {
      s.rows = await api.listProducts(s.businessId, { includeInactive: true });
      s.listError = '';
    } catch (e) {
      s.listError = e.message || 'Could not load products.';
      s.rows = [];
    }
    draw();
  }
  function draw() {
    render(
      el,
      html`<div class="idk">
        ${hero({ label: 'Invoice Desk', title: 'Products', sub: 'Suggestions and default prices are kept separately for each business.' })}
        <section class="card">${businessSegments(s.businessId, 'Products for')}</section>
        <section class="card idk-pform">
          <h2>${s.editing ? 'Edit product' : 'Add product'}</h2>
          <div class="idk-fields">
            <label class="field"><span>Product name</span><input id="name" maxlength="240" value="${s.name}" /></label>
            <label class="field"><span>Suggested unit price (PKR)</span><input id="price" inputmode="decimal" value="${s.price}" /></label>
          </div>
          ${s.editing && !s.editingActive ? html`<p class="note-info idk-react">This product is inactive. Saving it makes it active again.</p>` : ''}
          ${s.error ? html`<p class="note note-error" role="alert">${s.error}</p>` : ''}
          <div class="actions">
            <button class="btn btn-primary" data-act="save" aria-disabled="${s.busy ? 'true' : 'false'}">Save product</button
            ><button class="btn" data-act="clear">${s.editing ? 'Cancel edit' : 'Clear'}</button>
          </div>
        </section>
        <section class="card">
          <h2 id="idk-plist-h">Products (${s.rows.length})</h2>
          ${s.listError ? html`<p class="note note-error" role="alert">${s.listError}</p>` : ''}
          ${
            s.rows.length
              ? html`<ul class="idk-plist" aria-labelledby="idk-plist-h">
                  ${s.rows.map(
                    (p) =>
                      html`<li class="idk-prow ${p.active ? '' : 'is-inactive'}">
                        <span class="idk-pname">${p.name}</span>
                        <span class="idk-pprice">Rs. ${Number(p.suggested_price).toFixed(2)}</span>
                        ${p.active ? statusWord('ok', '✓', 'Active') : statusWord('', '–', 'Inactive')}
                        <span class="actions">
                          <button class="btn btn-sm" data-act="edit" data-id="${p.id}">Edit</button
                          ><button class="btn btn-sm" data-act="toggle" data-id="${p.id}">${p.active ? 'Deactivate' : 'Activate'}</button>
                        </span>
                      </li>`,
                  )}
                </ul>`
              : html`<p class="muted">No products yet for this business. Add the first one above.</p>`
          }
        </section>
      </div>`,
    );
  }
  el.addEventListener('change', async (e) => {
    if (e.target.name === 'business') {
      s.businessId = e.target.value;
      s.editing = null;
      s.name = '';
      s.price = '0.00';
      s.key = crypto.randomUUID();
      s.busy = false;
      await load();
    }
  });
  el.addEventListener('input', (e) => {
    if (e.target.id === 'name') {
      s.name = e.target.value;
      s.key = crypto.randomUUID();
    }
    if (e.target.id === 'price') {
      s.price = e.target.value;
      s.key = crypto.randomUUID();
    }
  });
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.getAttribute('aria-disabled') === 'true') return;
    if (b.dataset.act === 'clear') {
      s.editing = null;
      s.editingActive = true;
      s.error = '';
      s.name = '';
      s.price = '0.00';
      s.key = crypto.randomUUID();
      draw();
    }
    if (b.dataset.act === 'edit') {
      const p = s.rows.find((x) => x.id === b.dataset.id);
      if (p) {
        s.editing = p.id;
        s.editingActive = p.active;
        s.error = '';
        s.name = p.name;
        s.price = Number(p.suggested_price).toFixed(2);
        s.key = crypto.randomUUID();
        draw();
        el.querySelector('#name')?.focus(); // the form is above the list, so bring the person to it
      }
    }
    if (b.dataset.act === 'save') {
      if (s.busy) return;
      s.error = '';
      if (!s.name.trim() || !/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(s.price)) {
        s.error = 'Enter a product name and valid non-negative price.';
        return draw();
      }
      s.busy = true;
      draw();
      try {
        const { error } = await api.saveProduct(
          { id: s.editing, business_id: s.businessId, name: s.name.trim(), suggested_price: s.price, active: true },
          s.key,
        );
        if (error) throw error;
        s.error = '';
        s.editing = null;
        s.editingActive = true;
        s.name = '';
        s.price = '0.00';
        s.key = crypto.randomUUID();
        s.busy = false;
        await load();
        el.querySelector('#name')?.focus(); // ready for the next product
      } catch (err) {
        s.error = err.message || 'Could not save product.';
        s.busy = false;
        draw();
      }
    }
    if (b.dataset.act === 'toggle') {
      const p = s.rows.find((x) => x.id === b.dataset.id);
      if (!p || s.toggling) return;
      s.toggling = true; // a second tap while the first is in flight would flip the product straight back
      try {
        const { error } = await api.saveProduct(
          { id: p.id, business_id: s.businessId, name: p.name, suggested_price: p.suggested_price, active: !p.active },
          crypto.randomUUID(),
        );
        if (error) throw error;
        await load();
        // The button changes its word (Deactivate to Activate), so find it again by the product.
        el.querySelector(`[data-act="toggle"][data-id="${p.id}"]`)?.focus();
      } catch (err) {
        s.listError = err.message || 'Could not update product.';
        draw();
      } finally {
        s.toggling = false;
      }
    }
  });
  await load();
}
