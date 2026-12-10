// The one modal dialog: a native <dialog>, so focus is held inside it and Escape closes it. It is named by its heading, and a click
// on the backdrop closes it only while nothing has been typed (a stray tap must not throw away a reason someone was writing).
import { html, render } from './html.js';
import { uid } from './a11y.js';

export function openDialog(content, { label = 'Details' } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = 'dlg';
  render(dlg, html`<div class="dlg-body">${content}</div>`);
  const title = dlg.querySelector('h2');
  if (title) {
    title.id ||= uid('dlg');
    dlg.setAttribute('aria-labelledby', title.id);
  } else dlg.setAttribute('aria-label', label);
  const touched = () => {
    dlg.dataset.touched = '1';
  };
  dlg.addEventListener('input', touched);
  dlg.addEventListener('change', touched);
  dlg.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]') || (e.target === dlg && !dlg.dataset.touched)) dlg.close();
  });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}
