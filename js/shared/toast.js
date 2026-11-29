// The one toast: a short message at the bottom of the screen. Errors stay longer and are announced to screen readers at once
// (role="alert"); an ordinary confirmation waits its turn (the container itself is a polite live region).
export function toast(message, kind = 'ok') {
  let box = document.getElementById('toasts');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toasts';
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    document.body.append(box);
  }
  const t = document.createElement('div');
  t.className = `toast toast-${kind}`;
  if (kind === 'error') t.setAttribute('role', 'alert');
  t.textContent = message;
  box.append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 6000 : 3500);
}
