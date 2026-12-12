import { describe, expect, it, vi } from 'vitest';

vi.mock('../../js/shared/toast.js', () => ({ actionToast: vi.fn() }));
const { actionToast } = await import('../../js/shared/toast.js');
const { applyUpdate, registerWorker, registerWorkerWhenIdle, showUpdateNotice } = await import('../../js/core/swRegister.js');

const fakeNav = (register = vi.fn(async () => ({}))) => {
  const listeners = {};
  return { nav: { serviceWorker: { register, addEventListener: (t, f) => (listeners[t] = f) } }, listeners, register };
};

describe('registerWorker', () => {
  it('registers sw.js next to the page', async () => {
    const { nav, register } = fakeNav();
    expect(await registerWorker({ nav, base: 'https://dua.test/app/' })).toEqual({ supported: true });
    expect(register).toHaveBeenCalledWith('https://dua.test/app/sw.js', { updateViaCache: 'none' }); // never trust the browser's own copy of sw.js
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

describe('registerWorker: newer builds', () => {
  const setup = ({ waiting = null, controller = {} } = {}) => {
    const regListeners = {};
    const contListeners = {};
    const reg = {
      waiting,
      installing: null,
      addEventListener: (t, f) => (regListeners[t] = f),
      update: vi.fn(async () => {}),
    };
    const nav = {
      serviceWorker: {
        controller,
        register: vi.fn(async () => reg),
        addEventListener: (t, f) => (contListeners[t] = f),
      },
    };
    return { nav, reg, regListeners, contListeners };
  };
  it('offers the reload when a downloaded build is already waiting', async () => {
    const { nav } = setup({ waiting: { postMessage: vi.fn() } });
    const onUpdate = vi.fn();
    await registerWorker({ nav, base: 'https://dua.test/', onUpdate, win: {} });
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });
  it('offers the reload once a new build has finished installing, but not for the very first install', async () => {
    const run = async (controller) => {
      const { nav, reg, regListeners } = setup({ controller });
      const onUpdate = vi.fn();
      await registerWorker({ nav, base: 'https://dua.test/', onUpdate, win: {} });
      const worker = { state: 'installing', addEventListener: (t, f) => (worker.fire = f) };
      reg.installing = worker;
      regListeners.updatefound();
      worker.state = 'installed';
      worker.fire();
      return onUpdate;
    };
    expect(await run({})).toHaveBeenCalledTimes(1);
    expect(await run(null)).not.toHaveBeenCalled();
  });
  it('the reload button lets the waiting build take over, and reloads once it has', async () => {
    const { nav, reg, contListeners } = setup({ waiting: { postMessage: vi.fn() } });
    const onUpdate = vi.fn();
    await registerWorker({ nav, base: 'https://dua.test/', onUpdate, win: {} });
    const [{ reload }] = onUpdate.mock.calls[0];
    expect(reload).toBeTypeOf('function');
    const reloaded = vi.fn();
    applyUpdate(reg, nav.serviceWorker, reloaded);
    expect(reg.waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reloaded).not.toHaveBeenCalled();
    contListeners.controllerchange();
    contListeners.controllerchange();
    expect(reloaded).toHaveBeenCalledTimes(1);
  });
  it('applyUpdate with nothing waiting is a plain reload', () => {
    const reloaded = vi.fn();
    applyUpdate({ waiting: null }, {}, reloaded);
    expect(reloaded).toHaveBeenCalledTimes(1);
  });
  it('looks for a newer build when the app comes back to the front, at most every ten minutes', async () => {
    vi.useFakeTimers();
    const { nav, reg } = setup();
    const listeners = {};
    const doc = { visibilityState: 'visible', addEventListener: (t, f) => (listeners[t] = f) };
    await registerWorker({ nav, base: 'https://dua.test/', onUpdate: vi.fn(), win: { document: doc } });
    listeners.visibilitychange();
    expect(reg.update).not.toHaveBeenCalled(); // just opened
    vi.advanceTimersByTime(10 * 60_000 + 1);
    listeners.visibilitychange();
    listeners.visibilitychange();
    expect(reg.update).toHaveBeenCalledTimes(1);
    doc.visibilityState = 'hidden';
    vi.advanceTimersByTime(11 * 60_000);
    listeners.visibilitychange();
    expect(reg.update).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
  it('asks to keep the saved copy only for an installed app, and only once', async () => {
    const persist = vi.fn(async () => true);
    const { nav } = setup();
    nav.storage = { persist, persisted: vi.fn(async () => false) };
    await registerWorker({ nav, base: 'https://dua.test/', onUpdate: vi.fn(), win: { matchMedia: () => ({ matches: false }) } });
    await Promise.resolve();
    expect(persist).not.toHaveBeenCalled(); // an ordinary browser tab: do not trigger a permission prompt
    await registerWorker({ nav, base: 'https://dua.test/', onUpdate: vi.fn(), win: { matchMedia: () => ({ matches: true }) } });
    await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
    nav.storage.persisted = vi.fn(async () => true);
    await registerWorker({ nav, base: 'https://dua.test/', onUpdate: vi.fn(), win: { matchMedia: () => ({ matches: true }) } });
    await Promise.resolve();
    expect(persist).toHaveBeenCalledTimes(1);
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
