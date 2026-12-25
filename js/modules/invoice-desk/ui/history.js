import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { shortDate, money } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { renderInvoice } from './renderers.js';
import { printInvoice } from './print.js';
import { NAMES, statusWord } from './parts.js';

const PAGE = 100;
export async function mount(el) {
  const state = { businessId: '', from: '', to: '', search: '', rows: [], offset: 0, selected: null, error: '' };
  render(
    el,
    html`<div class="idk">
      <div class="card"><p class="muted">Loading invoice history…</p></div>
    </div>`,
  );
  async function load(toTop = false) {
    state.error = '';
    try {
      state.rows = await api.listInvoices({
        businessId: state.businessId || null,
        from: state.from || null,
        to: state.to || null,
        search: state.search,
        offset: state.offset,
        limit: PAGE,
      });
    } catch (e) {
      state.error = e.message || 'Could not load history.';
      state.rows = [];
    }
    draw();
    // A new page starts at its first row, not wherever the pager button was.
    if (toTop) el.querySelector('#idk-list-h')?.scrollIntoView?.();
  }
  const filtered = () => Boolean(state.businessId || state.from || state.to || state.search.trim());
  const range = () => (state.rows.length ? `${state.offset + 1} to ${state.offset + state.rows.length}` : '');
  const pager = () =>
    html`<div class="idk-pager" ${state.offset === 0 && state.rows.length < PAGE ? 'hidden' : ''}>
      <button class="btn" data-act="prev" aria-disabled="${state.offset === 0 ? 'true' : 'false'}">Previous</button>
      <span class="idk-range">${range()}</span>
      <button class="btn" data-act="next" aria-disabled="${state.rows.length < PAGE ? 'true' : 'false'}">Next</button>
    </div>`;
  function draw() {
    const sel = state.selected;
    render(
      el,
      html`<div class="idk">
        ${hero({ title: 'History', sub: 'Search saved invoices and reopen their original template snapshot.' })}
        <form class="card idk-find" role="search" aria-label="Find an invoice">
          <div class="idk-findrow">
            <label class="field"
              ><span>Invoice number</span
              ><input
                id="search"
                type="search"
                enterkeyhint="search"
                value="${state.search}"
                placeholder="Exact or partial number"
                autocomplete="off"
            /></label>
            <button class="btn btn-primary" type="submit" data-act="search">Search</button>
          </div>
          <div class="idk-fields3">
            <label class="field"
              ><span>Business</span
              ><select id="business">
                <option value="">All businesses</option>
                ${Object.entries(NAMES).map(([k, v]) => html`<option value="${k}" ${state.businessId === k ? 'selected' : ''}>${v}</option>`)}
              </select></label
            >
            <label class="field"><span>From</span><input id="from" type="date" value="${state.from}" /></label>
            <label class="field"><span>To</span><input id="to" type="date" value="${state.to}" /></label>
          </div>
        </form>
        ${state.error ? html`<p class="note note-error" role="alert">${state.error}</p>` : ''}
        <div class="idk-hbody">
          <section class="card idk-hlistcol">
            <h2 id="idk-list-h" tabindex="-1">Saved invoices (${state.rows.length})</h2>
            ${pager()}
            ${
              state.rows.length
                ? html`<ul class="idk-hlist" aria-labelledby="idk-list-h">
                      ${state.rows.map(
                        (r) =>
                          html`<li>
                            <button
                              class="idk-hrow"
                              data-act="open"
                              data-id="${r.id}"
                              aria-current="${sel?.id === r.id ? 'true' : 'false'}"
                            >
                              <span class="idk-hnum">#${r.invoice_number}</span>
                              <span class="idk-htotal">Rs. ${money(r.grand_total, { decimals: true })}</span>
                              <span class="idk-hmeta"
                                ><span>${NAMES[r.business_id] ?? r.business_id}</span
                                ><span class="idk-hdate">${shortDate(r.invoice_date)}</span></span
                              >
                              ${sel?.id === r.id ? statusWord('open', '▸', 'Viewing') : html`<span class="idk-go" aria-hidden="true">›</span>`}
                            </button>
                          </li>`,
                      )}
                    </ul>
                    ${state.rows.length > 10 ? pager() : ''}`
                : html`<p class="muted">No invoices match these filters.</p>
                    ${filtered() ? html`<div class="actions"><button class="btn" data-act="clear">Clear filters</button></div>` : ''}`
            }
          </section>
          ${
            sel
              ? html`<section class="card idk-preview" aria-labelledby="idk-preview-h">
                  <div class="idk-head">
                    <h2 id="idk-preview-h" tabindex="-1">Historical invoice</h2>
                    <button class="btn btn-sm" data-act="close">Close</button>
                  </div>
                  <p class="muted small">
                    ${NAMES[sel.business_id] ?? sel.business_id} #${sel.invoice_number}, saved on template ${sel.template_id} version
                    ${sel.template_version}
                  </p>
                  <div class="actions"><button class="btn btn-primary" data-act="print">Print saved snapshot</button></div>
                  <div id="id-history-preview"></div>
                  <div class="actions"><button class="btn" data-act="close">Close</button></div>
                </section>`
              : ''
          }
        </div>
      </div>`,
    );
    if (sel) render(el.querySelector('#id-history-preview'), renderInvoice(sel));
  }
  el.addEventListener('change', (e) => {
    if (e.target.id === 'business') state.businessId = e.target.value;
    else if (e.target.id === 'from') state.from = e.target.value;
    else if (e.target.id === 'to') state.to = e.target.value;
  });
  el.addEventListener('input', (e) => {
    if (e.target.id === 'search') state.search = e.target.value;
  });
  // Enter in the number box, or the Search button, both end up here.
  el.addEventListener('submit', (e) => {
    e.preventDefault();
    state.offset = 0;
    load();
  });
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    // aria-disabled keeps the pressed pager button focusable, so a guard stands in for the native attribute.
    if (b.getAttribute('aria-disabled') === 'true') return;
    if (b.dataset.act === 'prev') {
      state.offset = Math.max(0, state.offset - PAGE);
      return load(true);
    }
    if (b.dataset.act === 'next' && state.rows.length === PAGE) {
      state.offset += PAGE;
      return load(true);
    }
    if (b.dataset.act === 'clear') {
      Object.assign(state, { businessId: '', from: '', to: '', search: '', offset: 0 });
      return load();
    }
    if (b.dataset.act === 'close') {
      const id = state.selected?.id;
      state.selected = null;
      draw();
      // Back to the row it came from, with the search and page untouched.
      el.querySelector(`[data-act="open"][data-id="${id}"]`)?.focus();
      return;
    }
    if (b.dataset.act === 'open') {
      try {
        state.selected = await api.getInvoice(b.dataset.id);
        state.error = '';
        draw();
        el.querySelector('#idk-preview-h')?.focus();
      } catch (err) {
        state.error = err.message || 'Could not open invoice.';
        draw();
      }
    }
    if (b.dataset.act === 'print' && state.selected) {
      printInvoice(state.selected);
    }
  });
  await load();
}
