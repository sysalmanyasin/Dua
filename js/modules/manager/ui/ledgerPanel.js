// One ledger on screen: balance in words, quick add, date filter, group by category, the entries with their running balance, and
// the categories. Nothing is deleted: a mistake is reversed (with a reason) and both lines stay, or the owner edits the entry in
// place (the old values are kept in the activity log). Direction is always shown
// in words ("adds" / "reduces"). Used by Expense, Jazz Cash and every Misc Section.
import { html, render } from '../../../shared/html.js';
import { parseAmount, shortDate, todayPkt } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { SHIFTS, balanceMessage, directionWord, groupByCategory, isTickable, tickSummary, validateLedgerEntry } from '../domain/ledger.js';
import { askReason, confirmDialog, errorCard, loadingCard, m, mc, newKey, openDialog, toast } from './parts.js';

// Verify ticks: the owner's own checking aid, remembered on this device only (nothing is saved to the database or the ledger).
const TICKS_KEY = 'dua.manager.ticks.v1';
const readTicks = () => {
  try {
    const v = JSON.parse(localStorage.getItem(TICKS_KEY) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
};
const loadTicks = (ledgerId) => {
  const ids = readTicks()[ledgerId];
  return new Set(Array.isArray(ids) ? ids : []);
};
const saveTicks = (ledgerId, ticked) => {
  try {
    const all = readTicks();
    if (ticked.size) all[ledgerId] = [...ticked];
    else delete all[ledgerId];
    localStorage.setItem(TICKS_KEY, JSON.stringify(all));
  } catch {
    /* private window or full storage: the ticks still work for this visit, they just are not remembered */
  }
};

export async function mountLedgerPanel(host, { code = null, id = null, onLoaded = null, canEdit = false }) {
  const today = todayPkt();
  const state = {
    ledger: null,
    rows: null,
    error: false,
    from: '',
    to: '',
    group: false,
    ticked: new Set(),
    unverified: false,
    manage: false,
    key: null,
    errors: {},
    form: { date: today, shift: 'Morning', category: '', amount: '', description: '' },
  };

  async function load() {
    try {
      const list = await api.ledgersList();
      state.ledger = list.find((l) => (id ? l.ledger_id === id : l.code === code));
      if (!state.ledger) throw new Error('unknown ledger');
      state.ticked = loadTicks(state.ledger.ledger_id);
      state.rows = await api.ledgerView(state.ledger.ledger_id, state.from || null, state.to || null);
      if (!state.form.category || !state.ledger.categories.some((c) => c.id === state.form.category))
        state.form.category = state.ledger.categories[0]?.id ?? '';
      state.error = false;
      onLoaded?.(state.ledger);
    } catch {
      state.error = true;
    }
    paint();
  }

  function entryRow(e) {
    const isRev = Boolean(e.reverses_id);
    const struck = isRev || e.reversed_by;
    const canTick = isTickable(e);
    const on = canTick && state.ticked.has(e.entry_id);
    return html`<div class="mg-entry ${struck ? 'mg-struck' : ''} ${on ? 'mg-ticked' : ''}">
      <div class="mg-entry-top">
        <span class="mg-entry-lead">
          ${canTick ? html`<button type="button" class="mg-tick" data-act="tick" data-id="${e.entry_id}" aria-pressed="${on}" aria-label="Verified: ${shortDate(e.entry_date)}, ${m(e.effect * e.amount)}">✓</button>` : ''}
          <span>${shortDate(e.entry_date)}${e.shift ? ` · ${e.shift}` : ''}</span>
        </span>
        <strong class="mg-amount ${mc(e.effect * e.amount)}">${m(e.effect * e.amount)} <small>${directionWord(e.effect)}</small></strong>
      </div>
      <div class="small mg-desc">
        ${e.category_name}${e.description ? html` · ${e.description}` : ''}
        ${e.source === 'closing_inbox' ? html` <span class="chip">Closing</span>` : ''}${isRev ? html` <span class="chip">Reversal</span>` : ''}${e.reversed_by ? html` <span class="chip chip-warn">Reversed</span>` : ''}
      </div>
      ${e.reason ? html`<div class="small muted mg-reason">${e.reason}</div>` : ''}
      <div class="mg-entry-bottom">
        <span class="small muted mg-bal-line">Balance <b class="mg-bal ${mc(e.balance_after)}">${m(e.balance_after)}</b></span>
        ${
          !isRev && !e.reversed_by
            ? html`<span class="mg-actions"
                >${canEdit ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="edit" data-id="${e.entry_id}">Edit</button>` : ''}
                <button type="button" class="btn btn-ghost btn-sm" data-act="reverse" data-id="${e.entry_id}">Reverse</button></span
              >`
            : ''
        }
      </div>
    </div>`;
  }

  // "12 of 40 verified" with what the ticked entries add and reduce, so it can be set against the other record's total.
  function verifyBlock() {
    const s = tickSummary(state.rows, state.ticked);
    if (!s.total) return '';
    const sums = [s.added ? `adds ${m(s.added)}` : '', s.reduced ? `reduces ${m(s.reduced)}` : ''].filter(Boolean).join(' · ');
    return html`<div class="card mg-verify">
      <div class="mg-verify-line">
        <strong data-verify-count>${s.count} of ${s.total} verified</strong>
        <span class="small muted" data-verify-sums>${sums || 'Tap the ✓ on an entry once you have matched it.'}</span>
      </div>
      <div class="mg-verify-actions">
        <label class="small mg-check"
          ><input type="checkbox" data-act="unverified" ${state.unverified ? 'checked' : ''} /> Show unverified only</label
        >
        ${s.count ? html`<button type="button" class="link small" data-act="clearticks">Clear ticks</button>` : ''}
      </div>
      <p class="small muted">Ticks are your own checking aid, kept on this device. They never change the ledger.</p>
    </div>`;
  }

  function paint() {
    if (state.error) return render(host, errorCard('this ledger'));
    if (!state.ledger || !state.rows) return render(host, loadingCard());
    const l = state.ledger;
    const bm = balanceMessage(l, l.balance);
    const f = state.form;
    const groups = state.group ? groupByCategory(state.rows) : [];
    const catTotals = groups.reduce((t, g) => ({ added: t.added + g.added, reduced: t.reduced + g.reduced, net: t.net + g.net }), {
      added: 0,
      reduced: 0,
      net: 0,
    });
    const shown = state.unverified ? state.rows.filter((e) => isTickable(e) && !state.ticked.has(e.entry_id)) : state.rows;
    const empty =
      state.unverified && state.rows.length
        ? 'Every entry here is verified.'
        : `No entries${state.from || state.to ? ' in this range' : ' yet'}.`;
    render(
      host,
      html`<div class="card total-card mg-total">
          <div>
            <span class="label">${l.name}</span>
            <strong data-balance>${bm.amount ? html`${bm.text}: <span class="mg-fig">${m(bm.amount)}</span>` : bm.text}</strong>
          </div>
        </div>
        <div class="card">
          <h3 class="sec-label">Add entry</h3>
          <div class="fields">
            <label class="field ${state.errors.date ? 'bad' : ''}"
              ><span>Date</span><input type="date" data-form="date" value="${f.date}" max="${today}"
            /></label>
            ${
              l.has_shift
                ? html`<label class="field"
                    ><span>Shift</span
                    ><select data-form="shift">
                      ${SHIFTS.map((s) => html`<option value="${s}" ${f.shift === s ? 'selected' : ''}>${s}</option>`)}
                    </select></label
                  >`
                : ''
            }
            <label class="field"
              ><span>Category</span
              ><select data-form="category">
                ${l.categories.map((c) => html`<option value="${c.id}" ${f.category === c.id ? 'selected' : ''}>${c.name} (${directionWord(c.direction)})</option>`)}
              </select></label
            >
            <label class="field ${state.errors.amount ? 'bad' : ''}"
              ><span>Amount</span
              ><input data-form="amount" value="${f.amount}" inputmode="decimal" placeholder="0" />
              ${state.errors.amount ? html`<small class="err">${state.errors.amount}</small>` : ''}</label
            >
            <label class="field"><span>Description</span><input data-form="description" value="${f.description}" maxlength="200" /></label>
          </div>
          <div class="actions"><button type="button" class="btn btn-primary" data-act="add">Add entry</button></div>
        </div>
        <div class="card">
          <div class="fields">
            <label class="field"><span>From</span><input type="date" data-filter="from" value="${state.from}" max="${today}" /></label>
            <label class="field"><span>To</span><input type="date" data-filter="to" value="${state.to}" max="${today}" /></label>
            <label class="field mg-check"
              ><span>Group by category</span><input type="checkbox" data-act="group" ${state.group ? 'checked' : ''}
            /></label>
          </div>
        </div>
        ${
          state.group
            ? html`<div class="card">
                <table class="table mg-cats">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th class="num">Adds</th>
                      <th class="num">Reduces</th>
                      <th class="num">Net</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${groups.map(
                      (g) =>
                        html`<tr>
                          <td>${g.name}</td>
                          <td class="num">${m(g.added)}</td>
                          <td class="num">${m(g.reduced)}</td>
                          <td class="num ${mc(g.net)}">${m(g.net)}</td>
                        </tr>`,
                    )}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Total</td>
                      <td class="num">${m(catTotals.added)}</td>
                      <td class="num">${m(catTotals.reduced)}</td>
                      <td class="num ${mc(catTotals.net)}">${m(catTotals.net)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>`
            : ''
        }
        <div data-verify>${verifyBlock()}</div>
        <div class="card mg-ledger">
          ${shown.length ? [...shown].reverse().map(entryRow) : html`<p class="muted mg-empty">${empty}</p>`}
        </div>
        <div class="card">
          <p class="small">
            <button type="button" class="link" data-act="manage">${state.manage ? 'Hide categories' : 'Manage categories'}</button>
          </p>
          ${
            state.manage
              ? html`${l.categories.map(
                    (c) =>
                      html`<p class="small">
                        ${c.name}
                        <span class="chip">${directionWord(c.direction)}</span>
                        ${l.categories.length > 1 ? html` <button type="button" class="link" data-act="retire" data-id="${c.id}">stop using</button>` : ''}
                      </p>`,
                  )}
                  <div class="fields">
                    <label class="field"><span>New category</span><input id="cat-name" maxlength="40" /></label>
                    <label class="field"
                      ><span>It</span
                      ><select id="cat-dir">
                        <option value="1">Adds to the balance</option>
                        <option value="-1">Reduces the balance</option>
                      </select></label
                    >
                  </div>
                  <p class="small muted">A category's direction can never be changed. Stop using it and add a new one instead.</p>
                  <div class="actions"><button type="button" class="btn btn-ghost btn-sm" data-act="addcat">Add category</button></div>`
              : ''
          }
        </div>`,
    );
  }

  function editDialog(entry) {
    const l = state.ledger;
    // A category that is no longer in use stays selectable for the entry that already has it.
    const categories = l.categories.some((c) => c.id === entry.category_id)
      ? l.categories
      : [...l.categories, { id: entry.category_id, name: entry.category_name, direction: entry.category_direction }];
    const key = newKey();
    const dlg = openDialog(
      html`<h2>Edit entry</h2>
        <label class="field"><span>Date</span><input type="date" id="e-date" value="${entry.entry_date}" max="${today}" /></label>
        ${
          l.has_shift
            ? html`<label class="field"
                ><span>Shift</span
                ><select id="e-shift">
                  ${SHIFTS.map((s) => html`<option value="${s}" ${entry.shift === s ? 'selected' : ''}>${s}</option>`)}
                </select></label
              >`
            : ''
        }
        <label class="field"
          ><span>Category</span
          ><select id="e-category">
            ${categories.map((c) => html`<option value="${c.id}" ${entry.category_id === c.id ? 'selected' : ''}>${c.name} (${directionWord(c.direction)})</option>`)}
          </select></label
        >
        <label class="field"><span>Amount</span><input id="e-amount" inputmode="decimal" value="${String(Number(entry.amount))}" /></label>
        <label class="field"><span>Description</span><input id="e-description" maxlength="200" value="${entry.description}" /></label>
        <p class="small muted">Balances are worked out again. The old values are kept in the record.</p>
        <small class="err" id="e-err" hidden></small>
        <div class="actions">
          <button type="button" class="btn btn-ghost" data-close>Cancel</button
          ><button type="button" class="btn btn-primary" data-ok>Save</button>
        </div>`,
      { label: 'Edit entry' },
    );
    dlg.addEventListener('click', async (ev) => {
      if (!ev.target.closest('[data-ok]')) return;
      const val = (name) => dlg.querySelector(`#e-${name}`)?.value ?? '';
      const err = (text) => {
        const box = dlg.querySelector('#e-err');
        box.textContent = text;
        box.hidden = false;
      };
      const date = val('date');
      const amount = parseAmount(val('amount'));
      const shift = l.has_shift ? val('shift') : null;
      const msg = validateLedgerEntry({ date, amount, today, categoryId: val('category'), shift, needsShift: l.has_shift });
      if (msg) return err(msg);
      const { error } = await api.ledgerEdit(entry.entry_id, val('category'), date, shift, val('description').trim(), amount, key);
      if (error) return err(error.message || 'Could not save.');
      dlg.close();
      toast('Entry updated');
      await load();
    });
  }

  host.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.form) {
      state.form[t.dataset.form] = t.value;
      state.key = null; // an edited form is a new entry, so it needs a new idempotency key
    }
  });
  host.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.dataset.filter) {
      state.from = t.dataset.filter === 'from' ? t.value : state.from;
      state.to = t.dataset.filter === 'to' ? t.value : state.to;
      await load();
    }
    if (t.dataset.act === 'group') {
      state.group = t.checked;
      paint();
    }
    if (t.dataset.act === 'unverified') {
      state.unverified = t.checked;
      paint();
    }
  });
  host.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-act]');
    if (!t || t.type === 'checkbox') return;
    const act = t.dataset.act;
    if (act === 'manage') {
      state.manage = !state.manage;
      return paint();
    }
    if (act === 'tick') {
      // Only this one row and the summary are touched, so a long list keeps its place while you work down it.
      const id = t.dataset.id;
      if (state.ticked.has(id)) state.ticked.delete(id);
      else state.ticked.add(id);
      saveTicks(state.ledger.ledger_id, state.ticked);
      const on = state.ticked.has(id);
      if (state.unverified && on) {
        t.closest('.mg-entry').remove(); // it is verified now, so it leaves the "unverified only" list
        if (!host.querySelector('.mg-entry')) return paint();
      } else {
        t.setAttribute('aria-pressed', String(on));
        t.closest('.mg-entry').classList.toggle('mg-ticked', on);
      }
      return render(host.querySelector('[data-verify]'), html`${verifyBlock()}`);
    }
    if (act === 'clearticks') {
      const ids = state.rows.filter((e) => isTickable(e) && state.ticked.has(e.entry_id)).map((e) => e.entry_id);
      const ok = await confirmDialog({
        title: 'Clear ticks?',
        body: `${ids.length} tick${ids.length === 1 ? '' : 's'} on the entries shown will be removed. The ledger itself is not changed.`,
        confirm: 'Clear ticks',
      });
      if (!ok) return;
      ids.forEach((id) => state.ticked.delete(id));
      saveTicks(state.ledger.ledger_id, state.ticked);
      return paint();
    }
    if (act === 'add') {
      const f = state.form;
      const amount = parseAmount(f.amount);
      const msg = validateLedgerEntry({
        date: f.date,
        amount,
        today,
        categoryId: f.category,
        shift: f.shift,
        needsShift: state.ledger.has_shift,
      });
      state.errors = msg ? { amount: msg } : {};
      if (msg) return paint();
      state.key ??= newKey();
      const { error } = await api.ledgerAdd(
        state.ledger.ledger_id,
        f.category,
        f.date,
        state.ledger.has_shift ? f.shift : null,
        f.description.trim(),
        amount,
        state.key,
      );
      if (error) return toast(error.message || 'Could not add the entry.', 'error');
      toast('Entry added');
      state.form = { ...f, amount: '', description: '' };
      state.key = null;
      state.errors = {};
      return load();
    }
    if (act === 'edit') return editDialog(state.rows.find((r) => r.entry_id === t.dataset.id));
    if (act === 'reverse') {
      const reason = await askReason({
        title: 'Reverse this entry?',
        hint: 'An opposite line is added on the same date. Nothing is erased.',
        confirm: 'Reverse',
      });
      if (reason === null) return;
      const { error } = await api.ledgerReverse(t.dataset.id, reason, newKey());
      if (error) return toast(error.message || 'Could not reverse the entry.', 'error');
      toast('Entry reversed');
      return load();
    }
    if (act === 'retire') {
      const c = state.ledger.categories.find((x) => x.id === t.dataset.id);
      const ok = await confirmDialog({
        title: `Stop using “${c.name}”?`,
        body: 'Its past entries stay. It can no longer be chosen for new entries.',
        confirm: 'Stop using',
      });
      if (!ok) return;
      const { error } = await api.categoryRetire(c.id, newKey());
      if (error) return toast(error.message || 'Could not stop the category.', 'error');
      toast('Category stopped');
      return load();
    }
    if (act === 'addcat') {
      const name = host.querySelector('#cat-name').value.trim();
      if (!name) return toast('Give the category a name.', 'error');
      const { error } = await api.categoryAdd(state.ledger.ledger_id, name, Number(host.querySelector('#cat-dir').value), newKey());
      if (error) return toast(error.message || 'Could not add the category.', 'error');
      toast('Category added');
      return load();
    }
  });

  render(host, loadingCard());
  await load();
}
