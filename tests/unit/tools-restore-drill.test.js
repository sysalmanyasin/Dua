// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drillWatch } from '../../js/modules/tools/domain/tools.js';

const T0 = new Date('2026-12-16T10:00:00Z');
const at = (min) => new Date(T0.getTime() + min * 60e3).toISOString();
const rec = (status, min, error = null) => ({
  kind: 'restore_drill',
  status,
  day: '2026-12-16',
  size_bytes: 1,
  error,
  created_at: at(min),
});

describe('drillWatch: has the restore test I started reported yet?', () => {
  it('waits while no new restore-test record exists, ignoring older ones and daily backups', () => {
    const b = { recent: [rec('ok', -600), { kind: 'daily', status: 'ok', created_at: at(2) }] };
    expect(drillWatch(b, T0, new Date(at(3))).state).toBe('waiting');
  });
  it('reports a pass or a failure (with the reason) from a record made after the start', () => {
    expect(drillWatch({ recent: [rec('ok', 5)] }, T0, new Date(at(6))).state).toBe('ok');
    const bad = drillWatch({ recent: [rec('failed', 5, 'Could not reach the scratch project.')] }, T0, new Date(at(6)));
    expect(bad.state).toBe('failed');
    expect(bad.message).toContain('Could not reach the scratch project.');
  });
  it('takes the newest record when there are several, and allows a minute of clock difference', () => {
    expect(drillWatch({ recent: [rec('ok', 8), rec('failed', 4)] }, T0, new Date(at(9))).state).toBe('ok');
    expect(drillWatch({ recent: [rec('ok', -0.5)] }, T0, new Date(at(1))).state).toBe('ok');
  });
  it('gives up after 20 minutes and says where to look', () => {
    expect(drillWatch({ recent: [] }, T0, new Date(at(16))).state).toBe('waiting'); // a real run takes about 10 minutes
    const r = drillWatch({ recent: [] }, T0, new Date(at(21)));
    expect(r.state).toBe('lost');
    expect(r.message).toContain('GitHub');
  });
  it('copes with no data at all', () => {
    expect(drillWatch(undefined, T0, new Date(at(1))).state).toBe('waiting');
  });
});

describe('Tools page: Run restore test', () => {
  const now = () => Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  let overview;
  let start;
  let loads;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(T0);
    document.body.innerHTML = '<div id="p"></div>';
    overview = {
      backups: { last_ok_daily: iso(now() - 18 * 36e5), last_failed: null, last_drill_ok: null, recent: [] },
      notifications: { failed: 0, unsent: 0, recent: [] },
      feed: { last_ok: iso(now() - 36e5), last_status: 'ok' },
    };
    loads = 0;
    start = vi.fn(async () => ({ ok: true, status: 200, body: { ok: true } }));
    vi.resetModules();
    vi.doMock('../../js/modules/tools/data/api.js', () => ({
      toolsOverview: async () => {
        loads++;
        return overview;
      },
      ackNotification: async () => {},
      startRestoreDrill: (...a) => start(...a),
    }));
  });
  afterEach(() => vi.useRealTimers());

  const open = async () => {
    const { mount } = await import('../../js/modules/tools/ui/page.js');
    const el = document.getElementById('p');
    const stop = await mount(el);
    return { el, stop };
  };
  const button = (el) => el.querySelector('[data-act="drill"]');

  it('shows the button with a plain explanation', async () => {
    const { el, stop } = await open();
    expect(button(el).textContent.trim()).toBe('Run restore test now');
    expect(el.textContent).toContain('empties the scratch copy');
    stop();
  });
  it('starts the test once, says so, and ignores a second tap while it runs', async () => {
    const { el, stop } = await open();
    button(el).click();
    await vi.advanceTimersByTimeAsync(0);
    button(el).click();
    await vi.advanceTimersByTimeAsync(0);
    expect(start).toHaveBeenCalledTimes(1);
    expect(el.textContent).toContain('Started. It takes about 10 minutes');
    expect(button(el).textContent.trim()).toBe('Running…');
    stop();
  });
  it("shows the server's sentence when the start is refused", async () => {
    start = vi.fn(async () => ({ ok: false, status: 502, body: { message: 'GitHub refused the saved token.' } }));
    const { el, stop } = await open();
    button(el).click();
    await vi.advanceTimersByTimeAsync(0);
    expect(el.textContent).toContain('GitHub refused the saved token.');
    expect(button(el).textContent.trim()).toBe('Run restore test now');
    stop();
  });
  it('shows the result by itself when the new record appears', async () => {
    const { el, stop } = await open();
    button(el).click();
    await vi.advanceTimersByTimeAsync(0);
    overview.backups.recent = [
      { kind: 'restore_drill', status: 'ok', day: '2026-12-16', size_bytes: 1, error: null, created_at: iso(now() + 4 * 60e3) },
    ];
    overview.backups.last_drill_ok = overview.backups.recent[0].created_at;
    await vi.advanceTimersByTimeAsync(5 * 60e3);
    expect(el.textContent).toContain('The restore test passed');
    expect(button(el).textContent.trim()).toBe('Run restore test now');
    stop();
  });
  it('stops looking when the page is left', async () => {
    const { el, stop } = await open();
    button(el).click();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(31e3);
    const whileOpen = loads;
    expect(whileOpen).toBeGreaterThan(1); // it was looking
    stop();
    await vi.advanceTimersByTimeAsync(5 * 60e3);
    expect(loads).toBe(whileOpen); // and no longer is
  });
});
