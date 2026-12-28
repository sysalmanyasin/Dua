// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = { signOut: vi.fn(async () => ({ error: null })) };
vi.mock('../../js/core/supabase.js', () => ({ db: () => ({ auth }), callFunction: vi.fn() }));
import { clearLocalWork, signOut } from '../../js/core/auth.js';
import { clearOutboxRegistry, installSignOutGuard, registerOutbox, resetSignOutGuard } from '../../js/shared/outbox.js';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  auth.signOut.mockClear();
});

describe('signing out', () => {
  it('removes unsent drafts and page hand-offs from the phone, but leaves unrelated storage alone', async () => {
    localStorage.setItem('dua.checklist.draft.2026-11-07', '{"fields":{"s_cashsale":"300000"}}');
    localStorage.setItem('dua.anything', '1');
    localStorage.setItem('theme', 'dark');
    sessionStorage.setItem('sales.entry.date', '2026-11-03');
    sessionStorage.setItem('sales.data.month', '2026-11');
    sessionStorage.setItem('other', 'x');
    await signOut();
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('dua.checklist.draft.2026-11-07')).toBeNull();
    expect(localStorage.getItem('dua.anything')).toBeNull();
    expect(sessionStorage.getItem('sales.entry.date')).toBeNull();
    expect(localStorage.getItem('theme')).toBe('dark');
    expect(sessionStorage.getItem('other')).toBe('x');
  });
  it('keeps the Emergency Billing device id, so signing out does not register a new device', async () => {
    const id = '3f9a1c2e-0000-4000-8000-000000000000';
    localStorage.setItem('dua.ebill.device', id);
    localStorage.setItem('dua.offline.ctx', '{}');
    await signOut();
    expect(localStorage.getItem('dua.ebill.device')).toBe(id);
    expect(localStorage.getItem('dua.offline.ctx')).toBeNull(); // the person's saved context still goes
  });
  it('keeps everything on this device when the sign-out does not go through', async () => {
    const tell = vi.fn();
    globalThis.alert = tell;
    localStorage.setItem('dua.checklist.draft.2026-11-07', '{}');
    sessionStorage.setItem('sales.entry.date', '2026-11-03');
    auth.signOut.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } });
    await signOut();
    expect(localStorage.getItem('dua.checklist.draft.2026-11-07')).toBe('{}');
    expect(sessionStorage.getItem('sales.entry.date')).toBe('2026-11-03');
    expect(tell).toHaveBeenCalledTimes(1);
  });
  it('keeps unsent items when the person agreed to discard them but the sign-out failed', async () => {
    let waiting = 2;
    registerOutbox({ id: 'x', label: 'count', count: async () => waiting, discard: async () => (waiting = 0) });
    installSignOutGuard(document, () => true);
    document.body.innerHTML = '<button data-action="signout"></button>';
    const button = document.querySelector('button');
    button.addEventListener('click', () => signOut());
    globalThis.alert = vi.fn();
    auth.signOut.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } });
    button.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(waiting).toBe(2);
    button.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(waiting).toBe(0);
    resetSignOutGuard();
    clearOutboxRegistry();
  });
  it('clears local work when the session was removed even though an error came back', async () => {
    let listener;
    auth.onAuthStateChange = vi.fn((fn) => {
      listener = fn;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    auth.signOut.mockImplementationOnce(async () => {
      listener('SIGNED_OUT');
      return { error: { message: 'Invalid Refresh Token' } };
    });
    globalThis.alert = vi.fn();
    localStorage.setItem('dua.checklist.draft.2026-11-07', '{}');
    await signOut();
    expect(localStorage.getItem('dua.checklist.draft.2026-11-07')).toBeNull();
    expect(globalThis.alert).not.toHaveBeenCalled();
    delete auth.onAuthStateChange;
  });
  // As the library behaves when the sign-in was ended from another device: signOut() reports it and keeps its copy.
  function endedElsewhere(refresh) {
    let listener;
    auth.onAuthStateChange = vi.fn((fn) => {
      listener = fn;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    auth.signOut.mockResolvedValueOnce({ error: { name: 'AuthSessionMissingError' } });
    auth.refreshSession = vi.fn(async () => refresh(listener));
    globalThis.alert = vi.fn();
    localStorage.setItem('dua.checklist.draft.2026-11-07', '{}');
  }
  it('finishes signing out when the sign-in was already ended from another device', async () => {
    endedElsewhere((listener) => {
      listener('SIGNED_OUT');
      return { error: { name: 'AuthApiError' } };
    });
    expect(await signOut()).toBe(true);
    expect(localStorage.getItem('dua.checklist.draft.2026-11-07')).toBeNull();
    expect(globalThis.alert).not.toHaveBeenCalled();
    delete auth.onAuthStateChange;
  });
  it('stays signed in if the library keeps the session after that check', async () => {
    endedElsewhere(() => ({ error: { name: 'AuthRetryableFetchError' } }));
    expect(await signOut()).toBe(false);
    expect(localStorage.getItem('dua.checklist.draft.2026-11-07')).toBe('{}');
    expect(globalThis.alert).toHaveBeenCalledTimes(1);
    delete auth.onAuthStateChange;
  });
  it('still signs out if storage is unavailable', async () => {
    expect(() => clearLocalWork([null, undefined])).not.toThrow();
  });
});
