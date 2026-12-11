// Excess Working: how much of the stock is genuinely too much, in whole packs, after the owner's retain list and the misc
// amount. The retain list and the two amounts are shared business facts kept in the database (migration 0306), so every
// owner device sees the same ones. Rules live in domain/excess.js (ported from the old app and checked against it).
import { html, render } from '../../../shared/html.js';
import { excessState, saveExcessSettings, setRetained } from '../data/feed.js';
import { loadSettings, saveSettings } from '../data/prefs.js';
import { applyRecalcFilters, computeExcessRows, retainKey, summarizeExcess } from '../domain/excess.js';
import { computeLedger } from '../domain/ledger.js';
import { filterAndRank } from '../../../shared/search.js';
import { exportReport, KINDS } from './export.js';
import { days, qty, rs, rsClass } from './fmt.js';
import { openReport } from './frame.js';
import { productRow } from './parts.js';

const PAGE = 50;
const DEFAULTS = { minAgeOn: true, minAgeDays: 90, minStockDaysOn: true, minStockDays: 200 };
const STATUSES = ['All', 'Excess', 'Retained', 'Loose'];
// Excess needs a look, Retained is a decision already made, Loose is only noted
const STATUS_WORD = { Excess: 'is-attention', Retained: 'is-open', Loose: '' };

export async function mount(el, { ctx }) {
  return openReport(el, ctx, {
    title: 'Excess Working',
    sub: 'Whole packs of stock you do not need',
    build: async (body, api) => {
      const filters = await loadSettings('excess', DEFAULTS);
      let status = 'All';
      let query = '';
      let shown = PAGE;
      let retained = new Map(); // key -> name
      let misc = 0;
      let hoValue = null;
      let ledgerKey = '';
      let rawExcess = [];

      const compute = () => {
        const st = api.state();
        const key = `${st.meta?.syncedAt}|${st.rows.length}`;
        if (key !== ledgerKey) {
          rawExcess = computeLedger(st.rows, { today: new Date() }).excess;
          ledgerKey = key;
        }
        const computed = computeExcessRows(applyRecalcFilters(rawExcess, filters), new Set(retained.keys()));
        return { computed, summary: summarizeExcess(computed, misc, hoValue) };
      };
      const visible = (computed) => {
        const byStatus = status === 'All' ? computed : computed.filter((r) => r.status === status);
        const found = query.trim()
          ? filterAndRank(byStatus, query.trim(), ['code', 'name', 'company'])
          : [...byStatus].sort((a, b) => b.correctedValue - a.correctedValue);
        return found;
      };

      render(
        body,
        html`<div id="ex-summary"></div>
          <section class="card">
            <h3 class="inv-card-title">Filters</h3>
            <div class="inv-filter">
              <label class="inv-check"
                ><input id="ex-age-on" type="checkbox" ${filters.minAgeOn ? 'checked' : ''} /> Only products at least</label
              >
              <input
                id="ex-age"
                class="inv-num"
                type="number"
                inputmode="numeric"
                min="0"
                max="3650"
                value="${filters.minAgeDays}"
                aria-label="Minimum age in days"
              />
              <span>days old</span>
            </div>
            <div class="inv-filter">
              <label class="inv-check"
                ><input id="ex-cover-on" type="checkbox" ${filters.minStockDaysOn ? 'checked' : ''} /> Only with at least</label
              >
              <input
                id="ex-cover"
                class="inv-num"
                type="number"
                inputmode="numeric"
                min="0"
                max="3650"
                value="${filters.minStockDays}"
                aria-label="Minimum days of cover"
              />
              <span>days of cover</span>
            </div>
            <div class="inv-chips" id="ex-status" role="tablist">
              ${STATUSES.map((x) => html`<button type="button" role="tab" class="inv-chip ${x === status ? 'on' : ''}" aria-selected="${x === status}" data-status="${x}">${x}</button>`)}
            </div>
            <label class="field"
              ><span>Search</span><input id="ex-q" type="search" inputmode="search" autocomplete="off" placeholder="Name, code or company…"
            /></label>
          </section>
          <section class="card">
            <h3 class="inv-card-title">Adjustments</h3>
            <p class="muted">Shared with every owner device.</p>
            <label class="field"
              ><span>Misc (subtracted from the excess)</span><input id="ex-misc" type="number" inputmode="decimal" min="0" step="any"
            /></label>
            <label class="field"
              ><span>Head-office stock value (optional, for the variance line)</span
              ><input id="ex-ho" type="number" inputmode="decimal" min="0" step="any"
            /></label>
            <button type="button" class="btn btn-sm" data-act="save">Save adjustments</button>
            <p id="ex-note" class="note" role="status" hidden></p>
          </section>
          <div id="ex-out"></div>`,
      );
      const $ = (id) => body.querySelector(id);
      const say = (text, kind = 'info') => {
        const n = $('#ex-note');
        n.hidden = !text;
        n.textContent = text;
        n.className = `note note-${kind}`;
      };

      function drawSummary(summary, count) {
        const line = (label, value) => html`<div class="inv-kpi ${rsClass(value)}"><b>${rs(value)}</b><span>${label}</span></div>`;
        render(
          $('#ex-summary'),
          html`<section class="card inv-kpis">
            <span class="ledger-total-label">Excess (whole packs)</span>
            <div class="ledger-total ${rsClass(summary.totalExcess)}">${rs(summary.totalExcess)}</div>
            ${line('After misc', summary.correctedExcessStockValue)} ${line('Retained', summary.totalRetained)}
            ${line('Loose / small', summary.totalLoose)} ${line('Top 10 products', summary.top10)}
            ${summary.variance === null ? '' : line('Head office minus this list', summary.variance)}
            <p class="muted">${qty(count)} products in the working list, ${rs(summary.totalRawValue)} before pack correction.</p>
          </section>`,
        );
      }

      function draw() {
        const st = api.state();
        if (!st.rows.length) {
          render($('#ex-summary'), html``);
          return render($('#ex-out'), api.empty());
        }
        if (!st.hasSales) return render($('#ex-out'), html`<p class="muted inv-hint">Sales figures are not on this phone yet.</p>`);
        const { computed, summary } = compute();
        drawSummary(summary, computed.length);
        const list = visible(computed);
        const page = list.slice(0, shown);
        render(
          $('#ex-out'),
          html`<section class="card inv-total">
              <div class="inv-total-head">
                <span class="inv-total-count"><b>${qty(list.length)}</b> shown</span>
                <span class="inv-exports"
                  ><button type="button" class="btn btn-sm" data-act="xlsx" ${list.length ? '' : 'disabled'}>Excel</button
                  ><button type="button" class="btn btn-sm" data-act="pdf" ${list.length ? '' : 'disabled'}>PDF</button
                  ><button type="button" class="btn btn-sm" data-act="csv" ${list.length ? '' : 'disabled'}>CSV</button></span
                >
              </div>
            </section>
            ${
              list.length
                ? html`<ul class="inv-list">
                      ${page.map((r) =>
                        productRow({
                          code: r.code,
                          name: r.name,
                          meta: [r.code, r.company],
                          facts: [
                            `${qty(r.qty)} too many`,
                            `${qty(r.packQty)} whole pack${r.packQty === 1 ? '' : 's'} (pack of ${qty(r.factor)})${r.packUnreliable ? ', pack size unknown' : ''}`,
                            `${days(r.stockDays)} days of cover`,
                          ],
                          side: html`<span class="status-word ${STATUS_WORD[r.status] ?? ''}">${r.status}</span>
                            <button
                              type="button"
                              class="btn btn-sm"
                              data-retain="${r.name}"
                              data-on="${r.status === 'Retained' ? '0' : '1'}"
                              aria-label="${r.status === 'Retained' ? 'Stop retaining' : 'Retain'} ${r.name}"
                            >
                              ${r.status === 'Retained' ? 'Stop retaining' : 'Retain'}
                            </button>`,
                          figure: rs(r.correctedValue),
                          figureNote: r.status === 'Excess' ? 'counts' : 'not counted',
                          figureClass: rsClass(r.correctedValue),
                        }),
                      )}
                    </ul>
                    ${list.length > page.length ? html`<button type="button" class="btn" data-act="more">Show more (${qty(list.length - page.length)} left)</button>` : ''}`
                : html`<p class="muted inv-hint">Nothing matches.</p>`
            }`,
        );
      }

      function fillAdjustments() {
        $('#ex-misc').value = misc || misc === 0 ? String(misc) : '';
        $('#ex-ho').value = hoValue === null ? '' : String(hoValue);
      }
      async function loadShared() {
        try {
          const s = await excessState();
          retained = new Map(s.retained.map((r) => [r.name_key, r.name]));
          misc = Number(s.settings?.misc) || 0;
          hoValue = s.settings?.ho_value === null || s.settings?.ho_value === undefined ? null : Number(s.settings.ho_value);
          fillAdjustments();
          say('');
        } catch {
          say('The retain list and adjustments could not be loaded, so they are not applied.', 'error');
        }
      }

      body.addEventListener('click', async (e) => {
        const st = e.target.closest('[data-status]');
        if (st) {
          status = st.dataset.status;
          shown = PAGE;
          body.querySelectorAll('[data-status]').forEach((b) => {
            b.classList.toggle('on', b.dataset.status === status);
            b.setAttribute('aria-selected', String(b.dataset.status === status));
          });
          draw();
          return;
        }
        const retain = e.target.closest('[data-retain]');
        if (retain) {
          const name = retain.dataset.retain;
          const on = retain.dataset.on === '1';
          const key = retainKey(name);
          const before = new Map(retained);
          if (on) retained.set(key, name);
          else retained.delete(key);
          draw();
          try {
            await setRetained(name, on);
          } catch {
            retained = before; // the change did not reach the database: put the screen back
            draw();
            say('Could not save that change. Check the connection and try again.', 'error');
          }
          return;
        }
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'more') {
          shown += PAGE;
          draw();
        }
        if (KINDS.includes(act)) {
          const head = [
            'Code',
            'Name',
            'Company',
            'Excess units',
            'Pack size',
            'Whole packs',
            'Pack size unknown',
            'Value before correction',
            'Corrected value',
            'Status',
            'Counts toward excess',
            'Days of cover',
          ];
          const rows = visible(compute().computed).map((r) => [
            r.code,
            r.name,
            r.company,
            r.qty,
            r.factor,
            r.packQty,
            r.packUnreliable ? 'yes' : '',
            r.value,
            r.correctedValue,
            r.status,
            r.excessContribution,
            r.stockDays === null ? '' : Math.round(r.stockDays),
          ]);
          exportReport(act, {
            name: 'excess-working',
            title: 'Excess Working',
            filters: misc > 0 ? `Misc ${misc} subtracted` : '',
            asOf: api.state().meta?.syncedAt ?? null,
            table: [head, ...rows],
          });
        }
        if (act === 'save') {
          const m = Number($('#ex-misc').value || 0);
          const hoRaw = $('#ex-ho').value.trim();
          const ho = hoRaw === '' ? null : Number(hoRaw);
          if (!Number.isFinite(m) || m < 0 || (ho !== null && (!Number.isFinite(ho) || ho < 0)))
            return say('Enter amounts of zero or more.', 'error');
          try {
            await saveExcessSettings(m, ho);
            misc = m;
            hoValue = ho;
            say('Saved.', 'info');
            draw();
          } catch {
            say('Could not save. You may not have permission, or the connection is down.', 'error');
          }
        }
      });
      body.addEventListener('change', (e) => {
        const id = e.target.id;
        if (id === 'ex-age-on') filters.minAgeOn = e.target.checked;
        else if (id === 'ex-cover-on') filters.minStockDaysOn = e.target.checked;
        else if (id === 'ex-age') filters.minAgeDays = Math.max(0, Math.round(Number(e.target.value) || 0));
        else if (id === 'ex-cover') filters.minStockDays = Math.max(0, Math.round(Number(e.target.value) || 0));
        else return;
        shown = PAGE;
        saveSettings('excess', filters);
        draw();
      });
      body.addEventListener('input', (e) => {
        if (e.target.id !== 'ex-q') return;
        query = e.target.value;
        shown = PAGE;
        draw();
      });

      api.onData(async () => {
        await loadShared();
        draw();
      });
      draw();
    },
  });
}
