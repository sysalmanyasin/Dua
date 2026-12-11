// Overview: find a product and see its stock. Everything here reads the copy kept on this phone, so typing is instant
// and costs no data. The copy is refreshed when this screen opens, when the tab returns after 15 minutes, and on "Refresh".
import { hero } from '../../../shared/ui.js';
import { html, render } from '../../../shared/html.js';
import { localMirror, refreshOnReturn, syncFor } from '../data/local.js';
import { joinProducts } from '../domain/join.js';
import { filterAndRank, SEARCH_FIELDS } from '../../../shared/search.js';
import { downRound } from '../domain/stockMath.js';
import { clock, qty, rs, rsClass, unitPrice } from './fmt.js';
import { emptyCard, errorCard, loadingCard, productRow } from './parts.js';

const PAGE = 100; // rows shown at once; "Show more" adds another page

export async function mount(el, { ctx }) {
  const canSales = ctx.permissions.includes('inventory.view');
  const mirror = localMirror();
  let products = [];
  let meta = null;
  let query = '';
  let shown = PAGE;
  let busy = false;
  let note = ''; // 'offline' | error text | ''

  render(el, loadingCard('Opening the product list…'));
  await mirror.forgetIfNotMine(ctx.user_id); // a copy left by someone else on this phone is removed before anything is shown

  const readLocal = async () => {
    const r = await mirror.read();
    meta = r.meta;
    products = joinProducts(r.stock, r.sales);
  };

  async function refresh() {
    if (busy) return;
    busy = true;
    note = '';
    drawStatus();
    try {
      const r = await syncFor(ctx);
      if (r.status === 'offline') note = 'offline';
      await readLocal();
    } catch (e) {
      note = e?.code === '42501' ? 'You no longer have access to the product list.' : 'Could not refresh. Showing the copy on this phone.';
      await readLocal();
    }
    busy = false;
    drawStatus();
    drawMenu();
    drawResults();
  }

  // links to the other Inventory screens this person may open
  function menu() {
    const perms = new Set(ctx.permissions);
    const items = [
      ['inventory.view', '#/inventory/ledger', 'Stock Ledger', 'Never sold, dead stock, excess'],
      ['inventory.view', '#/inventory/reorder', 'Reorder', 'What to buy'],
      ['inventory.view', '#/inventory/excess', 'Excess Working', 'Whole packs you do not need'],
      ['inventory.view', '#/inventory/health', 'Health', 'Where the stock stands'],
      ['inventory.view', '#/inventory/deactivated', 'Deactivated', 'Products the stock file no longer lists'],
      ['inventory.sync', '#/inventory/sync', 'Sync', 'Update the stock data now'],
    ].filter(([perm]) => perms.has(perm));
    return items.length
      ? html`<nav class="inv-menu" aria-label="Inventory reports">
          ${items.map(([, href, title, sub]) => html`<a href="${href}"><strong>${title}</strong><span>${sub}</span></a>`)}
        </nav>`
      : html``;
  }

  function skeleton() {
    render(
      el,
      html`${hero({ title: 'Overview', sub: 'Find a product and see its stock' })}
        <section class="card inv-register"><div id="inv-status"></div></section>
        <section class="card inv-top">
          <label class="field">
            <span>Search</span>
            <input
              id="inv-q"
              type="search"
              inputmode="search"
              autocomplete="off"
              autocapitalize="none"
              spellcheck="false"
              placeholder="Name, code, generic, company or supplier"
              value="${query}"
            />
          </label>
        </section>
        <div id="inv-menu"></div>
        <div id="inv-results"></div>`,
    );
  }

  // the links, and the stock worth in the top card, give way to the results while a search is typed
  function drawMenu() {
    const searching = !!query.trim();
    el.querySelector('.inv-register')?.classList.toggle('is-searching', searching);
    const box = el.querySelector('#inv-menu');
    if (box) render(box, searching ? html`` : menu());
  }

  function drawStatus() {
    const box = el.querySelector('#inv-status');
    if (!box) return;
    const count = products.length;
    // no sum is written when there is nothing to sum: a ₨ 0 under "No products yet" would look like a real figure
    const value = canSales && products.length ? products.reduce((s, p) => s + (p.qty > 0 ? p.qty * p.price : 0), 0) : null;
    render(
      box,
      html`<div class="inv-status">
          <div class="inv-status-text">
            <strong>${count ? `${qty(count)} products` : 'No products yet'}</strong>
            ${meta?.syncedAt ? html`<span class="muted">as of ${clock(meta.syncedAt)}</span>` : ''}
          </div>
          <button type="button" class="btn btn-sm" data-act="refresh" ${busy ? 'disabled' : ''}>${busy ? 'Updating…' : 'Refresh'}</button>
        </div>
        ${
          value === null
            ? ''
            : html`<span class="ledger-total-label">Stock worth</span>
                <div class="ledger-total ${rsClass(value)}">${rs(value)}</div>`
        }
        ${note === 'offline' ? html`<p class="note note-info" role="status">Offline. Showing the copy from ${meta?.syncedAt ? clock(meta.syncedAt) : 'earlier'}.</p>` : ''}
        ${note && note !== 'offline' ? html`<p class="note note-error" role="status">${note}</p>` : ''}`,
    );
  }

  function row(p) {
    const { packs, loose } = downRound(p.qty, p.pack);
    // a pack breakdown is only shown when the pack size is real (INV-18); otherwise say so rather than guess
    const packText =
      p.packValid === false
        ? 'pack size unknown'
        : p.pack > 1 && p.qty > 0
          ? `${qty(packs)} pack${packs === 1 ? '' : 's'}${loose ? ` + ${qty(loose)}` : ''} (pack of ${qty(p.pack)})`
          : '';
    return productRow({
      code: p.code,
      name: p.name,
      meta: [p.code, p.company, p.supplier],
      facts: [`${unitPrice(p.price)} each`, packText, canSales ? `Sold ${qty(p.n30 ?? 0)} in 30 days, ${qty(p.n90 ?? 0)} in 90 days` : ''],
      figure: qty(p.qty),
      figureNote: 'in stock',
      figureClass: p.qty < 0 ? 'neg' : p.qty === 0 ? 'zero' : '',
    });
  }

  function drawResults() {
    const box = el.querySelector('#inv-results');
    if (!box) return;
    if (!products.length) {
      render(box, meta === null && !busy ? emptyCard('No stock data has been synced yet. Check back after the next hourly sync.') : html``);
      return;
    }
    const q = query.trim();
    if (!q) {
      render(box, html`<p class="muted inv-hint">Type a name, code, generic, company or supplier to see stock.</p>`);
      return;
    }
    const found = filterAndRank(products, q, SEARCH_FIELDS);
    const list = found.slice(0, shown);
    render(
      box,
      found.length
        ? html`<p class="muted inv-hint">
              ${qty(found.length)} found${found.length > list.length ? `, showing the best ${qty(list.length)}` : ''}
            </p>
            <ul class="inv-list">
              ${list.map(row)}
            </ul>
            ${found.length > list.length ? html`<button type="button" class="btn" data-act="more">Show more</button>` : ''}`
        : html`<p class="muted inv-hint">Nothing matches “${q}”.</p>`,
    );
  }

  el.addEventListener('input', (e) => {
    if (e.target.id !== 'inv-q') return;
    query = e.target.value;
    shown = PAGE;
    drawMenu();
    drawResults();
  });
  el.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'refresh') refresh();
    if (act === 'more') {
      shown += PAGE;
      drawResults();
    }
  });
  const stopReturn = refreshOnReturn(ctx, {
    alive: () => el.isConnected,
    onUpdated: async () => {
      await readLocal();
      drawStatus();
      drawMenu();
      drawResults();
    },
  });

  // First paint: whatever is already on the phone, then bring it up to date.
  try {
    await readLocal();
  } catch {
    render(el, errorCard('the product list'));
    return stopReturn;
  }
  skeleton();
  drawStatus();
  drawMenu();
  drawResults();
  await refresh();
  return stopReturn; // the shell calls this when the person leaves the page
}
