// Small UI helpers for the Manager pages: toast (shared), dialog, reason prompt, loading and error cards.
// (The toast was promoted to js/shared/toast.js; the dialog and the rest stay local. The dialog and toast styles live in css/sales.css.)
import { html } from '../../../shared/html.js';
import { openDialog } from '../../../shared/dialog.js';
import { ledgerMoney, moneyClass, monthLabel } from '../../../shared/format.js';

export const newKey = () => crypto.randomUUID();

// Register figures for the Manager sheets: a negative is bracketed and gets the neg class; paisa show only when the amount has them.
const hasPaisa = (v) => Math.round(Number(v) * 100) % 100 !== 0;
export const m = (v) => ledgerMoney(v, { decimals: hasPaisa(v) });
export const mc = (v) => moneyClass(v, { decimals: hasPaisa(v) });
// Puts a figure into an existing cell and keeps its negative colour in step (live totals while typing).
export function setFigure(node, v) {
  if (!node) return;
  node.textContent = m(v);
  node.classList.toggle('neg', mc(v) === 'neg');
}

export { toast } from '../../../shared/toast.js';

export { openDialog };

// Asks for a reason and resolves with the text, or null if cancelled. Used for every correction (reversal, changed deduction...).
export function askReason({ title, hint = '', confirm = 'Confirm', min = 3, optional = false }) {
  return new Promise((resolve) => {
    let done = false;
    const dlg = openDialog(
      html`<h2>${title}</h2>
        ${hint ? html`<p class="muted small">${hint}</p>` : ''}
        <label class="field"
          ><span>Reason${optional ? ' (optional)' : ''}</span
          ><input id="reason" maxlength="200" autocomplete="off" ${optional ? '' : 'aria-required="true"'}
        /></label>
        <small class="err" id="reason-err" role="alert" hidden>Please give a short reason (at least ${min} characters).</small>
        <div class="actions">
          <button type="button" class="btn btn-ghost" data-close>Cancel</button
          ><button type="button" class="btn btn-primary" data-ok>${confirm}</button>
        </div>`,
      { label: title },
    );
    dlg.addEventListener('click', (e) => {
      if (!e.target.closest('[data-ok]')) return;
      const v = dlg.querySelector('#reason').value.trim();
      if (!optional && v.length < min) {
        const inp = dlg.querySelector('#reason');
        inp.setAttribute('aria-invalid', 'true');
        inp.setAttribute('aria-describedby', 'reason-err');
        dlg.querySelector('#reason-err').hidden = false;
        inp.focus();
        return;
      }
      done = true;
      resolve(v);
      dlg.close();
    });
    dlg.addEventListener('close', () => {
      if (!done) resolve(null);
    });
  });
}

export const loadingCard = () => html`<div class="card" role="status"><p class="muted">Loading…</p></div>`;
export const errorCard = (what = 'this page') =>
  html`<div class="card">
    <h2>Could not load ${what}</h2>
    <p class="muted">Check your connection and try again. If it keeps happening, tell the owner.</p>
  </div>`;

// A yes / no question. Resolves true only if the person confirms.
export function confirmDialog({ title, body = '', confirm = 'Confirm' }) {
  return new Promise((resolve) => {
    let done = false;
    const dlg = openDialog(
      html`<h2>${title}</h2>
        ${body ? html`<p class="muted small">${body}</p>` : ''}
        <div class="actions">
          <button type="button" class="btn btn-ghost" data-close>Cancel</button
          ><button type="button" class="btn btn-primary" data-ok>${confirm}</button>
        </div>`,
      { label: title },
    );
    dlg.addEventListener('click', (e) => {
      if (!e.target.closest('[data-ok]')) return;
      done = true;
      resolve(true);
      dlg.close();
    });
    dlg.addEventListener('close', () => {
      if (!done) resolve(false);
    });
  });
}

// The ‹ › month buttons shared by the monthly pages. The next button stops at the current month.
export const monthButtons = (month, thisMonth) =>
  html`<button class="icon-btn" data-act="prev" aria-label="Previous month">‹</button><strong class="mg-month">${monthLabel(month)}</strong
    ><button class="icon-btn" data-act="next" aria-label="Next month" ${month >= thisMonth ? 'disabled' : ''}>›</button>`;

// A number typed by a person: empty or unreadable counts as 0 for previews; saves check it properly first.
export const typedNumber = (parse, text) => {
  const n = parse(String(text ?? ''));
  return n === null || Number.isNaN(n) ? 0 : n;
};
export const isBadNumber = (parse, text) => {
  if (String(text ?? '').trim() === '') return false;
  const n = parse(String(text));
  return n === null || Number.isNaN(n);
};

// Asks for one line of text and resolves with it, or null if cancelled or left empty.
export function askText({ title, label, confirm = 'Add', max = 40, hint = '' }) {
  return new Promise((resolve) => {
    let done = false;
    const dlg = openDialog(
      html`<h2>${title}</h2>
        ${hint ? html`<p class="muted small">${hint}</p>` : ''}
        <label class="field"><span>${label}</span><input id="ask-text" maxlength="${max}" autocomplete="off" /></label>
        <small class="err" id="ask-err" role="alert" hidden>Please type something.</small>
        <div class="actions">
          <button type="button" class="btn btn-ghost" data-close>Cancel</button
          ><button type="button" class="btn btn-primary" data-ok>${confirm}</button>
        </div>`,
      { label: title },
    );
    dlg.addEventListener('click', (e) => {
      if (!e.target.closest('[data-ok]')) return;
      const v = dlg.querySelector('#ask-text').value.trim();
      if (!v) {
        const inp = dlg.querySelector('#ask-text');
        inp.setAttribute('aria-invalid', 'true');
        inp.setAttribute('aria-describedby', 'ask-err');
        dlg.querySelector('#ask-err').hidden = false;
        inp.focus();
        return;
      }
      done = true;
      resolve(v);
      dlg.close();
    });
    dlg.addEventListener('close', () => {
      if (!done) resolve(null);
    });
  });
}
