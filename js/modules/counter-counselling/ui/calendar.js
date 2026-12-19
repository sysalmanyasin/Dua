import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import * as api from '../data/api.js';
import { karachiDate, monthOf, monthLabel, longDate, addDays } from '../domain/time.js';
import { buildMonthGrid, shiftMonth, weekdayLabels } from '../domain/calendar.js';
import { shiftLabel } from '../domain/shifts.js';
import { friendlyError } from './common.js';
import { STATE, dayLabel, shiftMark, stateWord, visitState } from './view.js';

const PIN = { done: 'cc-pin-done', upcoming: 'cc-pin-upcoming', due: 'cc-pin-due', missed: 'cc-pin-missed', cancelled: 'cc-pin-cancelled' };
const SHIFT_ORDER = { morning: 0, evening: 1 };
// Morning before Evening; a cancelled visit after the live ones.
const ordered = (items) =>
  items.slice().sort((a, b) => (a.status === 'cancelled') - (b.status === 'cancelled') || SHIFT_ORDER[a.shift] - SHIFT_ORDER[b.shift]);

export async function mount(el) {
  const today = karachiDate();
  const s = { month: monthOf(today), selected: today, companies: [], apps: [], checkins: [], error: '', seq: 0 };
  render(el, html`<div class="card"><p class="muted">Loading calendar…</p></div>`);

  // Only the latest request may draw: a slow answer for an earlier month is dropped.
  async function load() {
    const seq = ++s.seq;
    try {
      // The grid also shows the days of the neighbouring months that complete its first and last week, so those are asked for too.
      const weeks = buildMonthGrid(s.month);
      const first = weeks[0][0].date;
      const last = weeks.at(-1)[6].date;
      const next = shiftMonth(s.month, 1);
      const asks = [api.listCompanies(), api.listAppointments({ month: s.month })];
      if (first < s.month) asks.push(api.listAppointments({ from: first, to: addDays(s.month, -1) }));
      if (last >= next) asks.push(api.listAppointments({ from: next, to: last }));
      const [companies, ...lists] = await Promise.all(asks);
      const apps = [...new Map(lists.flat().map((a) => [a.id, a])).values()];
      const ids = apps.map((a) => a.id);
      const checkins = ids.length ? await api.listCheckins(ids) : [];
      if (seq !== s.seq) return;
      Object.assign(s, { companies, apps, checkins, error: '' });
    } catch (e) {
      if (seq !== s.seq) return;
      s.error = friendlyError(e, 'Could not load the calendar.');
    }
    draw();
  }
  const name = (id) => s.companies.find((c) => c.id === id)?.name ?? 'Company';
  const checkinOf = (id) => s.checkins.find((c) => c.appointment_id === id);
  const stateOf = (a) => visitState(a, checkinOf(a.id), today);

  function summary(weeks) {
    const live = weeks
      .flat()
      .filter((c) => c.inMonth)
      .flatMap((c) => c.items)
      .filter((a) => a.status !== 'cancelled');
    if (live.length === 0) return 'No visits this month.';
    const count = (st) => live.filter((a) => stateOf(a) === st).length;
    const morning = live.filter((a) => a.shift === 'morning').length;
    const tail = [count('due') ? `${count('due')} not checked in` : '', count('missed') ? `${count('missed')} missed` : ''].filter(Boolean);
    return `${live.length} visit${live.length === 1 ? '' : 's'} this month: ${morning} Morning, ${live.length - morning} Evening.${tail.length ? ` ${tail.join(', ')}.` : ''}`;
  }

  function cell(c) {
    const items = ordered(c.items);
    return html`<td>
      <button
        class="cc-day${c.inMonth ? '' : ' cc-out'}${items.length ? ' cc-has' : ''}${c.isToday ? ' cc-today' : ''}${c.date === s.selected ? ' cc-picked' : ''}"
        data-act="pick"
        data-date="${c.date}"
        aria-pressed="${c.date === s.selected ? 'true' : 'false'}"
        ${c.isToday ? html`aria-current="date"` : ''}
        aria-label="${dayLabel({ date: c.date, items, nameOf: name, stateOf })}"
      >
        <span class="cc-daytop"
          ><span class="cc-num">${c.day}</span>${items.length > 2 ? html`<span class="cc-more">+${items.length - 2}</span>` : ''}</span
        >
        ${items.slice(0, 2).map((a) => {
          const st = stateOf(a);
          return html`<span class="cc-pin ${PIN[st]}"
            >${shiftMark(a.shift)}<span class="cc-glyph" aria-hidden="true">${STATE[st].mark}</span></span
          >`;
        })}
      </button>
    </td>`;
  }

  function draw() {
    const weeks = buildMonthGrid(s.month, s.apps, { today });
    const picked = weeks.flat().find((c) => c.date === s.selected);
    const items = ordered(picked?.items ?? []);
    render(
      el,
      html`${hero({ label: 'Counter Counselling', title: 'Calendar', sub: 'Every company visit, month by month.' })}
        ${s.error ? html`<p class="note note-error" role="alert">${s.error}</p>` : ''}
        <div class="cc-split">
          <section class="card cc-calcard">
            <div class="cc-head">
              <button class="btn" data-act="prev" aria-label="Previous month">‹</button>
              <h2 class="cc-month">${monthLabel(s.month)}</h2>
              <button class="btn" data-act="next" aria-label="Next month">›</button>
              <button class="btn" data-act="today">Today</button>
            </div>
            <p class="cc-sum">${summary(weeks)}</p>
            <table class="cc-cal" aria-label="${monthLabel(s.month)}">
              <thead>
                <tr>
                  ${weekdayLabels().map((w) => html`<th scope="col">${w}</th>`)}
                </tr>
              </thead>
              <tbody>
                ${weeks.map(
                  (w) =>
                    html`<tr>
                      ${w.map(cell)}
                    </tr>`,
                )}
              </tbody>
            </table>
          </section>
          <section class="card cc-sheet">
            <h2 class="cc-sheet-title">
              ${longDate(s.selected)}${s.selected === today ? html` <span class="status-word is-open">Today</span>` : ''}
            </h2>
            ${items.length === 0 ? html`<p class="muted">No visits on this day.</p>` : ''}
            <ul class="cc-visits">
              ${items.map(
                (a) =>
                  html`<li class="cc-visit-row">
                    <span class="cc-when">${shiftMark(a.shift)} ${shiftLabel(a.shift)}</span>
                    <span class="cc-name${a.status === 'cancelled' ? ' cc-struck' : ''}">${name(a.company_id)}</span>
                    ${stateWord(stateOf(a))}
                  </li>`,
              )}
            </ul>
            <p class="cc-key">
              <span class="cc-key-item">${shiftMark('morning')} Morning</span>
              <span class="cc-key-item">${shiftMark('evening')} Evening</span>
            </p>
            <p class="cc-key">Under each day: ✓ checked in, ! not checked in, ▲ missed, ○ upcoming, ✕ cancelled.</p>
            <p class="muted small">To add, move or cancel a visit, use Monthly Schedule.</p>
          </section>
        </div>`,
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
      } else {
        draw();
        el.querySelector('.cc-sheet')?.scrollIntoView?.({ block: 'nearest' });
      }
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
