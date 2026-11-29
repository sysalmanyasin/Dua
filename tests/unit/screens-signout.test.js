// @vitest-environment jsdom
// Hiding the header's Sign out button for staff inside the app (core/shell.js) must not trap anyone: the signed-out screens that
// offer a way out (a disabled account, a failed two-step setup) have their own buttons, and they work in the app for staff too.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../js/core/auth.js', () => ({
  adminSignIn: vi.fn(),
  staffSignIn: vi.fn(),
  mfaEnroll: vi.fn(async () => ({ ok: false, message: 'Could not start two-step setup' })),
  mfaState: vi.fn(async () => ({ factorId: null })),
  mfaVerify: vi.fn(),
  signOut: vi.fn(),
}));
const { showBlocked, showMfa } = await import('../../js/core/screens.js');
const { signOut } = await import('../../js/core/auth.js');
const { signOutHidden } = await import('../../js/core/native.js');

let root;
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app');
  vi.mocked(signOut).mockClear();
  globalThis.Capacitor = { isNativePlatform: () => true }; // inside the app
});
afterEach(() => delete globalThis.Capacitor);

describe('sign-out stays possible where it is forced', () => {
  it('a disabled account (blocked screen) can go back to sign in, inside the app', () => {
    showBlocked(root, 'This account has been disabled.');
    expect(root.textContent).toContain('disabled');
    root.querySelector('[data-go="out"]').click();
    expect(signOut).toHaveBeenCalledTimes(1);
  });
  it('the two-step screen offers Sign out when setup fails, inside the app', async () => {
    await showMfa(root, { onDone: () => {} });
    root.querySelector('[data-go="out"]').click();
    expect(signOut).toHaveBeenCalledTimes(1);
  });
  it('the header button rule only ever concerns phone check-in staff in the app', () => {
    const staff = { role: 'junior', permissions: ['attendance.check_in'] };
    expect(signOutHidden(staff)).toBe(true);
    expect(signOutHidden({ ...staff, role: 'admin' })).toBe(false);
    expect(signOutHidden({ role: 'senior', permissions: new Set(['closing.enter_own']) })).toBe(false);
    expect(signOutHidden({ ...staff, permissions: new Set(['attendance.check_in']) })).toBe(true); // a Set works as well
    expect(signOutHidden(staff, {})).toBe(false); // an ordinary browser
  });
});
