import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import * as api from '../data/api.js';
import { karachiDate, addDays, longDate, karachiStamp } from '../domain/time.js';
import { REMINDERS, REMINDER_KINDS, dueReminders, reminderState, reminderMessage } from '../domain/reminders.js';
import { getWhatsAppProvider } from '../domain/whatsapp.js';
import { shiftLabel, attendanceAlertTime } from '../domain/shifts.js';
import { friendlyError, newKey, statusWords } from './common.js';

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
          <span>${REMINDERS[k].label} (${attendanceAlertTime(a.shift)}) · ✓ Staff alerted. Mark them checked in when they arrive.</span>
        </div>`;
      return html`<div class="cc-reminder">
        <span>${REMINDERS[k].label} · ${st.sent ? '✓ Sent' : s.opened.has(key) ? '… Waiting for you to confirm' : '○ Ready'}</span>
        ${
          canManage && !st.sent && co
            ? html`<span class="actions">
                <button class="btn btn-sm" data-act="open" data-id="${a.id}" data-kind="${k}">Open WhatsApp</button>
                ${s.opened.has(key) ? html`<button class="btn btn-sm btn-primary" data-act="sent" data-id="${a.id}" data-kind="${k}">I sent it</button>` : ''}
              </span>`
            : ''
        }
      </div>`;
    });
  }

  function draw() {
    const today = karachiDate();
    const rows = s.apps.filter((a) => a.status === 'upcoming').sort((x, y) => x.scheduled_date.localeCompare(y.scheduled_date));
    render(
      el,
      html`${hero({ label: 'Counter Counselling', title: 'Upcoming Counselling', sub: 'Reminders and check-in for upcoming visits.' })}
        ${s.error ? html`<p class="note note-error" role="alert">${s.error}</p>` : ''}
        <section class="card">
          <h2>Upcoming visits (${rows.length})</h2>
          ${rows.length === 0 ? html`<p class="muted">No upcoming visits.</p>` : ''}
          ${rows.map((a) => {
            const ck = checkinOf(a.id);
            const co = company(a.company_id);
            return html`<div class="cc-visit">
              <div class="row cc-row">
                <div>
                  <strong>${co?.name ?? 'Company'}</strong>
                  <div class="muted small">
                    ${longDate(a.scheduled_date)}${a.scheduled_date === today ? ' · Today' : ''} · ${shiftLabel(a.shift)} ·
                    ${statusWords[ck?.status ?? 'pending']}${ck?.checked_in_at ? ` ${karachiStamp(ck.checked_in_at)}` : ''}
                  </div>
                </div>
                ${
                  canManage && a.scheduled_date <= today && ck?.status !== 'checked_in'
                    ? html`<button class="btn btn-primary btn-sm" data-act="checkin" data-id="${a.id}" ${s.busy ? 'disabled' : ''}>
                        Mark checked in
                      </button>`
                    : ''
                }
              </div>
              ${reminderRows(a, ck)}
            </div>`;
          })}
        </section>`,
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
      await load();
    }
  });
  await load();
}
