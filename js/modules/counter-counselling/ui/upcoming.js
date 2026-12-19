import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import * as api from '../data/api.js';
import { karachiDate, addDays, longDate, karachiStamp } from '../domain/time.js';
import { REMINDERS, REMINDER_KINDS, dueReminders, reminderState, reminderMessage } from '../domain/reminders.js';
import { getWhatsAppProvider } from '../domain/whatsapp.js';
import { shiftLabel, attendanceAlertTime } from '../domain/shifts.js';
import { friendlyError, newKey } from './common.js';
import { shiftMark, shortWeekday, stateWord, tag, visitState } from './view.js';

export async function mount(el, { ctx } = {}) {
  const canManage = new Set(ctx?.permissions ?? []).has('counter_counselling.manage');
  const s = { companies: [], apps: [], checkins: [], history: [], opened: new Set(), error: '', busy: false };
  render(el, html`<div class="card"><p class="muted">Loading upcoming visits…</p></div>`);

  async function load() {
    try {
      // Preparing is idempotent: opening this page any number of times never duplicates a reminder.
      if (canManage) await api.prepareReminders().catch(() => null);
      const from = addDays(karachiDate(), -7);
      [s.companies, s.apps] = await Promise.all([api.listCompanies(), api.listAppointments({ from, to: addDays(karachiDate(), 45) })]);
      const ids = s.apps.map((a) => a.id);
      [s.checkins, s.history] = ids.length
        ? await Promise.all([api.listCheckins(ids), api.listHistory({ appointmentIds: ids })])
        : [[], []];
      s.error = '';
    } catch (e) {
      s.error = friendlyError(e, 'Could not load upcoming visits.');
    }
    draw();
  }
  const company = (id) => s.companies.find((c) => c.id === id);
  const checkinOf = (id) => s.checkins.find((c) => c.appointment_id === id);

  function reminderRows(a, ck) {
    const co = company(a.company_id);
    // Show reminders that are due now or already have a record for the current date; never a 6 PM one for a checked-in company.
    const due = new Set(dueReminders(a, ck));
    return REMINDER_KINDS.filter((k) => {
      const st = reminderState(s.history, a.id, k, a.scheduled_date);
      return (due.has(k) && st.prepared) || st.sent;
    }).map((k) => {
      const st = reminderState(s.history, a.id, k, a.scheduled_date);
      const key = `${a.id}:${k}`;
      if (!REMINDERS[k].toCompany)
        return html`<div class="cc-reminder">
          <span class="cc-rowmain"
            ><span>${REMINDERS[k].label} (${attendanceAlertTime(a.shift)})</span
            ><span class="cc-when">Mark them checked in when they arrive.</span></span
          >
          ${tag('✓', 'Staff alerted', 'is-ok')}
        </div>`;
      return html`<div class="cc-reminder">
        <span>${REMINDERS[k].label}</span>
        ${st.sent ? tag('✓', 'Sent', 'is-ok') : s.opened.has(key) ? tag('…', 'Waiting for you to confirm', 'is-attention') : tag('○', 'Ready')}
        ${
          canManage && !st.sent && co
            ? html`<span class="cc-actions">
                <button class="btn" data-act="open" data-id="${a.id}" data-kind="${k}">Open WhatsApp</button>
                ${s.opened.has(key) ? html`<button class="btn btn-primary" data-act="sent" data-id="${a.id}" data-kind="${k}">I sent it</button>` : ''}
              </span>`
            : ''
        }
      </div>`;
    });
  }

  function visit(a, today, { chip }) {
    const ck = checkinOf(a.id);
    const co = company(a.company_id);
    const stamp = ck?.checked_in_at ? karachiStamp(ck.checked_in_at) : '';
    return html`<li class="cc-visit">
      <div class="cc-plan-row${chip ? '' : ' cc-nochip'}">
        ${chip ? html`<span class="cc-chip">${shortWeekday(a.scheduled_date)} ${Number(a.scheduled_date.slice(8))}</span>` : ''}
        <span class="cc-rowmain"
          ><span class="cc-name">${co?.name ?? 'Company'}</span
          ><span class="cc-when">${shiftMark(a.shift)} ${shiftLabel(a.shift)}${stamp ? `, ${stamp}` : ''}</span></span
        >
        ${stateWord(visitState(a, ck, today))}
      </div>
      ${
        canManage && a.scheduled_date <= today && ck?.status !== 'checked_in'
          ? html`<div class="cc-actions">
              <button class="btn btn-primary" data-act="checkin" data-id="${a.id}" ${s.busy ? 'disabled' : ''}>Mark checked in</button>
            </div>`
          : ''
      }
      ${reminderRows(a, ck)}
    </li>`;
  }

  const summary = (rows, now, missed) =>
    `${rows.length} upcoming visit${rows.length === 1 ? '' : 's'}: ${now.length} today${missed.length ? `, ${missed.length} earlier and not checked in` : ''}.`;

  function draw() {
    const today = karachiDate();
    const rows = s.apps.filter((a) => a.status === 'upcoming').sort((x, y) => x.scheduled_date.localeCompare(y.scheduled_date));
    const now = rows.filter((a) => a.scheduled_date === today);
    const missed = rows.filter((a) => a.scheduled_date < today);
    const coming = rows.filter((a) => a.scheduled_date > today);
    const dates = [...new Set(coming.map((a) => a.scheduled_date))];
    render(
      el,
      html`${hero({ label: 'Counter Counselling', title: 'Upcoming Counselling', sub: 'Reminders and check-in for upcoming visits.' })}
      ${s.error ? html`<p class="note note-error" role="alert">${s.error}</p>` : ''}
      ${
        rows.length === 0
          ? html`<section class="card"><p class="muted">No upcoming visits.</p></section>`
          : html`<p class="cc-sum cc-sum-page">${summary(rows, now, missed)}</p>
              <section class="card">
                <h2>Today (${now.length})</h2>
                ${now.length === 0 ? html`<p class="muted">No visits today.</p>` : ''}
                <ul class="cc-visits cc-today-list">
                  ${now.map((a) => visit(a, today, { chip: false }))}
                </ul>
              </section>
              ${
                missed.length
                  ? html`<section class="card">
                      <h2>Earlier, not checked in (${missed.length})</h2>
                      <ul class="cc-visits cc-missed">
                        ${missed.map((a) => visit(a, today, { chip: true }))}
                      </ul>
                    </section>`
                  : ''
              }
              ${
                coming.length
                  ? html`<section class="card cc-coming">
                      <h2>Coming up (${coming.length})</h2>
                      ${dates.map(
                        (d) =>
                          html`<h3 class="cc-weekhead">${longDate(d)}</h3>
                            <ul class="cc-visits">
                              ${coming.filter((a) => a.scheduled_date === d).map((a) => visit(a, today, { chip: false }))}
                            </ul>`,
                      )}
                    </section>`
                  : ''
              }`
      }`,
    );
  }

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || s.busy) return;
    const a = s.apps.find((x) => x.id === b.dataset.id);
    if (!a) return;
    const key = `${a.id}:${b.dataset.kind}`;
    if (b.dataset.act === 'open') {
      const co = company(a.company_id);
      try {
        const provider = getWhatsAppProvider();
        await provider.deliver(
          provider.prepare({ number: co.whatsapp_number, message: reminderMessage(b.dataset.kind, a.scheduled_date) }),
        );
        s.opened.add(key);
        s.error = '';
      } catch (err) {
        s.error = friendlyError(err, 'Could not open WhatsApp for this number.');
      }
      draw();
    } else if (b.dataset.act === 'sent' || b.dataset.act === 'checkin') {
      s.busy = true;
      draw();
      try {
        if (b.dataset.act === 'sent') await api.markReminderSent(a.id, b.dataset.kind, newKey());
        else await api.recordCheckin(a.id, newKey());
        s.opened.delete(key);
        s.error = '';
      } catch (err) {
        s.error = friendlyError(err, 'Could not save that.');
      }
      s.busy = false;
      const reason = s.error;
      await load();
      if (reason) {
        s.error = reason;
        draw();
      }
    }
  });
  await load();
}
