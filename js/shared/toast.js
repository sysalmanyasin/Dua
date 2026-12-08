// The one toast: a short message at the bottom of the screen. The live region exists before the first message (initToasts runs when the
// shell starts), so even the first one is spoken. A confirmation clears itself; an error stays until it is dismissed, because it is
// exactly the message a person needs time to read, and is announced at once (role="alert").
const OK_MS = 5000;
const MAX_ERRORS = 3;

function box() {
  let b = document.getElementById('toasts');
  if (!b) {
    b = document.createElement('div');
    b.id = 'toasts';
    b.setAttribute('role', 'status');
    b.setAttribute('aria-live', 'polite');
    // A popover lives in the top layer, so a toast is still visible above an open dialog.
    if (typeof b.showPopover === 'function') b.setAttribute('popover', 'manual');
    document.body.append(b);
  }
  return b;
}
export const initToasts = () => box();

const raise = (b) => {
  if (typeof b.showPopover !== 'function') return;
  try {
    if (b.matches(':popover-open')) b.hidePopover(); // showing it again puts it above any dialog opened since
    b.showPopover();
  } catch {
    /* an older engine: the fixed position still shows it */
  }
};
const hideIfEmpty = (b) => {
  if (!b.childElementCount && typeof b.hidePopover === 'function') {
    try {
      if (b.matches(':popover-open')) b.hidePopover();
    } catch {
      /* ignore */
    }
  }
};

export function toast(message, kind = 'ok') {
  const b = box();
  const t = document.createElement('div');
  t.className = `toast toast-${kind}`;
  if (kind === 'error') {
    t.setAttribute('role', 'alert');
    const text = document.createElement('span');
    text.className = 'toast-text';
    text.textContent = message;
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'toast-x';
    x.setAttribute('aria-label', 'Dismiss message');
    x.textContent = '×';
    x.addEventListener('click', () => {
      t.remove();
      hideIfEmpty(b);
    });
    t.append(text, x);
    const errors = b.querySelectorAll('.toast-error');
    if (errors.length >= MAX_ERRORS) errors[0].remove();
  } else {
    t.textContent = message;
    setTimeout(() => {
      t.remove();
      hideIfEmpty(b);
    }, OK_MS);
  }
  b.append(t);
  raise(b);
}

// A message that stays until it is dismissed or its one button is pressed (used for "a newer version is ready"). Returns a function that removes it.
export function actionToast(message, label, onAction) {
  const b = box();
  const t = document.createElement('div');
  t.className = 'toast toast-ok';
  const text = document.createElement('span');
  text.className = 'toast-text';
  text.textContent = message;
  const go = document.createElement('button');
  go.type = 'button';
  go.className = 'btn btn-sm';
  go.textContent = label;
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'toast-x';
  x.setAttribute('aria-label', 'Dismiss message');
  x.textContent = '×';
  const remove = () => {
    t.remove();
    hideIfEmpty(b);
  };
  go.addEventListener('click', () => {
    remove();
    onAction();
  });
  x.addEventListener('click', remove);
  t.append(text, go, x);
  b.append(t);
  raise(b);
  return remove;
}
