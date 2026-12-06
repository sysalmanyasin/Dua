import { describe, expect, it, vi } from 'vitest';

vi.mock('../../js/shared/toast.js', () => ({ actionToast: vi.fn() }));
const { actionToast } = await import('../../js/shared/toast.js');
const { registerWorker, registerWorkerWhenIdle, showUpdateNotice } = await import('../../js/core/swRegister.js');

const fakeNav = (register = vi.fn(async () => ({}))) => {
  const listeners = {};
  return { nav: { serviceWorker: { register, addEventListener: (t, f) => (listeners[t] = f) } }, listeners, register };
};

describe('registerWorker', () => {
  it('registers sw.js next to the page', async () => {
    const { nav, register } = fakeNav();
    expect(await registerWorker({ nav, base: 'https://dua.test/app/' })).toEqual({ supported: true });
    expect(register).toHaveBeenCalledWith('https://dua.test/app/sw.js');
  });
  it('does nothing where service workers do not exist', async () => {
    expect(await registerWorker({ nav: {}, base: 'https://dua.test/' })).toEqual({ supported: false });
  });
  it('never throws when registration fails', async () => {
    const { nav } = fakeNav(vi.fn(async () => Promise.reject(new Error('blocked'))));
    expect(await registerWorker({ nav, base: 'https://dua.test/' })).toEqual({ supported: false, failed: true });
  });
  it('calls onUpdate when the worker says newer files are ready, and ignores other messages', async () => {
    const { nav, listeners } = fakeNav();
    const onUpdate = vi.fn();
    await registerWorker({ nav, base: 'https://dua.test/', onUpdate });
    listeners.message({ data: { type: 'SOMETHING' } });
    expect(onUpdate).not.toHaveBeenCalled();
    listeners.message({ data: { type: 'UPDATED' } });
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });
});

describe('registerWorkerWhenIdle', () => {
  it('waits for the page to finish loading, then for an idle moment', () => {
    const register = vi.fn();
    const handlers = {};
    const win = {
      document: { readyState: 'loading' },
      addEventListener: (t, f) => (handlers[t] = f),
      requestIdleCallback: (f) => f(),
    };
    registerWorkerWhenIdle({ win, register });
    expect(register).not.toHaveBeenCalled();
    handlers.load();
    expect(register).toHaveBeenCalledTimes(1);
  });
  it('falls back to a timer where requestIdleCallback is missing', () => {
    vi.useFakeTimers();
    const register = vi.fn();
    const win = { document: { readyState: 'complete' }, addEventListener: vi.fn(), setTimeout: (f, ms) => setTimeout(f, ms) };
    registerWorkerWhenIdle({ win, register });
    expect(register).not.toHaveBeenCalled();
    vi.advanceTimersByTime(3000);
    expect(register).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});

describe('showUpdateNotice', () => {
  it('offers a reload once, and the button reloads', () => {
    const reload = vi.fn();
    expect(showUpdateNotice({ reload })).toBe(true);
    expect(showUpdateNotice({ reload })).toBe(false);
    expect(actionToast).toHaveBeenCalledTimes(1);
    const [, label, action] = actionToast.mock.calls[0];
    expect(label).toBe('Reload');
    action();
    expect(reload).toHaveBeenCalled();
  });
});
