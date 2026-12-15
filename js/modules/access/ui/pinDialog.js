// Set PIN as the shared modal dialog. The two PIN fields live only inside it: they are emptied after every refusal and when the
// dialog closes, and the PIN is handed to `submit` and nowhere else (never shown, logged, put in a URL or kept).
import { html, render } from '../../../shared/html.js';
import { openDialog } from '../../../shared/dialog.js';

const FALLBACK = 'That did not work. Please try again.';
const pinField = (name, label) =>
  html`<label class="field"
    ><span>${label}</span
    ><input name="${name}" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="new-password" required
  /></label>`;

// submit(pin, pin2): Promise<void>; throws an error carrying .userMessage on refusal.
// onClose(): runs once the dialog is gone, however it closed (Save, Cancel, Escape).
export function openPinDialog({ id, name, submit, onClose }) {
  const dlg = openDialog(
    html`<h2>Set PIN: ${name}</h2>
      <form class="ax-pin" data-form="setpin" data-id="${id}">
        ${pinField('pin', 'New 4-digit PIN')} ${pinField('pin2', 'Repeat PIN')}
        <p class="note-info ax-pin-note">The old PIN stops working now. Tell the new PIN to the person; it cannot be shown again.</p>
        <div data-pin-msg></div>
        <div class="ax-pin-actions">
          <button class="btn btn-ghost" type="button" data-close>Cancel</button>
          <button class="btn btn-primary" type="submit">Save PIN</button>
        </div>
      </form>`,
    { label: 'Set PIN' },
  );
  const form = dlg.querySelector('form');
  const msg = dlg.querySelector('[data-pin-msg]');
  let busy = false;
  // While the save is in flight the dialog cannot be left: its outcome (saved, or the refusal) has to land somewhere a person sees it.
  const hold = (on) => {
    busy = on;
    dlg.querySelectorAll('button').forEach((b) => (b.disabled = on));
    dlg.toggleAttribute('aria-busy', on);
  };
  dlg.addEventListener('cancel', (e) => {
    if (busy) e.preventDefault();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    hold(true);
    const { pin, pin2 } = Object.fromEntries(new FormData(form));
    render(msg, html``);
    try {
      await submit(pin, pin2);
      form.reset();
      dlg.close();
    } catch (err) {
      form.reset();
      render(
        msg,
        html`<div class="note note-error">
          <span aria-hidden="true">!</span>
          <p role="alert">${err?.userMessage ?? FALLBACK}</p>
        </div>`,
      );
      form.elements.pin.focus();
    } finally {
      hold(false);
    }
  });
  dlg.addEventListener('close', () => {
    form.reset();
    onClose?.();
  });
  form.elements.pin.focus();
  return dlg;
}
