// Add Entry: enter or correct one day of sales. The preview uses the same rule as the database.
import { announce } from '../../../shared/a11y.js';
import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { addDays, longDate, money, todayPkt } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { applyAutofill, buildAutofill, isNotAllowed } from '../domain/autofill.js';
import { HEADER_FIELDS, emptyForm, formFromDay, friendlyError, parseForm, preview } from '../domain/entry.js';
import { diffClass, diffText, errorCard, loadingCard, toast } from './parts.js';

const SECTIONS = ['Cash', 'Banks', 'Credit Clients'];

export async function mount(el, { ctx }) {
  render(el, loadingCard());
  const perms = new Set(ctx.permissions);
  let methods;
  try {
    methods = await api.listMethods();
  } catch {
    return render(el, errorCard('the entry form'));
  }

  const handoff = sessionStorage.getItem('sales.entry.date');
  sessionStorage.removeItem('sales.entry.date');
  const today = todayPkt();
  // Like the original: open on the next day that has no record yet (people with history access only).
  let recent = [];
  let autoDate = null;
  if (perms.has('sales.view_history')) {
    try {
      recent = await api.recentDays(7);
      const last = recent[0]?.business_date;
      if (last) autoDate = last >= today ? today : addDays(last, 1);
    } catch {
      recent = [];
    }
  }
  const state = {
    date: handoff || autoDate || today,
    form: emptyForm(),
    existing: null,
    showAll: false,
    key: crypto.randomUUID(),
    busy: false,
    loading: false,
    errors: {},
    pull: { status: 'idle', result: null, hidden: false },
  };

  let loads = 0; // counts requests to open a day; only the newest answer is applied

  async function loadDay() {
    const load = ++loads;
    state.loading = true;
    lockFields();
    state.existing = null;
    state.form = emptyForm();
    state.errors = {};
    if (perms.has('sales.view_history')) {
      try {
        const { day, lines } = await api.getDay(state.date);
        if (load !== loads) return;
        if (day) {
          state.existing = day;
          state.form = formFromDay(day, lines);
        }
      } catch {
        if (load !== loads) return;
        toast('Could not check whether this day already exists.', 'error');
      }
    }
    state.loading = false;
    state.key = crypto.randomUUID();
    state.pull = { status: 'idle', result: null, hidden: state.pull.hidden };
    draw();
    // A day with no record yet fills itself from the evening closing and Candela. A saved day is only pulled on request.
    // It runs in the background so the form is usable at once.
    if (!state.existing && canSave()) {
      pull({ auto: true }).catch(() => {
        state.pull = { ...state.pull, status: 'idle' };
        draw();
      });
    }
  }

  // Until the day arrives the fields on screen belong to no day, so they cannot be typed in or saved.
  function lockFields() {
    el.querySelectorAll('input[data-code], input[data-hdr], #reason, [data-act="save"], [data-act="pull"]').forEach(
      (node) => (node.disabled = true),
    );
  }

  // Reads the evening closing and Candela for the open day and fills what they know. Never saves anything.
  async function pull({ auto }) {
    const date = state.date;
    const load = loads;
    state.pull = { ...state.pull, status: 'busy' };
    if (!auto) draw();
    let src;
    try {
      src = await api.autofillSources(date);
    } catch {
      src = { closing: null, candela: null, closingError: new Error('failed'), candelaError: new Error('failed') };
    }
    if (date !== state.date || load !== loads) return; // the person moved to another day while this was loading
    const denied = isNotAllowed(src.closingError) && isNotAllowed(src.candelaError);
    if (denied) {
      state.pull = { status: 'idle', result: null, hidden: true };
      return draw();
    }
    const why = (err, who) =>
      err ? (isNotAllowed(err) ? `You do not have access to ${who}.` : `Could not read ${who}. Try again.`) : undefined;
    const result = buildAutofill(src, methods, {
      closing: why(src.closingError, 'the closing'),
      candela: why(src.candelaError, 'Candela figures'),
    });
    const filled = applyAutofill(state.form, result, { overwrite: !auto });
    if (filled) state.key = crypto.randomUUID(); // changed data is a new save, not a retry
    state.pull = { status: 'done', result, hidden: false, filled };
    draw();
    if (auto && filled) announce(`Filled ${filled} field${filled > 1 ? 's' : ''} from the closing and Candela. Check them, then save.`);
    if (!auto)
      toast(
        filled ? `Filled ${filled} field${filled > 1 ? 's' : ''}. Check them, then save.` : 'Nothing to fill for this day.',
        filled ? 'ok' : 'error',
      );
  }

  function pullCard() {
    const { status, result, hidden } = state.pull;
    if (hidden) return '';
    const busy = status === 'busy';
    return html`<section class="card" id="pull-card">
      <div class="row">
        <div><strong>Auto-pull</strong><br /><span class="muted small">Evening closing + Candela for ${longDate(state.date)}</span></div>
        <button class="btn btn-sm" data-act="pull" ${busy ? 'disabled' : ''}>${busy ? 'Pulling…' : result ? 'Pull again' : 'Pull'}</button>
      </div>
      ${
        result?.rows.length
          ? html`<ul class="pull-rows">
              ${result.rows.map((r) => html`<li><span>${r.label}</span> <strong>${money(r.value, { decimals: !Number.isInteger(r.value) })}</strong> <span class="muted small">· ${r.from}</span></li>`)}
            </ul>`
          : ''
      }
      ${result?.unmatched.map((u) => html`<p class="note note-error">No field for ${u.name}: ${money(u.amount, { decimals: true })}</p>`) ?? ''}
      ${result?.notes.map((n) => html`<p class="note">${n}</p>`) ?? ''}
    </section>`;
  }

  const visible = (m) => state.showAll || m.show_in_entry || state.form.values[m.code];
  const hiddenCount = () => methods.filter((m) => !m.show_in_entry && !state.form.values[m.code]).length;
  const canSave = () => (state.existing ? perms.has('sales.edit') : perms.has('sales.enter'));

  function field(m) {
    const bad = state.errors[m.code];
    return html`<label class="field amount ${bad ? 'bad' : ''}"
      ><span>${m.label}${m.sign === 'sub' ? html` <em>(deducts)</em>` : ''}</span>
      <input
        inputmode="decimal"
        autocomplete="off"
        data-code="${m.code}"
        value="${state.form.values[m.code] ?? ''}"
        placeholder="0"
        ${bad ? html`aria-invalid="true" aria-describedby="err-${m.code}"` : ''}
      />
      ${bad ? html`<small class="err" id="err-${m.code}">${bad}</small>` : ''}</label
    >`;
  }

  function draw() {
    const p = preview(state.form, methods);
    const ex = state.existing;
    render(
      el,
      html`${hero({ title: 'Add entry', sub: handoff ? 'Opened for the day you chose.' : autoDate ? `Opened on ${longDate(autoDate)}, the next day with no record. Total and diff work themselves out.` : 'Pick a date and enter the amounts. Total and diff work themselves out.' })}
        <section class="card">
          <div class="date-row">
            <button class="icon-btn" data-act="prev" aria-label="Previous day">‹</button>
            <label class="field grow"><span>Date</span><input type="date" id="date" value="${state.date}" max="${today}" /></label>
            <button class="icon-btn" data-act="next" aria-label="Next day" ${state.date >= today ? 'disabled' : ''}>›</button>
          </div>
          <p class="muted small">
            ${longDate(state.date)} ·
            ${ex ? html`<span class="chip chip-warn">Saved · revision ${ex.revision}${ex.source === 'import' ? ' · imported' : ''}</span>` : html`<span class="chip">New day</span>`}
          </p>
          ${ex && !perms.has('sales.edit') ? html`<p class="note note-error">This day is already saved. You do not have permission to correct it.</p>` : ''}
        </section>
        ${pullCard()}
        <section class="card total-card">
          <div><span class="label">Total sale</span><strong id="pv-total">${money(p.total)}</strong></div>
          <div>
            <span class="label">Diff</span
            ><strong id="pv-diff" class="${diffClass(p.diff)}">${p.hasData || state.form.header.comp_sale ? diffText(p.diff) : '–'}</strong>
          </div>
        </section>
        <p class="sr-only" id="pv-status" role="status"></p>
        ${SECTIONS.map((sec) => {
          const list = methods.filter((m) => m.section === sec && visible(m));
          return list.length
            ? html`<section class="card">
                <h2>${sec}</h2>
                <div class="fields sl-fields">${list.map(field)}</div>
              </section>`
            : '';
        })}
        ${hiddenCount() > 0 && !state.showAll ? html`<button class="btn btn-ghost" data-act="showall">Show ${hiddenCount()} more fields</button>` : ''}
        <section class="card">
          <h2>Summary</h2>
          <div class="fields sl-fields">
            ${HEADER_FIELDS.map(
              (f) =>
                html`<label class="field amount ${state.errors[f.key] ? 'bad' : ''}"
                  ><span>${f.label}</span>
                  <input
                    inputmode="${f.integer ? 'numeric' : 'decimal'}"
                    autocomplete="off"
                    data-hdr="${f.key}"
                    value="${state.form.header[f.key] ?? ''}"
                    placeholder="0"
                    ${state.errors[f.key] ? html`aria-invalid="true" aria-describedby="err-${f.key}"` : ''}
                  />
                  ${state.errors[f.key] ? html`<small class="err" id="err-${f.key}">${state.errors[f.key]}</small>` : ''}</label
                >`,
            )}
            <label class="field span-all"
              ><span>Low sale reason</span
              ><input data-hdr="low_sale_reason" maxlength="200" value="${state.form.header.low_sale_reason ?? ''}"
            /></label>
          </div>
        </section>
        ${
          ex
            ? html`<section class="card">
                <label class="field"
                  ><span>Reason for this correction (required)</span>
                  <input
                    id="reason"
                    maxlength="200"
                    aria-required="true"
                    value="${state.form.reason}"
                    placeholder="e.g. typed the wrong cash amount"
                /></label>
              </section>`
            : ''
        }
        ${
          recent.length
            ? html`<section class="card">
                <h2>Recent entries</h2>
                ${recent.map(
                  (r) =>
                    html`<div class="row">
                      <div>
                        <strong>${longDate(r.business_date)}</strong><br /><span class="muted small"
                          >₨ ${money(r.total)} · ${money(r.customers)} customers</span
                        >
                      </div>
                      <button class="btn btn-sm" data-act="open" data-date="${r.business_date}">Open</button>
                    </div>`,
                )}
              </section>`
            : ''
        }
        <div class="actions-bar is-sticky">
          <button class="btn btn-primary" data-act="save" ${state.busy || !canSave() ? 'disabled' : ''}>
            ${ex ? 'Save correction' : 'Save day'}
          </button>
        </div>`,
    );
    if (state.loading) lockFields();
  }

  let speakTimer = null;
  function refreshPreview() {
    const p = preview(state.form, methods);
    el.querySelector('#pv-total').textContent = money(p.total);
    const d = el.querySelector('#pv-diff');
    d.textContent = p.hasData || state.form.header.comp_sale ? diffText(p.diff) : '–';
    d.className = diffClass(p.diff);
    // Spoken once typing pauses, not on every keystroke.
    clearTimeout(speakTimer);
    speakTimer = setTimeout(() => {
      const st = el.querySelector('#pv-status');
      if (st) st.textContent = `Total sale ${money(p.total)}. Diff ${d.textContent}.`;
    }, 900);
  }

  el.oninput = (e) => {
    const t = e.target;
    state.key = crypto.randomUUID(); // changed data is a new save, not a retry
    if (t.dataset.code) state.form.values[t.dataset.code] = t.value;
    else if (t.dataset.hdr) state.form.header[t.dataset.hdr] = t.value;
    else if (t.id === 'reason') state.form.reason = t.value;
    else return;
    t.closest('.field')?.classList.remove('bad');
    if (!t.id) refreshPreview();
  };
  el.onchange = (e) => {
    if (e.target.id === 'date' && e.target.value) {
      state.date = e.target.value > today ? today : e.target.value;
      loadDay();
    }
  };
  el.onclick = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'prev' || b.dataset.act === 'next') {
      state.date = addDays(state.date, b.dataset.act === 'prev' ? -1 : 1);
      if (state.date > today) state.date = today;
      return loadDay();
    }
    if (b.dataset.act === 'open') {
      state.date = b.dataset.date;
      return loadDay();
    }
    if (b.dataset.act === 'pull') return pull({ auto: false });
    if (b.dataset.act === 'showall') {
      state.showAll = true;
      return draw();
    }
    if (b.dataset.act === 'save') return save();
  };

  async function save() {
    const parsed = parseForm(state.form, methods);
    state.errors = parsed.errors;
    if (!parsed.ok) {
      draw();
      el.querySelector('[aria-invalid="true"]')?.focus();
      return toast('Please fix the numbers marked as wrong.', 'error');
    }
    if (state.existing && state.form.reason.trim().length < 3) {
      toast('Please write the reason for this correction.', 'error');
      return el.querySelector('#reason')?.focus();
    }
    if (!state.existing && parsed.lines.length === 0) return toast('Enter at least one amount.', 'error');
    state.busy = true;
    draw();
    const { data, error } = await api.saveDay(state.date, parsed.header, parsed.lines, state.form.reason, state.key);
    state.busy = false;
    if (error) {
      draw();
      return toast(friendlyError(error.message), 'error');
    }
    toast(`Saved ${longDate(state.date)} · total ${money(data.total)}`);
    await loadDay();
  }

  await loadDay();
}
