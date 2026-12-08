// Reports of one audit: every round with its totals, who counted what, and the audit trail. Print / Save as PDF for the report.
import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import * as api from '../data/api.js';
import { rupees, toPaisa } from '../domain/count.js';
import { auditMoney } from '../domain/figures.js';
import { friendlyError } from '../domain/errors.js';
import { getView, setView } from '../domain/nav.js';
import { actionText } from '../domain/report.js';
import { errorCard, loadingCard, toast } from './parts.js';
import { mountCombinedReport } from './combinedReport.js';
import { exportRound, exportable } from './exports.js';
import { printDocument } from './print.js';

const STATE = { draft: 'Being set up', locked: 'Locked', counting: 'Counting', compiled: 'Compiled', final: 'Final' };
const ASG = { assigned: 'Not started', counting: 'Counting', submitted: 'Submitted' };
const TRAIL_PAGE = 50;
const money = (v) => (v === null || v === undefined ? '–' : rupees(toPaisa(v)));
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short' }) : '');

// screen = the register look (brackets for a loss, rows that stack on a phone); the printed report keeps its paper wording.
const screenMoney = (v) => (v === null || v === undefined ? '–' : auditMoney(Number(v)));
const cell = (screen, label, cls, v) =>
  screen ? html`<td class="${cls}" data-label="${label}">${v}</td>` : html`<td class="${cls}">${v}</td>`;

const roundsTable = (rounds, links = false, screen = false) =>
  html`<div class="aud-scroll">
    <table class="aud-table${screen ? ' aud-stack' : ''}">
      <thead>
        <tr>
          <th>Round</th>
          <th>State</th>
          <th class="num">Items</th>
          <th class="num">People</th>
          <th class="num">Differ</th>
          <th class="num">Net</th>
          ${links ? html`<th></th>` : ''}
        </tr>
      </thead>
      <tbody>
        ${rounds.map((r) => {
          const fin = r.state === 'final';
          return html`<tr>
            ${screen ? html`<td data-label="Round"><strong>${r.label}</strong></td>` : html`<td><strong>${r.label}</strong></td>`}
            ${cell(screen, 'State', '', `${STATE[r.state] ?? r.state}${r.forced ? ` · ${r.forced} forced` : ''}`)}
            ${cell(screen, 'Items', 'num', r.items)} ${cell(screen, 'People', 'num', r.people)}
            ${cell(screen, 'Differ', 'num', (fin ? r.final_variance_count : r.variance_count) ?? '–')}
            ${cell(screen, 'Net', 'num', (screen ? screenMoney : money)(fin ? r.final_variance_value : r.variance_value))}
            ${
              links
                ? html`<td>
                    ${
                      r.state === 'compiled' || fin
                        ? html`<button type="button" class="btn btn-sm btn-ghost" data-act="open" data-id="${r.id}">
                            ${fin ? 'Final' : 'Review'}
                          </button>`
                        : ''
                    }
                  </td>`
                : ''
            }
          </tr>`;
        })}
      </tbody>
    </table>
  </div>`;

export async function mount(el, { ctx } = {}) {
  const perms = ctx?.permissions ?? [];
  const can = (k) => perms.includes(k) || perms.includes('audit.manage');
  const canTrail = can('audit.report') || can('audit.review');
  const view = getView();
  const s = {
    list: [],
    id: view?.engagement ?? null,
    rep: null,
    trail: [],
    more: false,
    busy: false,
    error: null,
    exportRound: null,
    note: '',
    combined: null, // the combined variance report; built once per audit so its picks survive a redraw
  };

  async function loadTrail(reset) {
    if (!canTrail) return;
    const before = reset || !s.trail.length ? null : s.trail[s.trail.length - 1].id;
    const r = await api.auditTrail({ engagementId: s.id, limit: TRAIL_PAGE, before });
    s.trail = reset ? r.rows : [...s.trail, ...r.rows];
    s.more = r.rows.length === TRAIL_PAGE;
  }
  async function loadReport() {
    s.rep = null;
    s.trail = [];
    s.more = false;
    if (!s.id) return;
    s.rep = await api.reportEngagement(s.id);
    s.exportRound = exportable(s.rep.rounds)[0]?.id ?? null;
    s.combined = null;
    if (exportable(s.rep.rounds).length) {
      s.combined = document.createElement('div');
      mountCombinedReport(s.combined, { auditName: s.rep.engagement.name, rounds: s.rep.rounds });
    }
    await loadTrail(true);
  }

  function picker() {
    return html`<section class="card aud-card" aria-label="Choose an audit">
      <label class="field"
        ><span>Audit</span>
        <select data-field="engagement">
          <option value="">Choose…</option>
          ${s.list.map((e) => html`<option value="${e.id}" ${e.id === s.id ? 'selected' : ''}>${e.name}</option>`)}
        </select></label
      >
    </section>`;
  }

  // Excel and CSV files of the results; only rounds that have been compiled (or are final) have any
  function exportCard() {
    const ready = exportable(s.rep.rounds);
    if (ready.length === 0) return '';
    const off = s.busy ? 'disabled' : '';
    return html`<section class="card aud-card no-print" aria-label="Download">
      <h2>One round</h2>
      <p class="muted small">Rounds that are not compiled yet have no results to download.</p>
      <label class="field"
        ><span>Round</span>
        <select data-field="export-round">
          ${ready.map((r) => html`<option value="${r.id}" ${r.id === s.exportRound ? 'selected' : ''}>Round ${r.label}</option>`)}
        </select></label
      >
      <div class="aud-actions">
        <button type="button" class="btn btn-sm btn-primary" data-export="xlsx" ${off}>Excel: this round</button>
        <button type="button" class="btn btn-sm" data-export="variance" ${off}>Variance CSV</button>
        <button type="button" class="btn btn-sm" data-export="missing" ${off}>Missing counts CSV</button>
        <button type="button" class="btn btn-sm" data-export="notes" ${off}>Auditor notes CSV</button>
        <button type="button" class="btn btn-sm" data-export="conflicts" ${off}>Conflicts CSV</button>
      </div>
      <p class="muted small" role="status" data-export-note>${s.note}</p>
    </section>`;
  }

  function report() {
    if (!s.rep) return '';
    const { engagement: e, rounds, people } = s.rep;
    return html` <section class="card aud-card" aria-label="Rounds">
        <h2>${e.name}</h2>
        <p class="muted small">Started ${when(e.created_at)}</p>
        ${rounds.length ? roundsTable(rounds, true, true) : html`<p class="muted">No rounds yet.</p>`}
        <div class="aud-actions no-print"><button type="button" class="btn btn-sm" data-act="print">Print / Save as PDF</button></div>
      </section>
      ${exportCard()} ${s.combined ? html`<div data-combined-host></div>` : ''}
      <section class="card aud-card" aria-label="People">
        <h2>Who counted what</h2>
        ${
          people.length
            ? html`<ul class="aud-list">
                ${people.map(
                  (p) =>
                    html`<li>
                      <span
                        ><strong>${p.name}</strong><br /><span class="muted small"
                          >Round ${p.round} · ${p.items} items · ${ASG[p.status] ?? p.status}</span
                        ></span
                      >
                    </li>`,
                )}
              </ul>`
            : html`<p class="muted">Nobody has been given anything to count.</p>`
        }
      </section>
      ${
        canTrail
          ? html`<section class="card aud-card" aria-label="Audit trail">
              <h2>Audit trail</h2>
              <ul class="aud-list">
                ${s.trail.map(
                  (t) =>
                    html`<li>
                      <span
                        ><strong>${actionText(t.action)}</strong><br /><span class="muted small"
                          >${when(t.at)} · ${t.actor ?? 'System'}${t.reason ? ` · ${t.reason}` : ''}</span
                        ></span
                      >
                    </li>`,
                )}
              </ul>
              ${s.trail.length ? '' : html`<p class="muted">Nothing recorded yet.</p>`}
              ${s.more ? html`<button type="button" class="btn btn-sm btn-ghost" data-act="more" ${s.busy ? 'disabled' : ''}>Show older</button>` : ''}
            </section>`
          : ''
      }`;
  }

  function draw() {
    render(
      el,
      html`<div class="aud">
        ${hero({ title: 'Reports', sub: 'Rounds, results, people and the audit trail', actions: html`<a class="btn btn-ghost btn-sm" href="#/audit">Back</a>` })}
        ${s.error ? html`<p class="note note-error" role="alert">${s.error}</p>` : ''} ${picker()} ${report()}
      </div>`,
    );
    const host = el.querySelector('[data-combined-host]');
    if (host && s.combined) host.replaceWith(s.combined);
  }

  async function run(fn) {
    s.busy = true;
    s.error = null;
    draw();
    try {
      await fn();
    } catch (e) {
      s.error = friendlyError(e).message;
    }
    s.busy = false;
    draw();
  }

  el.onchange = (e) => {
    if (e.target.dataset?.field === 'export-round') {
      s.exportRound = e.target.value;
      return;
    }
    if (e.target.dataset?.field !== 'engagement') return;
    s.id = e.target.value || null;
    if (s.id) setView({ ...(getView() ?? {}), engagement: s.id });
    return run(loadReport);
  };
  async function download(fn) {
    s.busy = true;
    s.error = null;
    s.note = 'Preparing the file…';
    draw();
    try {
      const left = await fn((text) => {
        const note = el.querySelector('[data-export-note]');
        if (note) note.textContent = text;
      });
      s.note = left
        ? `Done. ${left} round${left === 1 ? ' was' : 's were'} left out because ${left === 1 ? 'it has' : 'they have'} no results yet.`
        : 'Done.';
      toast('File ready.');
    } catch (e) {
      s.note = '';
      s.error = e?.message && !e.code ? e.message : friendlyError(e).message;
    }
    s.busy = false;
    draw();
  }
  el.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.export) {
      const round = s.rep.rounds.find((r) => r.id === s.exportRound);
      return round && download(() => exportRound(s.rep.engagement.name, round, b.dataset.export));
    }
    if (b.dataset.act === 'more') return run(() => loadTrail(false));
    if (b.dataset.act === 'open') {
      setView({ engagement: s.id, round: b.dataset.id });
      const r = s.rep.rounds.find((x) => x.id === b.dataset.id);
      location.hash = r?.state === 'final' ? '#/audit/final' : '#/audit/compile';
      return;
    }
    if (b.dataset.act === 'print') {
      const { engagement: x, rounds, people } = s.rep;
      printDocument(
        html`<div class="aud-print">
          <h1>${x.name} · Report</h1>
          ${roundsTable(rounds)}
          <h2>Who counted what</h2>
          <ul>
            ${people.map((p) => html`<li>${p.name}: round ${p.round}, ${p.items} items, ${ASG[p.status] ?? p.status}</li>`)}
          </ul>
        </div>`,
      );
    }
  };

  render(el, loadingCard());
  try {
    s.list = await api.listEngagements(100);
    await loadReport();
  } catch (e) {
    return render(el, errorCard('the reports', friendlyError(e).message));
  }
  draw();
}
