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
export const setLocked = (el, on) => {
  el.toggleAttribute('inert', on);
  el.toggleAttribute('data-locked', on);
};
