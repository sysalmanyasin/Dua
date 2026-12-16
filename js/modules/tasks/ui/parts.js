// The small pieces every Task Master screen is built from, so the seven pages read as one application.
import { html } from '../../../shared/html.js';
import { STATUS } from '../domain/tasks.js';

// The domain gives each state a tone; the shared .status-word draws it (a thin-boxed word, never a filled pill).
const TONE = { ok: 'is-ok', bad: 'is-bad', warn: 'is-attention', info: 'is-open', muted: '' };
export const statusWord = (status) => {
  const tone = TONE[STATUS[status]?.tone] ?? '';
  return html`<span class="${tone ? `status-word ${tone}` : 'status-word'}">${STATUS[status]?.label ?? status}</span>`;
};

// Urgent is a priority, not a state: plain ink with a mark, so it never competes with the red of overdue.
export const urgentWord = () => html`<span class="status-word tk-urgent-word">Urgent</span>`;

const DAY = 86_400_000;
const gap = (due, today) => Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);

// How the due column is coloured: red when overdue, amber when due within two days on work still with the person.
export function dueTone(t, today) {
  if (t.overdue) return 'is-bad';
  if (!t.dueOn || ['completed', 'cancelled', 'submitted', 'in_verification'].includes(t.status)) return '';
  return gap(t.dueOn, today) <= 2 ? 'is-soon' : '';
}

export const sectionHead = (title, count) =>
  html`<h2 class="tk-head"><span>${title}</span>${count === undefined ? '' : html`<span class="tk-fig">${count}</span>`}</h2>`;

export const empty = (text) => html`<p class="tk-empty">${text}</p>`;

// One ruled line: the words on the left, the figure on the right. A link or a button when it leads somewhere.
export function sumLine(label, n, { tone = '', href = '', act = '', data = '' } = {}) {
  const inner = html`<span>${label}</span><strong class="${n > 0 && tone ? `tk-fig is-${tone}` : 'tk-fig'}">${n}</strong>`;
  if (href) return html`<li><a class="tk-sumlink" href="${href}">${inner}</a></li>`;
  if (act) return html`<li><button class="tk-sumlink" type="button" data-act="${act}" data-status="${data}">${inner}</button></li>`;
  return html`<li class="tk-sumline">${inner}</li>`;
}

export const staffOptions = (staff, blank) =>
  html`${blank ? html`<option value="">${blank}</option>` : ''}${staff.map((s) => html`<option value="${s.id}">${s.name}</option>`)}`;

// The big figure of the completion rate. The database sends the two counts; this words the percentage exactly as `rateText` in the
// domain does (a test holds them together). Null when nothing was due, so a screen never shows NaN or a false 0%.
export const ratePct = (row) => (row.rateDue ? Math.round((row.rateOnTime / row.rateDue) * 100) : null);
