import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import * as api from '../data/api.js';
import { karachiDate, monthOf, longDate, monthLabel, isIsoDate } from '../domain/time.js';
import { SHIFTS, SHIFT_IDS, shiftLabel, isShift } from '../domain/shifts.js';
import { getWhatsAppProvider } from '../domain/whatsapp.js';
import { scheduleMessage, shareState, SHARE_LABEL } from '../domain/scheduleMessage.js';
import { friendlyError, newKey, statusWords } from './common.js';

const shiftOptions = (current) =>
  SHIFT_IDS.map((id) => html`<option value="${id}" ${current === id ? 'selected' : ''}>${SHIFTS[id].label}</option>`);

export async function mount(el, { ctx } = {}) {
  const canManage = new Set(ctx?.permissions ?? []).has('counter_counselling.manage');
  const today = karachiDate();
  const s = {
    month: monthOf(today),
    companies: [],
    apps: [],
    shares: [],
    shareOpened: new Set(),
    companyId: '',
    date: '',
    shift: 'morning',
    move: {},
    key: newKey(),
    error: '',
    busy: false,
  };
  render(el, html`<div class="card"><p class="muted">Loading schedule…</p></div>`);

  async function load() {
    try {
      [s.companies, s.apps, s.shares] = await Promise.all([
        api.listCompanies(),
        api.listAppointments({ month: s.month }),
        api.listScheduleShares(s.month),
      ]);
      s.error = '';
    } catch (e) {
      s.error = friendlyError(e, 'Could not load the schedule.');
    }
    draw();
  }
  const name = (id) => s.companies.find((c) => c.id === id)?.name ?? 'Company';
  const moveOf = (a) => s.move[a.id] ?? { date: '', shift: a.shift };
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
    const morning = live.filter((a) => a.shift === 'morning').length;
    render(
      el,
      html`${hero({ label: 'Counter Counselling', title: 'Monthly Schedule', sub: 'Give each company its counselling date and shift for the month.' })}
        ${s.error ? html`<p class="note note-error" role="alert">${s.error}</p>` : ''}
        <section class="card">
          <label class="field"><span>Month</span><input id="cc-month" type="month" value="${s.month.slice(0, 7)}" /></label>
          <p class="muted small">
            ${monthLabel(s.month)} · ${live.length} visit${live.length === 1 ? '' : 's'} scheduled (Morning ${morning}, Evening
            ${live.length - morning}) · ${unscheduled.length} active compan${unscheduled.length === 1 ? 'y' : 'ies'} without a date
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
                  <label class="field"
                    ><span>Shift</span
                    ><select id="cc-shift">
                      ${shiftOptions(s.shift)}
                    </select></label
                  >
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
                  <div class="muted small">${longDate(a.scheduled_date)} · ${shiftLabel(a.shift)} · ${statusWords[a.status]}</div>
                </div>
                ${
                  canManage && a.status === 'upcoming'
                    ? html`<div class="actions">
                        <input type="date" min="${today}" data-move-date="${a.id}" value="${moveOf(a).date}" aria-label="New date" />
                        <select data-move-shift="${a.id}" aria-label="Shift">
                          ${shiftOptions(moveOf(a).shift)}
                        </select>
                        <button class="btn btn-sm" data-act="move" data-id="${a.id}" ${s.busy ? 'disabled' : ''}>Reschedule</button>
                        <button class="btn btn-sm" data-act="cancel" data-id="${a.id}" ${s.busy ? 'disabled' : ''}>Cancel</button>
                      </div>`
                    : ''
                }
              </div>`,
          )}
        </section>
        ${
          live.length
            ? html`<section class="card">
                <h2>Send schedule to companies</h2>
                ${s.companies
                  .filter((c) => live.some((a) => a.company_id === c.id))
                  .map((c) => {
                    const visits = live.filter((a) => a.company_id === c.id);
                    const st = shareState(
                      visits,
                      s.shares.filter((x) => x.company_id === c.id),
                    );
                    return html`<div class="row cc-row">
                      <div>
                        <strong>${c.name}</strong>
                        <div class="muted small">${c.representative_name} · ${SHARE_LABEL[st]}</div>
                      </div>
                      ${
                        canManage && st !== 'sent'
                          ? html`<div class="actions">
                              <button class="btn btn-sm" data-act="share-open" data-company="${c.id}">Open WhatsApp</button>
                              ${
                                s.shareOpened.has(c.id)
                                  ? html`<button
                                      class="btn btn-sm btn-primary"
                                      data-act="share-sent"
                                      data-company="${c.id}"
                                      ${s.busy ? 'disabled' : ''}
                                    >
                                      I sent it
                                    </button>`
                                  : ''
                              }
                            </div>`
                          : ''
                      }
                    </div>`;
                  })}
              </section>`
            : ''
        }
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
    const t = e.target;
    if (t.id === 'cc-month' && /^\d{4}-\d{2}$/.test(t.value)) {
      s.month = `${t.value}-01`;
      s.shareOpened.clear();
      load();
    } else if (t.id === 'cc-company') s.companyId = t.value;
    else if (t.id === 'cc-date') s.date = t.value;
    else if (t.id === 'cc-shift' && isShift(t.value)) s.shift = t.value;
    else if (t.dataset.moveDate) s.move[t.dataset.moveDate] = { ...moveOf(s.apps.find((a) => a.id === t.dataset.moveDate)), date: t.value };
    else if (t.dataset.moveShift && isShift(t.value))
      s.move[t.dataset.moveShift] = { ...moveOf(s.apps.find((a) => a.id === t.dataset.moveShift)), shift: t.value };
  });
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || s.busy) return;
    if (b.dataset.act === 'add') {
      if (!s.companyId || !isIsoDate(s.date) || !isShift(s.shift)) {
        s.error = 'Choose a company, a date and a shift.';
        return draw();
      }
      await run(() => api.createAppointment(s.companyId, s.date, s.shift, s.key), 'Could not schedule the visit.');
      s.date = '';
    } else if (b.dataset.act === 'move') {
      const a = s.apps.find((x) => x.id === b.dataset.id);
      const mv = moveOf(a);
      // Leaving the date empty keeps it, so the shift alone can be changed.
      const to = isIsoDate(mv.date) ? mv.date : a.scheduled_date;
      await run(() => api.rescheduleAppointment(a.id, to, mv.shift, s.key), 'Could not reschedule the visit.');
      delete s.move[a.id];
    } else if (b.dataset.act === 'share-open') {
      const c = s.companies.find((x) => x.id === b.dataset.company);
      const visits = s.apps.filter((a) => a.company_id === c?.id && a.status !== 'cancelled');
      try {
        const provider = getWhatsAppProvider();
        await provider.deliver(
          provider.prepare({
            number: c.whatsapp_number,
            message: scheduleMessage({ companyName: c.name, repName: c.representative_name, month: s.month, visits }),
          }),
        );
        s.shareOpened.add(c.id);
        s.error = '';
      } catch (err) {
        s.error = friendlyError(err, 'Could not open WhatsApp for this number.');
      }
      draw();
    } else if (b.dataset.act === 'share-sent') {
      await run(() => api.markScheduleShared(b.dataset.company, s.month, s.key), 'Could not save that the schedule was sent.');
      s.shareOpened.delete(b.dataset.company);
    } else if (b.dataset.act === 'cancel') {
      if (!globalThis.confirm?.('Cancel this visit?')) return;
      await run(() => api.cancelAppointment(b.dataset.id, '', s.key), 'Could not cancel the visit.');
    }
  });
  await load();
}
