// Accessibility helpers shared by every page. Nothing here changes what a page shows; it keeps keyboard focus where the person left it
// across a redraw, gives tables their header scope and name, announces status messages, and respects "reduce motion".

export const prefersReducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
// For scrollIntoView / scrollTo: smooth only when the person has not asked for less motion.
export const scrollBehavior = () => (prefersReducedMotion() ? 'auto' : 'smooth');

let seq = 0;
export const uid = (prefix = 'a11y') => `${prefix}-${++seq}`;

// ── Status announcements ──
// One persistent polite live region. It exists before the first message, so the first message is spoken too.
export function statusRegion() {
  if (typeof document === 'undefined') return null;
  let r = document.getElementById('sr-status');
  if (!r) {
    r = document.createElement('div');
    r.id = 'sr-status';
    r.className = 'sr-only';
    r.setAttribute('role', 'status');
    r.setAttribute('aria-live', 'polite');
    r.setAttribute('aria-atomic', 'true');
    document.body.append(r);
  }
  return r;
}
export function announce(message) {
  const r = statusRegion();
  if (!r) return;
  r.textContent = '';
  setTimeout(() => {
    r.textContent = String(message ?? '');
  }, 60);
}

// ── Keeping focus across a redraw ──
const KEYS = ['id', 'name', 'type', 'aria-label', 'for'];
const wantsText = (n) => n.tagName === 'BUTTON' || n.tagName === 'A' || n.tagName === 'SUMMARY';
function fingerprint(n) {
  const attrs = {};
  for (const a of n.attributes) if (a.name.startsWith('data-') || KEYS.includes(a.name)) attrs[a.name] = a.value;
  return { tag: n.tagName, attrs, text: wantsText(n) ? n.textContent.trim().replace(/\s+/g, ' ') : null };
}
function matches(n, fp) {
  if (n.tagName !== fp.tag) return false;
  for (const [k, v] of Object.entries(fp.attrs)) if (n.getAttribute(k) !== v) return false;
  return fp.text === null || n.textContent.trim().replace(/\s+/g, ' ') === fp.text;
}
const findAll = (el, fp) => [...el.querySelectorAll(fp.tag)].filter((n) => matches(n, fp));

// Call before replacing el's content. Returns what is needed to put focus back, or null when focus was not inside el.
export function captureFocus(el) {
  if (typeof document === 'undefined') return null;
  const ae = document.activeElement;
  if (!ae || ae === document.body || ae === el || !el.contains(ae)) return null;
  const fp = fingerprint(ae);
  const mem = { fp, nth: Math.max(0, findAll(el, fp).indexOf(ae)), start: null, end: null };
  try {
    if (typeof ae.selectionStart === 'number') [mem.start, mem.end] = [ae.selectionStart, ae.selectionEnd];
  } catch {
    /* number and date inputs have no caret */
  }
  return mem;
}
// Call after the new content is in. If the same control exists again, it gets focus back (and its caret).
export function restoreFocus(el, mem) {
  if (!mem) return;
  const found = findAll(el, mem.fp);
  const target = found[Math.min(mem.nth, found.length - 1)];
  if (!target || target.disabled) return;
  target.focus({ preventScroll: true });
  try {
    if (mem.start !== null && typeof target.setSelectionRange === 'function') target.setSelectionRange(mem.start, mem.end);
  } catch {
    /* not a text field */
  }
}

// ── Tables ──
const headingBefore = (table, root) => {
  let n = table;
  for (let depth = 0; n && n !== root && depth < 4; depth++, n = n.parentElement) {
    for (let p = n.previousElementSibling; p; p = p.previousElementSibling) {
      if (/^H[1-6]$/.test(p.tagName) || p.tagName === 'SUMMARY') return p;
    }
  }
  return null;
};
// Header cells get a scope, and a table with no caption is named by the heading just above it.
export function enhanceTables(el) {
  for (const t of el.querySelectorAll('table')) {
    for (const th of t.querySelectorAll('th:not([scope])')) th.setAttribute('scope', th.closest('thead') ? 'col' : 'row');
    if (t.querySelector('caption') || t.hasAttribute('aria-label') || t.hasAttribute('aria-labelledby')) continue;
    const h = headingBefore(t, el);
    if (!h) continue;
    h.id ||= uid('h');
    t.setAttribute('aria-labelledby', h.id);
  }
}

// After a page has loaded: move focus to the page heading so a screen reader starts at the top of the new page.
export function focusPageHeading(root) {
  const h = root.querySelector('h1') ?? root;
  if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
  h.focus({ preventScroll: true });
}
