// Shared page furniture: the hero banner every page starts with (same look as the original app).
import { html } from './html.js';

export const hero = ({ title, sub = '', actions = '' }) =>
  html`<section class="hero">
    <div class="hero-text">
      <h1 class="htitle">${title}</h1>
      ${sub ? html`<div class="hsub">${sub}</div>` : ''}
    </div>
    ${actions ? html`<div class="hero-actions">${actions}</div>` : ''}
  </section>`;

export const sectionLabel = (text) => html`<h3 class="sec-label">${text}</h3>`;

// Blocks typing and clicks while something is on its way, so nothing can change under it (and dims the page, see base.css).
// A browser drops keyboard focus inside a blocked area, so it is put back afterwards.
const focused = new WeakMap();
export const setLocked = (el, on) => {
  if (on && el.contains(document.activeElement)) focused.set(el, document.activeElement);
  el.toggleAttribute('inert', on);
  el.toggleAttribute('data-locked', on);
  if (!on) {
    focused.get(el)?.focus();
    focused.delete(el);
  }
};

export const whileLocked = async (el, work) => {
  setLocked(el, true);
  try {
    return await work();
  } finally {
    setLocked(el, false);
  }
};
