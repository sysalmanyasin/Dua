// The iPhone setup page (enrol.html). Opened from the QR code the owner shows; the employee is NOT signed in to Dua on this phone, so this is
// a separate static page, not an app screen. It reads the one-time code from the part of the address after "#" (a browser never sends that
// part to any server), asks the setup function whose phone this is for, and walks the employee through the steps Apple does not let a
// web page do for them. It cannot add a shortcut, allow location or switch an automation on: the employee taps each one.
import { html, render } from '../shared/html.js';
import { getConfig } from '../core/config.js';
import { SHORTCUTS, shortcutsReady } from './links.js';

const TOKEN = /[0-9a-f]{64}/;

// The code is 64 hex characters after "#t=". Anything else means the page was opened without a code.
export function tokenFromHash(hash) {
  const m = /^#?t=([0-9a-f]{64})$/i.exec(String(hash ?? '').trim());
  return m ? m[1].toLowerCase() : null;
}
export const hasToken = (text) => TOKEN.test(String(text ?? '').toLowerCase());

// Runs the Dua Setup shortcut with the code as its input, so nothing is copied by hand.
export const runSetupUrl = (token, name = SHORTCUTS.setup.name) =>
  `shortcuts://run-shortcut?name=${encodeURIComponent(name)}&input=text&text=${encodeURIComponent(token)}`;

// Asks the setup function whose phone the code is for. 'ok' with the first name, 'invalid' for any code that cannot be used (one answer for
// wrong, used, expired and cancelled), or 'unknown' when the check could not be made (offline, blocked): the steps are still shown, and the
// setup shortcut checks again.
export async function checkCode(token, { fetcher = globalThis.fetch, base = getConfig().functionsUrl } = {}) {
  try {
    const res = await fetcher(`${base}/attendance-enrol`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'peek', token }),
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    });
    if (res.status === 401) return { state: 'invalid' };
    if (!res.ok) return { state: 'unknown' };
    const body = await res.json();
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    return name ? { state: 'ok', name } : { state: 'unknown' };
  } catch {
    return { state: 'unknown' };
  }
}

const shortcutRow = (s) =>
  html`<li>
    <a class="btn" href="${s.link}" rel="noreferrer noopener">Add “${s.name}”</a>
  </li>`;

export const steps = ({ token, name, shortcuts = SHORTCUTS }) =>
  html` ${
      name
        ? html`<p class="who">This setup is for <strong>${name}</strong>’s iPhone.</p>
            <p class="muted">If that is not you, stop here and tell your manager.</p>`
        : ''
    }
    <ol class="steps">
      <li>
        <h2>Add the three shortcuts</h2>
        <p>Tap each button. The Shortcuts app opens: tap <strong>Add Shortcut</strong>.</p>
        <ul class="shortcuts">
          ${[shortcuts.setup, shortcuts.checkIn, shortcuts.checkOut].map(shortcutRow)}
        </ul>
      </li>
      <li>
        <h2>Set up this phone</h2>
        <p>Stand at the pharmacy, then tap the button. Allow location and the network when the phone asks, and follow the shortcut.</p>
        <p><a class="btn btn-primary" href="${runSetupUrl(token, shortcuts.setup.name)}" rel="noreferrer noopener">Set up this phone</a></p>
        <p class="muted">The code works once and stops after 15 minutes.</p>
      </li>
      <li>
        <h2>Make the two automations</h2>
        <p>The phone does not let anyone do this for you. In the Shortcuts app:</p>
        <ol class="sub">
          <li>Tap <strong>Automation</strong>, then <strong>+</strong>, then <strong>Arrive</strong>.</li>
          <li>
            Choose the pharmacy as the location. Choose <strong>Run Immediately</strong>. Turn <strong>Notify When Run</strong> off if you
            like.
          </li>
          <li>Choose <strong>Dua Check-in</strong> to run.</li>
          <li>Do the same again with <strong>Leave</strong> and <strong>Dua Check-out</strong>.</li>
        </ol>
      </li>
      <li>
        <h2>Tell Dua you are done</h2>
        <p>The setup shortcut asks whether both automations are made. Answer it once they are.</p>
      </li>
    </ol>
    <p class="muted fine">
      Dua cannot see whether these automations stay switched on or whether location stays allowed. If you change either, tell your manager.
      A phone that is off, in low-power mode or without signal may run them late or not at all.
    </p>`;

export const notice = (title, text) =>
  html`<section class="notice">
    <h2>${title}</h2>
    <p>${text}</p>
  </section>`;

export function view({ token, check, shortcuts = SHORTCUTS }) {
  if (!token)
    return notice(
      'Open this page from the setup code',
      'Scan the code your manager shows you, with the iPhone Camera. This page does nothing without it.',
    );
  if (!shortcutsReady(shortcuts)) return notice('Setup is not ready yet', 'Tell your manager. The shortcuts have not been published.');
  if (!check) return html`<p class="muted" role="status">Checking your code…</p>`;
  if (check.state === 'invalid')
    return notice('This code cannot be used', 'It may have run out, been used already, or been cancelled. Ask your manager for a new one.');
  return steps({ token, name: check.state === 'ok' ? check.name : '', shortcuts });
}

export async function start(root, loc = globalThis.location) {
  const token = tokenFromHash(loc?.hash);
  render(root, view({ token, check: null }));
  if (!token || !shortcutsReady()) return;
  render(root, view({ token, check: await checkCode(token) }));
}

if (typeof document !== 'undefined' && document.body?.dataset.enrol !== undefined) {
  start(document.getElementById('enrol-root'));
}
