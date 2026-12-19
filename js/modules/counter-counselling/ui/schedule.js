import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { openDialog } from '../../../shared/dialog.js';
import * as api from '../data/api.js';
import { karachiDate, monthOf, longDate, monthLabel, isIsoDate, addDays, shortDate } from '../domain/time.js';
import { shiftMonth } from '../domain/calendar.js';
import { SHIFTS, SHIFT_IDS, shiftLabel, isShift } from '../domain/shifts.js';
import { getWhatsAppProvider } from '../domain/whatsapp.js';
import { scheduleMessage, shareState } from '../domain/scheduleMessage.js';
import { friendlyError, newKey } from './common.js';
import { groupByWeek, shareWord, shiftMark, shortWeekday, stateWord, visitState } from './view.js';

const LOAD = ['cc-l0', 'cc-l1', 'cc-l2', 'cc-l3', 'cc-l4'];
const dm = (iso) => `${shortWeekday(iso)} ${shortDate(iso).slice(0, -5)}`;

// Two big choices instead of a select: Morning or Evening.
const shiftChoice = (current) =>
  html`<fieldset class="cc-seg">
    <legend>Shift</legend>
    <div class="cc-seg-options">
      ${SHIFT_IDS.map(
        (id) =>
          html`<label class="cc-seg-option"
            ><input type="radio" name="cc-shift" value="${id}" ${current === id ? 'checked' : ''} />${shiftMark(id)}
            ${SHIFTS[id].label}</label
          >`,
      )}
    </div>
  </fieldset>`;

export async function mount(el, { ctx } = {}) {
  const canManage = new Set(ctx?.permissions ?? []).has('counter_counselling.manage');
  const today = karachiDate();
  const s = {
    month: monthOf(today),
    companies: [],
    apps: [],
    checkins: [],
    shares: [],
    shareOpened: new Set(),
    key: newKey(),
    error: '',
    busy: false,
    seq: 0,
  };
  render(el, html`<div class="card"><p class="muted">Loading schedule…</p></div>`);

  // Only the latest request may draw: a slow answer for an earlier month is dropped.
  async function load() {
    const seq = ++s.seq;
    try {
      const [companies, apps, shares] = await Promise.all([
        api.listCompanies(),
        api.listAppointments({ month: s.month }),
        api.listScheduleShares(s.month),
      ]);
      const ids = apps.map((a) => a.id);
      const checkins = ids.length ? await api.listCheckins(ids) : [];
      if (seq !== s.seq) return;
      Object.assign(s, { companies, apps, shares, checkins, error: '' });
    } catch (e) {
      if (seq !== s.seq) return;
      s.error = friendlyError(e, 'Could not load the schedule.');
    }
    draw();
  }
  const name = (id) => s.companies.find((c) => c.id === id)?.name ?? 'Company';
  const checkinOf = (id) => s.checkins.find((c) => c.appointment_id === id);
  const stateOf = (a) => visitState(a, checkinOf(a.id), today);

  // A page action: busy, run it, reload.
  // Returns whether the action worked. A failure's reason stays on screen after the reload.
  async function run(fn, fail) {
    s.busy = true;
    s.error = '';
    draw();
    let ok = true;
    try {
      await fn();
      s.key = newKey();
    } catch (e) {
      ok = false;
      s.error = friendlyError(e, fail);
    }
    s.busy = false;
    const reason = s.error;
    await load();
    if (reason) {
      s.error = reason;
      draw();
    }
    return ok;
  }

  // A dialog action: the reason for a failure shows inside the dialog, which stays open.
  const showDialogError = (dlg, text) =>
    render(dlg.querySelector('[data-dlg-error]'), text ? html`<p class="note note-error" role="alert">${text}</p>` : html``);
  async function inDialog(dlg, fn, fail) {
    s.busy = true;
    dlg.querySelectorAll('button').forEach((b) => (b.disabled = true));
    showDialogError(dlg, '');
    try {
      await fn();
      s.key = newKey();
      dlg.close();
      s.busy = false;
      await load();
    } catch (e) {
      s.busy = false;
      dlg.querySelectorAll('button').forEach((b) => (b.disabled = false));
      showDialogError(dlg, friendlyError(e, fail));
    }
  }
  const watchDate = (dlg, fallback) =>
    dlg.addEventListener('change', (e) => {
      if (e.target.type !== 'date') return;
      dlg.querySelector('[data-weekday]').textContent = isIsoDate(e.target.value) ? longDate(e.target.value) : fallback;
    });
  const chosenShift = (dlg) => dlg.querySelector('input[name="cc-shift"]:checked')?.value ?? '';

  function openAdd(companyId = '') {
    const dlg = openDialog(
      html`<h2>Add a visit</h2>
        <div data-dlg-error></div>
        <label class="field"
          ><span>Company</span
          ><select id="cc-company">
            <option value="">Choose a company</option>
            ${s.companies.filter((c) => c.active).map((c) => html`<option value="${c.id}" ${companyId === c.id ? 'selected' : ''}>${c.name}</option>`)}
          </select></label
        >
        <label class="field"><span>Date</span><input id="cc-date" type="date" min="${today}" /></label>
        <p class="muted small" data-weekday>Pick a date.</p>
        ${shiftChoice('morning')}
        <div class="cc-actions">
          <button class="btn btn-primary" data-act="add">Add visit</button>
          <button class="btn" data-close>Close</button>
        </div>`,
      { label: 'Add a visit' },
    );
    watchDate(dlg, 'Pick a date.');
    dlg.addEventListener('click', async (e) => {
      if (!e.target.closest('[data-act="add"]') || s.busy) return;
      const company = dlg.querySelector('#cc-company').value;
      const date = dlg.querySelector('#cc-date').value;
      const shift = chosenShift(dlg);
      if (!company || !isIsoDate(date) || !isShift(shift)) return showDialogError(dlg, 'Choose a company, a date and a shift.');
      await inDialog(dlg, () => api.createAppointment(company, date, shift, s.key), 'Could not schedule the visit.');
    });
  }

  function openChange(a) {
    const keep = `Leave the date empty to keep ${longDate(a.scheduled_date)}.`;
    const dlg = openDialog(
      html`<h2>Change visit</h2>
        <p><strong class="cc-name">${name(a.company_id)}</strong><br />${longDate(a.scheduled_date)}, ${shiftLabel(a.shift)}</p>
        <div data-dlg-error></div>
        <label class="field"><span>New date</span><input type="date" min="${today}" data-move-date="${a.id}" /></label>
        <p class="muted small" data-weekday>${keep}</p>
        ${shiftChoice(a.shift)}
        <div class="cc-actions">
          <button class="btn btn-primary" data-act="move" data-id="${a.id}">Save changes</button>
          <button class="btn" data-close>Close</button>
          <button class="btn cc-danger" data-act="cancel" data-id="${a.id}">Cancel visit</button>
        </div>`,
      { label: 'Change visit' },
    );
    watchDate(dlg, keep);
    dlg.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || s.busy) return;
      if (b.dataset.act === 'move') {
        const picked = dlg.querySelector('[data-move-date]').value;
        // Leaving the date empty keeps it, so the shift alone can be changed.
        const to = isIsoDate(picked) ? picked : a.scheduled_date;
        await inDialog(
          dlg,
          () => api.rescheduleAppointment(a.id, to, chosenShift(dlg) || a.shift, s.key),
          'Could not reschedule the visit.',
        );
      } else if (b.dataset.act === 'cancel') {
        if (!globalThis.confirm?.('Cancel this visit?')) return;
        await inDialog(dlg, () => api.cancelAppointment(a.id, '', s.key), 'Could not cancel the visit.');
      }
    });
  }

  function loadStrip(live) {
    const days = [];
    for (let d = s.month; monthOf(d) === s.month; d = addDays(d, 1)) days.push(d);
    const counts = days.map((d) => live.filter((a) => a.scheduled_date === d).length);
    const max = Math.max(...counts);
    if (max === 0) return '';
    const busiest = days[counts.indexOf(max)];
    return html`<ol class="cc-load" aria-hidden="true">
        ${counts.map((n) => html`<li class="${LOAD[Math.min(n, 4)]}"></li>`)}
      </ol>
      <p class="cc-key">Visits per day. Busiest: ${dm(busiest)}, ${max} visit${max === 1 ? '' : 's'}.</p>`;
  }

  function planRow(a) {
    const st = stateOf(a);
    const inner = html`<span class="cc-chip">${shortWeekday(a.scheduled_date)} ${Number(a.scheduled_date.slice(8))}</span>
      <span class="cc-rowmain"
        ><span class="cc-name${a.status === 'cancelled' ? ' cc-struck' : ''}">${name(a.company_id)}</span
        ><span class="cc-when">${shiftMark(a.shift)} ${shiftLabel(a.shift)}</span></span
      >
      ${stateWord(st)}`;
    return canManage && a.status === 'upcoming'
      ? html`<li>
          <button class="cc-plan-row cc-plan-edit" data-act="edit" data-id="${a.id}"><span class="sr-only">Change </span>${inner}</button>
        </li>`
      : html`<li class="cc-plan-row">${inner}</li>`;
  }

  const summary = (live, morning, need) =>
    `${live.length} visit${live.length === 1 ? '' : 's'} in ${monthLabel(s.month)}: ${morning} Morning, ${live.length - morning} Evening. ` +
    (need === 0 ? 'Every active company has a date.' : `${need} active compan${need === 1 ? 'y needs' : 'ies need'} a date.`);

  function draw() {
    const live = s.apps.filter((a) => a.status !== 'cancelled');
    const scheduled = new Set(live.map((a) => a.company_id));
    const unscheduled = s.companies.filter((c) => c.active && !scheduled.has(c.id));
    const morning = live.filter((a) => a.shift === 'morning').length;
    const sharers = s.companies.filter((c) => scheduled.has(c.id));
    const stateOfShare = (c) =>
      shareState(
        live.filter((a) => a.company_id === c.id),
        s.shares.filter((x) => x.company_id === c.id),
      );
    const shared = sharers.filter((c) => stateOfShare(c) === 'sent').length;
    const need = unscheduled.length;
    render(
      el,
      html`${hero({ label: 'Counter Counselling', title: 'Monthly Schedule', sub: 'Give each company its counselling date and shift for the month.' })}
        ${s.error ? html`<p class="note note-error" role="alert">${s.error}</p>` : ''}
        <section class="card">
          <div class="cc-head">
            <button class="btn" data-act="prev" aria-label="Previous month">‹</button>
            <h2 class="cc-month">${monthLabel(s.month)}</h2>
            <button class="btn" data-act="next" aria-label="Next month">›</button>
          </div>
          <p class="cc-sum">${summary(live, morning, need)}</p>
          ${loadStrip(live)}
          <label class="field cc-pickmonth"
            ><span>Go to month</span><input id="cc-month" type="month" value="${s.month.slice(0, 7)}"
          /></label>
          ${canManage ? html`<div class="cc-actions"><button class="btn btn-primary" data-act="open-add">Add a visit</button></div>` : ''}
        </section>
        ${
          need
            ? html`<section class="card cc-need">
                <h2>Needs a date (${need})</h2>
                <ul class="cc-visits">
                  ${unscheduled.map(
                    (c) =>
                      html`<li class="cc-plan-row">
                        <span class="cc-name">${c.name}</span>
                        ${canManage ? html`<button class="btn" data-act="open-add" data-company="${c.id}">Add date</button>` : ''}
                      </li>`,
                  )}
                </ul>
              </section>`
            : ''
        }
        <section class="card cc-plan">
          <h2>Visits (${s.apps.length})</h2>
          ${s.apps.length === 0 ? html`<p class="muted">Nothing scheduled this month.</p>` : ''}
          ${groupByWeek(s.apps).map(
            (w) =>
              html`<h3 class="cc-weekhead">${dm(w.monday)} to ${dm(addDays(w.monday, 6))}</h3>
                <ul class="cc-visits">
                  ${w.rows.map(planRow)}
                </ul>`,
          )}
        </section>
        ${
          live.length
            ? html`<section class="card cc-share-card">
                <h2>Send the schedule (${shared} of ${sharers.length} sent)</h2>
                ${canManage ? html`<p class="muted small">Opens WhatsApp with the month's dates. Tap "I sent it" after you send.</p>` : ''}
                <ul class="cc-visits">
                  ${sharers.map((c) => {
                    const st = stateOfShare(c);
                    return html`<li class="cc-share-row">
                      <span class="cc-rowmain"
                        ><span class="cc-name">${c.name}</span><span class="cc-when">${c.representative_name}</span></span
                      >
                      ${shareWord(st)}
                      ${
                        canManage && st !== 'sent'
                          ? html`<span class="cc-actions">
                              <button class="btn" data-act="share-open" data-company="${c.id}">Open WhatsApp</button>
                              ${
                                s.shareOpened.has(c.id)
                                  ? html`<button
                                      class="btn btn-primary"
                                      data-act="share-sent"
                                      data-company="${c.id}"
                                      ${s.busy ? 'disabled' : ''}
                                    >
                                      I sent it
                                    </button>`
                                  : ''
                              }
                            </span>`
                          : ''
                      }
                    </li>`;
                  })}
                </ul>
              </section>`
            : ''
        }`,
    );
  }

  const goToMonth = (month) => {
    s.month = month;
    s.shareOpened.clear();
    load();
  };
  el.addEventListener('change', (e) => {
    if (e.target.id === 'cc-month' && /^\d{4}-\d{2}$/.test(e.target.value)) goToMonth(`${e.target.value}-01`);
  });
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || s.busy) return;
    const act = b.dataset.act;
    if (act === 'prev' || act === 'next') goToMonth(shiftMonth(s.month, act === 'next' ? 1 : -1));
    else if (act === 'open-add') openAdd(b.dataset.company ?? '');
    else if (act === 'edit') {
      const a = s.apps.find((x) => x.id === b.dataset.id);
      if (a) openChange(a);
    } else if (act === 'share-open') {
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
    } else if (act === 'share-sent') {
      const ok = await run(() => api.markScheduleShared(b.dataset.company, s.month, s.key), 'Could not save that the schedule was sent.');
      if (ok) {
        s.shareOpened.delete(b.dataset.company);
        draw();
      }
    }
  });
  await load();
}
