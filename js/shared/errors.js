// Database messages for 22023 (bad input), 55000 (wrong state) and 42501 (not allowed) are written for people; anything else is generic.
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function friendlyError(e) {
  const code = e?.code;
  const msg = text(e?.message, 200);
  if (code === '42501') return 'You cannot do that.';
  if ((code === '22023' || code === '55000') && msg) return msg.charAt(0).toUpperCase() + msg.slice(1) + (/[.!?]$/.test(msg) ? '' : '.');
  return 'That did not work. Check your connection and try again.';
}
