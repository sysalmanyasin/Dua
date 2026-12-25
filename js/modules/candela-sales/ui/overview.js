// Owner overview: today, month so far, change against yesterday, and when Candela last sent figures.
import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { ledgerMoney, longDate, todayPkt } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { addDays, compareTotals, monthStart, percentOf, summarizePayments } from '../domain/summary.js';
import { errorCard, loadingCard, m, signedAmount, stamp } from './parts.js';

const page = (body, sub = '') => html`<div class="candela-page">${hero({ title: 'Overview', sub })}${body}</div>`;

// "+₨100 vs yesterday, 10%" or "(₨12,787) vs yesterday, (19%)".
function delta(cmp) {
  if (!cmp) return '';
  const down = cmp.change < 0;
  const amount = ledgerMoney(cmp.change, { symbol: true, decimals: Math.round(cmp.change * 100) % 100 !== 0 });
  const percent = cmp.percent === null ? '' : `, ${cmp.percent < 0 ? `(${Math.abs(cmp.percent)}%)` : `${cmp.percent}%`}`;
  return html`<p class="candela-delta ${down ? 'neg' : 'pos'}">${down ? '' : '+'}${amount} vs yesterday${percent}</p>`;
}

export async function mount(el) {
  const today = todayPkt();

  async function load() {
    render(el, page(loadingCard()));
    let rows;
    try {
      rows = await api.paymentDays(addDays(today, -62), today);
    } catch {
      render(el, page(errorCard()));
      el.querySelector('[data-act="retry"]')?.addEventListener('click', load);
      return;
    }
    const day = (d) => rows.find((r) => r.sale_day === d) ?? null;
    const t = day(today);
    const y = day(addDays(today, -1));
    const month = rows.filter((r) => r.sale_day >= monthStart(today));
    const prevMonthEnd = addDays(monthStart(today), -1);
    const prevMonth = rows.filter((r) => r.sale_day >= monthStart(prevMonthEnd) && r.sale_day <= prevMonthEnd);
    const mtd = summarizePayments(month);
    const last = rows.reduce((a, r) => (r.last_seen_at > a ? r.last_seen_at : a), '');
    const cmp = t && y ? compareTotals(t.total_sale, y.total_sale) : null;

    const total = (label, v) =>
      html`<p class="ledger-total ${v !== null && Number(v) < 0 ? 'neg' : ''}">
        <span class="ledger-total-label">${label} </span
        >${v === null ? '—' : Number(v) < 0 ? ledgerMoney(v, { symbol: true, decimals: Math.round(Number(v) * 100) % 100 !== 0 }) : `₨ ${m(v)}`}
      </p>`;

    render(
      el,
      page(
        html`<div class="card">
            ${total('Today', t ? t.total_sale : null)}
            <p class="muted small">${t ? 'Latest figure from Candela' : 'No figure for today yet'}</p>
            ${delta(cmp)}
            <p class="candela-read">Last update from Candela: <b>${last ? stamp(last) : '—'}</b> (Pakistan time)</p>
            ${
              t
                ? html`<h2 class="sec-label">Today by payment type</h2>
                    <table class="table">
                      <tbody>
                        ${[
                          ['Cash', t.cash_sale],
                          ['Card', t.card_sale],
                          ['Credit', t.credit_sale],
                        ].map(
                          ([label, v]) =>
                            html`<tr>
                              <td>${label}</td>
                              <td class="num">₨ ${signedAmount(v)}</td>
                              <td class="num">${percentOf(v, t.total_sale)}%</td>
                            </tr>`,
                        )}
                        <tr class="sum">
                          <td>Total</td>
                          <td class="num">₨ ${signedAmount(t.total_sale)}</td>
                          <td></td>
                        </tr>
                      </tbody>
                    </table>`
                : html`<p class="muted">Nothing has arrived for today yet. Candela sends figures about every hour.</p>`
            }
          </div>
          ${
            t || month.length
              ? html`<div class="card candela-month">
                  ${total('Month so far', mtd.total_sale)}
                  <p class="muted small">
                    ${month.length} day${month.length === 1 ? '' : 's'}
                    recorded${prevMonth.length ? ` · last month ₨ ${m(summarizePayments(prevMonth).total_sale)} (${prevMonth.length} days)` : ''}
                  </p>
                </div>`
              : ''
          }`,
        longDate(today),
      ),
    );
  }
  await load();
}
