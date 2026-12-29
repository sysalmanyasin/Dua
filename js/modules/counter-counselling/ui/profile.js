import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import * as api from '../data/api.js';
import { karachiDate, longDate, shortDate, karachiStamp, monthOf, monthLabel } from '../domain/time.js';
import { shiftMonth } from '../domain/calendar.js';
import { shiftLabel } from '../domain/shifts.js';
import { companyReport, combinedReport, filterTimeline, inMonth, EVENT_LABELS } from '../domain/reporting.js';
import { REMINDERS } from '../domain/reminders.js';
import { friendlyError, SELECTED_COMPANY_KEY } from './common.js';
import { shiftMark, stateWord, tag, visitState } from './view.js';

const rate = (r) => (r === null ? '—' : `${r}%`);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const shiftLine = (r, shift) => `${r.byShift[shift].checkedIn}/${r.byShift[shift].total} (${rate(r.byShift[shift].attendanceRate)})`;
// The formula is unchanged (CCS-6): checked in divided by ALL scheduled visits, cancelled ones included.
const made = (r) => `${r.checkedIn} checked in of ${r.total} scheduled`;

export async function mount(el) {
  const s = {
    companies: [],
    apps: [],
    checkins: [],
    history: [],
    companyId: '',
    month: monthOf(karachiDate()),
    from: '',
    to: '',
    error: '',
    open: {},
  };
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

  const fold = (key, title, count, body) =>
    html`<details class="cc-fold" data-fold="${key}" ${s.open[key] ? 'open' : ''}>
      <summary><span>${title}</span><span class="cc-count">${count}</span></summary>
      <div class="cc-fold-body">${body}</div>
    </details>`;

  function draw() {
    const data = inMonth({ appointments: s.apps, checkins: s.checkins, history: s.history }, s.month, {
      dateOf: (e) => karachiDate(e.created_at),
    });
    const all = combinedReport(data);
    const co = s.companies.find((c) => c.id === s.companyId);
    const rep = co ? companyReport(co.id, data) : null;
    const today = karachiDate();
    const mine = rep ? data.appointments.filter((a) => a.company_id === co.id) : [];
    const timeline = rep
      ? filterTimeline(
          data.history.filter((h) => h.company_id === co.id),
          { from: s.from, to: s.to, dateOf: (e) => karachiDate(e.created_at) },
        )
      : [];
    const missedIds = new Set(s.checkins.filter((c) => c.status === 'missed').map((c) => c.appointment_id));
    // Next visit and last check-in are facts about the company today, so they look at every month.
    const theirs = co ? s.apps.filter((a) => a.company_id === co.id) : [];
    const next = theirs
      .filter((a) => a.status === 'upcoming' && a.scheduled_date >= today && !missedIds.has(a.id))
      .sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date))[0];
    const last = co
      ? companyReport(co.id, { appointments: s.apps, checkins: s.checkins }).checkins.find(
          (c) => c.status === 'checked_in' && c.scheduled_date,
        )
      : undefined;

    const figures = (r) =>
      html`<dl class="cc-figs">
        <div>
          <dt>Scheduled</dt>
          <dd>${r.total}</dd>
        </div>
        <div>
          <dt>Checked in</dt>
          <dd>${r.checkedIn}</dd>
        </div>
        <div>
          <dt>Missed</dt>
          <dd>${r.missed}</dd>
        </div>
        <div>
          <dt>Cancelled</dt>
          <dd>${r.cancelled}</dd>
        </div>
        <div>
          <dt>Still to come</dt>
          <dd>${r.pending}</dd>
        </div>
      </dl>`;

    const companyCard =
      co && !rep.total
        ? html`<p class="muted">
            No visits for this company in ${monthLabel(s.month)}. <a href="#/counter-counselling/schedule">Schedule one</a>.
          </p>`
        : co
          ? html`<div class="cc-attendance">
                <span class="cc-attendance-fig">${rate(rep.attendanceRate)}</span>
                <span class="cc-attendance-text"
                  ><strong>Attendance</strong><br />${made(rep)}. A cancelled visit counts as not attended.</span
                >
              </div>
              ${figures(rep)}
              <ul class="cc-shifts">
                ${['morning', 'evening'].map((sh) => html`<li>${shiftMark(sh)} <span>${shiftLabel(sh)}</span> <span class="cc-figure">${shiftLine(rep, sh)}</span></li>`)}
              </ul>
              <p class="cc-visits-line">
                ${next ? `Next visit: ${longDate(next.scheduled_date)}, ${shiftLabel(next.shift)}.` : 'No visit coming up.'}
                ${last ? `Last check-in: ${longDate(last.scheduled_date)}.` : 'No check-in yet.'}
              </p>`
          : html`<p class="muted">Add a company first.</p>`;

    render(
      el,
      html`${hero({ title: 'Company reports', sub: 'Figures are worked out from the records each time you open this page.' })}
        ${s.error ? html`<p class="note note-error" role="alert">${s.error}</p>` : ''}
        <section class="card">
          <div class="cc-head">
            <button class="btn" data-act="prev" aria-label="Previous month">‹</button>
            <h2 class="cc-month">${monthLabel(s.month)}</h2>
            <button class="btn" data-act="next" aria-label="Next month">›</button>
          </div>
          <label class="field cc-pickmonth"
            ><span>Go to month</span><input id="cc-month" type="month" value="${s.month.slice(0, 7)}"
          /></label>
        </section>
        <section class="card">
          <label class="field"
            ><span>Company</span
            ><select id="cc-company">
              ${s.companies.map((c) => html`<option value="${c.id}" ${c.id === s.companyId ? 'selected' : ''}>${c.name}</option>`)}
            </select></label
          >
          ${co ? html`<p class="cc-sum cc-sum-flush">${co.representative_name} · <span class="cc-figure">${co.whatsapp_number}</span> ${co.active ? tag('✓', 'Active', 'is-ok') : tag('✕', 'Inactive')}</p>` : ''}
          ${companyCard}
        </section>
        ${
          co
            ? html`<section class="cc-folds">
                ${fold(
                  'checkins',
                  'Check-ins',
                  rep.checkins.length,
                  html`${rep.checkins.length === 0 ? html`<p class="muted">No visits this month.</p>` : ''}
                    <ul class="cc-ledger">
                      ${rep.checkins.map(
                        (c) =>
                          html`<li>
                            <span>${c.scheduled_date ? longDate(c.scheduled_date) : ''}</span>
                            <span class="cc-when"
                              >${stateWord(visitState(mine.find((a) => a.id === c.appointment_id) ?? { status: 'upcoming', scheduled_date: c.scheduled_date ?? today }, c, today))}${c.checked_in_at ? ` ${karachiStamp(c.checked_in_at)}` : ''}</span
                            >
                          </li>`,
                      )}
                    </ul>`,
                )}
                ${fold(
                  'reminders',
                  'Reminders',
                  rep.reminderHistory.length,
                  html`${rep.reminderHistory.length === 0 ? html`<p class="muted">No reminders this month.</p>` : ''}
                    <ul class="cc-ledger">
                      ${rep.reminderHistory.map(
                        (r) =>
                          html`<li>
                            <span>${REMINDERS[r.reminder_kind]?.label} · ${shortDate(r.reminder_for_date)}</span>
                            <span class="cc-when"
                              >${r.reminder_kind === 'checkin_6pm' ? tag('✓', 'Staff alerted', 'is-ok') : r.event_type === 'reminder_sent' ? tag('✓', 'Sent', 'is-ok') : tag('○', 'Prepared')}
                              ${karachiStamp(r.created_at)}</span
                            >
                          </li>`,
                      )}
                    </ul>
                    <p class="cc-sum cc-sum-flush">
                      WhatsApp reminders prepared ${rep.reminders.prepared}, sent ${rep.reminders.sent}, waiting ${rep.reminders.waiting}.
                      Staff alerts ${rep.reminders.staffAlerts}.
                    </p>`,
                )}
                ${fold(
                  'timeline',
                  'Timeline',
                  plural(data.history.filter((h) => h.company_id === co.id).length, 'event', 'events'),
                  html`<div class="cc-filter-row">
                      <label class="field"><span>From</span><input id="cc-from" type="date" value="${s.from}" /></label>
                      <label class="field"><span>To</span><input id="cc-to" type="date" value="${s.to}" /></label>
                    </div>
                    <p class="cc-sum cc-sum-flush">
                      ${plural(mine.length, 'appointment', 'appointments')} · ${plural(timeline.length, 'event', 'events')} in range
                    </p>
                    <ul class="cc-ledger">
                      ${timeline.map((e) => html`<li><span>${EVENT_LABELS[e.event_type] ?? e.event_type}</span><span class="cc-when">${karachiStamp(e.created_at)}</span></li>`)}
                    </ul>`,
                )}
              </section>`
            : ''
        }
        <section class="card">
          <p class="cc-all">
            <strong>All companies (${all.companies}), ${monthLabel(s.month)}.</strong> Attendance ${rate(all.attendanceRate)}, ${made(all)}.
            Morning ${shiftLine(all, 'morning')}, Evening ${shiftLine(all, 'evening')}. Missed ${all.missed}, reminders sent
            ${all.remindersSent}.
          </p>
        </section>`,
    );
  }
  // toggle does not bubble, so it is caught on the way down. A fold you opened stays open when the page redraws.
  el.addEventListener(
    'toggle',
    (e) => {
      const key = e.target?.dataset?.fold;
      if (key) s.open[key] = e.target.open;
    },
    true,
  );
  // The From and To dates narrow the month on screen, so they start again when the month changes.
  const goToMonth = (month) => {
    s.month = month;
    s.from = '';
    s.to = '';
    draw();
  };
  el.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'prev' || act === 'next') goToMonth(shiftMonth(s.month, act === 'next' ? 1 : -1));
  });
  el.addEventListener('change', (e) => {
    if (e.target.id === 'cc-month') {
      if (/^\d{4}-\d{2}$/.test(e.target.value)) goToMonth(`${e.target.value}-01`);
      return;
    }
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
