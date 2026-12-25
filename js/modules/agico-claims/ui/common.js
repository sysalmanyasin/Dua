import { html, render } from '../../../shared/html.js';
import { money, shortDate } from '../../../shared/format.js';
import { friendlyError } from '../../../shared/errors.js';
import { toast } from '../../../shared/toast.js';
import * as api from '../data/api.js';
import {
  STATUSES,
  WARNINGS,
  changes,
  cnicSuggestion,
  isPortalProblem,
  missing,
  paisa,
  portalStatus,
  withPortal,
} from '../domain/claims.js';

export const rupees = (p) => money(p / 100);
export const when = (stamp) =>
  new Date(stamp).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' });
export const gmailLink = (id) => `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(id)}`;

// Loads once, draws, and listens on the page element until the person leaves.
export async function page(el, ctx, { load, view, actions = {} }) {
  const state = { canEdit: new Set(ctx?.permissions ?? []).has('agico.edit') };
  let data = null;
  const draw = () => render(el, view(data, state));
  const reload = async () => {
    try {
      data = await load();
      draw();
    } catch (e) {
      render(el, html`<div class="card"><p class="note note-error">${friendlyError(e)}</p></div>`);
    }
  };
  const run = async (name, node, event) => {
    if (!actions[name]) return;
    event.preventDefault();
    try {
      await actions[name]({ node, data, state, draw, reload });
    } catch (e) {
      toast(e.code ? friendlyError(e) : e.message, 'error');
    }
  };
  const click = (e) => {
    const node = e.target.closest('[data-act]');
    if (node) run(node.dataset.act, node, e);
  };
  const change = (e) => {
    if (!e.target.dataset.filter) return;
    state[e.target.dataset.filter] = e.target.value;
    draw();
  };
  const submit = (e) => run(e.target.dataset.submit, e.target, e);
  el.addEventListener('click', click);
  el.addEventListener('change', change);
  el.addEventListener('submit', submit);
  render(el, html`<div class="card"><p class="muted">Loading…</p></div>`);
  await reload();
  return () => {
    el.removeEventListener('click', click);
    el.removeEventListener('change', change);
    el.removeEventListener('submit', submit);
  };
}

export const portalChip = (status, label = status) => html`<span class="chip${isPortalProblem(status) ? ' ag-bad' : ''}">${label}</span>`;

const portalLine = (c) => {
  const p = c.portal;
  const extra = [
    p?.portal_account ? `Account ${p.portal_account}` : '',
    p?.cheque_no ? `Cheque ${p.cheque_no}` : '',
    p?.checked_at ? `Checked ${when(p.checked_at)}` : '',
  ].filter(Boolean);
  return html`<small class="ag-portal">Portal: ${portalChip(portalStatus(c))} ${extra.join(', ')}</small>`;
};

export const claimRow = (c, open) =>
  html`<button class="ag-row${open ? ' ag-open' : ''}" data-act="open" data-id="${c.id}" aria-expanded="${open ? 'true' : 'false'}">
    <span
      ><strong>${c.patient_name ?? 'Patient not read'}</strong><br /><small>${shortDate(c.claim_date)} · ${c.claim_no}</small
      ><br />${portalLine(c)}</span
    >
    <span class="ag-right"
      ><strong>${rupees(paisa(c.amount))}</strong><br /><small>${c.status}${c.warnings.length ? ' · check' : ''}</small></span
    >
  </button>`;

const FIELDS = [
  ['folio', 'Folio number'],
  ['employee_name', 'Employee name'],
  ['patient_name', 'Patient name'],
  ['employee_cnic', 'Employee CNIC'],
  ['patient_cnic', 'Patient CNIC (optional)'],
  ['amount', 'Amount (PKR)'],
];

export function claimDetail(c, { claims, emails, documents }, { revisions, canEdit }) {
  const mine = emails.filter((e) => e.claim_id === c.id);
  const suggestion = cnicSuggestion(c, claims);
  return html`<div class="card ag-detail">
    ${c.warnings.map((w) => html`<p class="note note-error">${WARNINGS[w] ?? w}</p>`)}
    ${missing(c).length ? html`<p class="note note-info">Missing: ${missing(c).join(', ')}</p>` : ''}
    <h4>E-mails and documents</h4>
    <ul>
      ${mine.map(
        (e) =>
          html`<li>
            <a href="${gmailLink(e.message_id)}" target="_blank" rel="noopener">${when(e.sent_at)} · ${e.kind}</a>
            ${documents.filter((d) => d.message_id === e.message_id).map((d) => html`<br /><small>${d.file_name}</small>`)}
          </li>`,
      )}
    </ul>
    ${
      canEdit
        ? html`<form data-submit="save" data-id="${c.id}">
            <label class="field"
              >Status
              <select name="status">
                ${STATUSES.map((s) => html`<option value="${s}" ${s === c.status ? 'selected' : ''}>${s}</option>`)}
              </select>
            </label>
            ${FIELDS.map(([key, label]) => html`<label class="field">${label}<input name="${key}" value="${c[key] ?? ''}" autocomplete="off" /></label>`)}
            ${suggestion ? html`<p class="muted">Another claim of this folio has employee CNIC ${suggestion}. Check it, then type it above.</p>` : ''}
            <label class="field">Reason for the change<input name="reason" required /></label>
            <button class="btn btn-primary" type="submit">Save correction</button>
          </form>`
        : html`<p>Folio ${c.folio ?? '—'} · Employee ${c.employee_name ?? '—'} · CNIC ${c.employee_cnic ?? '—'}</p>`
    }
    <h4>History</h4>
    <ul>
      ${revisions.map(
        (r) =>
          html`<li>
            <small
              >${when(r.changed_at)}: ${r.field} ${r.old_value ?? 'empty'} →
              ${r.new_value ?? 'empty'}${r.reason ? ` (${r.reason})` : ''}</small
            >
          </li>`,
      )}
    </ul>
  </div>`;
}

// Opening and saving a claim work the same on every page that lists claims.
export const claimActions = {
  async open({ node, state, draw }) {
    const id = node.dataset.id;
    state.open = state.open === id ? null : id;
    state.revisions = state.open ? await api.history(state.open) : [];
    draw();
  },
  async save({ node, data, state, reload }) {
    const form = Object.fromEntries(new FormData(node));
    const claim = data.claims.find((c) => c.id === node.dataset.id);
    const fields = changes(claim, form);
    if (!Object.keys(fields).length) return toast('Nothing was changed.');
    await api.correct(claim.id, fields, form.reason);
    state.revisions = await api.history(claim.id);
    await reload();
    toast('Correction saved.');
  },
};

export const loadAll = async () => {
  const [claims, emails, documents, portal] = await Promise.all([
    api.listClaims(),
    api.listEmails(),
    api.listDocuments(),
    api.listPortalStatuses(),
  ]);
  return { claims: withPortal(claims, portal), emails, documents };
};
