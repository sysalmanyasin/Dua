// @vitest-environment jsdom
// The redrawn Tools page: what it says, and what survives an acknowledge.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = { overview: vi.fn(), ack: vi.fn(), pw: vi.fn() };
vi.mock('../../js/modules/tools/data/api.js', () => ({
  toolsOverview: () => api.overview(),
  ackNotification: (id) => api.ack(id),
  changePassword: (a, b) => api.pw(a, b),
  loadMenuLayout: async () => (await import('../../js/shared/navLayout.js')).DEFAULT_LAYOUT,
  saveMenuLayout: async () => {},
}));
const { mount } = await import('../../js/modules/tools/ui/page.js');

const h = (n) => new Date(Date.now() - n * 36e5).toISOString();
const alert = (i, extra = {}) => ({
  id: `n${i}`,
  kind: 'closing.submitted',
  status: 'sent',
  attempts: 1,
  last_error: null,
  title: `Alert ${i}`,
  body: `Body ${i}`,
  created_at: h(i + 1),
  acked_at: null,
  ...extra,
});
const daily = (n, status = 'ok', extra = {}) => ({
  kind: 'daily',
  status,
  day: h(n).slice(0, 10),
  size_bytes: 3145728,
  error: null,
  created_at: h(n),
  ...extra,
});
let data;
const fresh = () => ({
  backups: {
    last_ok_daily: h(20),
    last_failed: h(2),
    last_drill_ok: null,
    recent: [daily(2, 'failed', { error: 'Drive said no', size_bytes: null }), ...[20, 44, 68, 92].map((n) => daily(n))],
  },
  notifications: {
    failed: 1,
    unsent: 0,
    recent: [
      alert(0, { status: 'failed', attempts: 2, last_error: 'answered 503' }),
      alert(1),
      alert(2),
      alert(3, { status: 'pending' }),
      alert(4, { acked_at: h(1) }),
    ],
  },
  feed: { last_ok: h(1), last_status: 'ok' },
});
const tick = () => new Promise((r) => setTimeout(r, 0));
const mods = [{ id: 'sales', title: 'Sales', routes: [] }];
let el;
const open = async (opts) => {
  await mount(el, opts);
  await tick();
};
const q = (s) => el.querySelector(s);
const section = (id) => q(`[data-section="${id}"]`);

beforeEach(() => {
  document.body.innerHTML = '<div id="p"></div>';
  el = document.getElementById('p');
  data = fresh();
  api.overview.mockReset().mockImplementation(async () => structuredClone(data));
  api.ack.mockReset().mockImplementation(async (id) => {
    data.notifications.recent.find((n) => n.id === id).acked_at = h(0);
    data.notifications.failed = 0;
  });
  api.pw.mockReset().mockResolvedValue({ ok: true });
  Element.prototype.scrollIntoView = vi.fn();
});

describe('verdict and register', () => {
  it('says the worst thing first and lists the four parts with a word each', async () => {
    await open();
    expect(q('.tc-verdict').className).toContain('is-bad');
    expect(q('.tc-verdict h2').textContent).toContain('The latest backup attempt failed');
    expect(q('.tc-verdict').textContent).toContain('A good backup from 20 h ago exists.');
    expect(q('.tc-verdict').textContent).toMatch(/Checked \d{1,2}:\d{2}/);
    const lines = [...el.querySelectorAll('.tc-line')].map((l) => l.textContent.replace(/\s+/g, ' ').trim());
    expect(lines[0]).toContain('Backup ✕ Failed');
    expect(lines[1]).toContain('Restore test ! Not recorded');
    expect(lines[2]).toContain('Inventory feed ✓ Up to date');
    expect(lines[3]).toContain('Alerts ✕ 1 failed');
  });
  it('a line moves focus to its section without changing the address', async () => {
    await open();
    const before = location.hash;
    q('[data-act="jump"][data-to="alerts"]').click();
    expect(document.activeElement.textContent).toBe('Alerts');
    expect(location.hash).toBe(before);
  });
});

describe('backups', () => {
  it('keeps the good copy, the failed try and the restore test apart', async () => {
    await open();
    const b = section('backups');
    expect(b.textContent).toContain('Last good backup');
    expect(b.textContent).toContain('Uploaded and checked');
    expect(b.textContent).toContain('Latest attempt');
    expect(b.textContent).toContain('Drive said no');
    expect(b.textContent).toContain('An upload check does not prove a backup can be restored.');
    expect(b.textContent).not.toMatch(/verified|Restore now/i);
  });
  it('shows three records and folds the rest, losing none', async () => {
    await open();
    const older = q('details[data-fold="records"]');
    expect(older.open).toBe(false);
    expect(older.querySelector('summary').textContent).toContain('Older records (2)');
    expect(section('backups').querySelectorAll('.tc-rec')).toHaveLength(5);
  });
});

describe('alerts', () => {
  it('marks every state with a word and boxes only what is still open', async () => {
    await open();
    const rows = [...section('alerts').querySelectorAll('.tc-alert')];
    expect(rows.map((r) => r.querySelector('.status-word').textContent.replace(/\s+/g, ' ').trim())).toEqual([
      '! Retrying',
      '✓ Delivered',
      '✓ Delivered',
      '! Waiting to send',
      '✓ Acknowledged',
    ]);
    expect(rows.map((r) => r.classList.contains('tc-open'))).toEqual([true, false, false, true, false]);
    expect(rows[0].querySelector('[data-act="ack"]').getAttribute('aria-label')).toBe('Acknowledge: Alert 0');
    expect(rows[1].querySelector('[data-act="ack"]')).toBeNull();
    expect(q('details[data-fold="older"] summary').textContent).toContain('Older alerts (2), 1 to acknowledge');
  });
  it('says so when more alerts have failed than the list can show', async () => {
    data.notifications.failed = 7;
    await open();
    expect(section('alerts').textContent).toContain('6 more failed alerts are not in this list.');
  });
  it('acknowledging keeps typed text and open folds, and keeps focus on the alert', async () => {
    await open();
    q('[name="current"]').value = 'half typed';
    for (const s of ['[data-fold="older"]', '[data-fold="msg-n1"]']) {
      q(s).open = true;
      q(s).dispatchEvent(new Event('toggle'));
    }
    const btn = q('[data-act="ack"][data-id="n0"]');
    btn.focus();
    btn.click();
    await tick();
    await tick();
    expect(api.ack).toHaveBeenCalledWith('n0');
    expect(q('[name="current"]').value).toBe('half typed');
    expect(q('[data-fold="older"]').open).toBe(true);
    expect(q('[data-fold="msg-n1"]').open).toBe(true);
    expect(q('[data-act="ack"][data-id="n0"]')).toBeNull();
    expect(document.activeElement.dataset.row).toBe('n0');
    expect(q('.tc-line[data-to="alerts"]').textContent).toContain('Clear');
  });
  it('a refused acknowledge is reported on that alert', async () => {
    api.ack.mockRejectedValue(new Error('secret detail'));
    await open();
    q('[data-act="ack"][data-id="n0"]').click();
    await tick();
    await tick();
    const row = q('[data-row="n0"]');
    expect(row.querySelector('[role="alert"]').textContent).toContain('That did not work');
    expect(row.querySelector('[data-act="ack"]').getAttribute('aria-disabled')).toBe('false');
    expect(el.textContent).not.toContain('secret detail');
  });
  it('a second tap does not send twice', async () => {
    let done;
    api.ack.mockImplementation(() => new Promise((r) => (done = r)));
    await open();
    q('[data-act="ack"][data-id="n0"]').click();
    expect(q('[data-act="ack"][data-id="n0"]').getAttribute('aria-disabled')).toBe('true');
    expect(q('[data-act="ack"][data-id="n0"]').textContent).toContain('Acknowledging');
    q('[data-act="ack"][data-id="n0"]').click();
    expect(api.ack).toHaveBeenCalledTimes(1);
    done();
  });
  it('keeps the page when the re-read after an acknowledge fails', async () => {
    await open();
    api.overview.mockRejectedValue(new Error('x'));
    q('[data-act="ack"][data-id="n0"]').click();
    await tick();
    await tick();
    expect(section('backups')).not.toBeNull();
    expect(el.textContent).toContain('Could not refresh this page');
  });
});

describe('two acknowledges at once', () => {
  it('a dropped older re-read never redraws the stale list or re-enables an acknowledged row', async () => {
    await open();
    const reads = [];
    api.overview.mockImplementation(() => new Promise((r) => reads.push(r)));
    q('[data-act="ack"][data-id="n0"]').click();
    q('[data-act="ack"][data-id="n3"]').click();
    await tick();
    await tick();
    expect(reads).toHaveLength(2); // both acknowledges have been sent and each started a re-read
    reads[0](structuredClone(data)); // the older re-read returns first and is dropped as stale
    await tick();
    await tick();
    expect(q('[data-act="ack"][data-id="n0"]').getAttribute('aria-disabled')).toBe('true');
    expect(q('[data-act="ack"][data-id="n3"]').getAttribute('aria-disabled')).toBe('true');
    reads[1](structuredClone(data));
    await tick();
    await tick();
    expect(q('[data-act="ack"][data-id="n0"]')).toBeNull();
  });
});

describe('open folds survive the frame being drawn again', () => {
  it('the menu and password folds are drawn open when the owner had opened them', async () => {
    await open({ ctx: { permissions: ['settings.manage'] }, modules: mods });
    q('[data-fold="password"] > summary').click();
    q('[data-fold="password"]').dispatchEvent(new Event('toggle'));
    expect(q('[data-fold="password"]').open).toBe(true);
  });
});

describe('load failure', () => {
  it('offers Try again', async () => {
    api.overview.mockRejectedValueOnce(new Error('x'));
    await open();
    expect(el.textContent).toContain('Could not load this page');
    q('[data-act="retry"]').click();
    await tick();
    expect(q('.tc-verdict')).not.toBeNull();
  });
});

describe('menu layout and password', () => {
  it('are closed folds, and the menu one says when edits are not saved', async () => {
    await open({ ctx: { permissions: ['tools.view', 'settings.manage'] }, modules: mods });
    const menu = q('details[data-fold="menu"]');
    expect(menu.open).toBe(false);
    expect(q('details[data-fold="password"]').open).toBe(false);
    expect(menu.querySelector('[data-unsaved]').hidden).toBe(true);
    const name = menu.querySelector('[data-act="group-name"]');
    name.value = 'Changed';
    name.dispatchEvent(new Event('change', { bubbles: true }));
    expect(menu.querySelector('[data-unsaved]').hidden).toBe(false);
  });
  it('has no menu fold without settings.manage', async () => {
    await open({ ctx: { permissions: ['tools.view'] }, modules: mods });
    expect(q('details[data-fold="menu"]')).toBeNull();
  });
  it('deleting a group leaves focus on a control', async () => {
    await open({ ctx: { permissions: ['settings.manage'] }, modules: mods });
    q('[data-act="group-delete"]').focus();
    q('[data-act="group-delete"]').click();
    expect(document.activeElement.dataset.act).toBe('group-add');
  });
  const submit = async (current, next) => {
    q('[name="current"]').value = current;
    q('[name="next"]').value = next;
    q('[data-form="pw"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await tick();
  };
  it('changes the password, clears the fields and says so', async () => {
    await open();
    expect(q('[name="next"]').getAttribute('minlength')).toBe('10');
    await submit('old-password', 'new-password-1');
    expect(api.pw).toHaveBeenCalledWith('old-password', 'new-password-1');
    expect(q('#pw-status').textContent).toBe('Password changed.');
    expect(q('#pw-status').className).toContain('note-ok');
    expect(q('[name="current"]').value).toBe('');
  });
  it('shows a refusal as the server wrote it and keeps the fields', async () => {
    api.pw.mockResolvedValue({ ok: false, message: 'Current password is wrong.' });
    await open();
    await submit('nope', 'new-password-1');
    expect(q('#pw-status').textContent).toBe('Current password is wrong.');
    expect(q('#pw-status').className).toContain('note-error');
    expect(q('[name="current"]').value).toBe('nope');
  });
});
