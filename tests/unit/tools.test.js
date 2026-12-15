// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ageText,
  alertDetail,
  alertText,
  splitAlerts,
  backupStatus,
  canAck,
  drillStatus,
  feedStatus,
  notificationState,
} from '../../js/modules/tools/domain/tools.js';
import { alertLabel } from '../../js/shared/alerts.js';
import tools from '../../js/modules/tools/manifest.js';
import { MODULE_IDS } from '../../js/modules/index.js';

const now = new Date('2026-11-12T12:00:00Z');
const ago = (h) => new Date(now - h * 36e5).toISOString();

describe('time wording', () => {
  it('speaks plainly', () => {
    expect(ageText(null, now)).toBe('never');
    expect(ageText(ago(0.01), now)).toBe('just now');
    expect(ageText(ago(0.5), now)).toBe('30 min ago');
    expect(ageText(ago(5), now)).toBe('5 h ago');
    expect(ageText(ago(72), now)).toBe('3 d ago');
  });
});

describe('backup health', () => {
  it('is calm when recent and failing when late or failed', () => {
    expect(backupStatus({ last_ok_daily: ago(18) }, now).tone).toBe('good');
    expect(backupStatus({ last_ok_daily: ago(31) }, now).tone).toBe('bad');
    expect(backupStatus({ last_ok_daily: ago(18), last_failed: ago(1) }, now).tone).toBe('bad');
    expect(backupStatus({ last_ok_daily: ago(30), last_failed: ago(40) }, now).tone).toBe('good');
  });
  it('says plainly when nothing has run', () => {
    expect(backupStatus({}, now)).toMatchObject({ tone: 'warn', text: 'No backup has run yet' });
    expect(backupStatus({ last_failed: ago(2) }, now).tone).toBe('bad');
    expect(backupStatus(null, now).tone).toBe('warn');
  });
  it('flags a restore test that never happened or is overdue', () => {
    expect(drillStatus({}, now).tone).toBe('warn');
    expect(drillStatus({ last_drill_ok: ago(24 * 30) }, now).tone).toBe('good');
    expect(drillStatus({ last_drill_ok: ago(24 * 120) }, now).text).toMatch(/overdue/);
  });
});

describe('feed health', () => {
  it('follows the three-hour rule', () => {
    expect(feedStatus({ last_ok: ago(1) }, now).tone).toBe('good');
    expect(feedStatus({ last_ok: ago(4) }, now).tone).toBe('bad');
    expect(feedStatus({}, now).tone).toBe('warn');
  });
});

describe('alerts', () => {
  it('describes delivery honestly', () => {
    expect(notificationState({ status: 'sent' })).toBe('Delivered');
    expect(notificationState({ status: 'failed', attempts: 2 })).toBe('Retrying');
    expect(notificationState({ status: 'failed', attempts: 5 })).toBe('Could not be delivered');
    expect(notificationState({ status: 'pending' })).toBe('Waiting to send');
    expect(notificationState({ status: 'failed', acked_at: 'x' })).toBe('Acknowledged');
  });
  it('lets only open problems be acknowledged', () => {
    expect(canAck({ status: 'failed' })).toBe(true);
    expect(canAck({ status: 'pending' })).toBe(true);
    expect(canAck({ status: 'sent' })).toBe(false);
    expect(canAck({ status: 'failed', acked_at: 'x' })).toBe(false);
  });
  it('names kinds, and unknown ones plainly', () => {
    expect(alertLabel('backup.failed')).toBe('The daily backup failed');
    expect(alertLabel('attendance.checked_in')).toBe('Someone arrived at work');
    expect(alertLabel('x.y')).toBe('Alert: x.y');
  });
});

describe('registration', () => {
  it('is owner only and listed', () => {
    expect(tools).toMatchObject({ id: 'tools', permission: 'tools.view', routes: [{ path: '/tools' }] });
    expect(MODULE_IDS).toContain('tools');
  });
});

describe('page', () => {
  const agoNow = (h) => new Date(Date.now() - h * 36e5).toISOString();
  const overview = {
    backups: {
      last_ok_daily: agoNow(18),
      last_failed: null,
      last_drill_ok: null,
      recent: [{ kind: 'daily', status: 'ok', day: '2026-11-11', size_bytes: 3145728, error: null, created_at: agoNow(18) }],
    },
    notifications: {
      failed: 1,
      unsent: 0,
      recent: [
        {
          id: 'n1',
          kind: 'backup.failed',
          status: 'failed',
          attempts: 5,
          last_error: 'ntfy answered 503',
          created_at: agoNow(2),
          acked_at: null,
        },
      ],
    },
    feed: { last_ok: agoNow(1), last_status: 'ok' },
  };
  beforeEach(() => {
    document.body.innerHTML = '<div id="p"></div>';
    globalThis.__ov = async () => overview;
    globalThis.__ack = vi.fn(async () => {});
    vi.resetModules();
    vi.doMock('../../js/modules/tools/data/api.js', () => ({
      toolsOverview: () => globalThis.__ov(),
      ackNotification: (id) => globalThis.__ack(id),
    }));
  });
  it('shows backups, feed and alerts, and acknowledges an alert', async () => {
    const { mount } = await import('../../js/modules/tools/ui/page.js');
    const el = document.getElementById('p');
    await mount(el);
    expect(el.textContent).toContain('Last good backup 18 h ago');
    expect(el.textContent).toContain('A restore test has never been recorded');
    expect(el.textContent).toContain('The daily backup failed');
    expect(el.textContent).toContain('Could not be delivered');
    el.querySelector('[data-act="ack"]').click();
    await new Promise((r) => setTimeout(r, 0));
    expect(globalThis.__ack).toHaveBeenCalledWith('n1');
  });
  it('shows the menu layout editor only to people who may manage settings, and keeps it when the page redraws', async () => {
    const menu = vi.fn();
    vi.doMock('../../js/modules/tools/ui/menuLayout.js', () => ({
      mountMenuLayout: (host) => {
        menu();
        host.textContent = 'EDITOR';
        return () => {};
      },
    }));
    const { mount } = await import('../../js/modules/tools/ui/page.js');
    const mods = [{ id: 'sales', title: 'Sales', routes: [] }];
    const plain = document.getElementById('p');
    await mount(plain, { ctx: { permissions: ['tools.view'] }, modules: mods });
    expect(plain.textContent).not.toContain('EDITOR');
    expect(menu).not.toHaveBeenCalled();
    document.body.innerHTML = '<div id="p"></div>';
    const el = document.getElementById('p');
    await mount(el, { ctx: { permissions: ['tools.view', 'settings.manage'] }, modules: mods });
    expect(el.textContent).toContain('EDITOR');
    el.querySelector('[data-act="ack"]').click();
    await new Promise((r) => setTimeout(r, 0));
    expect(el.textContent).toContain('EDITOR');
    expect(menu).toHaveBeenCalledTimes(1);
  });
  it('explains itself when the person is not allowed', async () => {
    globalThis.__ov = async () => null;
    const { mount } = await import('../../js/modules/tools/ui/page.js');
    const el = document.getElementById('p');
    await mount(el);
    expect(el.textContent).toContain('second factor');
  });
  it('shows the newest three alerts and folds the older ones away', async () => {
    const mk = (i) => ({
      id: `n${i}`,
      kind: 'closing.submitted',
      status: 'sent',
      attempts: 1,
      last_error: null,
      title: `Alert ${i}`,
      body: `Body ${i}`,
      created_at: agoNow(i + 1),
      acked_at: null,
    });
    globalThis.__ov = async () => ({ ...overview, notifications: { failed: 0, unsent: 0, recent: [0, 1, 2, 3, 4].map(mk) } });
    const { mount } = await import('../../js/modules/tools/ui/page.js');
    const el = document.getElementById('p');
    await mount(el);
    const older = el.querySelector('details.alerts-older');
    expect(older.querySelector('summary').textContent).toContain('Older alerts (2)');
    expect(older.open).toBe(false);
    const rows = [...el.querySelectorAll('section.card .row')].filter((r) => r.textContent.includes('Alert '));
    expect(rows).toHaveLength(5);
    expect(rows.filter((r) => !older.contains(r)).map((r) => r.querySelector('strong').textContent)).toEqual([
      'Alert 0',
      'Alert 1',
      'Alert 2',
    ]);
  });
  it('keeps the failure reason out of the list line', async () => {
    const { mount } = await import('../../js/modules/tools/ui/page.js');
    const el = document.getElementById('p');
    await mount(el);
    expect(el.querySelector('details.alert-body pre').textContent).toContain('Problem: ntfy answered 503');
    expect(el.querySelector('span.muted.small').textContent).not.toContain('503');
  });
  it('shows a plain error when loading fails', async () => {
    globalThis.__ov = async () => {
      throw new Error('boom');
    };
    const { mount } = await import('../../js/modules/tools/ui/page.js');
    const el = document.getElementById('p');
    await mount(el);
    expect(el.textContent).toContain('Could not load this page');
    expect(el.textContent).not.toContain('boom');
  });
});

describe('alert text', () => {
  it('shows the saved title and message when there is one', () => {
    const n = { kind: 'closing.corrected', title: 'Closing Corrected - Evening 2026-11-25', body: 'Revision 2\nNet cash: Rs. 100' };
    expect(alertText(n, alertLabel)).toEqual({ title: 'Closing Corrected - Evening 2026-11-25', body: 'Revision 2\nNet cash: Rs. 100' });
  });
  it('falls back to the short label for older alerts with no saved text', () => {
    expect(alertText({ kind: 'closing.submitted', title: null, body: null }, alertLabel)).toEqual({
      title: alertLabel('closing.submitted'),
      body: '',
    });
    expect(alertText({ kind: 'x.y', title: '  ', body: '  ' }, alertLabel)).toEqual({ title: 'Alert: x.y', body: '' });
  });
});

describe('alert list tidying', () => {
  const mk = (n) => Array.from({ length: n }, (_, i) => ({ id: `a${i}` }));
  it('shows the newest three and folds the rest', () => {
    const { shown, older } = splitAlerts(mk(7));
    expect(shown.map((x) => x.id)).toEqual(['a0', 'a1', 'a2']);
    expect(older).toHaveLength(4);
    expect(splitAlerts(mk(2))).toEqual({ shown: mk(2), older: [] });
    expect(splitAlerts(null)).toEqual({ shown: [], older: [] });
  });
  it('puts the message and the failure reason under one fold-out', () => {
    expect(alertDetail({ body: 'Net cash: Rs. 5', last_error: 'ntfy answered 429' })).toBe('Net cash: Rs. 5\n\nProblem: ntfy answered 429');
    expect(alertDetail({ body: null, last_error: null })).toBe('');
    expect(alertDetail({ body: 'x', last_error: '  ' })).toBe('x');
  });
});

describe('a failed restore test', () => {
  const t = new Date('2026-11-12T12:00:00Z');
  const h = (n) => new Date(t - n * 36e5).toISOString();
  const drill = (status, age) => ({ kind: 'restore_drill', status, created_at: h(age) });
  it('is never hidden behind an older good one', () => {
    const s = drillStatus({ last_drill_ok: h(24 * 30), recent: [drill('failed', 24), drill('ok', 24 * 30)] }, t);
    expect(s).toEqual({ tone: 'bad', text: 'The latest restore test failed (1 d ago)' });
  });
  it('is reported when no test has ever passed', () => {
    expect(drillStatus({ recent: [drill('failed', 48)] }, t).tone).toBe('bad');
  });
  it('is forgotten once a later test passes', () => {
    expect(drillStatus({ last_drill_ok: h(2), recent: [drill('ok', 2), drill('failed', 48)] }, t).tone).toBe('good');
  });
  it('is not confused with a failed daily backup', () => {
    expect(drillStatus({ last_drill_ok: h(48), recent: [{ kind: 'daily', status: 'failed', created_at: h(1) }] }, t).tone).toBe('good');
  });
});

describe('the restore-test window (known limitation)', () => {
  it('forgets a failed test once ten newer records push it out of what the server sends', () => {
    const t = new Date('2026-11-12T12:00:00Z');
    const h = (n) => new Date(t - n * 36e5).toISOString();
    const recent = Array.from({ length: 10 }, (_, i) => ({ kind: 'daily', status: 'ok', created_at: h(i + 1) }));
    expect(drillStatus({ last_drill_ok: h(24 * 40), recent }, t).tone).toBe('good');
  });
});
