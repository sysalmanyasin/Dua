import { isNetworkDown, loadOfflineContext, saveOfflineContext } from './offlineContext.js';
import { getConfig } from './config.js';
import { callFunction, db } from './supabase.js';
import { log } from './logger.js';
import { stopNative, unregisterNative } from './native.js';
import { discardAll, takeAgreedDiscard } from '../shared/outbox.js';
import { parseRecoveryHash } from './recoveryLink.js';

export async function adminSignIn(email, password) {
  const { error } = await db().auth.signInWithPassword({ email: String(email).trim(), password });
  return error ? { ok: false, message: 'Invalid email or password.' } : { ok: true };
}

export async function staffSignIn(username, pin) {
  const r = await callFunction('staff-login', { username: String(username).trim().toLowerCase(), pin });
  if (!r.ok) return { ok: false, message: r.body.message ?? 'Sign-in failed.' };
  const { error } = await db().auth.setSession({ access_token: r.body.access_token, refresh_token: r.body.refresh_token });
  return error ? { ok: false, message: 'Sign-in failed.' } : { ok: true };
}

// ── MFA (admins) ──
export async function mfaState() {
  const { data: aal } = await db().auth.mfa.getAuthenticatorAssuranceLevel();
  const { data: factors } = await db().auth.mfa.listFactors();
  const verified = (factors?.totp ?? []).find((f) => f.status === 'verified');
  return { current: aal?.currentLevel, next: aal?.nextLevel, factorId: verified?.id ?? null };
}
export async function mfaEnroll() {
  // Remove any half-finished enrolment first so the QR code is fresh.
  const { data: factors } = await db().auth.mfa.listFactors();
  for (const f of factors?.all ?? []) if (f.status !== 'verified') await db().auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await db().auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator' });
  if (error) return { ok: false, message: 'Could not start MFA setup.' };
  return { ok: true, factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}
export async function mfaVerify(factorId, code) {
  const { error } = await db().auth.mfa.challengeAndVerify({ factorId, code: String(code).trim() });
  return error ? { ok: false, message: 'That code is not correct.' } : { ok: true };
}

// ── Password reset / change (owner and manager accounts; staff PINs are reset by the owner) ──
export async function requestReset(email) {
  await db().auth.resetPasswordForEmail(String(email).trim(), { redirectTo: location.origin + location.pathname });
  return { ok: true }; // same answer whether or not the email has an account
}

// The reset email links back here with the tokens in the address. Take them, then clear the address bar.
export async function consumeRecoveryLink() {
  const link = parseRecoveryHash(globalThis.location?.hash);
  if (link.kind === 'none') return link;
  history.replaceState(null, '', location.pathname + location.search);
  if (link.kind === 'error') return link;
  const { error } = await db().auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken });
  return error ? { kind: 'error', code: 'session' } : { kind: 'recovery' };
}

export async function setNewPassword(password) {
  if (String(password).length < 10) return { ok: false, message: 'Use at least 10 characters.' };
  const { error } = await db().auth.updateUser({ password });
  if (!error) return { ok: true };
  return {
    ok: false,
    message: /different|same/i.test(error.message)
      ? 'Choose a password you have not used before.'
      : 'Could not save the new password. Try again.',
  };
}

export async function changePassword(current, next) {
  const { data } = await db().auth.getUser();
  const email = data?.user?.email;
  if (!email) return { ok: false, message: 'Only owner / manager accounts can change a password here.' };
  // Check the old password on a throwaway client so this session (already past MFA) is left alone.
  const cfg = getConfig();
  const probe = globalThis.supabase.createClient(cfg.url, cfg.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'dua.pwcheck' },
  });
  const { error } = await probe.auth.signInWithPassword({ email, password: current });
  if (error) return { ok: false, message: 'Current password is wrong.' };
  return setNewPassword(next);
}

export async function loadContext() {
  const { data, error } = await db().rpc('my_context');
  if (error) {
    log.error('my_context failed', { code: error.code });
    // No connection: a device that was signed in may still open Emergency Billing (see offlineContext.js).
    return isNetworkDown(error) ? loadOfflineContext() : null;
  }
  saveOfflineContext(data);
  return data;
}

// Work kept on this phone (unsent check-list drafts, page hand-offs) is removed when someone signs out,
// so the next person using the same phone cannot see it.
// Keys that identify this INSTALLATION, not a person, so they must survive a sign-out. Emergency Billing's device id is one: the
// server tracks (and the owner can deactivate) a device by it, so a new id after every sign-out would register a fresh, active device each time.
// The colour theme (Light, Dark, System) is a setting of this device, not of a person, and the sign-in screen needs it too. The menu layout copy is another: it is the shop's shared menu, not a person's data, and the sign-in screen and offline Emergency Billing use it.
export const KEEP_ON_SIGN_OUT = Object.freeze(['dua.ebill.device', 'dua.navLayout', 'dua.theme']);

export function clearLocalWork(storages = [globalThis.localStorage, globalThis.sessionStorage]) {
  for (const st of storages) {
    if (!st) continue;
    for (const key of Object.keys(st)) {
      if (KEEP_ON_SIGN_OUT.includes(key)) continue;
      if (key.startsWith('dua.') || key.startsWith('sales.')) st.removeItem(key);
    }
  }
}

const SIGN_OUT_FAILED = 'Could not sign out. Check the internet connection and try again. Nothing on this device was removed.';

// Nothing kept on this device is removed until the sign-out has gone through.
export async function signOut() {
  const discard = takeAgreedDiscard();
  await unregisterNative(); // Android app only, and it needs the session
  // The library can report an error and still have removed the session (a revoked login), so that is watched for too.
  let removed = false;
  const watch = db().auth.onAuthStateChange?.((event) => {
    if (event === 'SIGNED_OUT') removed = true;
  });
  let failed;
  try {
    const error = (await db().auth.signOut())?.error;
    failed = Boolean(error);
    // Ended from another device: the library keeps its copy, and asking for a new token makes it let go.
    if (error?.name === 'AuthSessionMissingError') await db().auth.refreshSession();
  } catch {
    failed = true;
  }
  watch?.data?.subscription?.unsubscribe();
  if (failed && !removed) {
    globalThis.alert?.(SIGN_OUT_FAILED);
    return false;
  }
  clearLocalWork();
  if (discard) await discardAll();
  await stopNative(); // Android app only: stop alerts, the widget and automatic attendance for this phone
  return true;
}
