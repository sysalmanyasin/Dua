import { html, render } from '../../../shared/html.js';
import { money, shortDate } from '../../../shared/format.js';
import { friendlyError } from '../../../shared/errors.js';
import { toast } from '../../../shared/toast.js';
import * as api from '../data/api.js';
import {
  STATUSES,
  changes,
  cnicSuggestion,
  isPortalProblem,
  needsReview,
  paisa,
  portalStatus,
  reasons,
  withPortal,
} from '../domain/claims.js';

export const rupees = (p) => money(p / 100);
export const rs = (p) => `₨ ${rupees(p)}`;
// The portal status chosen on the overview, read once by the claims page.
export const PORTAL_HANDOFF = 'agico.portal';
export const when = (stamp) =>
  new Date(stamp).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' });
export const gmailLink = (id) => `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(id)}`;

// Loads once, draws, and listens on the page element until the person leaves.
export async function page(el, ctx, { load, view, actions = {}, initial = {} }) {
  const state = { ...initial, canEdit: new Set(ctx?.ctx?.permissions ?? []).has('agico.edit') };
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

// `why` lists the reasons, on the review page.
export const claimRow = (c, open, why = []) =>
  html`<button class="ag-row${open ? ' ag-open' : ''}" data-act="open" data-id="${c.id}" aria-expanded="${open ? 'true' : 'false'}">
    <span class="ag-who"
      ><strong>${c.patient_name ?? 'Patient not read'}</strong><small>${shortDate(c.claim_date)}, ${c.claim_no}</small></span
    >
    <strong class="ag-amount">${rs(paisa(c.amount))}</strong>
    <span class="ag-tags">
      ${portalChip(portalStatus(c))}
      <small>Our status: ${c.status}</small>
      ${needsReview(c) && !why.length ? html`<small class="ag-flag">Needs checking</small>` : ''}
    </span>
    ${why.map((w) => html`<small class="ag-why">${w}</small>`)}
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
  const p = c.portal;
  const portal = [
    p?.portal_account ? `Account ${p.portal_account}` : '',
    p?.cheque_no ? `Cheque ${p.cheque_no}` : '',
    p?.checked_at ? `Checked ${when(p.checked_at)}` : '',
  ].filter(Boolean);
  const facts = [
    ['On portal', [portalStatus(c), ...portal].join(', ')],
    ['Claim number', c.claim_no],
    ['Folio', c.folio],
    ['Employee', c.employee_name],
    ['Employee CNIC', c.employee_cnic],
    ['Patient CNIC', c.patient_cnic],
  ];
  return html`<div class="ag-detail">
    ${reasons(c).map((r) => html`<p class="note note-error">${r}</p>`)}
    <dl class="ag-facts">
      ${facts.map(
        ([label, value]) =>
          html`<dt>${label}</dt>
            <dd>${value ?? 'Not read'}</dd>`,
      )}
    </dl>
    ${
      canEdit
        ? html`<details class="ag-fold">
            <summary>Correct details</summary>
            <form data-submit="save" data-id="${c.id}">
              <label class="field"
                >Our status
                <select name="status">
                  ${STATUSES.map((s) => html`<option value="${s}" ${s === c.status ? 'selected' : ''}>${s}</option>`)}
                </select>
              </label>
              ${FIELDS.map(([key, label]) => html`<label class="field">${label}<input name="${key}" value="${c[key] ?? ''}" autocomplete="off" /></label>`)}
              ${suggestion ? html`<p class="muted">Another claim of this folio has employee CNIC ${suggestion}. Check it, then type it above.</p>` : ''}
              <label class="field">Reason for the change<input name="reason" required /></label>
              <button class="btn btn-primary" type="submit">Save correction</button>
            </form>
          </details>`
        : ''
    }
    <h4>E-mails and documents</h4>
    <ul>
      ${mine.map(
        (e) =>
          html`<li>
            <a href="${gmailLink(e.message_id)}" target="_blank" rel="noopener">${when(e.sent_at)}, ${e.kind}</a>
            ${documents.filter((d) => d.message_id === e.message_id).map((d) => html`<br /><small>${d.file_name}</small>`)}
          </li>`,
      )}
    </ul>
    <h4>History</h4>
    ${revisions.length ? '' : html`<p class="muted">No changes yet.</p>`}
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

// A claim and, when it is the open one, its details under it.
export const claimList = (list, data, state, why = () => []) =>
  list.map((c) => html`${claimRow(c, state.open === c.id, why(c))}${state.open === c.id ? claimDetail(c, data, state) : ''}`);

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
