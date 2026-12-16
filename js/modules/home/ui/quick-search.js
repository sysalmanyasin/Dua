// Home: Quick product search. Type a name, generic, code, company or supplier and the best matches appear at once; tap one for its details.
// It reads the one product copy Inventory keeps on this phone (js/modules/inventory/data/local.js) and ranks with the shared
// product search (js/shared/search.js), so there is no second database or second search. Home starts it only for people who hold inventory.search.
import { html, render } from '../../../shared/html.js';
import { money } from '../../../shared/format.js';
import { localMirror, refreshOnReturn, syncFor, wipeOnSignOut } from '../../inventory/data/local.js';
import { isStale } from '../../inventory/data/mirror.js';
import { joinProducts } from '../../inventory/domain/join.js';
import { canQuickSearch, productDetails, quickSearch } from '../domain/quickSearch.js';

const qty = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const dayFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric' });
const day = (str) => {
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? '' : dayFmt.format(d);
};
const clock = (iso) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hour12: true })
    .format(new Date(iso))
    .toLowerCase();

export function startQuickSearch({ host, ctx }) {
  const perms = Array.isArray(ctx?.permissions) ? ctx.permissions : [];
  if (!host || !canQuickSearch(perms)) return null; // no permission: nothing is drawn, nothing is read, nothing is downloaded

  const mirror = localMirror();
  let products = [];
  let meta = null;
  let query = '';
  let picked = null; // code of the product whose details are open
  let busy = false;
  let note = ''; // 'offline' | message | ''
  let denied = false;
  const alive = () => host.isConnected;
  const $ = (sel) => host.querySelector(sel);

  render(
    host,
    html`<section class="home-section qs" aria-label="Quick product search">
      <div class="home-section-head">
        <h2>Find a product</h2>
        <a class="home-text-link" href="#/inventory">Open Inventory</a>
      </div>
      <div class="qs-box">
        <label class="sr-only" for="qs-q">Search products by name, generic, code, company or supplier</label>
        <input
          id="qs-q"
          class="qs-input"
          type="search"
          inputmode="search"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          placeholder="Search name, generic, code, company or supplier"
          aria-controls="qs-out"
        />
      </div>
      <div id="qs-status" class="qs-status" role="status" aria-live="polite"></div>
      <div id="qs-out"></div>
    </section>`,
  );

  const readLocal = async () => {
    const r = await mirror.read();
    meta = r.meta;
    products = joinProducts(r.stock, r.sales);
  };

  function drawStatus() {
    const box = $('#qs-status');
    if (!box) return;
    const asOf = meta?.syncedAt ? ` · as of ${clock(meta.syncedAt)}` : '';
    render(
      box,
      denied
        ? html`<span class="note note-error">You no longer have access to the product list.</span>`
        : html`<span class="muted"
              >${busy ? 'Updating products…' : products.length ? `${qty(products.length)} products${asOf}` : 'No product list on this phone yet'}</span
            >
            ${note === 'offline' ? html`<span class="muted"> · offline, using the saved copy</span>` : ''}
            ${note && note !== 'offline' ? html`<span class="note note-error">${note}</span>` : ''}
            <button class="btn btn-sm" type="button" data-qs-refresh ${busy ? 'disabled' : ''}>Refresh</button>`,
    );
  }

  function detailCard(d) {
    const line = (label, value) =>
      value
        ? html`<div class="qs-fact">
            <dt>${label}</dt>
            <dd>${value}</dd>
          </div>`
        : '';
    return html`<article class="card qs-detail" aria-label="Product details">
      <div class="qs-detail-head">
        <div>
          <h3>${d.name}</h3>
          <span class="muted">${d.code}</span>
        </div>
        <button class="btn btn-sm" type="button" data-qs-close>Close</button>
      </div>
      <div class="qs-figures">
        <div class="qs-figure ${d.qty < 0 ? 'neg' : d.qty === 0 ? 'zero' : ''}"><b>${qty(d.qty)}</b><span>in stock</span></div>
        <div class="qs-figure"><b>${money(d.price, { decimals: !Number.isInteger(Number(d.price)) })}</b><span>retail price</span></div>
      </div>
      <dl class="qs-facts">${line('Generic', d.generic)}${line('Company', d.company)}${line('Supplier', d.supplier)}</dl>
      ${
        d.sales
          ? html`<dl class="qs-facts qs-sales" aria-label="Sales">
              <div class="qs-fact">
                <dt>Sold, last 30 days</dt>
                <dd>${qty(d.sales.n30)}</dd>
              </div>
              <div class="qs-fact">
                <dt>Sold, last 90 days</dt>
                <dd>${qty(d.sales.n90)}</dd>
              </div>
              ${
                d.sales.lastSold && day(d.sales.lastSold)
                  ? html`<div class="qs-fact">
                      <dt>Last sold</dt>
                      <dd>${day(d.sales.lastSold)}</dd>
                    </div>`
                  : ''
              }
            </dl>`
          : ''
      }
    </article>`;
  }

  function drawResults() {
    const out = $('#qs-out');
    if (!out) return;
    if (denied) return render(out, html``);

    const open = picked === null ? null : products.find((p) => p.code === picked);
    if (picked !== null && !open) picked = null; // the product left the list during a refresh
    if (open) return render(out, detailCard(productDetails(open, perms)));

    const q = query.trim();
    if (!q) return render(out, html``);
    if (!products.length) {
      return render(
        out,
        html`<p class="home-empty">${busy ? '' : 'The product list has not been downloaded yet. Check back after the next sync.'}</p>`,
      );
    }
    const { total, items } = quickSearch(products, q);
    render(
      out,
      items.length
        ? html`<ul class="qs-list">
              ${items.map(
                (p) =>
                  html`<li>
                    <button type="button" class="qs-item" data-qs-pick="${p.code}">
                      <span class="qs-item-main">
                        <strong>${p.name}</strong>
                        <span class="muted">${p.code}${p.company ? ` · ${p.company}` : ''}</span>
                      </span>
                      <span class="qs-item-qty ${p.qty < 0 ? 'neg' : p.qty === 0 ? 'zero' : ''}"
                        ><b>${qty(p.qty)}</b><span>in stock</span></span
                      >
                    </button>
                  </li>`,
              )}
            </ul>
            ${total > items.length ? html`<p class="bi-small">${qty(total)} match. <a href="#/inventory">See them all in Inventory</a></p>` : ''}`
        : html`<p class="home-empty">Nothing matches “${q}”.</p>`,
    );
  }

  const redraw = () => {
    drawStatus();
    drawResults();
  };

  async function refresh({ onlyIfStale = false } = {}) {
    if (busy || denied) return;
    if (onlyIfStale && !isStale(await mirror.meta())) return; // Home opens often; the copy is only brought up to date when it is old
    busy = true;
    note = '';
    drawStatus();
    try {
      const r = await syncFor(ctx);
      if (r.status === 'offline') note = 'offline';
      await readLocal();
    } catch (e) {
      if (e?.code === '42501') denied = true;
      else note = 'Could not refresh. Using the saved copy.';
      await readLocal().catch(() => {});
    }
    busy = false;
    if (alive()) redraw();
  }

  host.addEventListener('input', (e) => {
    if (e.target.id !== 'qs-q') return;
    query = e.target.value;
    picked = null; // typing again goes back to the matches
    drawResults();
  });
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.target.id !== 'qs-q') return;
    query = '';
    picked = null;
    e.target.value = '';
    drawResults();
  });
  host.addEventListener('click', (e) => {
    const pick = e.target.closest('[data-qs-pick]');
    if (pick) {
      picked = pick.dataset.qsPick;
      drawResults();
      return;
    }
    if (e.target.closest('[data-qs-close]')) {
      picked = null;
      drawResults();
      $('#qs-q')?.focus();
      return;
    }
    if (e.target.closest('[data-qs-refresh]')) refresh();
  });

  wipeOnSignOut();
  refreshOnReturn(ctx, {
    alive,
    onUpdated: async () => {
      await readLocal();
      redraw();
    },
  });

  // Start without holding Home up: show what is already on the phone, then refresh it only if it is old.
  (async () => {
    try {
      await mirror.forgetIfNotMine(ctx.user_id); // a copy left by someone else on this phone is removed before anything is shown
      await readLocal();
    } catch {
      note = 'The saved product list could not be opened.';
    }
    if (alive()) redraw();
    await refresh({ onlyIfStale: true });
  })();

  return { refresh };
}
