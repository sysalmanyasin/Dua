// Index: every month as a card, grouped by year, with growth against the same month a year earlier.
import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { money, monthName } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { buildIndex, groupMonthsByYear } from '../domain/months.js';
import { targetProgress } from '../domain/saleReport.js';
import { diffClass, diffText, errorCard, loadingCard } from './parts.js';

// Growth on screen: +15.4% for a gain, (7.8%) for a loss. No arrows, no minus sign.
const pct = (v) => (v === null ? '' : v > 0 ? `+${v.toFixed(1)}%` : v < 0 ? `(${Math.abs(v).toFixed(1)}%)` : '0.0%');

export async function mount(el) {
  render(el, loadingCard());
  let monthly;
  let history;
  let targets = new Map();
  try {
    [monthly, history] = await Promise.all([api.listMonthly(), api.listMonthlyHistory()]);
    targets = new Map((await api.listTargets().catch(() => [])).map((t) => [String(t.month).slice(0, 7), Number(t.target)]));
  } catch {
    return render(el, errorCard('the index'));
  }
  const years = groupMonthsByYear(buildIndex(monthly, history));

  render(
    el,
    html`${hero({ title: 'Index', sub: years.length ? `Monthly sales since ${years.at(-1).year}. Tap a month to see its days.` : '' })}
    ${
      years.length
        ? ''
        : html`<div class="card">
            <p class="muted">No sales have been entered yet. <a href="#/sales/entry">Add the first day</a>.</p>
          </div>`
    }
    ${years.map(
      (y, i) =>
        html`<details class="year" ${i === 0 ? 'open' : ''}>
          <summary>
            <span class="m-name">${y.year}</span><span class="m-total">${money(y.total)}</span
            ><span class="m-days">${y.months.length} months</span>
          </summary>
          <div class="month-cards">${y.months.map(card)}</div>
        </details>`,
    )}`,
  );

  // A month that reached its target says so once; otherwise the share reached, with a flat bar.
  function targetLine(m) {
    const p = targetProgress(targets.get(m.month), m.total);
    if (!p) return '';
    return html`<span class="mc-line tg-${p.tone}">${p.pct >= 100 ? 'Target met' : `${p.pct}% of target`}</span
      ><span class="kpbar"><span class="kpfill ${p.tone}" data-w="${p.pct}"></span></span>`;
  }

  function card(m) {
    return html`<button class="month-card" data-month="${m.month}" ${m.monthlyOnly ? 'disabled' : ''}>
      <span class="sl-mc-head"
        ><span class="mc-name">${monthName(Number(m.month.slice(5)))}</span><strong class="mc-total">${money(m.total)}</strong></span
      >
      <span class="mc-line">${m.monthlyOnly ? 'Monthly figures only' : `${m.days} days · avg ${money(m.avgPerDay)}`}</span>
      ${m.diff === null ? '' : html`<span class="mc-line ${diffClass(m.diff)}">Diff ${diffText(m.diff)}</span>`}
      ${m.vsLastYear === null ? '' : html`<span class="mc-line ${diffClass(m.vsLastYear)}">${pct(m.vsLastYear)} vs last year</span>`}
      ${targetLine(m)}
    </button>`;
  }

  // The page's security policy blocks inline style attributes, so the bar widths are set from here.
  el.querySelectorAll('.kpfill[data-w]').forEach((b) => (b.style.width = `${b.dataset.w}%`));

  el.addEventListener('click', (e) => {
    const c = e.target.closest('.month-card:not([disabled])');
    if (!c) return;
    sessionStorage.setItem('sales.data.month', c.dataset.month);
    location.hash = '#/sales/data';
  });
}
