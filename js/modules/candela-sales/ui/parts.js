// Small shared pieces for the Candela pages.
import { html } from '../../../shared/html.js';
import { ledgerMoney, money, moneyClass, weekday, shortDate } from '../../../shared/format.js';

const paise = (v) => Math.round(Number(v) * 100) % 100 !== 0;
export const m = (v) => money(v, { decimals: paise(v) });
const isLoss = (v) => moneyClass(v, { decimals: paise(v) }) === 'neg';
const bracketed = (v) => ledgerMoney(v, { decimals: paise(v) });
// Screen amount: a negative is in brackets and red. Anything that is not a loss reads as before.
export const signedAmount = (v) => (isLoss(v) ? html`<span class="neg">${bracketed(v)}</span>` : m(v));
// The same on a page that also prints: paper keeps its minus sign (css/candela.css shows one of the two).
export const printAmount = (v) =>
  isLoss(v) ? html`<span class="candela-scr neg">${bracketed(v)}</span><span class="candela-ppr">${m(v)}</span>` : m(v);
// A state is a word with a mark, so it never depends on colour.
export const statusWord = (tone, mark, word) =>
  html`<span class="status-word is-${tone}"><span aria-hidden="true">${mark} </span>${word}</span>`;
// A wide table scrolls inside this box, not the page. It can be focused so a keyboard can scroll it.
export const scrollBox = (label, table, extra = '') =>
  html`<div class="candela-scroll ${extra}" tabindex="0" role="region" aria-label="${label}">${table}</div>`;
// "Sun 13 Dec" over the year, so a date takes two lines at most.
export const dayParts = (iso) => {
  const full = shortDate(iso);
  return html`<span class="candela-day">${weekday(iso).slice(0, 3)} ${full.slice(0, -5)}</span>
    <span class="candela-year">${full.slice(-4)}</span>`;
};
export const loadingCard = () => html`<div class="card" aria-busy="true"><p class="muted">Loading…</p></div>`;
export const errorCard = (retry = true) =>
  html`<div class="card">
    <h2>Could not load</h2>
    <p class="muted">
      ${typeof navigator !== 'undefined' && navigator.onLine === false ? 'You appear to be offline. Candela figures need a connection.' : 'Something went wrong while loading. Your data is safe.'}
    </p>
    ${retry ? html`<button type="button" class="btn" data-act="retry">Try again</button>` : ''}
  </div>`;
export const emptyCard = (text) => html`<div class="card"><p class="muted">${text}</p></div>`;
export const notIncome = html`<p class="muted small">
  Credit sales on the day, as sent by Candela. This is not an outstanding balance and not an invoice list.
</p>`;

// "14 Nov, 3:05 pm" in Pakistan time.
export const stamp = (iso) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    day: '2-digit',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(iso));
