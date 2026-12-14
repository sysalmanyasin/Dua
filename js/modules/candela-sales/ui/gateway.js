// Gateway (owner): is the shop computer checking in, how fresh is each feed, and the switches for on-demand reports.
import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { toast } from '../../../shared/toast.js';
import * as api from '../data/api.js';
import { ago, isOnline, visibleDevices } from '../domain/ask.js';
import { errorCard, loadingCard, scrollBox, stamp, statusWord } from './parts.js';

const FEEDS = {
  snapshot: 'Whole upload',
  products: 'Products and stock',
  paymentSummaryLast4Days: 'Sales (cash, card, credit)',
  creditByCustomerLast4Days: 'Credit by customer',
  strLast7Days: 'Stock transfers',
  strLineItemsLast7Days: 'Transfer items',
};
const STALE_FEED_MS = 3 * 60 * 60_000;

// A computer's health, as a word with a mark. The sentence beside it is the detail.
function health(v) {
  if (!v.enabled) return statusWord('attention', '!', 'Disabled');
  if (!v.last_seen_at) return statusWord('bad', '✕', 'Never heard');
  return isOnline(v.last_seen_at) ? statusWord('ok', '✓', 'Online') : statusWord('bad', '✕', 'Offline');
}

// A feed can be both in error and old, so it says both.
function feedWords(s) {
  const stale = s.last_ok_at && Date.now() - Date.parse(s.last_ok_at) > STALE_FEED_MS;
  const words = [];
  if (s.last_error) words.push(statusWord('bad', '✕', 'Error'));
  if (stale) words.push(statusWord('attention', '!', 'Stale'));
  if (!s.last_ok_at) words.push(statusWord('attention', '!', 'Never'));
  return words.length ? words.map((w) => html`${w} `) : html`${statusWord('ok', '✓', 'OK')} `;
}

export async function mount(el) {
  const state = { data: null, readAt: null, error: false, busy: false };

  async function load() {
    try {
      state.data = await api.gatewayOverview();
      state.readAt = new Date().toISOString();
      state.error = false;
    } catch {
      state.error = true;
    }
    paint();
  }

  async function change(action) {
    state.busy = true;
    paint();
    try {
      await action();
    } catch {
      toast('Could not change the switch.', 'error');
    }
    state.busy = false;
    await load();
  }

  const switchButton = (on, key) =>
    html`<button type="button" class="btn btn-sm ${on ? '' : 'btn-primary'}" data-switch="${key}" ${state.busy ? 'disabled' : ''}>
      ${on ? 'Switch off' : 'Switch on'}
    </button>`;

  function paint() {
    const header = hero({ label: 'Candela Sales', title: 'Gateway' });
    const d = state.data;
    if (state.error || !d) {
      render(el, html`<div class="candela-page">${header}${state.error ? errorCard() : loadingCard()}</div>`);
    } else {
      render(
        el,
        html`<div class="candela-page">
          ${header}
          <div class="card">
            <h2>On-demand reports</h2>
            <p>They are <b>${d.on ? 'on' : 'off'}</b>. ${switchButton(d.on, '*')}</p>
            <table class="table">
              <tbody>
                ${d.reports.map(
                  (r) =>
                    html`<tr>
                      <td>${r.title}</td>
                      <td>${r.enabled ? statusWord('ok', '✓', 'On') : statusWord('attention', '–', 'Off')}</td>
                      <td class="candela-act">${switchButton(r.enabled, r.query_id)}</td>
                    </tr>`,
                )}
              </tbody>
            </table>
            <p class="muted small">Switch a report on only after its figures match Candela.</p>
            <p>
              <a class="candela-link" href="#/candela-sales/gateway-guide"
                >Setup and rollback guide (go back to Dropbox, or bring the gateway back)</a
              >
            </p>
          </div>
          <div class="card">
            <h2>Shop computer</h2>
            <p class="muted small">Read at ${stamp(state.readAt)}</p>
            ${
              visibleDevices(d.devices).length
                ? visibleDevices(d.devices).map(
                    (v) =>
                      html`<p class="candela-state note ${v.enabled && isOnline(v.last_seen_at) ? 'note-ok' : 'note-error'}">
                        ${health(v)}
                        <span
                          >${v.name}:
                          ${!v.enabled ? 'disabled' : v.last_seen_at ? `last heard from ${ago(v.last_seen_at)}` : 'never heard from'}</span
                        >
                      </p>`,
                  )
                : html`<p class="muted">No computer is registered.</p>`
            }
          </div>
          <div class="card">
            <h2>Data from Candela</h2>
            ${scrollBox(
              'Data from Candela',
              html`<table class="table">
                <thead>
                  <tr>
                    <th>Feed</th>
                    <th>Last good read</th>
                  </tr>
                </thead>
                <tbody>
                  ${d.datasets.map(
                    (s) =>
                      html`<tr>
                        <td>
                          ${FEEDS[s.dataset] ?? s.dataset}${s.last_mode === 'shadow' ? html` <span class="muted small">(compare only)</span>` : ''}
                        </td>
                        <td>
                          ${feedWords(s)} ${s.last_ok_at ? html`<div>${stamp(s.last_ok_at)} (${ago(s.last_ok_at)})</div>` : ''}
                          ${s.last_error ? html`<div class="neg small">${s.last_error}</div>` : ''}
                        </td>
                      </tr>`,
                  )}
                </tbody>
              </table>`,
              'is-prose',
            )}
          </div>
        </div>`,
      );
      el.querySelectorAll('[data-switch]').forEach((b) =>
        b.addEventListener('click', () => {
          const key = b.dataset.switch;
          const report = d.reports.find((r) => r.query_id === key);
          change(() => (key === '*' ? api.setRequestsOn(!d.on) : api.setReportOn(key, !report.enabled)));
        }),
      );
    }
    el.querySelector('[data-act="retry"]')?.addEventListener('click', load);
  }

  paint();
  await load();
}
