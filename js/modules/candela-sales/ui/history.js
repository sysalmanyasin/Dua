// Every kept day, with date filter and totals. Rows come from the permanent history table.
import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { todayPkt } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { addDays, summarizePayments } from '../domain/summary.js';
import { dayParts, emptyCard, errorCard, loadingCard, scrollBox, signedAmount, statusWord } from './parts.js';

export async function mount(el) {
  const state = { from: addDays(todayPkt(), -29), to: todayPkt(), rows: null, error: false };

  // Only the newest request may draw: an earlier, slower reply would show another range under these dates.
  let draw = 0;

  async function load() {
    const mine = ++draw;
    state.rows = null;
    state.error = false;
    paint();
    let rows = null;
    try {
      rows = await api.paymentDays(state.from || null, state.to || null);
    } catch {
      /* rows stays null: the error card */
    }
    if (mine !== draw) return;
    state.rows = rows;
    state.error = !rows;
    paint();
  }

  function paint() {
    const body = state.error
      ? errorCard()
      : !state.rows
        ? loadingCard()
        : !state.rows.length
          ? emptyCard('No days in this range.')
          : table(state.rows);
    render(
      el,
      html`<div class="candela-page">
        ${hero({ label: 'Candela Sales', title: 'Daily History', sub: 'Every day Candela has sent, kept permanently' })}
        <div class="card">
          <div class="fields">
            <label class="field"><span>From</span><input type="date" data-f="from" value="${state.from}" /></label>
            <label class="field"><span>To</span><input type="date" data-f="to" value="${state.to}" /></label>
          </div>
        </div>
        ${body}
      </div>`,
    );
    el.querySelectorAll('[data-f]').forEach((i) =>
      i.addEventListener('change', () => {
        state[i.dataset.f] = i.value;
        load();
      }),
    );
    el.querySelector('[data-act="retry"]')?.addEventListener('click', load);
  }

  const table = (rows) => {
    const sum = summarizePayments(rows);
    const figures = (r) =>
      ['total_sale', 'cash_sale', 'card_sale', 'credit_sale'].map((k) => html`<td class="num">${signedAmount(r[k])}</td>`);
    return html`<div class="card">
      ${scrollBox(
        'Days',
        html`<table class="table">
          <thead>
            <tr>
              <th>Day</th>
              <th class="num">Total</th>
              <th class="num">Cash</th>
              <th class="num">Card</th>
              <th class="num">Credit</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(
              (r) =>
                html`<tr>
                  <td>${dayParts(r.sale_day)}${r.revision > 1 ? html` ${statusWord('attention', '!', 'Corrected')}` : ''}</td>
                  ${figures(r)}
                </tr>`,
            )}
            <tr class="sum">
              <td>${rows.length} day${rows.length === 1 ? '' : 's'}</td>
              ${figures(sum)}
            </tr>
          </tbody>
        </table>`,
      )}
    </div>`;
  };

  await load();
}
