// Salary sheet: Net = HO salary - advance + generic + custom columns, in whole rupees. The advance is what the person owed this
// month (the balance brought forward plus that month's Staff Credit entries) and the generic comes from the Generic sheet; both
// are read-only here (MGR-16). Closing the month takes the recovery back from Staff Credit by itself and carries the rest forward. Saving adds a revision, and
// only when something changed. A closed month needs a reason and shows the figures saved when it was closed.
import { html, render } from '../../../shared/html.js';
import { hero, setLocked } from '../../../shared/ui.js';
import { monthLabel, parseAmount, shortDate, todayPkt } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { monthStart, shiftMonth } from '../domain/credit.js';
import { salaryFlags, salaryNet, salaryRecovery } from '../domain/salary.js';
import { openPayslip } from './payslip.js';
import {
  askReason,
  confirmDialog,
  errorCard,
  isBadNumber,
  loadingCard,
  m,
  mc,
  monthButtons,
  newKey,
  openDialog,
  setFigure,
  toast,
  typedNumber,
} from './parts.js';

const asText = (v) => (Number(v) ? String(v) : '');

export async function mount(el, { ctx }) {
  const perms = new Set(ctx.permissions);
  const canEdit = perms.has('mgmt.salary');
  const canClose = perms.has('mgmt.close_month');
  const canSeeCredit = perms.has('credit.view') || perms.has('mgmt.credit_manage');
  const thisMonth = monthStart(todayPkt());
  const state = { month: thisMonth, rows: null, cols: [], hiddenCols: new Set(), error: false, edits: {}, key: null, openId: null };
  const visibleCols = () => state.cols.filter((c) => !state.hiddenCols.has(c.column_id));

  const orig = (p) => ({
    ho: asText(p.ho_salary),
    days: String(p.days),
    x: Object.fromEntries(state.cols.map((c) => [c.column_id, asText(p.extras?.[c.column_id])])),
  });
  const cur = (p) => {
    const o = orig(p);
    const e = state.edits[p.staff_id] ?? {};
    return { ho: e.ho ?? o.ho, days: e.days ?? o.days, x: { ...o.x, ...(e.x ?? {}) } };
  };
  const extrasOf = (p) => state.cols.map((c) => ({ sign: c.sign, amount: typedNumber(parseAmount, cur(p).x[c.column_id]) }));
  const netOf = (p) => salaryNet({ ho: typedNumber(parseAmount, cur(p).ho), advance: p.advance, generic: p.generic, extras: extrasOf(p) });
  // What closing will take back from Staff Credit (live while typing) and what carries to next month.
  const planOf = (p) =>
    salaryRecovery({ owed: p.advance, ho: typedNumber(parseAmount, cur(p).ho), generic: p.generic, extras: extrasOf(p) });
  const planText = (p) => {
    const r = planOf(p);
    if (!r.owed && !r.recovered) return '';
    const lead = closed() ? 'Taken from Staff Credit' : 'At close, Staff Credit gets back';
    const split = r.recovered ? ` (${m(r.salaryDeduction)} from salary, ${m(r.lessGeneric)} from generic)` : '';
    return `${lead} ${m(r.recovered)}${split}; ${m(r.carry)} ${r.carry < 0 ? "in the person's favour " : ''}carries to next month`;
  };
  const isDirty = () => state.rows?.some((p) => JSON.stringify(cur(p)) !== JSON.stringify(orig(p)));
  const closed = () => Boolean(state.rows?.[0]?.closed);
  const hasSheet = () => state.rows?.some((p) => p.has_row);

  let latest = 0; // only the newest request may fill the page
  async function load() {
    const mine = ++latest;
    state.rows = null;
    paint();
    try {
      const [rows, cols] = await Promise.all([api.salaryMonth(state.month), api.salaryColumns(state.month)]);
      if (mine !== latest) return;
      [state.rows, state.cols] = [rows, cols];
      state.error = false;
    } catch {
      if (mine !== latest) return;
      state.error = true;
    }
    paint();
  }

  // One numbered row per person (plus a note row for the advance details and any warnings).
  function personRow(p, i) {
    const e = cur(p);
    const f = salaryFlags(p, planOf(p));
    const open = state.openId === p.staff_id;
    const span = 9 + visibleCols().length;
    const notes = [
      f.advanceChanged ? `Staff Credit changed since closing: advance would now be ${m(p.advance_live)}` : '',
      f.genericChanged ? `Generic changed since closing: it would now be ${m(p.generic_live)}` : '',
      f.creditDiffers
        ? `Staff Credit shows ${m(Number(p.credit_deduction) + Number(p.generic_deduction))} taken back, but this sheet would take ${m(planOf(p).recovered)}. Save a revision to correct it`
        : '',
    ].filter(Boolean);
    const plan = planText(p);
    return html`<tr data-row="${p.staff_id}">
        <td class="idx">${i + 1}</td>
        <td class="name">
          <span class="chip">${p.staff_code || '—'}</span
          ><strong>${p.full_name}</strong>${p.active ? '' : html` <small class="muted">inactive</small>`}
        </td>
        <td class="mg-desig">${p.designation || ''}</td>
        <td>
          <input
            class="mg-days"
            data-s="days"
            data-id="${p.staff_id}"
            value="${e.days}"
            inputmode="numeric"
            aria-label="Days, ${p.full_name}"
            ${canEdit ? '' : 'disabled'}
          />
        </td>
        <td>
          <input
            data-s="ho"
            data-id="${p.staff_id}"
            value="${e.ho}"
            inputmode="decimal"
            placeholder="0"
            aria-label="HO salary, ${p.full_name}"
            ${canEdit ? '' : 'disabled'}
          />
          ${p.ho_carried && !state.edits[p.staff_id] ? html`<span class="mg-cell-sub">(carried)</span>` : ''}
        </td>
        <td class="num ${mc(p.advance)}">
          <button
            type="button"
            class="link"
            data-act="detail"
            data-id="${p.staff_id}"
            aria-expanded="${open}"
            title="${open ? 'Hide' : 'Show'} the credit entries"
          >
            ${m(p.advance)}
          </button>
        </td>
        <td class="num ${mc(p.generic)}">${m(p.generic)}</td>
        ${visibleCols().map(
          (c) =>
            html`<td>
              <input
                data-x="${c.column_id}"
                data-id="${p.staff_id}"
                value="${e.x[c.column_id] ?? ''}"
                inputmode="decimal"
                placeholder="0"
                aria-label="${c.name}, ${p.full_name}"
                ${canEdit ? '' : 'disabled'}
              />
            </td>`,
        )}
        <td class="num"><strong data-net="${p.staff_id}" class="${mc(netOf(p))}">${m(netOf(p))}</strong></td>
        <td><button type="button" class="btn btn-ghost btn-sm" data-act="payslip" data-id="${p.staff_id}">Payslip</button></td>
      </tr>
      ${
        open || notes.length || plan
          ? html`<tr class="mg-note">
              <td></td>
              <td colspan="${span - 1}">
                ${open && Number(p.prev_balance) ? html`<div>Brought forward from earlier months · ${m(p.prev_balance)}</div>` : ''}
                ${open ? (p.entries.length ? p.entries.map((x) => html`<div>${shortDate(x.entry_date)} · ${x.description || '—'} · ${m(x.amount)}</div>`) : html`<div class="muted">No credit entries this month.</div>`) : ''}
                ${plan ? html`<div><span class="chip" data-plan="${p.staff_id}">${plan}</span></div>` : ''}
                ${notes.map((n) => html`<div><span class="chip chip-warn">${n}</span></div>`)}
              </td>
            </tr>`
          : ''
      }`;
  }

  function salaryTable() {
    const sum = (fn) => state.rows.reduce((t, p) => t + fn(p), 0);
    const ho = sum((p) => typedNumber(parseAmount, cur(p).ho));
    const advance = sum((p) => p.advance);
    const generic = sum((p) => p.generic);
    const net = sum(netOf);
    return html`<div class="mg-grid-wrap">
      <table class="mg-grid">
        <thead>
          <tr>
            <th class="idx">#</th>
            <th class="name">Name</th>
            <th class="mg-desig">Designation</th>
            <th>Days</th>
            <th class="num">HO salary</th>
            <th class="num">Advance (−)</th>
            <th class="num">Generic (+)</th>
            ${visibleCols().map((c) => html`<th class="num">${c.name} (${c.sign > 0 ? '+' : '−'})</th>`)}
            <th class="num">Net salary</th>
            <th>Slip</th>
          </tr>
        </thead>
        <tbody>
          ${state.rows.map(personRow)}
        </tbody>
        <tfoot>
          <tr>
            <td></td>
            <td class="name">Totals</td>
            <td class="mg-desig"></td>
            <td></td>
            <td class="num ${mc(ho)}" data-tot="ho">${m(ho)}</td>
            <td class="num ${mc(advance)}">${m(advance)}</td>
            <td class="num ${mc(generic)}">${m(generic)}</td>
            ${visibleCols().map((c) => {
              const x = sum((p) => typedNumber(parseAmount, cur(p).x[c.column_id]));
              return html`<td class="num ${mc(x)}" data-tot="x:${c.column_id}">${m(x)}</td>`;
            })}
            <td class="num ${mc(net)}" data-total>${m(net)}</td>
            <td></td>
          </tr>
        </tfoot>
      </table>
    </div>`;
  }

  // Live totals while typing (the net column and the footer).
  function refreshTotals() {
    const sum = (fn) => state.rows.reduce((t, p) => t + fn(p), 0);
    const set = (sel, v) => setFigure(el.querySelector(sel), v);
    for (const p of state.rows) {
      set(`[data-net="${p.staff_id}"]`, netOf(p));
      const chip = el.querySelector(`[data-plan="${p.staff_id}"]`);
      if (chip) chip.textContent = planText(p);
    }
    set(
      '[data-tot="ho"]',
      sum((p) => typedNumber(parseAmount, cur(p).ho)),
    );
    for (const c of state.cols)
      set(
        `[data-tot="x:${c.column_id}"]`,
        sum((p) => typedNumber(parseAmount, cur(p).x[c.column_id])),
      );
    set('[data-total]', sum(netOf));
  }

  function paint() {
    if (state.error) return render(el, errorCard('the salary sheet'));
    const head = hero({ title: 'Salary', actions: monthButtons(state.month, thisMonth) });
    if (!state.rows) return render(el, html`${head}${loadingCard()}`);
    render(
      el,
      html`${head}
        ${closed() ? html`<div class="card"><p class="small">This month is closed. It shows the figures saved at closing; changes are saved as revisions and need a reason.</p></div>` : ''}
        <div class="card">
          <p class="small">
            <strong>Extra columns:</strong>
            ${
              state.cols.length
                ? state.cols.map(
                    (c) =>
                      html`${c.name}
                      (${c.sign > 0 ? '+' : '−'})${
                        state.hiddenCols.has(c.column_id)
                          ? html` — hidden here
                              <button type="button" class="link" data-act="showcol" data-col="${c.column_id}">show</button>`
                          : c.retired_from
                            ? html` — stops from ${monthLabel(c.retired_from)}
                                <button type="button" class="link" data-act="hidecol" data-col="${c.column_id}">hide here</button>`
                            : canEdit
                              ? html` <button type="button" class="link" data-act="retire" data-col="${c.column_id}">stop</button>`
                              : ''
                      }; `,
                  )
                : 'none yet'
            }
            ${state.hiddenCols.size ? html`<span class="muted"> Hidden for display only; amounts remain included in salary totals.</span>` : ''}
            ${canEdit ? html` <button type="button" class="link" data-act="addcol">+ Add column</button>` : ''}
          </p>
        </div>
        ${state.rows.length ? salaryTable() : html`<div class="card"><p class="muted">Nobody to show.</p></div>`}
        <div class="actions">
          ${canEdit ? html`<button type="button" class="btn btn-primary" data-act="save">${closed() ? 'Save a revision' : 'Save sheet'}</button>` : ''}
          ${canClose && hasSheet() && !closed() ? html`<button type="button" class="btn btn-ghost" data-act="close">Close month</button>` : ''}
        </div>`,
    );
  }

  el.addEventListener('input', (e) => {
    const t = e.target;
    if (!t.dataset.id || !(t.dataset.s || t.dataset.x)) return;
    const slot = (state.edits[t.dataset.id] ??= {});
    if (t.dataset.s) slot[t.dataset.s] = t.value;
    else (slot.x ??= {})[t.dataset.x] = t.value;
    state.key = null; // an edited sheet is a new save, so it needs a new idempotency key
    refreshTotals();
  });

  async function save() {
    for (const p of state.rows) {
      const e = cur(p);
      const days = String(e.days).trim();
      if (isBadNumber(parseAmount, e.ho) || state.cols.some((c) => isBadNumber(parseAmount, e.x[c.column_id])))
        return toast(`Check the numbers for ${p.full_name}.`, 'error');
      if (!/^\d{1,2}$/.test(days) || Number(days) > 31) return toast(`Days for ${p.full_name} must be 0 to 31.`, 'error');
    }
    let reason = '';
    if (closed()) {
      reason = await askReason({
        title: 'Revise a closed month',
        hint: 'The earlier figures stay in the record.',
        confirm: 'Save revision',
      });
      if (reason === null) return;
    }
    state.key ??= newKey();
    const rows = state.rows.map((p) => {
      const e = cur(p);
      return {
        staff_id: p.staff_id,
        ho_salary: typedNumber(parseAmount, e.ho),
        days: Number(String(e.days).trim()),
        extras: Object.fromEntries(state.cols.map((c) => [c.column_id, typedNumber(parseAmount, e.x[c.column_id])])),
      };
    });
    setLocked(el, true);
    const { data, error } = await api.salarySave(state.month, rows, reason, state.key).finally(() => setLocked(el, false));
    if (error) return toast(error.message || 'Could not save the sheet.', 'error');
    toast(data.changed ? `Saved (${data.changed} changed)` : 'Nothing changed');
    state.edits = {};
    state.key = null;
    load();
  }

  function addColumn() {
    const dlg = openDialog(
      html`<h2>Add a salary column</h2>
        <p class="muted small">
          It applies to ${monthLabel(state.month)} and every later month. Its name and direction can never be changed: stop it and add a new
          one instead.
        </p>
        <label class="field"><span>Name</span><input id="c-name" maxlength="40" placeholder="e.g. Bonus, Fine" /></label>
        <label class="field"
          ><span>Effect on net salary</span
          ><select id="c-sign">
            <option value="1">Adds (+)</option>
            <option value="-1">Subtracts (−)</option>
          </select></label
        >
        <small class="err" id="c-err" hidden></small>
        <div class="actions">
          <button type="button" class="btn btn-ghost" data-close>Cancel</button
          ><button type="button" class="btn btn-primary" data-ok>Add column</button>
        </div>`,
      { label: 'Add a salary column' },
    );
    dlg.addEventListener('click', async (e) => {
      if (!e.target.closest('[data-ok]')) return;
      const name = dlg.querySelector('#c-name').value.trim();
      const box = dlg.querySelector('#c-err');
      if (!name) {
        box.textContent = 'Give the column a name.';
        box.hidden = false;
        return;
      }
      const { error } = await api.salaryColumnAdd(name, Number(dlg.querySelector('#c-sign').value), state.month, newKey());
      if (error) {
        box.textContent = error.message || 'Could not add the column.';
        box.hidden = false;
        return;
      }
      dlg.close();
      toast('Column added');
      load();
    });
  }

  async function payslip(p) {
    const asked = latest;
    let generic = null;
    let credit = null;
    try {
      generic = (await api.genericMonth(state.month)).find((g) => g.staff_id === p.staff_id) ?? null;
    } catch {
      generic = null;
    }
    if (canSeeCredit) {
      try {
        credit = (await api.creditMonth(state.month)).find((c) => c.staff_id === p.staff_id) ?? null;
      } catch {
        credit = null;
      }
    }
    if (asked !== latest) return; // the month changed while waiting
    const e = cur(p);
    openPayslip({
      month: state.month,
      person: { ...p, ho_salary_now: typedNumber(parseAmount, e.ho) },
      columns: state.cols,
      netValue: netOf(p),
      extrasAmounts: Object.fromEntries(state.cols.map((c) => [c.column_id, typedNumber(parseAmount, e.x[c.column_id])])),
      generic,
      credit,
    });
  }

  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const act = t.dataset.act;
    if (act === 'prev' || act === 'next') {
      if (
        isDirty() &&
        !(await confirmDialog({ title: 'Leave without saving?', body: 'You have changes that are not saved.', confirm: 'Leave' }))
      )
        return;
      state.month = shiftMonth(state.month, act === 'prev' ? -1 : 1);
      state.edits = {};
      state.openId = null;
      state.hiddenCols.clear();
      return load();
    }
    if (act === 'hidecol') {
      state.hiddenCols.add(t.dataset.col);
      return paint();
    }
    if (act === 'showcol') {
      state.hiddenCols.delete(t.dataset.col);
      return paint();
    }
    if (act === 'detail') {
      state.openId = state.openId === t.dataset.id ? null : t.dataset.id;
      return paint();
    }
    if (act === 'save') return save();
    if (act === 'addcol') return addColumn();
    if (act === 'payslip') return payslip(state.rows.find((r) => r.staff_id === t.dataset.id));
    if (act === 'retire') {
      const col = state.cols.find((c) => c.column_id === t.dataset.col);
      const from = state.month; // stop from the month being viewed
      const ok = await confirmDialog({
        title: `Stop using "${col.name}"?`,
        body: `It will no longer appear from ${monthLabel(from)}. Earlier months keep it. It cannot be stopped while amounts remain in it from that month on.`,
        confirm: 'Stop using',
      });
      if (!ok) return;
      const { error } = await api.salaryColumnRetire(col.column_id, from, newKey());
      if (error) return toast(error.message || 'Could not stop the column.', 'error');
      toast('Column stopped');
      load();
    }
    if (act === 'close') {
      if (isDirty()) return toast('Save your changes first, then close the month.', 'error');
      const ok = await confirmDialog({
        title: `Close ${monthLabel(state.month)}?`,
        body: "The saved figures are fixed from now on. Closing also takes each person's advance back from Staff Credit (generic first, then salary) and carries whatever is left into next month. Any later change is a revision that needs a reason. Close the Generic sheet first.",
        confirm: 'Close month',
      });
      if (!ok) return;
      const { error } = await api.sheetClose(state.month, 'salary', newKey());
      if (error) return toast(error.message || 'Could not close the month.', 'error');
      toast('Month closed');
      load();
    }
  });

  render(el, loadingCard());
  await load();
}
