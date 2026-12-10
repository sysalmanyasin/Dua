// Small cards shared by the Inventory screens.
import { html } from '../../../shared/html.js';

export const loadingCard = (text = 'Loading…') => html`<section class="card"><p class="muted" role="status">${text}</p></section>`;

export const errorCard = (what) =>
  html`<section class="card">
    <h2>Could not load ${what}</h2>
    <p class="muted">Check the connection and try again. If it keeps happening, tell the owner.</p>
    <a class="btn" href="">Try again</a>
  </section>`;

export const emptyCard = (text) => html`<section class="card"><p class="muted">${text}</p></section>`;

/**
 * One product line of a ruled list. Every list screen draws its rows with this, so they all read the same:
 *   name      the product, in the row's only <strong>
 *   meta      small identifiers under the name (code, company, supplier); empty ones are dropped
 *   facts     short phrases about the stock ("12 whole packs (pack of 30)"); they wrap, with no separator character
 *   side      a fragment shown after the facts: a status word, an action button
 *   extra     a fragment spanning the full width of the row (a details element)
 *   figure    the figure at the end of the row, with figureNote under it and figureClass ('neg' | 'zero') for its colour
 *   code      kept as data-code so a screen can find the row again
 */
export const productRow = ({
  name,
  meta = [],
  facts = [],
  side = '',
  extra = '',
  figure = null,
  figureNote = '',
  figureClass = '',
  code = '',
}) => {
  const metas = meta.filter(Boolean);
  const phrases = facts.filter(Boolean);
  return html`<li class="inv-row" data-code="${code}">
    <div class="inv-main">
      <div class="inv-id">
        <strong class="inv-name">${name}</strong>
        ${metas.length ? html`<span class="inv-meta">${metas.map((m) => html`<span>${m}</span>`)}</span>` : ''}
      </div>
      ${phrases.length ? html`<span class="inv-facts">${phrases.map((f) => html`<span class="inv-fact">${f}</span>`)}</span>` : ''}
      ${side ? html`<span class="inv-side">${side}</span>` : ''} ${extra ? html`<div class="inv-extra">${extra}</div>` : ''}
    </div>
    ${figure === null ? '' : html`<div class="inv-qty ${figureClass}"><b>${figure}</b><span>${figureNote}</span></div>`}
  </li>`;
};
