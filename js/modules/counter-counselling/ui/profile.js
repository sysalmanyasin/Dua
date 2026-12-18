import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import * as api from '../data/api.js';
import { karachiDate, longDate, shortDate, karachiStamp } from '../domain/time.js';
import { companyReport, combinedReport, filterTimeline, EVENT_LABELS } from '../domain/reporting.js';
import { REMINDERS } from '../domain/reminders.js';
import { friendlyError, SELECTED_COMPANY_KEY, statusWords } from './common.js';

const rate = (r) => (r === null ? '—' : `${r}%`);
const split = (r) =>
  `Morning ${r.byShift.morning.checkedIn}/${r.byShift.morning.total} (${rate(r.byShift.morning.attendanceRate)}) · Evening ${r.byShift.evening.checkedIn}/${r.byShift.evening.total} (${rate(r.byShift.evening.attendanceRate)})`;

export async function mount(el) {
  const s = { companies: [], apps: [], checkins: [], history: [], companyId: '', from: '', to: '', error: '' };
  try {
    s.companyId = sessionStorage.getItem(SELECTED_COMPANY_KEY) ?? '';
  } catch {
    s.companyId = '';
  }
  render(el, html`<div class="card"><p class="muted">Loading reports…</p></div>`);

  async function load() {
    try {
      [s.companies, s.apps] = await Promise.all([api.listCompanies(), api.listAppointments()]);
      [s.checkins, s.history] = await Promise.all([api.listCheckins(), api.listHistory()]);
      if (!s.companies.some((c) => c.id === s.companyId)) s.companyId = s.companies[0]?.id ?? '';
      s.error = '';
    } catch (e) {
      s.error = friendlyError(e, 'Could not load reports.');
    }
    draw();
  }
  function draw() {
    const data = { appointments: s.apps, checkins: s.checkins, history: s.history };
    const all = combinedReport(data);
    const co = s.companies.find((c) => c.id === s.companyId);
    const rep = co ? companyReport(co.id, data) : null;
    const timeline = rep
      ? filterTimeline(
          s.history.filter((h) => h.company_id === co.id),
          { from: s.from, to: s.to, dateOf: (e) => karachiDate(e.created_at) },
        )
      : [];
    const apps = rep ? s.apps.filter((a) => a.company_id === co.id).sort((a, b) => b.scheduled_date.localeCompare(a.scheduled_date)) : [];
    const figures = (r) =>
      html`<div class="cc-figures">
        <div><strong>${r.total}</strong><span>Scheduled</span></div>
        <div><strong>${r.completed}</strong><span>Completed</span></div>
        <div><strong>${r.cancelled}</strong><span>Cancelled</span></div>
        <div><strong>${r.pending}</strong><span>Pending</span></div>
        <div><strong>${r.checkedIn}</strong><span>Checked in</span></div>
        <div><strong>${rate(r.attendanceRate)}</strong><span>Attendance</span></div>
      </div>`;
    render(
      el,
      html`${hero({ label: 'Counter Counselling', title: 'Company Reports', sub: 'Figures are worked out from the records each time you open this page.' })}
        ${s.error ? html`<p class="note note-error" role="alert">${s.error}</p>` : ''}
        <section class="card">
          <h2>All companies (${all.companies})</h2>
          ${figures(all)}
          <p class="muted small">
            ${split(all)}. Missed: ${all.missed} · Reminders sent: ${all.remindersSent}. Attendance = checked in ÷ all scheduled visits.
          </p>
        </section>
        <section class="card">
          <label class="field"
            ><span>Company</span
            ><select id="cc-company">
              ${s.companies.map((c) => html`<option value="${c.id}" ${c.id === s.companyId ? 'selected' : ''}>${c.name}</option>`)}
            </select></label
          >
          ${
            co
              ? html`<p class="muted small">${co.representative_name} · ${co.whatsapp_number} · ${co.active ? '✓ Active' : '✕ Inactive'}</p>
                  ${figures(rep)}
                  <p class="muted small">
                    ${split(rep)} · Missed: ${rep.missed} · WhatsApp reminders prepared ${rep.reminders.prepared}, sent
                    ${rep.reminders.sent}, waiting ${rep.reminders.waiting} · staff alerts ${rep.reminders.staffAlerts}
                  </p>`
              : html`<p class="muted">Add a company first.</p>`
          }
        </section>
        ${
          co
            ? html`<section class="card">
                  <h2>Check-in history</h2>
                  ${rep.checkins.length === 0 ? html`<p class="muted">No visits yet.</p>` : ''}
                  ${rep.checkins.map(
                    (c) =>
                      html`<div class="row cc-row">
                        <span>${c.scheduled_date ? longDate(c.scheduled_date) : ''}</span
                        ><span class="muted small"
                          >${statusWords[c.status]}${c.checked_in_at ? ` · ${karachiStamp(c.checked_in_at)}` : ''}</span
                        >
                      </div>`,
                  )}
                </section>
                <section class="card">
                  <h2>Reminders</h2>
                  ${rep.reminderHistory.length === 0 ? html`<p class="muted">No reminders yet.</p>` : ''}
                  ${rep.reminderHistory.map(
                    (r) =>
                      html`<div class="row cc-row">
                        <span>${REMINDERS[r.reminder_kind]?.label} · ${shortDate(r.reminder_for_date)}</span
                        ><span class="muted small"
                          >${r.reminder_kind === 'checkin_6pm' ? '✓ Staff alerted' : r.event_type === 'reminder_sent' ? '✓ Sent' : '○ Prepared'}
                          · ${karachiStamp(r.created_at)}</span
                        >
                      </div>`,
                  )}
                </section>
                <section class="card">
                  <h2>Timeline</h2>
                  <div class="cc-filter">
                    <label class="field"><span>From</span><input id="cc-from" type="date" value="${s.from}" /></label>
                    <label class="field"><span>To</span><input id="cc-to" type="date" value="${s.to}" /></label>
                  </div>
                  <p class="muted small">
                    ${apps.length} appointment${apps.length === 1 ? '' : 's'} · ${timeline.length} event${timeline.length === 1 ? '' : 's'}
                    in range
                  </p>
                  ${timeline.map(
                    (e) =>
                      html`<div class="row cc-row">
                        <span>${EVENT_LABELS[e.event_type] ?? e.event_type}</span
                        ><span class="muted small">${karachiStamp(e.created_at)}</span>
                      </div>`,
                  )}
                </section>`
            : ''
        }`,
    );
  }
  el.addEventListener('change', (e) => {
    if (e.target.id === 'cc-company') {
      s.companyId = e.target.value;
      try {
        sessionStorage.setItem(SELECTED_COMPANY_KEY, s.companyId);
      } catch {
        /* the choice just is not remembered */
      }
    } else if (e.target.id === 'cc-from') s.from = e.target.value;
    else if (e.target.id === 'cc-to') s.to = e.target.value;
    else return;
    draw();
  });
  await load();
}
