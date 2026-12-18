// Parts shared by the three Invoice Desk pages. Page furniture only: nothing here touches the slip (renderers.js) or the print path.
import { html } from '../../../shared/html.js';

export const BUSINESSES = [
  ['bs-mart', 'B.S Mart'],
  ['safari-book-land', 'Safari Book Land'],
  ['best-choice-store', 'Best Choice Store'],
];
export const NAMES = Object.fromEntries(BUSINESSES);

// The business decides the template, so it is a segmented choice (one radio group), never a select. The chosen one is solid teal and
// carries a tick, so it is not colour alone.
export const businessSegments = (value, legend = 'Business') =>
  html`<fieldset class="idk-biz">
    <legend>${legend}</legend>
    <div class="idk-segs">
      ${BUSINESSES.map(
        ([id, name]) =>
          html`<label class="idk-seg"
            ><input type="radio" name="business" value="${id}" ${value === id ? 'checked' : ''} /><span>${name}</span></label
          >`,
      )}
    </div>
  </fieldset>`;

// A status is a word plus a mark. tone is one of the shared .status-word tones (ok, open, attention, bad) or '' for the quiet one.
export const statusWord = (tone, mark, word) =>
  html`<span class="status-word ${tone ? `is-${tone}` : ''}"><span aria-hidden="true">${mark} </span>${word}</span>`;
