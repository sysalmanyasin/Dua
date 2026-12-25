// Inventory Health: the four headline numbers, where the stock sits (reorder, excess, dead, never sold), and which
// suppliers and products matter most. Charts are drawn only on this page (Chart.js is loaded here, not at start-up).
// The trend over time from the old dashboard is dropped (decision INV-3).
import { chartTheme, loadChartJs } from '../../../shared/chartjs.js';
import { html, render } from '../../../shared/html.js';
import { computeHealth, FLAGS, healthKpis, supplierBreakdown, topMovers } from '../domain/health.js';
import { filterAndRank } from '../../../shared/search.js';
import { days, qty, rs, rsClass } from './fmt.js';
import { openReport } from './frame.js';
import { productRow } from './parts.js';

const PAGE = 50;
const isNegative = (r) => r.stock < 0;
const FLAG_LABEL = {
  reorder: 'Reorder',
  excess: 'Excess',
  dead: 'Dead stock',
  neverSold: 'Never sold',
  zeroStock: 'Zero stock',
  healthy: 'Healthy',
};
// Reorder, Excess and Dead stock need a look; Healthy is fine; Never sold and Zero stock are only noted.
const FLAG_WORD = { reorder: 'is-attention', excess: 'is-attention', dead: 'is-attention', neverSold: '', zeroStock: '', healthy: 'is-ok' };
const COMPACT = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export async function mount(el, { ctx }) {
  let charts = [];
  let drawToken = 0; // a newer draw makes an older one that is still waiting for the chart library give up
  return openReport(el, ctx, {
    title: 'Inventory Health',
    sub: 'Where the stock stands',
    build: async (body, api) => {
      let flag = 'all';
      let query = '';
      let shown = PAGE;
      let model = null;
      let modelKey = '';

      render(
        body,
        html`<div id="hl-kpis"></div>
          <section class="card">
            <h3 class="inv-card-title">Stock value by supplier</h3>
            <div class="inv-chart"><canvas id="hl-suppliers" role="img" aria-label="Stock value by supplier"></canvas></div>
            <p class="muted inv-chart-note" hidden>Charts could not be loaded.</p>
          </section>
          <section class="card">
            <h3 class="inv-card-title">Best sellers, last 30 days</h3>
            <div class="inv-chart"><canvas id="hl-movers" role="img" aria-label="Best sellers"></canvas></div>
            <p class="muted inv-chart-note" hidden>Charts could not be loaded.</p>
          </section>
          <section class="card">
            <h3 class="inv-card-title">Products</h3>
            <div class="inv-chips" id="hl-chips" role="tablist"></div>
            <label class="field"
              ><span>Search</span
              ><input id="hl-q" type="search" inputmode="search" autocomplete="off" placeholder="Name, code or supplier…"
            /></label>
          </section>
          <div id="hl-list"></div>`,
      );
      const $ = (id) => body.querySelector(id);

      function compute() {
        const st = api.state();
        const key = `${st.meta?.syncedAt}|${st.rows.length}`;
        if (key !== modelKey) {
          const now = new Date();
          const health = computeHealth(st.rows, { now });
          model = { health, kpis: healthKpis(st.rows, health, now), suppliers: supplierBreakdown(health), movers: topMovers(health) };
          modelKey = key;
        }
        return model;
      }

      function drawKpis(m) {
        const k = (label, value, sub) =>
          html`<div class="inv-kpi"><b>${rs(value)}</b><span>${label}</span><small class="muted">${sub}</small></div>`;
        render(
          $('#hl-kpis'),
          html`<section class="card inv-kpis">
              <span class="ledger-total-label">Stock value</span>
              <div class="ledger-total ${rsClass(m.kpis.stockValue)}">${rs(m.kpis.stockValue)}</div>
              ${k('To reorder', m.kpis.reorder.value, `${qty(m.kpis.reorder.count)} ${m.kpis.reorder.count === 1 ? 'product' : 'products'}`)}
              ${k('Not sold (whole packs)', m.kpis.notSold.value, `${qty(m.kpis.notSold.count)} ${m.kpis.notSold.count === 1 ? 'product' : 'products'}, 60 days`)}
              ${k('Excess', m.kpis.excess.value, `${qty(m.kpis.excess.count)} ${m.kpis.excess.count === 1 ? 'product' : 'products'}`)}
            </section>
            <button type="button" class="btn inv-negative" data-act="negative">
              Negative stock (${qty(m.health.filter(isNegative).length)})
            </button>`,
        );
      }

      async function drawCharts(m) {
        const mine = ++drawToken;
        // a chart with nothing to show would be an empty box
        for (const [id, rows] of [
          ['#hl-suppliers', m.suppliers],
          ['#hl-movers', m.movers],
        ]) {
          const card = el.querySelector(id)?.closest('.card');
          if (card) card.hidden = !rows.length;
        }
        charts.forEach((ch) => ch.destroy());
        charts = [];
        const Chart = await loadChartJs().catch(() => null);
        if (mine !== drawToken) return; // a newer draw is on its way and will make the charts
        // a failed load keeps the canvases (a later Refresh may succeed) and shows a note beside them
        body.querySelectorAll('.inv-chart-note').forEach((n) => (n.hidden = !!Chart));
        body.querySelectorAll('.inv-chart').forEach((b) => (b.hidden = !Chart));
        if (!Chart || !el.isConnected) return;
        const th = chartTheme();
        const axis = { ticks: { color: th.text, font: { size: 10 } }, grid: { color: th.grid } };
        const bars = (canvas, labels, values) =>
          new Chart(canvas, {
            type: 'bar',
            data: { labels, datasets: [{ data: values, backgroundColor: th.primary }] },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              indexAxis: 'y',
              plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => rs(ctx.parsed.x) } } },
              scales: {
                x: { ...axis, ticks: { ...axis.ticks, callback: (v) => COMPACT.format(v) } },
                y: { ...axis, grid: { color: 'transparent' } },
              },
            },
          });
        const short = (s) => (s.length > 22 ? `${s.slice(0, 21)}…` : s);
        charts.push(
          bars(
            $('#hl-suppliers'),
            m.suppliers.map(([s]) => short(s)),
            m.suppliers.map(([, v]) => Math.round(v)),
          ),
          bars(
            $('#hl-movers'),
            m.movers.map((r) => short(r.name)),
            m.movers.map((r) => Math.round(r.saleValue30)),
          ),
        );
      }

      function chipLabel(f, m) {
        if (f === 'all') return 'All';
        if (f === 'negative') return `Negative stock (${m.health.filter(isNegative).length})`;
        return `${FLAG_LABEL[f]} (${m.kpis.counts[f]})`;
      }

      function drawList(m) {
        render(
          $('#hl-chips'),
          html`${['all', 'negative', ...FLAGS].map((f) => html`<button type="button" role="tab" class="inv-chip ${f === flag ? 'on' : ''}" aria-selected="${f === flag}" data-flag="${f}">${chipLabel(f, m)}</button>`)}`,
        );
        // "negative" is a filter across the classes, not a class of its own: those products still count as Zero stock.
        const byFlag = flag === 'all' ? m.health : m.health.filter(flag === 'negative' ? isNegative : (r) => r.flag === flag);
        const found = query.trim()
          ? filterAndRank(byFlag, query.trim(), ['code', 'name', 'supplier'])
          : [...byFlag].sort((a, b) => (flag === 'negative' ? a.stockValue - b.stockValue : b.stockValue - a.stockValue));
        const page = found.slice(0, shown);
        render(
          $('#hl-list'),
          found.length
            ? html`<p class="muted inv-hint">${qty(found.length)} products</p>
                <ul class="inv-list">
                  ${page.map((r) =>
                    productRow({
                      code: r.code,
                      name: r.name,
                      meta: [r.code, r.supplier],
                      facts: [
                        `${qty(r.stock)} in stock`,
                        `sold ${qty(r.qty60)} in 60 days`,
                        r.coverDays === Infinity ? 'no sales' : `${days(r.coverDays)} days of cover`,
                      ],
                      side: html`<span class="status-word ${FLAG_WORD[r.flag]}">${FLAG_LABEL[r.flag]}</span>`,
                      figure: rs(r.stockValue),
                      figureNote: 'stock value',
                      figureClass: rsClass(r.stockValue),
                    }),
                  )}
                </ul>
                ${found.length > page.length ? html`<button type="button" class="btn" data-act="more">Show more (${qty(found.length - page.length)} left)</button>` : ''}`
            : html`<p class="muted inv-hint">Nothing matches.</p>`,
        );
      }

      function draw(withCharts = true) {
        const st = api.state();
        if (!st.rows.length) {
          render($('#hl-kpis'), api.empty());
          return;
        }
        if (!st.hasSales) return render($('#hl-kpis'), html`<p class="muted inv-hint">Sales figures are not on this phone yet.</p>`);
        const m = compute();
        drawKpis(m);
        drawList(m);
        if (withCharts) drawCharts(m);
      }

      body.addEventListener('click', (e) => {
        const f = e.target.closest('[data-flag]');
        if (f) {
          flag = f.dataset.flag;
          shown = PAGE;
          return draw(false);
        }
        if (e.target.closest('[data-act="negative"]')) {
          flag = 'negative';
          query = '';
          $('#hl-q').value = '';
          shown = PAGE;
          draw(false);
          return $('#hl-chips').scrollIntoView?.({ behavior: 'smooth' });
        }
        if (e.target.closest('[data-act="more"]')) {
          shown += PAGE;
          draw(false);
        }
      });
      body.addEventListener('input', (e) => {
        if (e.target.id !== 'hl-q') return;
        query = e.target.value;
        shown = PAGE;
        draw(false);
      });
      api.onData(() => draw(true));
      draw(true);
    },
  });
}
