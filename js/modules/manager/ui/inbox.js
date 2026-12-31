// Credit Inbox: credit that staff recorded in Closing, filed BY HAND into Staff Credit or a ledger (or dismissed, with a reason).
// Filing starts from what Closing recorded (date, shift, amount, description) and every field can be corrected before it is filed. Nothing moves by itself:
// if Closing changes a line after it was filed, the line only shows "changed after filing" and the owner decides (Reopen).
import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { monthLabel, shortDate, todayPkt } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { SHIFTS, directionWord } from '../domain/ledger.js';
import {
  INBOX_TABS,
  allowedTargets,
  changeNote,
  defaultShift,
  filingSummary,
  kindLabel,
  linesFor,
  pickMonth,
  slotLabel,
  validateFiling,
  waitingCount,
} from '../domain/inbox.js';
import { askReason, errorCard, loadingCard, m, mc, newKey, openDialog, toast } from './parts.js';

// Where a line stands: amber while it waits for someone, green once filed, quiet when dismissed.
const STATE_TAG = { unfiled: ['mg-tag-extra', 'Waiting'], filed: ['mg-tag-ok', 'Filed'], dismissed: ['', 'Dismissed'] };

export async function mount(el, { ctx }) {
  const perms = new Set(ctx.permissions);
  const can = allowedTargets(perms);
  const state = { tab: 'unfiled', lines: null, error: false, month: '', months: [] };

  async function load() {
    try {
      const [lines, months] = await Promise.all([api.inboxLines(), can.credit ? api.inboxMonths() : []]);
      state.lines = lines;
      state.months = months;
      state.month = pickMonth(months, state.month);
      state.error = false;
    } catch {
      state.error = true;
    }
    paint();
  }
  const afterChange = async (message) => {
    toast(message);
    await load();
  };

  const monthOptions = (chosen) =>
    state.months.map(
      (x) =>
        html`<option value="${x.month}" ${chosen === x.month ? 'selected' : ''} ${x.is_open ? '' : 'disabled'}>
          ${monthLabel(x.month)}${x.is_open ? '' : ' (salary closed)'}
        </option>`,
    );

  function lineCard(l) {
    const note = changeNote(l);
    const [tagClass, tagText] = STATE_TAG[l.state] ?? STATE_TAG.unfiled;
    return html`<section class="mg-entry mg-inbox-line">
      <div class="mg-entry-top">
        <span>${shortDate(l.business_date)} · ${slotLabel(l.slot_kind, l.slot_seq)}</span>
        <strong class="mg-amount ${mc(l.amount)}">${m(l.amount)}</strong>
      </div>
      <div class="small mg-desc">
        <span class="chip mg-tag ${tagClass}">${tagText}</span>
        <span class="chip">${kindLabel(l.kind)}</span>
        ${l.label ? html` ${l.label}` : ''} ${l.removed ? html` <span class="chip chip-warn">Removed in Closing</span>` : ''}
        ${l.changed_after_first && !l.removed ? html` <span class="chip">Corrected in Closing</span>` : ''}
      </div>
      ${l.state === 'filed' ? html`<div class="small">Filed to ${l.target_label} · ${shortDate(l.filed_at.slice(0, 10))}</div>` : ''}
      ${l.state === 'dismissed' ? html`<div class="small muted">Dismissed: ${l.reason}</div>` : ''}
      ${l.state === 'unfiled' && l.entry_reversed ? html`<div class="small muted">The entry filed earlier was reversed. File it again or dismiss it.</div>` : ''}
      ${note ? html`<div class="small mg-changed" role="status"><span class="chip chip-warn">Changed after filing</span> ${note}</div>` : ''}
      <div class="mg-entry-bottom">
        <span></span>
        <span>
          ${
            l.state === 'unfiled'
              ? html`${can.credit || can.ledger ? html`<button type="button" class="btn btn-primary btn-sm" data-act="file" data-id="${l.line_id}" ${l.removed ? 'disabled' : ''}>File</button>` : ''}
                  <button type="button" class="btn btn-ghost btn-sm" data-act="dismiss" data-id="${l.line_id}">Dismiss</button>`
              : html`<button type="button" class="btn btn-ghost btn-sm" data-act="reopen" data-id="${l.line_id}">Reopen</button>`
          }
        </span>
      </div>
    </section>`;
  }

  function paint() {
    if (state.error) return render(el, errorCard('the credit inbox'));
    const waiting = state.lines ? waitingCount(state.lines) : 0;
    const head = hero({
      title: 'Credit inbox',
      sub: state.lines ? (waiting ? `${waiting} to file` : 'Everything is filed') : '',
    });
    if (!state.lines) return render(el, html`${head}${loadingCard()}`);
    const shown = linesFor(state.lines, state.tab);
    render(
      el,
      html`${head}
        <div class="tabs-seg" role="group" aria-label="Inbox view">
          ${INBOX_TABS.map(
            (t) =>
              html`<button type="button" class="tab" aria-pressed="${state.tab === t.id}" data-tab="${t.id}">
                ${t.label} (${linesFor(state.lines, t.id).length})
              </button>`,
          )}
        </div>
        ${
          can.credit
            ? html`<label class="field"
                ><span>Salary month for staff credit</span>
                <select data-month>
                  ${monthOptions(state.month)}
                </select></label
              >`
            : ''
        }
        ${
          shown.length
            ? html`<div class="card mg-ledger">${shown.map(lineCard)}</div>`
            : html`<div class="card">
                <p class="muted">
                  ${state.tab === 'unfiled' ? 'Nothing waiting. New credit from Closing will appear here.' : 'Nothing here yet.'}
                </p>
              </div>`
        }`,
    );
  }

  // ── File one line: pick the place, starting from Closing's amount and date (or the chosen month) ──
  async function fileDialog(line) {
    const startTarget = can.credit ? 'credit' : 'ledger';
    let people = [];
    let ledgers = [];
    try {
      if (can.credit) people = await api.creditMonth(state.month);
      if (can.ledger) ledgers = await api.ledgersList();
    } catch {
      return toast('Could not load the people and ledgers. Try again.', 'error');
    }
    const form = {
      target: startTarget,
      staffId: '',
      ledgerId: '',
      categoryId: '',
      shift: defaultShift(line.slot_kind),
      date: line.business_date,
      salaryMonth: state.month,
      amount: String(line.amount),
      description: line.label ?? '',
    };
    let peopleMonth = state.month;
    let key = null;
    let errors = {};
    const ledgerOf = () => ledgers.find((l) => l.ledger_id === form.ledgerId);
    const dlg = openDialog(html`<div id="fd"></div>`, { label: 'File this line' });
    const body = () => dlg.querySelector('#fd');
    const paintDlg = () => {
      const ledger = ledgerOf();
      const category = ledger?.categories.find((c) => c.id === form.categoryId);
      const person = people.find((p) => p.staff_id === form.staffId);
      const summary = filingSummary(line, { target: form.target, person, ledger, category });
      render(
        body(),
        html`<h2>File this line</h2>
          <p class="small muted">
            From Closing: ${m(line.amount)} · ${shortDate(line.business_date)} · ${slotLabel(line.slot_kind, line.slot_seq)}. Pick where it
            goes; everything else is already filled in and editable.
          </p>
          ${errors.line ? html`<small class="err">${errors.line}</small>` : ''}
          ${
            can.credit && can.ledger
              ? html`<div class="tabs-seg" role="group" aria-label="File this entry to">
                  <button type="button" class="tab" aria-pressed="${form.target === 'credit'}" data-target="credit">Staff credit</button>
                  <button type="button" class="tab" aria-pressed="${form.target === 'ledger'}" data-target="ledger">A ledger</button>
                </div>`
              : ''
          }
          ${
            form.target === 'credit'
              ? html`<label class="field"
                    ><span>Salary month</span>
                    <select data-f="salaryMonth">
                      ${monthOptions(form.salaryMonth)}
                    </select></label
                  >
                  <label class="field ${errors.staff ? 'bad' : ''}"
                    ><span>Person</span>
                    <select data-f="staffId">
                      <option value="">Choose…</option>
                      ${people.map((p) => html`<option value="${p.staff_id}" ${form.staffId === p.staff_id ? 'selected' : ''}>${p.full_name}</option>`)}
                    </select>
                    ${errors.staff ? html`<small class="err">${errors.staff}</small>` : ''}</label
                  >`
              : html`<label class="field ${errors.ledger ? 'bad' : ''}"
                    ><span>Ledger</span>
                    <select data-f="ledgerId">
                      <option value="">Choose ledger…</option>
                      ${ledgers.map((l) => html`<option value="${l.ledger_id}" ${form.ledgerId === l.ledger_id ? 'selected' : ''}>${l.name}</option>`)}
                    </select></label
                  >
                  <label class="field ${errors.category ? 'bad' : ''}"
                    ><span>Category</span>
                    <select data-f="categoryId">
                      <option value="">${ledger ? 'Choose category…' : 'Choose ledger first…'}</option>
                      ${(ledger?.categories ?? []).map((c) => html`<option value="${c.id}" ${form.categoryId === c.id ? 'selected' : ''}>${c.name} (${directionWord(c.direction)})</option>`)}
                    </select>
                    ${errors.category ? html`<small class="err">${errors.category}</small>` : ''}</label
                  >`
          }
          <div class="mg-date-shift">
            <label class="field ${errors.date ? 'bad' : ''}"
              ><span>Date</span
              ><input type="date" data-f="date" value="${form.date}" max="${todayPkt()}" />
              ${errors.date ? html`<small class="err">${errors.date}</small>` : ''}</label
            >
            ${
              form.target === 'ledger' && ledger?.has_shift
                ? html`<label class="field ${errors.shift ? 'bad' : ''}"
                    ><span>Shift</span>
                    <select data-f="shift">
                      ${SHIFTS.map((x) => html`<option value="${x}" ${form.shift === x ? 'selected' : ''}>${x}</option>`)}
                    </select></label
                  >`
                : ''
            }
          </div>
          <label class="field ${errors.amount ? 'bad' : ''}"
            ><span>Amount</span
            ><input type="number" inputmode="decimal" step="any" data-f="amount" value="${form.amount}" />
            ${errors.amount ? html`<small class="err">${errors.amount}</small>` : ''}</label
          >
          <label class="field"
            ><span>Description</span><input data-f="description" value="${form.description}" maxlength="200" autocomplete="off"
          /></label>
          ${summary ? html`<p class="small muted">It will be filed as: ${summary}</p>` : ''}
          <div class="actions">
            <button type="button" class="btn btn-ghost" data-close>Cancel</button
            ><button type="button" class="btn btn-primary" data-ok>File it</button>
          </div>`,
      );
    };
    paintDlg();
    dlg.addEventListener('input', async (e) => {
      const f = e.target.dataset?.f;
      if (!f) return;
      form[f] = e.target.value;
      key = null; // an edited form is a new filing, so it needs a new idempotency key
      if (f === 'salaryMonth' && form.salaryMonth !== peopleMonth) {
        peopleMonth = form.salaryMonth;
        const month = peopleMonth;
        try {
          const next = await api.creditMonth(month);
          if (month !== peopleMonth) return; // another month was picked meanwhile
          people = next;
          if (!people.some((p) => p.staff_id === form.staffId)) form.staffId = '';
        } catch {
          toast('Could not load the people for that month.', 'error');
        }
        return paintDlg();
      }
      if (f === 'ledgerId') {
        form.categoryId = ledgerOf()?.categories[0]?.id ?? '';
        paintDlg();
      }
    });
    dlg.addEventListener('click', async (e) => {
      const tg = e.target.closest('[data-target]');
      if (tg) {
        form.target = tg.dataset.target;
        errors = {};
        key = null;
        return paintDlg();
      }
      if (!e.target.closest('[data-ok]')) return;
      errors = validateFiling(line, form, { ledgers, people });
      if (Object.keys(errors).length) return paintDlg();
      key ??= newKey();
      const { error } = await api.inboxFile(
        line.line_id,
        form.target,
        {
          staffId: form.target === 'credit' ? form.staffId : null,
          ledgerId: form.target === 'ledger' ? form.ledgerId : null,
          categoryId: form.target === 'ledger' ? form.categoryId : null,
          shift: form.target === 'ledger' && ledgerOf()?.has_shift ? form.shift : null,
          description: form.description.trim() || null,
          date: form.date || null,
          amount: form.amount === '' ? null : Number(form.amount),
          salaryMonth: form.target === 'credit' ? form.salaryMonth : undefined,
        },
        key,
      );
      if (error) {
        toast(error.message || 'Could not file this line.', 'error');
        return;
      }
      dlg.close();
      afterChange('Line filed');
    });
  }

  el.addEventListener('change', (e) => {
    if (e.target.matches('[data-month]')) state.month = e.target.value;
  });

  el.addEventListener('click', async (e) => {
    const tab = e.target.closest('[data-tab]');
    if (tab) {
      state.tab = tab.dataset.tab;
      return paint();
    }
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const line = state.lines?.find((l) => l.line_id === t.dataset.id);
    if (!line) return;
    if (t.dataset.act === 'file') return fileDialog(line);
    if (t.dataset.act === 'dismiss') {
      const reason = await askReason({
        title: 'Dismiss this line?',
        hint: 'No entry is made anywhere. The line moves to Dismissed and you can reopen it later.',
        confirm: 'Dismiss',
      });
      if (reason === null) return;
      const { error } = await api.inboxDismiss(line.line_id, reason, newKey());
      if (error) return toast(error.message || 'Could not dismiss the line.', 'error');
      return afterChange('Line dismissed');
    }
    if (t.dataset.act === 'reopen') {
      const reason = await askReason({
        title: 'Reopen this line?',
        hint:
          line.state === 'filed'
            ? 'The entry made for it is reversed (both lines stay visible) and the line goes back to Unfiled.'
            : 'The line goes back to Unfiled.',
        confirm: 'Reopen',
      });
      if (reason === null) return;
      const { error } = await api.inboxReopen(line.line_id, reason, newKey());
      if (error) return toast(error.message || 'Could not reopen the line.', 'error');
      return afterChange('Line reopened');
    }
  });

  render(el, loadingCard());
  await load();
}
