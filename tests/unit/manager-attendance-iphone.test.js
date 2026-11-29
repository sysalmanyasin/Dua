// @vitest-environment jsdom
// The owner's iPhone card (Phase 3): wording rules, the QR picture, and the setup-code flow. The database is mocked; its rules are tested in
// supabase/tests/1406_app_ios_attendance_test.sql.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FIRST_NAME,
  codeBlocker,
  countdownText,
  enrolErrorText,
  enrolUrl,
  iosFacts,
  iosIssues,
  iosRows,
  iosStatusInfo,
  iosSummary,
  journalLine,
  needsLook,
  qrSvg,
  svgDataUri,
  validateDistances,
} from '../../js/modules/manager/domain/attendanceIphone.js';
import { attentionCount, phoneSummary } from '../../js/modules/manager/domain/attendance.js';

const NOW = Date.parse('2026-11-28T10:00:00Z');
const iso = (msFromNow) => new Date(NOW + msFromNow).toISOString();
const person = (o = {}) => ({
  staff_id: 's1',
  name: 'Ayesha Khan',
  has_login: true,
  can_check_in: true,
  status: 'not_set_up',
  device: null,
  enrolment: null,
  android_active: false,
  rejects_7d: 0,
  issues: [],
  ...o,
});

describe('iPhone wording and rules', () => {
  it('words every setup state and marks only working as fully green', () => {
    expect(iosStatusInfo('working')).toMatchObject({ text: 'Working', tone: 'ok' });
    expect(iosStatusInfo('confirmed').text).toMatch(/confirmed by the employee/);
    expect(iosStatusInfo('tested').tone).toBe('warn');
    expect(iosStatusInfo('set_up').text).toMatch(/not tested/);
    expect(iosStatusInfo('nonsense').text).toBe('Not set up');
  });
  it('separates what the server saw from what the employee said', () => {
    const d = { active: true, test_ok_at: 'x', confirmed_at: 'y', first_event_at: 'z' };
    const facts = iosFacts({ device: d });
    expect(facts.join('|')).toMatch(/Tested at the pharmacy \(verified\)/);
    expect(facts.join('|')).toMatch(/confirmed \(the employee’s word\)/);
    expect(facts.join('|')).toMatch(/Real events received \(verified\)/);
    expect(iosFacts({ device: { active: false, test_ok_at: 'x' } })).toEqual([]);
  });
  it('stops asking for a test once real events prove the setup', () => {
    const issues = ['not_tested', 'not_confirmed', 'key_refused'];
    expect(iosIssues(person({ status: 'set_up', issues })).map((i) => i.code)).toEqual(issues);
    expect(iosIssues(person({ status: 'working', issues })).map((i) => i.code)).toEqual(['key_refused']);
    expect(iosIssues(person({ issues: ['unknown_code'] }))).toEqual([]);
  });
  it('explains why a code cannot be made, and only then', () => {
    expect(codeBlocker(person({ issues: ['needs_login'] }))).toMatch(/login first/);
    expect(codeBlocker(person({ issues: ['needs_check_in_right'] }))).toMatch(/check-in right/);
    expect(codeBlocker(person({ issues: ['not_tested'] }))).toBeNull();
    expect(codeBlocker(person())).toBeNull();
  });
  it('flags people that need a look but not someone still within the code time', () => {
    expect(needsLook(person({ status: 'waiting', enrolment: { state: 'open' } }))).toBe(false);
    for (const code of ['key_refused', 'code_expired', 'not_tested', 'no_events_7d'])
      expect(needsLook(person({ issues: [code] }))).toBe(true);
  });
  it('sorts people needing a look first, then by how far setup got, then by name', () => {
    const rows = iosRows(
      {
        people: [
          person({ staff_id: 'a', name: 'Zed', status: 'working' }),
          person({ staff_id: 'b', name: 'Bea', status: 'tested', issues: ['no_events_7d'] }),
          person({ staff_id: 'c', name: 'Abe', status: 'working' }),
          person({ staff_id: 'd', name: 'Cat', status: 'not_set_up', issues: ['needs_login'] }),
          person({ staff_id: 'e', name: 'Dan', status: 'waiting' }),
        ],
      },
      NOW,
    );
    expect(rows.map((r) => r.staff_id)).toEqual(['b', 'e', 'c', 'a', 'd']);
    expect(rows.find((r) => r.staff_id === 'd').blocker).toMatch(/login/);
  });
  it('summarises in one line', () => {
    const phones = {
      people: [
        person({ status: 'working', device: { active: true } }),
        person({ staff_id: 's2', status: 'waiting' }),
        person({ staff_id: 's3', status: 'set_up', device: { active: true }, issues: ['not_tested'] }),
      ],
    };
    expect(iosSummary(phones)).toBe('2 iPhones set up · 1 waiting for the phone · 1 needs a look');
    expect(iosSummary({ people: [] })).toBe('0 iPhones set up · none need a look');
    expect(iosSummary(null)).toBe('0 iPhones set up · none need a look');
  });
  it('counts the code time down and says when it has run out', () => {
    expect(countdownText(iso(65000), NOW)).toBe('1:05');
    expect(countdownText(iso(5000), NOW)).toBe('0:05');
    expect(countdownText(iso(0), NOW)).toBe('expired');
    expect(countdownText(iso(-1000), NOW)).toBe('expired');
    expect(countdownText(undefined, NOW)).toBe('expired');
  });
  it('puts the code after the # so it is never sent to a server', () => {
    expect(enrolUrl('https://dua.example/', 'abc123')).toBe('https://dua.example/enrol.html#t=abc123');
  });
  it('takes a first name for the owner’s sentences', () => {
    expect(FIRST_NAME('Ayesha Khan')).toBe('Ayesha');
    expect(FIRST_NAME('  ')).toBe('the employee');
    expect(FIRST_NAME(null)).toBe('the employee');
  });
  it('words database errors in plain language', () => {
    expect(enrolErrorText(new Error('no_login'))).toMatch(/no Dua login/);
    expect(enrolErrorText(new Error('login_disabled'))).toMatch(/switched off/);
    expect(enrolErrorText(new Error('no_check_in_right'))).toMatch(/check-in right/);
    expect(enrolErrorText(new Error('already_has_phone'))).toMatch(/Replace phone/);
    expect(enrolErrorText(new Error('unknown device'))).toMatch(/no longer active/);
    expect(enrolErrorText(new Error('not allowed'))).toMatch(/authenticator/);
    expect(enrolErrorText(new Error('something odd'))).toBe('something odd');
    expect(enrolErrorText(null)).toMatch(/did not work/);
  });
  it('keeps the distances inside 0 to 500 whole metres', () => {
    expect(validateDistances(100, 50)).toBeNull();
    expect(validateDistances(0, 500)).toBeNull();
    for (const [a, b] of [
      [-1, 50],
      [100, 501],
      [1.5, 50],
      [NaN, 50],
    ])
      expect(validateDistances(a, b)).toMatch(/0 to 500/);
  });
  it('words a journal line, including a missing accuracy', () => {
    expect(journalLine({ kind: 'in', outcome: 'accepted', event_at: 't', distance_m: 42.4, accuracy_m: 20 })).toMatchObject({
      label: 'Arrival recorded',
      detail: '42 m from the place · accuracy about 20 m',
      tone: 'ok',
    });
    const l = journalLine({ kind: 'out', outcome: 'rejected', reason: 'still_inside', distance_m: 10 });
    expect(l).toMatchObject({ label: 'Leaving refused', tone: 'warn' });
    expect(l.detail).toBe('still too close to the place · 10 m from the place · no accuracy sent');
    expect(journalLine({ kind: 'in', outcome: 'ignored', reason: 'already_in' }).tone).toBe('plain');
    expect(journalLine(null).label).toBe('Arrival unknown');
  });
});

describe('the who-is-at-work list and iPhones', () => {
  it('describes an iPhone by its setup and activity, never as "no report" or "gone quiet"', () => {
    const s = phoneSummary({ platform: 'ios_shortcuts', setup: 'working', last_event_at: iso(-3600000) }, NOW);
    expect(s).toMatchObject({ tone: 'ok', text: 'iPhone · working' });
    expect(s.note).toMatch(/^Last activity/);
    expect(phoneSummary({ platform: 'ios_shortcuts', setup: 'set_up', last_event_at: null }, NOW)).toEqual({
      tone: 'warn',
      text: 'iPhone · set up, not tested',
      note: 'No activity yet',
    });
    expect(phoneSummary({ platform: 'ios_shortcuts', setup: 'tested' }, NOW).text).toMatch(/not confirmed/);
  });
  it('does not count an iPhone as "not tracking"', () => {
    expect(attentionCount({ people: [{ phone: { platform: 'ios_shortcuts', setup: 'set_up' } }] })).toBe(0);
  });
});

describe('the QR picture', () => {
  // The vendored file is a classic browser script (it defines a global), so run it the way a browser does.
  const sandbox = {};
  vm.runInNewContext(readFileSync('vendor/qrcode-generator-1.4.4.js', 'utf8') + '\nthis.qrcode = qrcode;', sandbox);
  const qrcode = sandbox.qrcode;
  const make = (text) => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    return q;
  };
  it('draws exactly the dark squares of the real library, with a quiet border', () => {
    const q = make('https://dua.example/enrol.html#t=' + 'a'.repeat(64));
    const n = q.getModuleCount();
    const svg = qrSvg((r, c) => q.isDark(r, c), n);
    expect(svg).toContain(`viewBox="0 0 ${n + 8} ${n + 8}"`);
    expect(svg).toContain('fill="#fff"');
    // Rebuild the dark squares from the path and compare with the library, square by square.
    const d = /<path fill="#000" d="([^"]*)"/.exec(svg)[1];
    const seen = new Set();
    for (const m of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      for (let i = 0; i < Number(m[3]); i++) seen.add(`${Number(m[2]) - 4},${Number(m[1]) + i - 4}`);
    }
    let dark = 0;
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) {
        if (q.isDark(r, c)) dark++;
        expect(seen.has(`${r},${c}`)).toBe(q.isDark(r, c));
      }
    expect(seen.size).toBe(dark);
  });
  it('is a data: picture the page policy allows and holds no script', () => {
    const svg = qrSvg(() => true, 3);
    expect(svgDataUri(svg).startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(svg).not.toMatch(/<script|onload|href/i);
  });
});

// ── the card on the page ──
const api = {
  today: vi.fn(),
  myHistory: vi.fn(),
  summary: vi.fn(),
  checkIn: vi.fn(),
  list: vi.fn(),
  setup: vi.fn(),
  saveSite: vi.fn(),
  setConfig: vi.fn(),
  setStable: vi.fn(),
  setAuto: vi.fn(),
  health: vi.fn(),
  gaps: vi.fn(),
  phones: vi.fn(),
  enrolCreate: vi.fn(),
  enrolCancel: vi.fn(),
  deviceRevoke: vi.fn(),
  setIos: vi.fn(),
  journal: vi.fn(),
  enrolPageReady: vi.fn(),
  autoSupported: vi.fn(),
  autoStatus: vi.fn(),
  syncPlaces: vi.fn(),
  askBackgroundLocation: vi.fn(),
  openBatterySettings: vi.fn(),
  openAppSettings: vi.fn(),
  insideApp: vi.fn(),
  currentLocation: vi.fn(),
  locationProblem: vi.fn(() => 'Location is switched off for Dua.'),
};
vi.mock('../../js/modules/manager/data/attendanceApi.js', () => api);
vi.mock('../../js/shared/qr.js', () => ({ qrMatrix: vi.fn(async () => ({ count: 21, isDark: (r, c) => (r + c) % 2 === 0 })) }));

HTMLDialogElement.prototype.showModal ??= function () {
  this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close ??= function () {
  this.removeAttribute('open');
  this.dispatchEvent(new Event('close'));
};

const tick = (ms = 15) => new Promise((r) => setTimeout(r, ms));
const soon = (ms) => new Date(Date.now() + ms).toISOString();
const OWNER = ['attendance.view_all', 'attendance.manage'];
let el;
async function open(permissions = OWNER) {
  const { mount } = await import('../../js/modules/manager/ui/attendance.js');
  await mount(el, { ctx: { permissions } });
  await tick();
  // the iPhone list lives on the Devices tab
  el.querySelector('[data-act="tab"][data-tab="devices"]')?.click();
  await tick();
}
const phones = (people) => ({ auto_enabled: true, ios_arrive_margin_m: 100, ios_leave_min_m: 50, people });
const answerReason = async (text) => {
  const ask = [...document.querySelectorAll('dialog')].pop();
  ask.querySelector('#reason').value = text;
  ask.querySelector('[data-ok]').click();
  await tick();
};

beforeEach(() => {
  el = document.createElement('div');
  document.body.append(el);
  Object.values(api).forEach((f) => f.mockReset?.());
  api.locationProblem.mockImplementation(() => 'x');
  api.today.mockResolvedValue({ state: 'out', has_place: true, events: [] });
  api.list.mockResolvedValue([]);
  api.myHistory.mockResolvedValue({ days: [], events: [] });
  api.summary.mockResolvedValue({ rows: [] });
  api.health.mockResolvedValue({ auto_enabled: true, people: [] });
  api.gaps.mockResolvedValue([]);
  api.setup.mockResolvedValue({ config: { max_accuracy_m: 100, require_app: true, stable_seconds: 120 }, sites: [] });
  api.enrolPageReady.mockReturnValue(true);
  api.phones.mockResolvedValue(phones([person()]));
});
afterEach(() => {
  el.remove();
  document.querySelectorAll('dialog').forEach((d) => d.remove());
});

describe('iPhone card', () => {
  it('shows nothing when the list cannot be read, and the rest of the page still works', async () => {
    api.phones.mockRejectedValue(new Error('offline'));
    await open();
    expect(el.querySelector('#at-ios')).toBeNull();
    expect(el.textContent).toMatch(/iPhone list could not be read/);
    el.querySelector('[data-act="tab"][data-tab="today"]').click();
    await tick();
    expect(el.textContent).toMatch(/Who is at work/);
  });
  it('is hidden from a person with neither the view nor the manage right', async () => {
    await open(['attendance.check_in']);
    expect(api.phones).not.toHaveBeenCalled();
    expect(el.querySelector('#at-ios')).toBeNull();
  });
  it('lists people, says what Dua cannot know, and disables codes while the setup page is not published', async () => {
    api.enrolPageReady.mockReturnValue(false);
    await open();
    const card = el.querySelector('#at-ios');
    expect(card.textContent).toMatch(/cannot see/);
    expect(card.textContent).toMatch(/not published yet/);
    expect(card.querySelector('[data-act="ios-make"]').disabled).toBe(true);
  });
  it('gives a person with no login a reason instead of a button', async () => {
    api.phones.mockResolvedValue(phones([person({ has_login: false, issues: ['needs_login'] })]));
    await open();
    const card = el.querySelector('#at-ios');
    expect(card.querySelector('[data-act="ios-make"]')).toBeNull();
    expect(card.textContent).toMatch(/Needs a Dua login first/);
  });
  it('gives a view-only person the list without any buttons', async () => {
    api.phones.mockResolvedValue(phones([person({ status: 'working', device: { id: 'd1', active: true } })]));
    await open(['attendance.view_all']);
    const card = el.querySelector('#at-ios');
    expect(card.textContent).toMatch(/Ayesha Khan/);
    expect(card.querySelector('button')).toBeNull();
  });

  it('makes a code: asks why, sends the key, shows the QR and keeps the code out of the page', async () => {
    api.enrolCreate.mockResolvedValue({
      data: { ok: true, enrolment_id: 'e1', token: 'TOKEN-ONCE', expires_at: soon(15 * 60000) },
      error: null,
    });
    await open();
    el.querySelector('[data-act="ios-make"]').click();
    await tick();
    await answerReason('new starter');
    await tick();
    expect(api.enrolCreate).toHaveBeenCalledTimes(1);
    const [staff, replace, reason, key] = api.enrolCreate.mock.calls[0];
    expect([staff, replace, reason]).toEqual(['s1', false, 'new starter']);
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    const dlg = [...document.querySelectorAll('dialog')].pop();
    const img = dlg.querySelector('#ios-qr img');
    expect(img.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
    expect(decodeURIComponent(img.getAttribute('src'))).toContain('<svg');
    expect(dlg.textContent).toMatch(/Ayesha/);
    expect(dlg.querySelector('#ios-left').textContent).toMatch(/^1[45]:\d\d$/);
    // the code is not written anywhere on the page, in storage or in the address bar
    expect(el.innerHTML).not.toContain('TOKEN-ONCE');
    expect(JSON.stringify({ ...localStorage })).not.toContain('TOKEN-ONCE');
    expect(location.href).not.toContain('TOKEN-ONCE');
    dlg.querySelector('[data-close]').click();
    await tick();
    expect(api.phones.mock.calls.length).toBeGreaterThan(1); // the list is read again on close
  });
  it('copies the link on request', async () => {
    api.enrolCreate.mockResolvedValue({ data: { enrolment_id: 'e1', token: 'TOK', expires_at: soon(900000) }, error: null });
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await open();
    el.querySelector('[data-act="ios-make"]').click();
    await tick();
    await answerReason('new starter');
    await tick();
    [...document.querySelectorAll('dialog')].pop().querySelector('[data-copy]').click();
    await tick();
    expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\/enrol\.html#t=TOK$/));
  });
  it('cancels from inside the code dialog with a fixed reason', async () => {
    api.enrolCreate.mockResolvedValue({ data: { enrolment_id: 'e1', token: 'TOK', expires_at: soon(900000) }, error: null });
    api.enrolCancel.mockResolvedValue({ data: { ok: true }, error: null });
    await open();
    el.querySelector('[data-act="ios-make"]').click();
    await tick();
    await answerReason('new starter');
    await tick();
    const dlg = [...document.querySelectorAll('dialog')].pop();
    dlg.querySelector('[data-cancel-code]').click();
    await tick();
    expect(api.enrolCancel).toHaveBeenCalledWith('e1', 'cancelled by the owner', expect.stringMatching(/^[0-9a-f-]{36}$/));
    expect(dlg.querySelector('#ios-qr')).toBeNull();
    expect(dlg.textContent).toMatch(/cancelled/);
  });
  it('tells the owner when the phone has been set up (found by polling)', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      api.enrolCreate.mockResolvedValue({ data: { enrolment_id: 'e1', token: 'TOK', expires_at: soon(900000) }, error: null });
      await open();
      el.querySelector('[data-act="ios-make"]').click();
      await tick();
      await answerReason('new starter');
      await tick();
      api.phones.mockResolvedValue(phones([person({ status: 'set_up', enrolment: { id: 'e1', state: 'used' } })]));
      vi.advanceTimersByTime(5100);
      await tick();
      const dlg = [...document.querySelectorAll('dialog')].pop();
      expect(dlg.textContent).toMatch(/has been set up/);
      expect(dlg.querySelector('#ios-qr')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it('shows the database’s reason when a code cannot be made', async () => {
    api.enrolCreate.mockResolvedValue({ data: null, error: new Error('no_check_in_right') });
    await open();
    el.querySelector('[data-act="ios-make"]').click();
    await tick();
    await answerReason('new starter');
    await tick();
    expect(document.querySelector('.toast-error')?.textContent).toMatch(/check-in right/);
    expect(document.querySelector('#ios-qr')).toBeNull();
  });
  it('replaces a phone with replace = true', async () => {
    api.phones.mockResolvedValue(phones([person({ status: 'working', device: { id: 'd1', active: true } })]));
    api.enrolCreate.mockResolvedValue({ data: { enrolment_id: 'e2', token: 'T2', expires_at: soon(900000) }, error: null });
    await open();
    expect(el.querySelector('[data-act="ios-make"]')).toBeNull();
    el.querySelector('[data-act="ios-replace"]').click();
    await tick();
    await answerReason('lost phone');
    await tick();
    expect(api.enrolCreate.mock.calls[0].slice(0, 3)).toEqual(['s1', true, 'lost phone']);
  });
  it('revokes a phone with a reason and the device id', async () => {
    api.phones.mockResolvedValue(phones([person({ status: 'working', device: { id: 'd1', active: true } })]));
    api.deviceRevoke.mockResolvedValue({ data: { ok: true }, error: null });
    await open();
    el.querySelector('[data-act="ios-revoke"]').click();
    await tick();
    await answerReason('phone lost');
    await tick();
    expect(api.deviceRevoke).toHaveBeenCalledWith('d1', 'phone lost', expect.stringMatching(/^[0-9a-f-]{36}$/));
  });
  it('cancels an open code from the list', async () => {
    api.phones.mockResolvedValue(
      phones([person({ status: 'waiting', enrolment: { id: 'e9', state: 'open', created_at: soon(-60000), expires_at: soon(840000) } })]),
    );
    api.enrolCancel.mockResolvedValue({ data: { ok: true }, error: null });
    await open();
    expect(el.querySelector('[data-act="ios-make"]').textContent).toMatch(/new code/);
    el.querySelector('[data-act="ios-cancel"]').click();
    await tick();
    [...document.querySelectorAll('dialog')].pop().querySelector('[data-ok]').click();
    await tick();
    expect(api.enrolCancel).toHaveBeenCalledWith('e9', 'cancelled by the owner', expect.any(String));
  });
  it('shows a phone’s journal', async () => {
    api.phones.mockResolvedValue(phones([person({ status: 'working', device: { id: 'd1', active: true } })]));
    api.journal.mockResolvedValue([
      { event_id: 'x', kind: 'in', event_at: soon(-3600000), outcome: 'accepted', distance_m: 12, accuracy_m: null },
      { event_id: 'y', kind: 'out', event_at: soon(-60000), outcome: 'rejected', reason: 'still_inside', distance_m: 5 },
    ]);
    await open();
    el.querySelector('[data-act="ios-journal"]').click();
    await tick();
    expect(api.journal).toHaveBeenCalledWith('d1', 20);
    const dlg = [...document.querySelectorAll('dialog')].pop();
    expect(dlg.textContent).toMatch(/Arrival recorded/);
    expect(dlg.textContent).toMatch(/Leaving refused/);
    expect(dlg.textContent).toMatch(/no accuracy sent/);
  });
  it('saves the two distances after checking them and asking why', async () => {
    api.setIos.mockResolvedValue({ data: { ok: true }, error: null });
    await open();
    el.querySelector('#ios-arrive').value = '600';
    el.querySelector('[data-act="ios-save"]').click();
    await tick();
    expect(el.querySelector('#ios-err').hidden).toBe(false);
    expect(api.setIos).not.toHaveBeenCalled();
    el.querySelector('#ios-arrive').value = '120';
    el.querySelector('#ios-leave').value = '40';
    el.querySelector('[data-act="ios-save"]').click();
    await tick();
    await answerReason('wider shop frontage');
    await tick();
    expect(api.setIos).toHaveBeenCalledWith(120, 40, 'wider shop frontage', expect.stringMatching(/^[0-9a-f-]{36}$/));
  });
});
