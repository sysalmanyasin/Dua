import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import * as api from '../data/api.js';
import { karachiDate, monthOf, longDate, monthLabel, isIsoDate } from '../domain/time.js';
import { friendlyError, newKey, statusWords } from './common.js';

export async function mount(el, { ctx } = {}) {
  const canManage = new Set(ctx?.permissions ?? []).has('counter_counselling.manage');
  const today = karachiDate();
  const s = {
    month: monthOf(today),
    companies: [],
    apps: [],
    companyId: '',
    date: '',
    moveDate: {},
    key: newKey(),
    error: '',
    busy: false,
  };
  render(el, html`<div class="card"><p class="muted">Loading schedule…</p></div>`);

  async function load() {
    try {
      [s.companies, s.apps] = await Promise.all([api.listCompanies(), api.listAppointments({ month: s.month })]);
      s.error = '';
    } catch (e) {
      s.error = friendlyError(e, 'Could not load the schedule.');
    }
    draw();
  }
  const name = (id) => s.companies.find((c) => c.id === id)?.name ?? 'Company';
  async function run(fn, fail) {
    s.busy = true;
    s.error = '';
    draw();
    try {
      await fn();
      s.key = newKey();
    } catch (e) {
      s.error = friendlyError(e, fail);
    }
    s.busy = false;
    await load();
  }
  function draw() {
    const live = s.apps.filter((a) => a.status !== 'cancelled');
    const scheduledIds = new Set(live.map((a) => a.company_id));
    const unscheduled = s.companies.filter((c) => c.active && !scheduledIds.has(c.id));
    render(
      el,
      html`${hero({ label: 'Counter Counselling', title: 'Monthly Schedule', sub: 'Give each company its counselling date for the month.' })}
        ${s.error ? html`<p class="note note-error" role="alert">${s.error}</p>` : ''}
        <section class="card">
          <label class="field"><span>Month</span><input id="cc-month" type="month" value="${s.month.slice(0, 7)}" /></label>
          <p class="muted small">
            ${monthLabel(s.month)} · ${live.length} visit${live.length === 1 ? '' : 's'} scheduled · ${unscheduled.length} active
            compan${unscheduled.length === 1 ? 'y' : 'ies'} without a date
          </p>
          ${
            canManage
              ? html`<h2>Add a date</h2>
                  <label class="field"
                    ><span>Company</span
                    ><select id="cc-company">
                      <option value="">Choose a company</option>
                      ${s.companies.filter((c) => c.active).map((c) => html`<option value="${c.id}" ${s.companyId === c.id ? 'selected' : ''}>${c.name}</option>`)}
                    </select></label
                  >
                  <label class="field"><span>Date</span><input id="cc-date" type="date" min="${today}" value="${s.date}" /></label>
                  <div class="actions"><button class="btn btn-primary" data-act="add" ${s.busy ? 'disabled' : ''}>Schedule</button></div>`
              : ''
          }
        </section>
        <section class="card">
          <h2>Visits</h2>
          ${s.apps.length === 0 ? html`<p class="muted">Nothing scheduled this month.</p>` : ''}
          ${s.apps.map(
            (a) =>
              html`<div class="row cc-row">
                <div>
                  <strong>${name(a.company_id)}</strong>
                  <div class="muted small">${longDate(a.scheduled_date)} · ${statusWords[a.status]}</div>
                </div>
                ${
                  canManage && a.status === 'upcoming'
                    ? html`<div class="actions">
                        <input type="date" min="${today}" data-move="${a.id}" value="${s.moveDate[a.id] ?? ''}" aria-label="New date" />
                        <button class="btn btn-sm" data-act="move" data-id="${a.id}" ${s.busy ? 'disabled' : ''}>Reschedule</button>
                        <button class="btn btn-sm" data-act="cancel" data-id="${a.id}" ${s.busy ? 'disabled' : ''}>Cancel</button>
                      </div>`
                    : ''
                }
              </div>`,
          )}
        </section>
        ${
          unscheduled.length
            ? html`<section class="card">
                <h2>Still without a date</h2>
                ${unscheduled.map((c) => html`<div class="muted">${c.name}</div>`)}
              </section>`
            : ''
        }`,
    );
  }
  el.addEventListener('change', (e) => {
    if (e.target.id === 'cc-month' && /^\d{4}-\d{2}$/.test(e.target.value)) {
      s.month = `${e.target.value}-01`;
      load();
    } else if (e.target.id === 'cc-company') s.companyId = e.target.value;
    else if (e.target.id === 'cc-date') s.date = e.target.value;
    else if (e.target.dataset.move) s.moveDate[e.target.dataset.move] = e.target.value;
  });
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || s.busy) return;
    if (b.dataset.act === 'add') {
      if (!s.companyId || !isIsoDate(s.date)) {
        s.error = 'Choose a company and a date.';
        return draw();
      }
      await run(() => api.createAppointment(s.companyId, s.date, s.key), 'Could not schedule the visit.');
      s.date = '';
    } else if (b.dataset.act === 'move') {
      const to = s.moveDate[b.dataset.id];
      if (!isIsoDate(to)) {
        s.error = 'Choose the new date first.';
        return draw();
      }
      await run(() => api.rescheduleAppointment(b.dataset.id, to, s.key), 'Could not reschedule the visit.');
    } else if (b.dataset.act === 'cancel') {
      if (!globalThis.confirm?.('Cancel this visit?')) return;
      await run(() => api.cancelAppointment(b.dataset.id, '', s.key), 'Could not cancel the visit.');
    }
  });
  await load();
}
