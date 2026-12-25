// Sales Dashboard: headline numbers, insights, charts, tables and a calendar of the year.
import { prefersReducedMotion } from '../../../shared/a11y.js';
import { html, render } from '../../../shared/html.js';
import { money, monthLabel, shortDate, todayPkt, weekday } from '../../../shared/format.js';
import { chartTheme, loadChartJs } from '../../../shared/chartjs.js';
import { hero } from '../../../shared/ui.js';
import * as api from '../data/api.js';
import { buildLifetimeSales } from '../domain/lifetime.js';
import {
  PRESETS,
  bestWorst,
  buildInsights,
  cashBankChart,
  clientsChart,
  computeKpis,
  customersChart,
  dayOfWeek,
  filterYear,
  heatmapYear,
  normalizeDays,
  normalizeMonths,
  raceData,
  summaryRows,
  topDays,
  totalChart,
  yearsOf,
  yoyChart,
} from '../domain/dashboard.js';
import { diffText, errorCard, loadingCard } from './parts.js';

// A change as a ledger figure: +3.1% for a gain, (4.6%) for a loss. No arrows: colour and sign already say which way.
const pct = (v) => (v === null ? '' : v > 0 ? `+${v.toFixed(1)}%` : v < 0 ? `(${Math.abs(v).toFixed(1)}%)` : '0.0%');

// Chart colours come from the page tokens, read when the chart is drawn so Light and Dark each get their own.
function chartColors() {
  const css = getComputedStyle(document.documentElement);
  const v = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  const primary = v('--primary', '#0a7279');
  return {
    primary,
    muted: v('--text-muted', '#4a6361'),
    rule: v('--control-border', '#76908c'),
    // Ten categories (credit clients): teal first, then the other token colours; the legend names every slice.
    slices: [
      primary,
      v('--chart-info', '#087e9a'),
      v('--attention', '#e8a317'),
      v('--ok', '#1e7b4f'),
      v('--text-muted', '#4a6361'),
      v('--teal-500', '#2aa5a3'),
      v('--control-border', '#76908c'),
      v('--attention-text', '#8a5a00'),
      v('--chart-warning', '#b7791f'),
      v('--text', '#0f2a2b'),
    ],
  };
}
// Year-on-year lines: the latest year is the solid teal one; earlier years step back in colour and dash, so they differ without colour.
const YEAR_LINES = [
  { dash: [], width: 2.5 },
  { dash: [6, 4], width: 1.5 },
  { dash: [2, 3], width: 1.5 },
  { dash: [10, 3, 2, 3], width: 1.5 },
  { dash: [1, 4], width: 1.5 },
];
const tone = (v) => (v === null ? '' : v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const MONTH_WORD = (key) => monthLabel(`${key}-01`);

export async function mount(el) {
  render(el, loadingCard());
  let months;
  let days;
  let targets;
  let clients;
  let Chart;
  let lifetimeRows = null;
  try {
    const [m, d, t, c, lib, lifetime] = await Promise.all([
      api.listMonthlyFull(),
      api.listDailyFull(),
      api.listTargets(),
      api.listClientTotals(),
      loadChartJs().catch(() => null),
      api.lifetimeSalesMonths().catch(() => null),
    ]);
    months = normalizeMonths(m);
    days = normalizeDays(d);
    targets = Object.fromEntries(t.map((r) => [String(r.month).slice(0, 7), Number(r.target)]));
    clients = c;
    Chart = lib;
    lifetimeRows = lifetime;
  } catch {
    return render(el, errorCard('the dashboard'));
  }

  const today = todayPkt();
  const kpi = computeKpis(months, days, targets, today);
  const lifetime = buildLifetimeSales(lifetimeRows, today);
  const lifetimeHero = lifetime
    ? html`<section class="sl-lifetime" aria-label="All-time cumulative sales">
        <span class="sl-lifetime-label">Total cumulative sales</span>
        <strong class="sl-lifetime-amount">₨ ${money(lifetime.total)}</strong>
        <span class="sl-lifetime-foot"
          >Since ${monthLabel(`${lifetime.first}-01`)} · ${lifetime.months} months · ${lifetime.recordedDays.toLocaleString('en-US')}
          recorded days</span
        >
      </section>`
    : '';
  const years = yearsOf(months);
  const state = { preset: '12M', compare: false, year: 'all', heatYear: years.at(-1) };
  let charts = [];

  const kpiCard = (label, value, sub, vs, vsLabel) =>
    html`<div class="dk">
      <span class="kl">${label}</span
      ><strong class="kv">${value}</strong
      >${sub ? html`<span class="ks">${sub}</span>` : ''}${vs === undefined || vs === null ? '' : html`<span class="kchip ${tone(vs)}">${pct(vs)} ${vsLabel ?? ''}</span>`}
    </div>`;

  function kpiRow() {
    if (!kpi) return html`<section class="card"><p class="muted">The dashboard needs at least two months of sales.</p></section>`;
    const live = kpi.isLive;
    const vsPrev = live ? `vs previous month (days 1–${kpi.D})` : 'vs previous month';
    return html`<section class="dgrid">
      ${kpiCard(live ? `${MONTH_WORD(kpi.lat.key)} so far` : `${MONTH_WORD(kpi.lat.key)} (closed)`, `₨ ${money(kpi.lat.total)}`, live ? `${kpi.D} of ${kpi.daysInMonth} days` : `${kpi.latDays} days`, kpi.vs.total, vsPrev)}
      ${kpiCard('Cash + banks', `₨ ${money(kpi.mtd.cash)}`, '', kpi.vs.cash, 'vs previous')}
      ${kpiCard('Credit sales', `₨ ${money(kpi.mtd.credit)}`, '', kpi.vs.credit, 'vs previous')}
      ${kpiCard('Customers', money(kpi.lat.customers), '', kpi.vs.customers, 'vs previous')}
      ${kpiCard('Average bill', `₨ ${money(kpi.avgBill)}`, '', kpi.vs.avgBill, 'vs previous')}
      ${kpiCard(`Year to date ${kpi.year}`, `₨ ${money(kpi.ytd)}`, `last year ₨ ${money(kpi.pYtd)}`, kpi.vs.ytd, `vs ${kpi.year - 1}`)}
      ${kpi.target ? kpiCard('Forecast vs target', `₨ ${money(kpi.forecastTotal)}`, `target ₨ ${money(kpi.target)}`, kpi.forecastVsTarget, 'against target') : kpiCard('Forecast', `₨ ${money(kpi.forecastTotal)}`, 'no target set for this month')}
      ${kpiCard('Growth per year (CAGR)', kpi.cagr === null ? '–' : pct(kpi.cagr), 'first 12 months to latest 12')}
      ${kpiCard('Branch score', `${kpi.score}/100`, 'target, last year and customers')}
      ${kpiCard('Cumulative difference', diffText(kpi.cumDiff), 'Total less COMP SALE, all months')}
    </section>`;
  }

  const insightsBlock = () => {
    const list = buildInsights(kpi, days, today);
    const race = raceData(kpi);
    return html`${
      race
        ? html`<section class="card">
            <h2>Race the forecast</h2>
            <div class="race">
              <div class="race-fill" data-w="${race.actualPct}"></div>
              <div class="race-mark target" data-l="${race.targetPct}" title="Target"></div>
              <div class="race-mark pace ${race.onTrack ? 'ok' : 'low'}" data-l="${race.forecastPct}" title="Forecast"></div>
            </div>
            <p class="small muted">
              So far ₨ ${money(race.actual)} · target ₨ ${money(race.target)} · at this pace ₨ ${money(race.forecast)} —
              <strong class="${race.onTrack ? 'pos' : 'neg'}">${race.onTrack ? 'on track' : 'behind target'}</strong>
            </p>
          </section>`
        : ''
    }
    ${list.length ? html`<section class="insights">${list.map((i) => html`<div class="insight ${i.tone}"><strong>${i.title}</strong><span>${i.text}</span></div>`)}</section>` : ''}`;
  };

  // A sentence that says what the chart shows, for the canvas: latest, highest and lowest value.
  const peak = (labels, data, fmt) => {
    const pts = data.map((v, i) => [labels[i], Number(v)]).filter(([, v]) => Number.isFinite(v));
    if (!pts.length) return '';
    const hi = pts.reduce((a, b) => (b[1] > a[1] ? b : a));
    const lo = pts.reduce((a, b) => (b[1] < a[1] ? b : a));
    const last = pts.at(-1);
    return ` Latest ${last[0]}: ${fmt(last[1])}. Highest ${hi[0]}: ${fmt(hi[1])}. Lowest ${lo[0]}: ${fmt(lo[1])}.`;
  };
  const rupees = (v) => `₨ ${money(v)}`;
  // The same figures as the chart, as a table: for screen readers and keyboards, and for anyone who wants the exact numbers.
  // A row can carry a button that opens that month (what clicking the bar does).
  const dataTable = (labels, series, { fmt = money, keys = null } = {}) =>
    html`<details class="chart-data">
      <summary>Show the figures</summary>
      <div class="month-body">
        <table class="table">
          <thead>
            <tr>
              <th>${keys ? 'Month' : 'Item'}</th>
              ${series.map((d) => html`<th class="num">${d.label ?? 'Value'}</th>`)}
            </tr>
          </thead>
          <tbody>
            ${labels.map(
              (l, i) =>
                html`<tr>
                  <th scope="row">${keys?.[i] ? html`<button type="button" class="link" data-drill="${keys[i]}">${l}</button>` : l}</th>
                  ${series.map((d) => html`<td class="num">${d.data[i] === null || d.data[i] === undefined ? '–' : fmt(d.data[i])}</td>`)}
                </tr>`,
            )}
          </tbody>
        </table>
      </div>
    </details>`;
  const chartCard = (id, title, extra = '', summary = '', figures = '') =>
    html`<section class="card">
      <div class="chead">
        <h2>${title}</h2>
        ${extra}
      </div>
      <div class="chart-box"><canvas id="${id}" role="img" aria-label="${title}.${summary}"></canvas></div>
      ${figures}
    </section>`;
  // The chart models, built once per draw and used for the canvas, its sentence and its table.
  const models = (yMonths) => {
    const t = totalChart(months, state.preset, state.compare);
    const offset = t.labels.length - (t.datasets[0].keys?.length ?? 0);
    const cu = customersChart(yMonths);
    // the month still running is not comparable with a full one, so its bar says so
    if (kpi?.isLive) {
      const i = t.datasets[0].keys?.indexOf(kpi.lat.key) ?? -1;
      if (i >= 0) t.labels = t.labels.map((l, n) => (n === i + offset ? `${l} (so far)` : l));
      if (yMonths.at(-1)?.key === kpi.lat.key) cu.labels = cu.labels.map((l, n) => (n === cu.labels.length - 1 ? `${l} (so far)` : l));
    }
    return {
      t,
      tKeys: t.labels.map((_, i) => t.datasets[0].keys?.[i - offset] ?? null),
      cb: cashBankChart(yMonths),
      cl: clientsChart(clients, 10),
      cu,
      yoy: yoyChart(months),
    };
  };

  const summaryTable = (rows) =>
    html`<div class="month-body">
      <table class="table">
        <thead>
          <tr>
            <th>Month</th>
            <th class="num">Total</th>
            <th class="num">Cash</th>
            <th class="num">Banks</th>
            <th class="num">Credit</th>
            <th class="num">COMP</th>
            <th class="num">Diff</th>
            <th class="num">Cust.</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(
            (m) =>
              html`<tr>
                <td>${MONTH_WORD(m.key)}${m.monthlyOnly ? html` <span class="chip">monthly</span>` : ''}</td>
                <td class="num">${money(m.total)}</td>
                <td class="num">${money(m.cash)}</td>
                <td class="num">${money(m.banks)}</td>
                <td class="num">${money(m.credit)}</td>
                <td class="num">${money(m.comp)}</td>
                <td class="num ${tone(m.diff)}">${diffText(m.diff)}</td>
                <td class="num">${money(m.customers)}</td>
              </tr>`,
          )}
        </tbody>
      </table>
    </div>`;

  // The calendar's days gathered into months, for the table that stands in for the picture.
  function heatByMonth(cells) {
    const by = new Map();
    for (const c of cells) {
      const key = String(c.date).slice(0, 7);
      const r = by.get(key) ?? { month: MONTH_WORD(key), days: 0, total: 0, best: null };
      if (c.total) {
        r.days += 1;
        r.total += Number(c.total);
        if (!r.best || c.total > r.best.total) r.best = c;
      }
      by.set(key, r);
    }
    return [...by.values()];
  }

  function heat() {
    const h = heatmapYear(days, state.heatYear);
    return html`<div class="heat-wrap">
        <div class="heat" role="img" aria-label="Calendar of daily sales for ${state.heatYear}">
          ${h.cells.map((c) => html`<i class="hm l${c.level}" data-c="${c.col}" data-r="${c.row}" title="${shortDate(c.date)}${c.total ? `: ₨ ${money(c.total)}` : ': no sale'}"></i>`)}
        </div>
      </div>
      <details class="chart-data">
        <summary>Show the figures by month</summary>
        <div class="month-body">
          <table class="table">
            <thead>
              <tr>
                <th>Month</th>
                <th class="num">Sale days</th>
                <th class="num">Total</th>
                <th>Strongest day</th>
              </tr>
            </thead>
            <tbody>
              ${heatByMonth(h.cells).map(
                (r) =>
                  html`<tr>
                    <th scope="row">${r.month}</th>
                    <td class="num">${r.days}</td>
                    <td class="num">${money(r.total)}</td>
                    <td>${r.best ? `${shortDate(r.best.date)}: ₨ ${money(r.best.total)}` : '–'}</td>
                  </tr>`,
              )}
            </tbody>
          </table>
        </div>
      </details>
      <p class="small muted">
        ${h.saleDays} sale days in ${state.heatYear}. Darker means a stronger day compared with that year's own days.
        <span class="heat-key"
          ><i class="hm l1"></i><i class="hm l2"></i><i class="hm l3"></i><i class="hm l4"></i> weakest → strongest</span
        >
      </p>`;
  }

  function draw() {
    const yMonths = filterYear(months, state.year);
    const yearOpts = html`<select id="dash-year" aria-label="Year">
      ${[html`<option value="all" ${state.year === 'all' ? 'selected' : ''}>All years</option>`, ...years.map((y) => html`<option value="${y}" ${String(state.year) === String(y) ? 'selected' : ''}>${y}</option>`)]}
    </select>`;
    const rangeBar = html`<div class="seg" role="group" aria-label="Range">
      ${PRESETS.map((p) => html`<button class="seg-b" data-preset="${p}" aria-pressed="${state.preset === p}">${p === 'ALL' ? 'All' : p}</button>`)}<label
        class="seg-c"
        ><input type="checkbox" id="dash-compare" ${state.compare ? 'checked' : ''} /> Compare</label
      >
    </div>`;
    const dow = dayOfWeek(days);
    const bw = bestWorst(months, today);
    const cm = models(yMonths);
    render(
      el,
      html` ${hero({ title: 'Dashboard', sub: kpi ? (kpi.isLive ? `${MONTH_WORD(kpi.lat.key)} is running: days 1–${kpi.D} have sales.` : `Latest month on record: ${MONTH_WORD(kpi.lat.key)}.`) : 'Not enough history yet.' })}
        ${lifetimeHero} ${kpiRow()}${insightsBlock()}
        ${chartCard('ch-total', 'Monthly total', rangeBar, peak(cm.t.labels, cm.t.datasets[0].data, rupees), dataTable(cm.t.labels, cm.t.datasets, { fmt: (v) => `₨ ${money(v)}`, keys: cm.tKeys }))}
        <div class="dgrid2">
          ${chartCard('ch-cashbank', 'Cash vs banks', yearOpts, peak(cm.cb.labels, cm.cb.datasets[0].data, rupees), dataTable(cm.cb.labels, cm.cb.datasets))}${chartCard('ch-clients', 'Top credit clients (all time)', '', cm.cl.labels[0] ? ` Largest: ${cm.cl.labels[0]}, ${rupees(cm.cl.data[0])}.` : '', dataTable(cm.cl.labels, [{ label: 'Credit sales', data: cm.cl.data }]))}
        </div>
        <div class="dgrid2">
          ${chartCard(
            'ch-cust',
            'Customers by month',
            '',
            peak(cm.cu.labels, cm.cu.datasets[0].data, (v) => money(v)),
            dataTable(cm.cu.labels, cm.cu.datasets, { keys: yMonths.map((m) => m.key) }),
          )}${chartCard('ch-yoy', 'Year on year', '', '', dataTable(cm.yoy.labels, cm.yoy.datasets))}
        </div>
        <section class="card">
          <h2>Last 12 months</h2>
          ${summaryTable(summaryRows(yMonths.length ? yMonths : months, 12))}
        </section>
        <div class="dgrid2">
          <section class="card">
            <h2>Top 10 days</h2>
            <table class="table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Day</th>
                  <th class="num">Total</th>
                </tr>
              </thead>
              <tbody>
                ${topDays(days, 10).map(
                  (d, i) =>
                    html`<tr>
                      <td>${i + 1}</td>
                      <td>${weekday(d.date)} ${shortDate(d.date)}</td>
                      <td class="num">${money(d.total)}</td>
                    </tr>`,
                )}
              </tbody>
            </table>
          </section>
          <section class="card">
            <h2>Day of week (average)</h2>
            ${dow.map(
              (r) =>
                html`<div class="dow">
                  <span>${r.name.slice(0, 3)}</span>
                  <div class="dow-bar"><i data-w="${Math.round(r.share * 100)}"></i></div>
                  <b>${money(r.avg)}</b>
                </div>`,
            )}
          </section>
        </div>
        <section class="card">
          <h2>Best and worst month of each year</h2>
          <div class="month-body">
            <table class="table">
              <thead>
                <tr>
                  <th>Year</th>
                  <th>Best</th>
                  <th class="num">Total</th>
                  <th>Worst</th>
                  <th class="num">Total</th>
                </tr>
              </thead>
              <tbody>
                ${bw.map(
                  (r) =>
                    html`<tr>
                      <td>${r.year}</td>
                      <td>${MONTH_WORD(r.best.key).split(' ')[0]}</td>
                      <td class="num pos">${money(r.best.total)}</td>
                      <td>${MONTH_WORD(r.worst.key).split(' ')[0]}</td>
                      <td class="num neg">${money(r.worst.total)}</td>
                    </tr>`,
                )}
              </tbody>
            </table>
          </div>
        </section>
        <section class="card">
          <div class="chead">
            <h2>Calendar</h2>
            <select id="heat-year" aria-label="Calendar year">
              ${years.map((y) => html`<option value="${y}" ${y === state.heatYear ? 'selected' : ''}>${y}</option>`)}
            </select>
          </div>
          ${heat()}
        </section>`,
    );
    place();
    drawCharts(yMonths);
  }

  // The page's security policy blocks inline style attributes, so positions and widths are set from here.
  function place() {
    el.querySelectorAll('[data-w]').forEach((n) => (n.style.width = `${n.dataset.w}%`));
    el.querySelectorAll('[data-l]').forEach((n) => (n.style.left = `${n.dataset.l}%`));
    el.querySelectorAll('.hm[data-c]').forEach((n) => {
      n.style.gridColumn = String(Number(n.dataset.c) + 1);
      n.style.gridRow = String(Number(n.dataset.r) + 1);
    });
  }

  const drill = (key) => {
    sessionStorage.setItem('sales.data.month', key);
    location.hash = '#/sales/data';
  };

  function drawCharts(yMonths) {
    charts.forEach((c) => c.destroy());
    charts = [];
    if (!Chart || !kpi) {
      if (!Chart) el.querySelectorAll('.chart-box').forEach((b) => (b.textContent = 'Charts could not be loaded.'));
      return;
    }
    const th = chartTheme();
    const col = chartColors();
    const scales = (stacked = false, money$ = true) => ({
      x: { stacked, ticks: { color: th.text, font: { size: 12 } }, grid: { color: 'transparent' } },
      y: {
        stacked,
        ticks: { color: th.text, font: { size: 12 }, callback: (v) => (money$ ? `₨${Number(v).toLocaleString('en-US')}` : v) },
        grid: { color: th.grid },
      },
    });
    const base = { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: th.text, font: { size: 12 } } } } };
    const calm = prefersReducedMotion(); // no animated charts for someone who asked for less motion
    const make = (id, config) =>
      charts.push(new Chart(el.querySelector(`#${id}`), calm ? { ...config, options: { ...config.options, animation: false } } : config));

    const cmod = models(yMonths);
    const { t } = cmod;
    make('ch-total', {
      type: 'bar',
      data: {
        labels: t.labels,
        datasets: t.datasets.map((d, i) => ({
          label: d.label,
          data: d.data,
          backgroundColor: `${i ? col.muted : col.primary}${i ? '66' : 'b3'}`,
          borderColor: i ? col.muted : col.primary,
          borderWidth: 1.5,
          borderRadius: 3,
        })),
      },
      options: {
        ...base,
        scales: scales(),
        plugins: {
          legend: { display: t.datasets.length > 1, labels: { color: th.text } },
          tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ₨${Number(c.raw).toLocaleString('en-US')}` } },
        },
        onClick: (_e, els) => {
          const i = els?.[0]?.index;
          const key = t.datasets[0].keys?.[i - (t.labels.length - t.datasets[0].keys.length)];
          if (key && els[0].datasetIndex === 0) drill(key);
        },
      },
    });
    const cb = cmod.cb;
    make('ch-cashbank', {
      type: 'bar',
      data: {
        labels: cb.labels,
        datasets: [
          { ...cb.datasets[0], backgroundColor: col.primary, borderRadius: 3 },
          { ...cb.datasets[1], backgroundColor: col.muted, borderRadius: 3 },
        ],
      },
      options: { ...base, scales: scales(true) },
    });
    const cl = cmod.cl;
    make('ch-clients', {
      type: 'doughnut',
      data: {
        labels: cl.labels,
        datasets: [
          {
            data: cl.data,
            backgroundColor: col.slices,
            borderWidth: 2,
            borderColor: getComputedStyle(document.documentElement).getPropertyValue('--surface').trim() || '#fff',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'right', labels: { color: th.text, font: { size: 12 }, boxWidth: 10 } } },
      },
    });
    const cu = cmod.cu;
    make('ch-cust', {
      type: 'line',
      data: {
        labels: cu.labels,
        datasets: [
          { ...cu.datasets[0], borderColor: col.primary, backgroundColor: `${col.primary}22`, tension: 0.4, fill: true, pointRadius: 2 },
        ],
      },
      options: {
        ...base,
        plugins: { legend: { display: false } },
        scales: scales(false, false),
        onClick: (_e, els) => els?.[0] && drill(yMonths[els[0].index].key),
      },
    });
    const yoy = cmod.yoy;
    make('ch-yoy', {
      type: 'line',
      data: {
        labels: yoy.labels,
        datasets: yoy.datasets.map((d, i) => {
          const back = yoy.datasets.length - 1 - i; // 0 = the latest year
          const line = YEAR_LINES[Math.min(back, YEAR_LINES.length - 1)];
          return {
            ...d,
            borderColor: back === 0 ? col.primary : back === 1 ? col.muted : col.rule,
            borderDash: line.dash,
            borderWidth: line.width,
            tension: 0.4,
            pointRadius: back === 0 ? 2 : 0,
            spanGaps: true,
          };
        }),
      },
      options: { ...base, scales: scales() },
    });
  }

  el.addEventListener('click', (e) => {
    const d = e.target.closest('[data-drill]');
    if (d) return drill(d.dataset.drill);
    const p = e.target.closest('[data-preset]');
    if (p) {
      state.preset = p.dataset.preset;
      draw();
    }
  });
  el.addEventListener('change', (e) => {
    if (e.target.id === 'dash-year') state.year = e.target.value;
    else if (e.target.id === 'dash-compare') state.compare = e.target.checked;
    else if (e.target.id === 'heat-year') state.heatYear = Number(e.target.value);
    else return;
    draw();
  });

  draw();

  // Charts paint with colours read from the tokens, so they are redrawn when the person switches theme (or the system does).
  const redraw = () => {
    if (!el.isConnected) {
      themeWatch.disconnect();
      media?.removeEventListener?.('change', redraw);
      return;
    }
    drawCharts(filterYear(months, state.year));
  };
  const themeWatch = new MutationObserver(redraw);
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
  media?.addEventListener?.('change', redraw);
}
