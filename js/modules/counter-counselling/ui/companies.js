import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import * as api from '../data/api.js';
import { validateCompany } from '../domain/validation.js';
import { friendlyError, newKey, SELECTED_COMPANY_KEY } from './common.js';

export async function mount(el, { ctx } = {}) {
  const canManage = new Set(ctx?.permissions ?? []).has('counter_counselling.manage');
  const blank = { id: null, name: '', representative_name: '', whatsapp_number: '', active: true };
  const s = { rows: [], form: { ...blank }, key: newKey(), error: '', busy: false };
  render(el, html`<div class="card"><p class="muted">Loading companies…</p></div>`);

  async function load() {
    try {
      s.rows = await api.listCompanies();
    } catch (e) {
      s.error = friendlyError(e, 'Could not load companies.');
    }
    draw();
  }
  function draw() {
    const f = s.form;
    render(
      el,
      html`${hero({ label: 'Counter Counselling', title: 'Companies', sub: 'Representative and WhatsApp number for each company.' })}
        ${s.error ? html`<p class="note note-error" role="alert">${s.error}</p>` : ''}
        ${
          canManage
            ? html`<section class="card">
                <h2>${f.id ? 'Edit company' : 'Add company'}</h2>
                <label class="field"><span>Company name</span><input id="cc-name" maxlength="200" value="${f.name}" /></label>
                <label class="field"
                  ><span>Representative</span><input id="cc-rep" maxlength="200" value="${f.representative_name}"
                /></label>
                <label class="field"
                  ><span>WhatsApp number (with country code)</span
                  ><input id="cc-phone" inputmode="tel" value="${f.whatsapp_number}" placeholder="923001234567"
                /></label>
                <label class="field"
                  ><span><input id="cc-active" type="checkbox" ${f.active ? 'checked' : ''} /> Active</span></label
                >
                <div class="actions">
                  <button class="btn btn-primary" data-act="save" ${s.busy ? 'disabled' : ''}>Save company</button>
                  <button class="btn" data-act="clear">Clear</button>
                </div>
              </section>`
            : ''
        }
        <section class="card">
          <h2>Companies (${s.rows.length})</h2>
          ${s.rows.length === 0 ? html`<p class="muted">No companies yet.</p>` : ''}
          ${s.rows.map(
            (c) =>
              html`<div class="row cc-row">
                <div>
                  <strong>${c.name}</strong>
                  <div class="muted small">${c.representative_name} · ${c.whatsapp_number} · ${c.active ? '✓ Active' : '✕ Inactive'}</div>
                </div>
                <div class="actions">
                  <button class="btn btn-sm" data-act="profile" data-id="${c.id}">Report</button>
                  ${canManage ? html`<button class="btn btn-sm" data-act="edit" data-id="${c.id}">Edit</button>` : ''}
                </div>
              </div>`,
          )}
        </section>`,
    );
  }
  el.addEventListener('input', (e) => {
    const map = { 'cc-name': 'name', 'cc-rep': 'representative_name', 'cc-phone': 'whatsapp_number' };
    if (map[e.target.id]) {
      s.form[map[e.target.id]] = e.target.value;
      s.key = newKey();
    }
  });
  el.addEventListener('change', (e) => {
    if (e.target.id === 'cc-active') {
      s.form.active = e.target.checked;
      s.key = newKey();
    }
  });
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'clear') {
      s.form = { ...blank };
      s.key = newKey();
      s.error = '';
      draw();
    } else if (act === 'edit') {
      const c = s.rows.find((x) => x.id === b.dataset.id);
      if (c) {
        s.form = { ...c };
        s.key = newKey();
        draw();
      }
    } else if (act === 'profile') {
      try {
        sessionStorage.setItem(SELECTED_COMPANY_KEY, b.dataset.id);
      } catch {
        /* storage may be unavailable; the report page then opens the first company */
      }
      location.hash = '#/counter-counselling/profile';
    } else if (act === 'save') {
      const v = validateCompany(s.form);
      if (!v.ok) {
        s.error = v.errors.join(' ');
        return draw();
      }
      s.busy = true;
      s.error = '';
      draw();
      try {
        await api.saveCompany({ ...s.form, whatsapp_number: v.number }, s.key);
        s.form = { ...blank };
        s.key = newKey();
      } catch (err) {
        s.error = friendlyError(err, 'Could not save the company.');
      }
      s.busy = false;
      await load();
    }
  });
  await load();
}
