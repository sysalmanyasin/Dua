// Small UI helpers shared by the Sales pages: toast, dialog, loading and error cards.
import { html, render } from '../../../shared/html.js';
import { ledgerSigned } from '../../../shared/format.js';

export { toast } from '../../../shared/toast.js';

export function openDialog(content, { label = 'Details' } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = 'dlg';
  dlg.setAttribute('aria-label', label);
  render(dlg, html`<div class="dlg-body">${content}</div>`);
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
  });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}

export const loadingCard = () => html`<div class="card"><p class="muted">Loading…</p></div>`;
export const errorCard = (what = 'this page') =>
  html`<div class="card">
    <h2>Could not load ${what}</h2>
    <p class="muted">Check your connection and try again. If it keeps happening, tell the owner.</p>
  </div>`;

// A difference on screen: +64,792 for a gain, (1,287) for a loss, a dash when there is nothing to compare. Printed paper keeps the plain signed() form.
export function diffText(v) {
  return v === null || v === undefined || Number.isNaN(Number(v)) ? '–' : ledgerSigned(v);
}
export const diffClass = (v) => (Number(v) > 0 ? 'pos' : Number(v) < 0 ? 'neg' : '');
