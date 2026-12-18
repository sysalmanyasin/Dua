import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import * as api from '../data/api.js';
import { karachiDate, monthOf, monthLabel, longDate } from '../domain/time.js';
import { buildMonthGrid, shiftMonth, weekdayLabels, dayCounts, byShift } from '../domain/calendar.js';
import { SHIFT_IDS, SHIFTS } from '../domain/shifts.js';
import { friendlyError, statusWords } from './common.js';

export async function mount(el) {
  const today = karachiDate();
  const s = { month: monthOf(today), selected: today, companies: [], apps: [], checkins: [], error: '' };
  render(el, html`<div class="card"><p class="muted">Loading calendar…</p></div>`);

  async function load() {
    try {
      [s.companies, s.apps] = await Promise.all([api.listCompanies(), api.listAppointments({ month: s.month })]);
      const ids = s.apps.map((a) => a.id);
      s.checkins = ids.length ? await api.listCheckins(ids) : [];
      s.error = '';
    } catch (e) {
      s.error = friendlyError(e, 'Could not load the calendar.');
    }
    draw();
  }
  const name = (id) => s.companies.find((c) => c.id === id)?.name ?? 'Company';
  const checkinOf = (id) => s.checkins.find((c) => c.appointment_id === id);

  function draw() {
    const weeks = buildMonthGrid(s.month, s.apps, { today });
    const picked = weeks.flat().find((c) => c.date === s.selected);
    const items = picked?.items ?? [];
    render(
      el,
      html`${hero({ label: 'Counter Counselling', title: 'Calendar', sub: 'Every company visit, month by month.' })}
        ${s.error ? html`<p class="note note-error" role="alert">${s.error}</p>` : ''}
        <section class="card">
          <div class="cc-cal-head">
            <button class="btn btn-sm" data-act="prev" aria-label="Previous month">‹</button>
            <strong>${monthLabel(s.month)}</strong>
            <button class="btn btn-sm" data-act="next" aria-label="Next month">›</button>
            <button class="btn btn-sm" data-act="today">Today</button>
          </div>
          <div class="cc-cal" role="grid" aria-label="${monthLabel(s.month)}">
            ${weekdayLabels().map((w) => html`<div class="cc-cal-dow" role="columnheader">${w}</div>`)}
            ${weeks.flat().map((c) => {
              const n = dayCounts(c.items);
              return html`<button
                class="cc-cal-day ${c.inMonth ? '' : 'cc-out'} ${c.isToday ? 'cc-today' : ''} ${c.date === s.selected ? 'cc-picked' : ''}"
                data-act="pick"
                data-date="${c.date}"
                aria-label="${longDate(c.date)}${n.live ? `, ${n.live} visit${n.live === 1 ? '' : 's'}` : ''}"
              >
                <span class="cc-cal-num">${c.day}</span>
                ${n.live ? html`<span class="cc-cal-count">${n.live}</span>` : ''}
                ${c.items
                  .filter((a) => a.status !== 'cancelled')
                  .slice(0, 2)
                  .map((a) => html`<span class="cc-cal-chip">${a.shift === 'morning' ? 'M' : 'E'} · ${name(a.company_id)}</span>`)}
              </button>`;
            })}
          </div>
        </section>
        <section class="card">
          <h2>${longDate(s.selected)}</h2>
          ${items.length === 0 ? html`<p class="muted">No visits on this day.</p>` : ''}
          ${SHIFT_IDS.map((id) => {
            const rows = byShift(items)[id];
            return rows.length === 0
              ? ''
              : html`<h3>${SHIFTS[id].label}</h3>
                  ${rows.map((a) => {
                    const ck = checkinOf(a.id);
                    return html`<div class="row cc-row">
                      <strong class="${a.status === 'cancelled' ? 'cc-cancelled' : ''}">${name(a.company_id)}</strong>
                      <span class="muted small"
                        >${statusWords[a.status]}${a.status === 'upcoming' && ck ? ` · ${statusWords[ck.status]}` : ''}</span
                      >
                    </div>`;
                  })}`;
          })}
          <p class="muted small">To add, move or cancel a visit, use Monthly Schedule.</p>
        </section>`,
    );
  }

  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'pick') {
      s.selected = b.dataset.date;
      if (monthOf(s.selected) !== s.month) {
        s.month = monthOf(s.selected);
        load();
      } else draw();
    } else if (act === 'prev' || act === 'next') {
      s.month = shiftMonth(s.month, act === 'next' ? 1 : -1);
      s.selected = s.month;
      load();
    } else if (act === 'today') {
      s.month = monthOf(today);
      s.selected = today;
      load();
    }
  });
  await load();
}
