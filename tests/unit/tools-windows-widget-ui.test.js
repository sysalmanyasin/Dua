// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const list = vi.fn();
const make = vi.fn();
const revoke = vi.fn();
vi.mock('../../js/modules/tools/data/api.js', () => ({
  listWindowsWidgets: (...a) => list(...a),
  createWindowsWidgetCode: (...a) => make(...a),
  revokeWindowsWidget: (...a) => revoke(...a),
}));
const { mountWindowsWidget } = await import('../../js/modules/tools/ui/windowsWidget.js');

const tick = () => new Promise((r) => setTimeout(r, 0));
const ID = '3f2b8c1e-6a4d-4e0b-9c57-1d2e3f4a5b6c';
let host;
let stop;
const open = async (items = []) => {
  list.mockResolvedValue(items);
  stop = mountWindowsWidget(host);
  await tick();
};
const submitLabel = async (value) => {
  const input = host.querySelector('input[name="label"]');
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await tick();
  await tick();
};

beforeEach(() => {
  stop?.();
  document.body.innerHTML = '<div id="h"></div>';
  host = document.getElementById('h');
  list.mockReset();
  make.mockReset();
  revoke.mockReset();
  revoke.mockResolvedValue(undefined);
});

describe('Windows desktop widget pairing (Tools tab)', () => {
  it('says plainly when no PC is paired', async () => {
    await open([]);
    expect(host.textContent).toContain('No PC is paired yet.');
    expect(host.querySelector('input[name="label"]')).not.toBeNull();
  });

  it('lists each PC with its state, and only a live one can be switched off', async () => {
    await open([
      { id: ID, label: 'Counter PC', status: 'active', paired_at: '2026-12-20T10:00:00Z', last_seen_at: '2026-12-20T11:30:00Z' },
      { id: 'b', label: 'Old PC', status: 'revoked', paired_at: '2026-12-01T10:00:00Z' },
      { id: 'c', label: 'Late PC', status: 'expired' },
    ]);
    const rows = [...host.querySelectorAll('.tl-win-row')].map((r) => r.textContent.replace(/\s+/g, ' '));
    expect(rows[0]).toContain('Counter PC');
    expect(rows[0]).toContain('Paired');
    expect(rows[0]).toContain('last read');
    expect(rows[1]).toContain('Revoked');
    expect(rows[2]).toContain('Code expired');
    expect(host.querySelectorAll('[data-act="revoke"]')).toHaveLength(1);
  });

  it('makes a code from the typed name and shows it once, with the way to use it', async () => {
    await open([]);
    make.mockResolvedValue({ device_id: ID, code: 'AB12-CD34-EF56', expires_at: '2026-12-20T12:00:00Z' });
    list.mockResolvedValue([{ id: ID, label: 'Counter PC', status: 'waiting', expires_at: '2026-12-20T12:00:00Z' }]);
    await submitLabel('  Counter PC ');
    expect(make).toHaveBeenCalledWith('Counter PC');
    expect(host.querySelector('.tl-win-code-text').textContent).toBe('AB12-CD34-EF56');
    expect(host.querySelector('.tl-win-code').textContent).toContain('works once');
    expect(host.textContent).toContain('Waiting for the PC');
  });

  it('hides the code once the PC has used it (the screen looks again every few seconds)', async () => {
    vi.useFakeTimers();
    try {
      list.mockResolvedValue([]);
      stop = mountWindowsWidget(host);
      await vi.advanceTimersByTimeAsync(0);
      make.mockResolvedValue({ device_id: ID, code: 'AB12-CD34-EF56', expires_at: '2026-12-20T12:00:00Z' });
      list.mockResolvedValue([{ id: ID, label: 'Counter PC', status: 'waiting', expires_at: '2026-12-20T12:00:00Z' }]);
      const input = host.querySelector('input[name="label"]');
      input.value = 'Counter PC';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await vi.advanceTimersByTimeAsync(0);
      expect(host.querySelector('.tl-win-code')).not.toBeNull();
      list.mockResolvedValue([{ id: ID, label: 'Counter PC', status: 'active', last_seen_at: null }]);
      await vi.advanceTimersByTimeAsync(8000);
      expect(host.querySelector('.tl-win-code')).toBeNull();
      expect(host.textContent).toContain('Paired');
    } finally {
      vi.useRealTimers();
    }
  });

  it('switches a PC off with a fixed reason and redraws the list', async () => {
    await open([{ id: ID, label: 'Counter PC', status: 'active' }]);
    list.mockResolvedValue([{ id: ID, label: 'Counter PC', status: 'revoked' }]);
    host.querySelector('[data-act="revoke"]').click();
    await tick();
    await tick();
    expect(revoke).toHaveBeenCalledWith(ID, 'Revoked on the Tools tab');
    expect(host.textContent).toContain('Revoked');
    expect(host.querySelector('[data-act="revoke"]')).toBeNull();
  });

  it('explains the ten-PC limit and a plain failure without technical words', async () => {
    await open([]);
    make.mockRejectedValue(new Error('too many PCs: revoke one first'));
    await submitLabel('Eleventh');
    expect(host.textContent).toContain('Ten PCs are already paired');
    make.mockRejectedValue(new Error('relation win_widget_devices does not exist'));
    await submitLabel('Another');
    expect(host.textContent).toContain('could not be made');
    expect(host.textContent).not.toContain('relation');
  });

  it('offers a retry when the list cannot be read', async () => {
    list.mockRejectedValue(new Error('x'));
    stop = mountWindowsWidget(host);
    await tick();
    expect(host.textContent).toContain('The list did not load');
    list.mockResolvedValue([]);
    host.querySelector('[data-act="reload"]').click();
    await tick();
    expect(host.textContent).toContain('No PC is paired yet.');
  });

  it('stops drawing after it is stopped', async () => {
    await open([]);
    stop();
    host.innerHTML = 'gone';
    await tick();
    expect(host.textContent).toBe('gone');
  });
});
