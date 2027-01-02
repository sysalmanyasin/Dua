// Staff Credit: advances and repayments, month by month. Net = previous + entries - salary deduction - less generic.
// Nothing is deleted: a mistake is reversed (with a reason) and both lines stay visible, or the owner edits the entry in place.
import { html, render } from '../../../shared/html.js';
import { hero, whileLocked } from '../../../shared/ui.js';
import { monthLabel, parseAmount, shortDate, todayPkt } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { pickMonth } from '../domain/inbox.js';
import { deductionChange, monthStart, shiftMonth, sumNet, validateEntry } from '../domain/credit.js';
import { askReason, errorCard, loadingCard, m, mc, monthButtons, newKey, openDialog, toast } from './parts.js';

export async function mount(el, { ctx }) {
  const perms = new Set(ctx.permissions);
  const canManage = perms.has('mgmt.credit_manage');
  const canOpen = perms.has('mgmt.openings');
  const canEdit = ctx.role === 'admin';
  const today = todayPkt();
  const thisMonth = monthStart(today);
  const state = {
    month: thisMonth,
    people: null,
    error: false,
    openId: null,
    months: [],
    salaryMonth: '',
    form: { date: today, description: '', amount: '' },
    key: null,
    errors: {},
    ded: {},
  };

  let latest = 0; // only the newest request may fill the page
  async function load() {
    const mine = ++latest;
    state.people = null;
    paint();
    try {
      const [people, months] = await Promise.all([api.creditMonth(state.month), canManage ? api.inboxMonths() : []]);
      if (mine !== latest) return;
      state.people = people;
      state.months = months;
      state.salaryMonth = pickMonth(months, state.salaryMonth);
      state.error = false;
    } catch {
      if (mine !== latest) return;
      state.error = true;
    }
    paint();
  }

  const dedKey = (p, kind) => `${p.staff_id}:${kind}`;
  function personBody(p) {
    const minDate = p.opening_month ?? '';
    return html`<div class="mg-body">
      ${
        p.entries.length
          ? html`<table class="table">
              <tbody>
                ${p.entries.map(
                  (e) =>
                    html`<tr class="${e.reversed_by || e.reverses_id ? 'mg-struck' : ''}">
                      <td>${shortDate(e.entry_date)}</td>
                      <td>
                        ${e.description || '—'}${e.reverses_id ? html` <span class="chip">Reversal</span>` : ''}${e.reversed_by ? html` <span class="chip chip-warn">Reversed</span>` : ''}
                        ${e.reason ? html`<br /><small class="muted">${e.reason}</small>` : ''}
                      </td>
                      <td class="num">${m(e.amount)}</td>
                      <td>
                        ${canEdit && !e.reversed_by && !e.reverses_id ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="edit" data-id="${e.id}">Edit</button>` : ''}
                        ${canManage && !e.reversed_by && !e.reverses_id ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="reverse" data-id="${e.id}">Reverse</button>` : ''}
                      </td>
                    </tr>`,
                )}
              </tbody>
            </table>`
          : html`<p class="muted small">No entries this month.</p>`
      }
      ${
        canManage
          ? html`<h3 class="sec-label">Add entry</h3>
              <div class="fields">
                <label class="field ${state.errors.date ? 'bad' : ''}"
                  ><span>Date</span
                  ><input type="date" data-form="date" value="${state.form.date}" max="${today}" ${minDate ? html`min="${minDate}"` : ''}
                /></label>
                <label class="field"
                  ><span>Salary month</span>
                  <select data-salary-month>
                    ${state.months.map(
                      (x) =>
                        html`<option value="${x.month}" ${state.salaryMonth === x.month ? 'selected' : ''} ${x.is_open ? '' : 'disabled'}>
                          ${monthLabel(x.month)}${x.is_open ? '' : ' (salary closed)'}
                        </option>`,
                    )}
                  </select></label
                >
                <label class="field"
                  ><span>Note</span
                  ><input data-form="description" value="${state.form.description}" maxlength="200" placeholder="e.g. advance"
                /></label>
                <label class="field ${state.errors.amount ? 'bad' : ''}"
                  ><span>Amount</span><input data-form="amount" value="${state.form.amount}" inputmode="decimal" placeholder="2,000" />
                  <small class="muted">A plain number is an advance. A minus is a repayment.</small
                  >${state.errors.amount ? html`<small class="err">${state.errors.amount}</small>` : ''}</label
                >
              </div>
              <div class="actions">
                <button type="button" class="btn btn-primary" data-act="add" data-id="${p.staff_id}">Add entry</button>
              </div>
              <h3 class="sec-label">Deductions this month</h3>
              <div class="fields">
                ${['salary_deduction', 'generic_deduction'].map((kind) => {
                  const v = state.ded[dedKey(p, kind)] ?? String(p[kind] || '');
                  return html`<label class="field"
                    ><span>${kind === 'salary_deduction' ? 'Salary deducted' : 'Less generic'}</span>
                    <input data-ded="${kind}" data-id="${p.staff_id}" value="${v}" inputmode="decimal" placeholder="0" />
                    <button type="button" class="btn btn-ghost btn-sm" data-act="ded" data-kind="${kind}" data-id="${p.staff_id}">
                      Set
                    </button></label
                  >`;
                })}
              </div>`
          : ''
      }
      ${
        canOpen
          ? html`<p class="small muted">
              Opening balance: ${p.opening_month ? html`${m(p.opening_amount)} from ${monthLabel(p.opening_month)}` : 'not set'} ·
              <button type="button" class="link" data-act="opening" data-id="${p.staff_id}">
                ${p.opening_month ? 'Change' : 'Set opening balance'}
              </button>
            </p>`
          : ''
      }
    </div>`;
  }

  function paint() {
    if (state.error) return render(el, errorCard('staff credit'));
    const head = hero({
      title: 'Staff credit',
      actions: monthButtons(state.month, thisMonth),
    });
    if (!state.people) return render(el, html`${head}${loadingCard()}`);
    render(
      el,
      html`${head} ${state.people.length ? creditTable() : html`<div class="card"><p class="muted">Nobody has credit this month.</p></div>`}`,
    );
  }

  // One numbered row per person; tap a name to open their entries and the forms under the row.
  function creditTable() {
    const sum = (key) => state.people.reduce((t, p) => t + Number(p[key] || 0), 0);
    const totals = {
      prev: sum('prev_balance'),
      entries: sum('entries_total'),
      salary: sum('salary_deduction'),
      generic: sum('generic_deduction'),
      net: sumNet(state.people),
    };
    return html`<div class="mg-grid-wrap mg-pin-net">
      <table class="mg-grid">
        <thead>
          <tr>
            <th class="idx">#</th>
            <th class="name">Name</th>
            <th class="num">Previous</th>
            <th class="num">Entries</th>
            <th class="num">Salary deducted</th>
            <th class="num">Less generic</th>
            <th class="num">Net</th>
          </tr>
        </thead>
        <tbody>
          ${state.people.map(
            (p, i) =>
              html`<tr data-row="${p.staff_id}">
                  <td class="idx">${i + 1}</td>
                  <td class="name">
                    <button
                      type="button"
                      class="mg-rowbtn"
                      data-act="toggle"
                      data-id="${p.staff_id}"
                      aria-expanded="${state.openId === p.staff_id}"
                    >
                      <span class="chip">${p.staff_code || '—'}</span
                      ><strong>${p.full_name}</strong>${p.active ? '' : html` <small class="muted">inactive</small>`}
                    </button>
                  </td>
                  <td class="num ${mc(p.prev_balance)}">${m(p.prev_balance)}</td>
                  <td class="num ${mc(p.entries_total)}">${m(p.entries_total)}</td>
                  <td class="num ${mc(p.salary_deduction)}">${m(p.salary_deduction)}</td>
                  <td class="num ${mc(p.generic_deduction)}">${m(p.generic_deduction)}</td>
                  <td class="num ${mc(p.net)}"><strong>${m(p.net)}</strong></td>
                </tr>
                ${
                  state.openId === p.staff_id
                    ? html`<tr class="mg-open">
                        <td class="mg-detail" colspan="7">${personBody(p)}</td>
                      </tr>`
                    : ''
                }`,
          )}
        </tbody>
        <tfoot>
          <tr>
            <td></td>
            <td class="name">Totals</td>
            <td class="num ${mc(totals.prev)}">${m(totals.prev)}</td>
            <td class="num ${mc(totals.entries)}">${m(totals.entries)}</td>
            <td class="num ${mc(totals.salary)}">${m(totals.salary)}</td>
            <td class="num ${mc(totals.generic)}">${m(totals.generic)}</td>
            <td class="num ${mc(totals.net)}"><strong>${m(totals.net)}</strong></td>
          </tr>
        </tfoot>
      </table>
    </div>`;
  }

  const person = (id) => state.people.find((p) => p.staff_id === id);

  async function afterChange(message) {
    toast(message);
    state.key = null;
    state.errors = {};
    await load();
  }

  async function openingDialog(p) {
    const dlg = openDialog(
      html`<h2>Opening balance: ${p.full_name}</h2>
        <p class="muted small">The balance this person owes at the start of the chosen month. Earlier rows must not exist.</p>
        <label class="field"
          ><span>From month</span
          ><input type="month" id="o-month" value="${(p.opening_month ?? state.month).slice(0, 7)}" max="${thisMonth.slice(0, 7)}"
        /></label>
        <label class="field"
          ><span>Amount</span><input id="o-amount" inputmode="decimal" value="${p.opening_month ? String(p.opening_amount) : ''}"
        /></label>
        <label class="field"
          ><span>Reason</span><input id="o-reason" maxlength="200" placeholder="e.g. balance carried from the old app"
        /></label>
        <small class="err" id="o-err" hidden></small>
        <div class="actions">
          <button type="button" class="btn btn-ghost" data-close>Cancel</button
          ><button type="button" class="btn btn-primary" data-ok>Save opening</button>
        </div>`,
      { label: 'Opening balance' },
    );
    dlg.addEventListener('click', async (e) => {
      if (!e.target.closest('[data-ok]')) return;
      const err = (t) => {
        const box = dlg.querySelector('#o-err');
        box.textContent = t;
        box.hidden = false;
      };
      const month = `${dlg.querySelector('#o-month').value}-01`;
      const amount = parseAmount(dlg.querySelector('#o-amount').value);
      const reason = dlg.querySelector('#o-reason').value.trim();
      if (!/^\d{4}-\d{2}-01$/.test(month) || month > thisMonth) return err('Pick a month that has started.');
      if (amount === null || Number.isNaN(amount)) return err('Enter the amount.');
      if (reason.length < 3) return err('Please give a short reason.');
      const { error } = await api.creditSetOpening(p.staff_id, month, amount, reason, newKey());
      if (error) return err(error.message || 'Could not save.');
      dlg.close();
      afterChange('Opening balance saved');
    });
  }

  function editDialog(entry, p) {
    const key = newKey();
    const dlg = openDialog(
      html`<h2>Edit entry: ${p.full_name}</h2>
        <label class="field"
          ><span>Date</span
          ><input
            type="date"
            id="e-date"
            value="${entry.entry_date}"
            max="${today}"
            ${p.opening_month ? html`min="${p.opening_month}"` : ''}
        /></label>
        <label class="field"><span>Note</span><input id="e-description" maxlength="200" value="${entry.description}" /></label>
        <label class="field"
          ><span>Amount</span><input id="e-amount" inputmode="decimal" value="${String(Number(entry.amount))}" />
          <small class="muted">A plain number is an advance. A minus is a repayment.</small></label
        >
        <small class="err" id="e-err" hidden></small>
        <div class="actions">
          <button type="button" class="btn btn-ghost" data-close>Cancel</button
          ><button type="button" class="btn btn-primary" data-ok>Save</button>
        </div>`,
      { label: 'Edit entry' },
    );
    dlg.addEventListener('click', async (e) => {
      if (!e.target.closest('[data-ok]')) return;
      const err = (text) => {
        const box = dlg.querySelector('#e-err');
        box.textContent = text;
        box.hidden = false;
      };
      const date = dlg.querySelector('#e-date').value;
      const amount = parseAmount(dlg.querySelector('#e-amount').value);
      const msg = validateEntry({ date, amount, today, openingMonth: p.opening_month });
      if (msg) return err(msg);
      const { error } = await api.creditEdit(entry.id, date, dlg.querySelector('#e-description').value.trim(), amount, key);
      if (error) return err(error.message || 'Could not save.');
      dlg.close();
      afterChange('Entry updated');
    });
  }

  el.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.form) {
      state.form[t.dataset.form] = t.value;
      state.key = null; // an edited form is a new entry, so it needs a new idempotency key
    }
    if (t.matches('[data-salary-month]')) {
      state.salaryMonth = t.value;
      state.key = null;
    }
    if (t.dataset.ded) state.ded[`${t.dataset.id}:${t.dataset.ded}`] = t.value;
  });

  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const act = t.dataset.act;
    if (act === 'prev' || act === 'next') {
      state.month = shiftMonth(state.month, act === 'prev' ? -1 : 1);
      state.openId = null;
      state.ded = {};
      return load();
    }
    if (act === 'toggle') {
      state.openId = state.openId === t.dataset.id ? null : t.dataset.id;
      state.errors = {};
      return paint();
    }
    const p = t.dataset.id && person(t.dataset.id);
    if (act === 'add' && p) {
      const amount = parseAmount(state.form.amount);
      const msg = validateEntry({ date: state.form.date, amount, today, openingMonth: p.opening_month });
      state.errors = msg ? { amount: msg } : {};
      if (msg) return paint();
      state.key ??= newKey();
      const { error } = await whileLocked(el, () =>
        api.creditAdd(p.staff_id, state.form.date, state.form.description.trim(), amount, state.key, state.salaryMonth),
      );
      if (error) {
        toast(error.message || 'Could not add the entry.', 'error');
        return;
      }
      state.form = { date: today, description: '', amount: '' };
      return afterChange(`Added to ${monthLabel(state.salaryMonth)}`);
    }
    if (act === 'edit') {
      const owner = person(state.openId);
      return editDialog(
        owner.entries.find((x) => x.id === t.dataset.id),
        owner,
      );
    }
    if (act === 'reverse') {
      const reason = await askReason({
        title: 'Reverse this entry?',
        hint: 'A matching opposite line is added. Nothing is erased.',
        confirm: 'Reverse',
      });
      if (reason === null) return;
      const { error } = await whileLocked(el, () => api.creditReverse(t.dataset.id, reason, newKey()));
      if (error) return toast(error.message || 'Could not reverse the entry.', 'error');
      return afterChange('Entry reversed');
    }
    if (act === 'ded' && p) {
      const kind = t.dataset.kind;
      const wanted = parseAmount(state.ded[dedKey(p, kind)] ?? String(p[kind] || '0')) ?? 0;
      if (Number.isNaN(wanted) || wanted < 0) return toast('Enter a number, 0 or more.', 'error');
      const change = deductionChange(p[kind], wanted);
      if (change.unchanged) return toast('No change');
      let reason = '';
      if (change.needsReason) {
        reason = await askReason({
          title: 'Change this deduction?',
          hint: `It was ${m(p[kind])}. The old figure stays in the record.`,
          confirm: 'Change',
        });
        if (reason === null) return;
      }
      const { error } = await whileLocked(el, () => api.creditSetDeduction(p.staff_id, state.month, kind, wanted, reason, newKey()));
      if (error) return toast(error.message || 'Could not save the deduction.', 'error');
      delete state.ded[dedKey(p, kind)];
      return afterChange('Deduction saved');
    }
    if (act === 'opening' && p) return openingDialog(p);
  });

  render(el, loadingCard());
  await load();
}
