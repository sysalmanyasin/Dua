// Signed-out screens: login (staff / admin) and MFA. Staff logins are created by the owner; there is no self sign-up.
import { html, raw, render } from '../shared/html.js';
import { icon } from '../shared/icons.js';
import { adminSignIn, changePassword, mfaEnroll, mfaState, mfaVerify, requestReset, setNewPassword, signOut, staffSignIn } from './auth.js';

const frame = (inner) =>
  html`<main class="auth">
    <section class="card auth-card">
      <div class="brand">
        ${icon('shield')}
        <h1>Dua</h1>
      </div>
      ${inner}
    </section>
  </main>`;
const note = (m, kind = 'info') => (m ? html`<p class="note note-${kind}" role="status">${m}</p>` : '');

function field(label, name, attrs = '') {
  return html`<label class="field"><span>${label}</span><input name="${name}" ${raw(attrs)} required /></label>`;
}

export function showLogin(root, { onDone, tab = 'staff', message = '', kind = 'error' } = {}) {
  const tabs = html`<div class="tabs-seg" role="group" aria-label="Sign in as">
    <button type="button" class="tab" aria-pressed="${tab === 'staff'}" data-go="staff">Staff</button>
    <button type="button" class="tab" aria-pressed="${tab === 'admin'}" data-go="admin">Owner / Manager</button>
  </div>`;
  const staffForm = html`<form data-form="staff" autocomplete="on">
      ${field('Username', 'username', 'autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="24"')}
      ${field('PIN', 'pin', 'type="password" inputmode="numeric" pattern="([0-9]{4}|[0-9]{6})" maxlength="6" autocomplete="current-password"')}
      <button class="btn btn-primary" type="submit">Sign in</button>
    </form>
    <p class="muted small">No login yet? Ask the owner to create one for you.</p>`;
  const adminForm = html`<form data-form="admin" autocomplete="on">
    ${field('Email', 'email', 'type="email" autocomplete="username"')}
    ${field('Password', 'password', 'type="password" autocomplete="current-password"')}
    <button class="btn btn-primary" type="submit">Continue</button>
    <p class="links"><button type="button" class="link" data-go="forgot">Forgot password?</button></p>
  </form>`;
  render(
    root,
    frame(
      html`${tabs}${note(message, kind)}${tab === 'staff' ? staffForm : adminForm}
        <p id="status" class="note" role="status"></p>`,
    ),
  );
  bind(root, {
    go: (to) => (to === 'forgot' ? showForgot(root, { onDone }) : showLogin(root, { onDone, tab: to })),
    staff: async (f) => submit(root, await staffSignIn(f.username, f.pin), onDone),
    admin: async (f) => submit(root, await adminSignIn(f.email, f.password), onDone),
  });
}

async function submit(root, result, onDone) {
  if (result.ok) return onDone();
  setStatus(root, result.message, 'error');
}

// Admins must pass MFA (the database refuses everything until aal2).
export async function showMfa(root, { onDone }) {
  const state = await mfaState();
  let factorId = state.factorId;
  let setup = '';
  if (!factorId) {
    const e = await mfaEnroll();
    if (!e.ok) {
      render(root, frame(html`${note(e.message, 'error')}<button class="btn" data-go="out">Sign out</button>`));
      bind(root, { go: () => signOut() });
      return;
    }
    factorId = e.factorId;
    setup = html`<p class="muted">Scan this with an authenticator app (Google Authenticator, Microsoft Authenticator, Authy).</p>
      <img class="qr" alt="MFA QR code" src="${e.qr}" width="180" height="180" />
      <p class="muted small">Or type this key: <code>${e.secret}</code></p>`;
  }
  render(
    root,
    frame(
      html`<h2>Two-step verification</h2>
        ${setup}
        <form data-form="mfa">
          ${field('6-digit code from your app', 'code', 'inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"')}
          <button class="btn btn-primary" type="submit">Verify</button>
        </form>
        <p id="status" class="note" role="status"></p>
        <p class="links"><button type="button" class="link" data-go="out">Sign out</button></p>`,
    ),
  );
  bind(root, {
    go: () => signOut(),
    mfa: async (f) => {
      const r = await mfaVerify(factorId, f.code);
      if (r.ok) onDone();
      else setStatus(root, r.message, 'error');
    },
  });
}

export function showForgot(root, { onDone }) {
  render(
    root,
    frame(
      html`<h2>Reset password</h2>
        <form data-form="forgot">
          ${field('Owner / Manager email', 'email', 'type="email" autocomplete="username"')}
          <button class="btn btn-primary" type="submit">Send reset link</button>
        </form>
        <p id="status" class="note" role="status"></p>
        <p class="muted small">Staff: ask the owner to reset your PIN.</p>
        <p class="links"><button type="button" class="link" data-go="back">Back</button></p>`,
    ),
  );
  bind(root, {
    go: () => showLogin(root, { onDone, tab: 'admin' }),
    forgot: async (f) => {
      await requestReset(f.email);
      setStatus(root, 'If that email has an account, a reset link is on its way.', 'info');
    },
  });
}

// Opened from the reset email. The session from the link has not passed MFA, and Supabase refuses a password change until it has,
// so the authenticator code is asked for first.
export async function showNewPassword(root, { onDone }) {
  const { factorId } = await mfaState();
  render(
    root,
    frame(
      html`<h2>Choose a new password</h2>
        <form data-form="newpw">
          ${field('New password (10+ characters)', 'password', 'type="password" autocomplete="new-password" minlength="10"')}
          ${
            factorId
              ? field(
                  '6-digit code from your app',
                  'code',
                  'inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"',
                )
              : ''
          }
          <button class="btn btn-primary" type="submit">Save password</button>
        </form>
        <p id="status" class="note" role="status"></p>
        <p class="links"><button type="button" class="link" data-go="out">Cancel</button></p>`,
    ),
  );
  bind(root, {
    go: () => signOut(),
    newpw: async (f) => {
      if (factorId) {
        const v = await mfaVerify(factorId, f.code);
        if (!v.ok) return setStatus(root, v.message, 'error');
      }
      const r = await setNewPassword(f.password);
      if (r.ok) onDone();
      else setStatus(root, r.message, 'error');
    },
  });
}

// For a signed-in owner / manager (already past MFA). Not yet linked from a menu.
export function showChangePassword(root, { onDone }) {
  render(
    root,
    frame(
      html`<h2>Change password</h2>
        <form data-form="chg">
          ${field('Current password', 'current', 'type="password" autocomplete="current-password"')}
          ${field('New password (10+ characters)', 'next', 'type="password" autocomplete="new-password" minlength="10"')}
          <button class="btn btn-primary" type="submit">Change password</button>
        </form>
        <p id="status" class="note" role="status"></p>
        <p class="links"><button type="button" class="link" data-go="back">Back</button></p>`,
    ),
  );
  bind(root, {
    go: () => onDone(),
    chg: async (f) => {
      const r = await changePassword(f.current, f.next);
      setStatus(root, r.ok ? 'Password changed.' : r.message, r.ok ? 'info' : 'error');
    },
  });
}

export function showBlocked(root, message) {
  render(root, frame(html`${note(message, 'error')}<button class="btn" data-go="out">Back to sign in</button>`));
  bind(root, { go: () => signOut() });
}

function setStatus(root, message, kind) {
  const el = root.querySelector('#status');
  if (!el) return;
  el.textContent = message;
  el.className = `note note-${kind}`;
}

// One delegated listener per screen; no inline handlers (CSP forbids them).
function bind(root, handlers) {
  root.onsubmit = async (e) => {
    const form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await handlers[form.dataset.form](Object.fromEntries(new FormData(form)));
    } finally {
      btn.disabled = false;
    }
  };
  root.onclick = (e) => {
    const go = e.target.closest('[data-go]');
    if (go) handlers.go(go.dataset.go);
  };
}
