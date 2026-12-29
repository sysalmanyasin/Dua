// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setWhatsAppProvider } from '../../js/modules/counter-counselling/domain/whatsapp.js';

// Characterisation of the five Counter Counselling screens: what they ask the data layer to do, for whom, and how often.
// They use the data-act / id hooks and the recorded api calls only, so they must stay green through the redesign (look and layout only).
// Invented data; the WhatsApp provider is a stub, so nothing real is ever opened or sent.

const srv = vi.hoisted(() => ({
  companies: [],
  apps: [],
  checkins: [],
  history: [],
  shares: [],
  calls: [],
  hold: {},
  slowIf: null,
}));

vi.mock('../../js/modules/counter-counselling/data/api.js', () => {
  const rec =
    (name, answer) =>
    async (...args) => {
      srv.calls.push([name, args]);
      if (srv.hold[name]) await srv.hold[name];
      const slow = srv.slowIf?.(name, args);
      if (slow) await slow;
      return answer(...args);
    };
  return {
    listCompanies: rec('listCompanies', () => srv.companies.map((c) => ({ ...c }))),
    listAppointments: rec('listAppointments', ({ month, from, to } = {}) =>
      srv.apps.filter(
        (a) => (!month || a.scheduled_month === month) && (!from || a.scheduled_date >= from) && (!to || a.scheduled_date <= to),
      ),
    ),
    listCheckins: rec('listCheckins', (ids) => srv.checkins.filter((c) => !ids || ids.includes(c.appointment_id))),
    listHistory: rec('listHistory', ({ appointmentIds } = {}) =>
      srv.history.filter((h) => !appointmentIds || appointmentIds.includes(h.appointment_id)),
    ),
    listScheduleShares: rec('listScheduleShares', (month) => srv.shares.filter((x) => x.detail?.month === month)),
    saveCompany: rec('saveCompany', () => true),
    createAppointment: rec('createAppointment', () => true),
    rescheduleAppointment: rec('rescheduleAppointment', () => true),
    cancelAppointment: rec('cancelAppointment', () => true),
    recordCheckin: rec('recordCheckin', () => true),
    markMissed: rec('markMissed', () => true),
    prepareReminders: rec('prepareReminders', () => true),
    markReminderSent: rec('markReminderSent', () => true),
    markScheduleShared: rec('markScheduleShared', () => true),
  };
});

HTMLDialogElement.prototype.showModal ??= function () {
  this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close ??= function () {
  this.removeAttribute('open');
  this.dispatchEvent(new Event('close'));
};

const VIEW = { permissions: ['counter_counselling.view'] };
const MANAGE = { permissions: ['counter_counselling.view', 'counter_counselling.manage'] };

const co = (id, name, active = true) => ({
  id,
  name,
  representative_name: `Rep ${name}`,
  whatsapp_number: `92300${id.slice(1).repeat(7)}`.slice(0, 12),
  active,
});
const ap = (id, company_id, date, shift, status = 'upcoming') => ({
  id,
  company_id,
  scheduled_date: date,
  scheduled_month: `${date.slice(0, 7)}-01`,
  shift,
  status,
});
const ck = (appointment_id, status, checked_in_at = null) => ({ appointment_id, status, checked_in_at });
const hist = (id, appointment_id, company_id, event_type, reminder_kind, reminder_for_date) => ({
  id,
  appointment_id,
  company_id,
  event_type,
  reminder_kind,
  reminder_for_date,
  created_at: '2026-12-18T04:00:00Z',
  detail: {},
});

function seed() {
  srv.calls = [];
  srv.hold = {};
  srv.slowIf = null;
  srv.companies = [co('c1', 'Alpha Pharma'), co('c2', 'Beta Health'), co('c3', 'Gamma Labs')];
  srv.apps = [
    ap('a1', 'c1', '2026-12-11', 'morning', 'completed'),
    ap('a2', 'c2', '2026-12-16', 'evening'), // past, never checked in: marked missed by migration 1602
    ap('a3', 'c1', '2026-12-18', 'morning'), // today
    ap('a4', 'c2', '2026-12-22', 'evening'),
    ap('a5', 'c1', '2026-12-24', 'morning', 'cancelled'),
    ap('a6', 'c2', '2026-12-18', 'evening'), // today, evening
  ];
  srv.checkins = [
    ck('a1', 'checked_in', '2026-12-11T08:10:00Z'),
    ck('a2', 'missed'),
    ck('a3', 'pending'),
    ck('a4', 'pending'),
    ck('a6', 'pending'),
  ];
  srv.history = [hist('h1', 'a3', 'c1', 'reminder_prepared', 'day_of_10am', '2026-12-18')];
  srv.shares = [];
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const flush = async () => {
  for (let i = 0; i < 6; i++) await tick();
};
const names = (calls) => calls.map((c) => c[0]);
const callsOf = (n) => srv.calls.filter((c) => c[0] === n);

async function open(screen, ctx = MANAGE) {
  const { mount } = await import(`../../js/modules/counter-counselling/ui/${screen}.js`);
  const el = document.createElement('div');
  document.body.append(el);
  await mount(el, { ctx });
  await flush();
  return el;
}
const q = (el, sel) => el.querySelector(sel);
const set = (el, sel, value, type = 'change') => {
  const n = q(el, sel);
  n.value = value;
  n.dispatchEvent(new Event(type, { bubbles: true }));
};
const stubProvider = () => {
  const delivered = [];
  setWhatsAppProvider({
    id: 'stub',
    mode: 'manual',
    prepare: ({ number, message }) => ({ number, message }),
    deliver: async (p) => {
      delivered.push(p);
      return { status: 'opened' };
    },
  });
  return delivered;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-18T07:50:00Z')); // Friday 18 Dec, 12:50 in Karachi
  document.body.innerHTML = '';
  seed();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setWhatsAppProvider(null);
});

describe('Upcoming', () => {
  it('a manager triggers prepareReminders once on open; a view-only user does not', async () => {
    await open('upcoming', MANAGE);
    expect(callsOf('prepareReminders')).toHaveLength(1);
    seed();
    await open('upcoming', VIEW);
    expect(names(srv.calls)).not.toContain('prepareReminders');
  });

  it('check in calls recordCheckin(id, key) and a second tap while busy sends one call', async () => {
    let release;
    const el = await open('upcoming');
    srv.hold.recordCheckin = new Promise((r) => (release = r));
    q(el, '[data-act="checkin"][data-id="a3"]').click();
    await tick();
    el.querySelectorAll('[data-act="checkin"]').forEach((b) => b.click());
    release();
    await flush();
    const calls = callsOf('recordCheckin');
    expect(calls).toHaveLength(1);
    expect(calls[0][1][0]).toBe('a3');
    expect(typeof calls[0][1][1]).toBe('string');
  });

  it("today's visit can be marked as missed, a coming one cannot", async () => {
    const el = await open('upcoming');
    expect(q(el, '[data-act="missed"][data-id="a4"]')).toBeNull();
    q(el, '[data-act="missed"][data-id="a3"]').click();
    await flush();
    expect(callsOf('markMissed')[0][1][0]).toBe('a3');
    expect(callsOf('recordCheckin')).toHaveLength(0);
  });

  it('a visit whose date has passed is not listed and offers no check-in', async () => {
    const el = await open('upcoming');
    expect(q(el, '[data-id="a2"]')).toBeNull();
    expect(el.textContent).not.toContain('Missed');
  });

  it('a view-only user sees the visits but no manage buttons', async () => {
    const el = await open('upcoming', VIEW);
    expect(el.textContent).toContain('Alpha Pharma');
    expect(el.querySelectorAll('[data-act]')).toHaveLength(0);
  });

  it('"I sent it" appears only after Open WhatsApp and calls markReminderSent(id, kind, key)', async () => {
    const delivered = stubProvider();
    vi.setSystemTime(new Date('2026-12-18T11:30:00Z')); // 16:30 in Karachi, the day before a7
    srv.apps.push(ap('a7', 'c1', '2026-12-19', 'morning'));
    srv.checkins.push(ck('a7', 'pending'));
    srv.history.push(hist('h7', 'a7', 'c1', 'reminder_prepared', 'prev_day_4pm', '2026-12-19'));
    const el = await open('upcoming');
    expect(q(el, '[data-act="sent"]')).toBeNull();
    q(el, '[data-act="open"][data-id="a7"][data-kind="prev_day_4pm"]').click();
    await flush();
    expect(delivered).toHaveLength(1);
    q(el, '[data-act="sent"][data-id="a7"][data-kind="prev_day_4pm"]').click();
    await flush();
    const c = callsOf('markReminderSent');
    expect(c).toHaveLength(1);
    expect(c[0][1].slice(0, 2)).toEqual(['a7', 'prev_day_4pm']);
  });

  it('the staff alert never offers a sent button', async () => {
    vi.setSystemTime(new Date('2026-12-18T13:30:00Z')); // 18:30 in Karachi, after the Evening alert time
    srv.history.push(hist('h2', 'a6', 'c2', 'reminder_prepared', 'checkin_6pm', '2026-12-18'));
    const el = await open('upcoming');
    expect(el.textContent).toContain('Staff alert');
    expect(q(el, '[data-kind="checkin_6pm"]')).toBeNull();
  });
});

describe('Upcoming layout', () => {
  it('opens with a one-line summary and the groups Today, Coming up in that order', async () => {
    const el = await open('upcoming');
    expect(q(el, '.cc-sum').textContent).toBe('3 upcoming visits: 2 today.');
    expect([...el.querySelectorAll('h2')].map((h) => h.textContent.trim())).toEqual(['Today (2)', 'Coming up (1)']);
  });

  it('groups what is coming by date with the weekday', async () => {
    const el = await open('upcoming');
    expect([...el.querySelectorAll('.cc-weekhead')].map((h) => h.textContent.trim())).toEqual(['Tuesday, 22 December 2026']);
  });

  it('gives each visit its state word', async () => {
    const el = await open('upcoming');
    expect(q(el, '.cc-today-list').textContent).toContain('Not checked in');
    expect(q(el, '.cc-coming').textContent).toContain('Upcoming');
  });

  it('shows a reminder only when it is due or already sent, with the real time and never the code', async () => {
    vi.setSystemTime(new Date('2026-12-18T11:30:00Z')); // 16:30 in Karachi
    srv.apps.push(ap('a7', 'c1', '2026-12-19', 'morning'));
    srv.checkins.push(ck('a7', 'pending'));
    srv.history.push(hist('h7', 'a7', 'c1', 'reminder_prepared', 'prev_day_4pm', '2026-12-19'));
    const el = await open('upcoming');
    expect(q(el, '.cc-coming').textContent).toContain('4 PM the day before');
    expect(q(el, '.cc-today-list').textContent).not.toContain('AM on the day');
    expect(el.textContent).not.toMatch(/day_of_10am|checkin_6pm|prev_day_4pm/);
  });

  it('a sent reminder says Sent and offers no button', async () => {
    srv.history.push(hist('h5', 'a3', 'c1', 'reminder_sent', 'day_of_10am', '2026-12-18'));
    const el = await open('upcoming');
    expect(q(el, '.cc-today-list').textContent).toContain('Sent');
    expect(q(el, '[data-act="open"]')).toBeNull();
  });

  it('the staff alert row shows its real time and says staff were alerted', async () => {
    vi.setSystemTime(new Date('2026-12-18T13:30:00Z'));
    srv.history.push(hist('h2', 'a6', 'c2', 'reminder_prepared', 'checkin_6pm', '2026-12-18'));
    const el = await open('upcoming');
    expect(el.textContent).toContain('6:00 PM');
    expect(el.textContent).toContain('Staff alerted');
  });

  it('says so when nothing is upcoming', async () => {
    srv.apps = [];
    srv.checkins = [];
    const el = await open('upcoming');
    expect(el.textContent).toContain('No upcoming visits.');
  });
});

describe('Calendar', () => {
  const monthAsks = () =>
    callsOf('listAppointments')
      .filter((c) => c[1][0].month)
      .map((c) => c[1][0]);
  const day = (el, date) => q(el, `[data-act="pick"][data-date="${date}"]`);
  const pins = (el, date) => day(el, date).querySelectorAll('.cc-pin');

  it('prev and next change the month asked for, including December to January', async () => {
    const el = await open('calendar', VIEW);
    expect(monthAsks()[0]).toEqual({ month: '2026-12-01' });
    q(el, '[data-act="next"]').click();
    await flush();
    expect(monthAsks().at(-1)).toEqual({ month: '2027-01-01' });
    q(el, '[data-act="prev"]').click();
    await flush();
    q(el, '[data-act="prev"]').click();
    await flush();
    expect(monthAsks().at(-1)).toEqual({ month: '2026-11-01' });
  });

  it('pick selects a day and Today returns to the current day', async () => {
    const el = await open('calendar', VIEW);
    q(el, '[data-act="pick"][data-date="2026-12-22"]').click();
    expect(el.textContent).toContain('Tuesday, 22 December 2026');
    expect(el.textContent).toContain('Beta Health');
    q(el, '[data-act="next"]').click();
    await flush();
    q(el, '[data-act="today"]').click();
    await flush();
    expect(el.textContent).toContain('Friday, 18 December 2026');
  });

  it('is a real table: column headers with scope, one cell per day holding one button, no role=grid', async () => {
    const el = await open('calendar', VIEW);
    expect(q(el, '[role="grid"]')).toBeNull();
    expect(el.querySelectorAll('table.cc-cal thead th[scope="col"]')).toHaveLength(7);
    expect([...el.querySelectorAll('thead th')].map((t) => t.textContent.trim())).toEqual([
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
    ]);
    expect(el.querySelectorAll('tbody tr')).toHaveLength(5);
    expect(el.querySelectorAll('tbody td > button.cc-day')).toHaveLength(35);
  });

  it('every day button names its date, its visits and their states for a screen reader', async () => {
    const el = await open('calendar', VIEW);
    expect(day(el, '2026-12-18').getAttribute('aria-label')).toBe(
      'Friday 18 December, 2 visits: Alpha Pharma Morning, Not checked in; Beta Health Evening, Not checked in',
    );
    expect(day(el, '2026-12-19').getAttribute('aria-label')).toBe('Saturday 19 December, no visits');
  });

  it('today is marked by more than colour and is separate from the picked day', async () => {
    const el = await open('calendar', VIEW);
    expect(day(el, '2026-12-18').getAttribute('aria-current')).toBe('date');
    expect(day(el, '2026-12-18').classList.contains('cc-today')).toBe(true);
    expect(day(el, '2026-12-18').getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('.cc-sheet').textContent).toContain('Today');
    q(el, '[data-act="pick"][data-date="2026-12-22"]').click();
    expect(day(el, '2026-12-22').getAttribute('aria-pressed')).toBe('true');
    expect(day(el, '2026-12-18').getAttribute('aria-pressed')).toBe('false');
    expect(day(el, '2026-12-18').getAttribute('aria-current')).toBe('date');
    expect(el.querySelector('.cc-sheet').textContent).not.toContain('Today');
  });

  it('shows a Sunday visit like any other day', async () => {
    srv.apps.push(ap('a7', 'c1', '2026-12-20', 'evening'));
    const el = await open('calendar', VIEW);
    expect(pins(el, '2026-12-20')).toHaveLength(1);
    expect(day(el, '2026-12-20').getAttribute('aria-label')).toContain('Sunday 20 December, 1 visit: Alpha Pharma Evening');
  });

  it('shows a visit from the neighbouring month on its grid day (1 January in the December grid)', async () => {
    srv.apps.push(ap('a8', 'c1', '2027-01-01', 'morning'));
    const el = await open('calendar', VIEW);
    expect(pins(el, '2027-01-01')).toHaveLength(1);
    expect(day(el, '2027-01-01').classList.contains('cc-out')).toBe(true);
  });

  it('a busy day shows two pins and the count of the rest, while the label and the sheet name all of them', async () => {
    srv.companies.push(co('c4', 'Nutri-Gen'), co('c5', 'Nutri-Plus'));
    srv.apps.push(
      ap('b1', 'c1', '2026-12-21', 'morning'),
      ap('b2', 'c4', '2026-12-21', 'morning'),
      ap('b3', 'c5', '2026-12-21', 'evening'),
    );
    const el = await open('calendar', VIEW);
    expect(pins(el, '2026-12-21')).toHaveLength(2);
    expect(day(el, '2026-12-21').textContent).toContain('+1');
    expect(day(el, '2026-12-21').getAttribute('aria-label')).toContain('3 visits: Alpha Pharma Morning');
    q(el, '[data-act="pick"][data-date="2026-12-21"]').click();
    const sheet = el.querySelector('.cc-sheet').textContent;
    for (const n of ['Alpha Pharma', 'Nutri-Gen', 'Nutri-Plus']) expect(sheet).toContain(n);
  });

  it('shows each visit state with its word in the sheet, and a cancelled visit struck through', async () => {
    const el = await open('calendar', VIEW);
    q(el, '[data-act="pick"][data-date="2026-12-11"]').click();
    expect(el.querySelector('.cc-sheet').textContent).toContain('Checked in');
    q(el, '[data-act="pick"][data-date="2026-12-16"]').click();
    expect(el.querySelector('.cc-sheet').textContent).toContain('Missed');
    q(el, '[data-act="pick"][data-date="2026-12-22"]').click();
    expect(el.querySelector('.cc-sheet').textContent).toContain('Upcoming');
    q(el, '[data-act="pick"][data-date="2026-12-24"]').click();
    expect(el.querySelector('.cc-sheet').textContent).toContain('Cancelled');
    expect(el.querySelector('.cc-sheet .cc-struck').textContent).toContain('Alpha Pharma');
    expect(pins(el, '2026-12-24')[0].classList.contains('cc-pin-cancelled')).toBe(true);
  });

  it('the month summary counts visits, shifts and visits not yet checked in', async () => {
    const el = await open('calendar', VIEW);
    expect(el.querySelector('.cc-sum').textContent).toBe('5 visits this month: 2 Morning, 3 Evening. 2 not checked in, 1 missed.');
  });

  it('shows the visits of the picked day with their company names in full', async () => {
    srv.companies.push(co('c6', 'Al-Rahim Wellness and International Pharmaceutical Distribution Company Limited'));
    srv.apps.push(ap('a9', 'c6', '2026-12-21', 'morning'));
    const el = await open('calendar', VIEW);
    q(el, '[data-act="pick"][data-date="2026-12-21"]').click();
    expect(el.querySelector('.cc-sheet').textContent).toContain(
      'Al-Rahim Wellness and International Pharmaceutical Distribution Company Limited',
    );
  });

  it('reads only: no write is made and the sheet offers no manage button, even for a manager', async () => {
    const el = await open('calendar', MANAGE);
    expect(el.querySelector('.cc-sheet [data-act]')).toBeNull();
    expect(names(srv.calls).filter((n) => /^(save|create|reschedule|cancel|record|prepare|mark)/.test(n))).toEqual([]);
  });
});

describe('Monthly Schedule', () => {
  const dlg = () => document.querySelector('dialog');
  const dq = (sel) => dlg().querySelector(sel);
  const dset = (sel, value, type = 'change') => {
    const n = dq(sel);
    n.value = value;
    n.dispatchEvent(new Event(type, { bubbles: true }));
  };
  const pickShift = (shift) => dq(`input[type="radio"][value="${shift}"]`).click();

  it('the summary counts visits, shifts and companies that still need a date', async () => {
    const el = await open('schedule');
    expect(q(el, '.cc-sum').textContent).toBe('5 visits in December 2026: 2 Morning, 3 Evening. 1 active company needs a date.');
  });

  it('Needs a date lists active companies with no live visit; Add date opens the dialog with that company chosen', async () => {
    const el = await open('schedule');
    const need = q(el, '.cc-need');
    expect(need.textContent).toContain('Gamma Labs');
    expect(need.textContent).not.toContain('Alpha Pharma');
    q(el, '[data-act="open-add"][data-company="c3"]').click();
    expect(dq('#cc-company').value).toBe('c3');
  });

  it('groups the visits by Monday week and writes the weekday on every row', async () => {
    const el = await open('schedule');
    const heads = [...el.querySelectorAll('.cc-weekhead')].map((h) => h.textContent.trim());
    expect(heads).toEqual(['Mon 7 Dec to Sun 13 Dec', 'Mon 14 Dec to Sun 20 Dec', 'Mon 21 Dec to Sun 27 Dec']);
    expect(el.querySelector('.cc-plan').textContent).toContain('Fri 11');
    expect(el.querySelector('.cc-plan').textContent).toContain('Checked in');
    expect(el.querySelector('.cc-plan').textContent).toContain('Cancelled');
  });

  it('only an upcoming visit can be changed, and only by a manager', async () => {
    const el = await open('schedule');
    expect(q(el, '[data-act="edit"][data-id="a4"]')).not.toBeNull();
    expect(q(el, '[data-act="edit"][data-id="a1"]')).toBeNull();
    expect(q(el, '[data-act="edit"][data-id="a5"]')).toBeNull();
  });

  it('Add a visit: an incomplete form is refused inside the dialog; a full one calls createAppointment(company, date, shift, key)', async () => {
    const el = await open('schedule');
    q(el, '[data-act="open-add"]').click();
    dq('[data-act="add"]').click();
    await flush();
    expect(callsOf('createAppointment')).toHaveLength(0);
    expect(dq('[role="alert"]').textContent).toContain('Choose a company, a date and a shift.');
    dset('#cc-company', 'c3');
    dset('#cc-date', '2026-12-29');
    expect(dq('[data-weekday]').textContent).toContain('Tuesday, 29 December 2026');
    pickShift('evening');
    dq('[data-act="add"]').click();
    await flush();
    const c = callsOf('createAppointment');
    expect(c).toHaveLength(1);
    expect(c[0][1].slice(0, 3)).toEqual(['c3', '2026-12-29', 'evening']);
    expect(dlg()).toBeNull();
  });

  it('Change visit: Save changes calls rescheduleAppointment(id, date, shift, key); an empty date keeps the date', async () => {
    const el = await open('schedule');
    q(el, '[data-act="edit"][data-id="a4"]').click();
    expect(dlg().textContent).toContain('Beta Health');
    dset('[data-move-date="a4"]', '2026-12-23');
    pickShift('morning');
    dq('[data-act="move"]').click();
    await flush();
    expect(callsOf('rescheduleAppointment')[0][1].slice(0, 3)).toEqual(['a4', '2026-12-23', 'morning']);
    expect(dlg()).toBeNull();
    q(el, '[data-act="edit"][data-id="a4"]').click();
    pickShift('evening');
    dq('[data-act="move"]').click();
    await flush();
    expect(callsOf('rescheduleAppointment')[1][1].slice(0, 3)).toEqual(['a4', '2026-12-22', 'evening']);
  });

  it('a second tap on Save changes while busy sends one call', async () => {
    const el = await open('schedule');
    q(el, '[data-act="edit"][data-id="a4"]').click();
    let release;
    srv.hold.rescheduleAppointment = new Promise((r) => (release = r));
    dq('[data-act="move"]').click();
    await tick();
    dq('[data-act="move"]').click();
    release();
    await flush();
    expect(callsOf('rescheduleAppointment')).toHaveLength(1);
  });

  it('Cancel visit asks first and does nothing when declined; confirmed it calls cancelAppointment(id, "", key)', async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const el = await open('schedule');
    q(el, '[data-act="edit"][data-id="a4"]').click();
    dq('[data-act="cancel"]').click();
    await flush();
    expect(confirm).toHaveBeenCalled();
    expect(callsOf('cancelAppointment')).toHaveLength(0);
    confirm.mockReturnValue(true);
    dq('[data-act="cancel"]').click();
    await flush();
    expect(callsOf('cancelAppointment')[0][1].slice(0, 2)).toEqual(['a4', '']);
  });

  it('a failed save shows the reason inside the dialog and keeps it open', async () => {
    const el = await open('schedule');
    q(el, '[data-act="edit"][data-id="a4"]').click();
    srv.hold.rescheduleAppointment = Promise.reject(Object.assign(new Error('x'), { code: '23505' }));
    srv.hold.rescheduleAppointment.catch(() => {});
    dq('[data-act="move"]').click();
    await flush();
    expect(dq('[role="alert"]').textContent).toContain('That already exists');
    expect(dlg()).not.toBeNull();
  });

  it('the month picker, Previous and Next ask for that month', async () => {
    const el = await open('schedule');
    const last = () => callsOf('listAppointments').at(-1)[1][0];
    set(el, '#cc-month', '2027-01');
    await flush();
    expect(last()).toEqual({ month: '2027-01-01' });
    q(el, '[data-act="prev"]').click();
    await flush();
    expect(last()).toEqual({ month: '2026-12-01' });
    q(el, '[data-act="next"]').click();
    await flush();
    expect(last()).toEqual({ month: '2027-01-01' });
  });

  it('share: the card comes after the visits and says Not sent, Sent or Changed since sent', async () => {
    srv.shares = [
      {
        company_id: 'c2',
        detail: {
          month: '2026-12-01',
          visits: [
            { date: '2026-12-16', shift: 'evening' },
            { date: '2026-12-18', shift: 'evening' },
            { date: '2026-12-22', shift: 'evening' },
          ],
        },
      },
      { company_id: 'c1', detail: { month: '2026-12-01', visits: [{ date: '2026-12-03', shift: 'morning' }] } },
    ];
    const el = await open('schedule');
    const card = q(el, '.cc-share-card');
    expect(q(el, '.cc-plan').compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const rows = [...el.querySelectorAll('.cc-share-row')];
    expect(rows.find((r) => r.textContent.includes('Beta Health')).textContent).toContain('Sent');
    expect(rows.find((r) => r.textContent.includes('Alpha Pharma')).textContent).toContain('Changed since sent');
    expect(card.querySelector('h2').textContent).toContain('1 of 2 sent');
  });

  it('share: Open WhatsApp delivers the month text, then I sent it calls markScheduleShared(company, month, key)', async () => {
    const delivered = stubProvider();
    const el = await open('schedule');
    expect(q(el, '[data-act="share-sent"]')).toBeNull();
    q(el, '[data-act="share-open"][data-company="c1"]').click();
    await flush();
    expect(delivered).toHaveLength(1);
    expect(delivered[0].message).toContain('Alpha Pharma');
    expect(delivered[0].message).toContain('December 2026');
    q(el, '[data-act="share-sent"][data-company="c1"]').click();
    await flush();
    expect(callsOf('markScheduleShared')[0][1].slice(0, 2)).toEqual(['c1', '2026-12-01']);
  });

  it('a view-only user sees the plan but has no add, change, cancel or share button', async () => {
    const el = await open('schedule', VIEW);
    expect(el.textContent).toContain('Beta Health');
    expect(el.querySelectorAll('[data-act]:not([data-act="prev"]):not([data-act="next"])')).toHaveLength(0);
  });
});

describe('Companies', () => {
  it('Save calls saveCompany(company, key) with the normalised number; a second tap while busy sends one call', async () => {
    const el = await open('companies');
    q(el, '[data-act="open-form"]').click();
    set(el, '#cc-name', 'Delta Labs', 'input');
    set(el, '#cc-rep', 'Rep D', 'input');
    set(el, '#cc-phone', '03004444444', 'input');
    let release;
    srv.hold.saveCompany = new Promise((r) => (release = r));
    q(el, '[data-act="save"]').click();
    await tick();
    q(el, '[data-act="save"]').click();
    release();
    await flush();
    const c = callsOf('saveCompany');
    expect(c).toHaveLength(1);
    expect(c[0][1][0]).toMatchObject({
      id: null,
      name: 'Delta Labs',
      representative_name: 'Rep D',
      whatsapp_number: '923004444444',
      active: true,
    });
  });

  it('Edit fills the form with that company', async () => {
    const el = await open('companies');
    q(el, '[data-act="edit"][data-id="c1"]').click();
    expect(q(el, '#cc-name').value).toBe('Alpha Pharma');
  });

  it('an invalid form shows the reasons and saves nothing', async () => {
    const el = await open('companies');
    q(el, '[data-act="open-form"]').click();
    q(el, '[data-act="save"]').click();
    await flush();
    expect(callsOf('saveCompany')).toHaveLength(0);
    expect(q(el, '[role="alert"]').textContent).toContain('Enter the company name.');
  });

  it('Report remembers the company and goes to the Reports page', async () => {
    const el = await open('companies', VIEW);
    q(el, '[data-act="profile"][data-id="c2"]').click();
    expect(sessionStorage.getItem('dua.counter-counselling.company')).toBe('c2');
    expect(location.hash).toBe('#/counter-counselling/profile');
  });

  it('a view-only user has no form, save or edit', async () => {
    const el = await open('companies', VIEW);
    expect(el.textContent).toContain('Alpha Pharma');
    expect(q(el, '#cc-name')).toBeNull();
    expect(q(el, '[data-act="save"]')).toBeNull();
    expect(q(el, '[data-act="edit"]')).toBeNull();
  });
});

describe('Companies layout', () => {
  it('leads with the list and a one-line summary; the form is closed until asked for', async () => {
    srv.companies[2].active = false;
    const el = await open('companies');
    expect(el.querySelector('h2').textContent.trim()).toBe('Companies (3)');
    expect(q(el, '.cc-sum').textContent).toBe('3 companies: 2 active, 1 inactive.');
    expect(q(el, '#cc-name')).toBeNull();
    expect(q(el, '[data-act="open-form"]').textContent).toContain('Add a company');
  });

  it('Add a company opens a blank form titled Add company; Close hides it again', async () => {
    const el = await open('companies');
    q(el, '[data-act="open-form"]').click();
    expect(q(el, '.cc-form h2').textContent).toBe('Add company');
    expect(q(el, '#cc-name').value).toBe('');
    q(el, '[data-act="clear"]').click();
    expect(q(el, '#cc-name')).toBeNull();
  });

  it('Edit opens the form titled Edit company with that company in it', async () => {
    const el = await open('companies');
    q(el, '[data-act="edit"][data-id="c2"]').click();
    expect(q(el, '.cc-form h2').textContent).toBe('Edit company');
    expect(q(el, '#cc-name').value).toBe('Beta Health');
  });

  it('shows Active and Inactive as words with a mark', async () => {
    srv.companies[2].active = false;
    const el = await open('companies');
    const rows = [...el.querySelectorAll('.cc-company')];
    expect(rows[0].textContent).toContain('Active');
    expect(rows[2].textContent).toContain('Inactive');
    expect(rows[2].querySelector('.status-word')).not.toBeNull();
  });

  it('a saved company closes the form', async () => {
    const el = await open('companies');
    q(el, '[data-act="open-form"]').click();
    set(el, '#cc-name', 'Delta Labs', 'input');
    set(el, '#cc-rep', 'Rep D', 'input');
    set(el, '#cc-phone', '03004444444', 'input');
    q(el, '[data-act="save"]').click();
    await flush();
    expect(q(el, '#cc-name')).toBeNull();
  });

  it('a view-only user has no Add a company button', async () => {
    const el = await open('companies', VIEW);
    expect(q(el, '[data-act="open-form"]')).toBeNull();
  });
});

describe('Reports', () => {
  it('attendance is checked in over ALL scheduled visits: 4 checked in, 1 missed, 1 cancelled reads 66.7% (CCS-6)', async () => {
    srv.apps = [
      ap('r1', 'c1', '2026-11-02', 'morning', 'completed'),
      ap('r2', 'c1', '2026-11-04', 'morning', 'completed'),
      ap('r3', 'c1', '2026-11-06', 'morning', 'completed'),
      ap('r4', 'c1', '2026-11-09', 'morning', 'completed'),
      ap('r5', 'c1', '2026-11-11', 'morning'),
      ap('r6', 'c1', '2026-11-13', 'morning', 'cancelled'),
    ];
    srv.checkins = [
      ck('r1', 'checked_in', '2026-11-02T08:00:00Z'),
      ck('r2', 'checked_in', '2026-11-04T08:00:00Z'),
      ck('r3', 'checked_in', '2026-11-06T08:00:00Z'),
      ck('r4', 'checked_in', '2026-11-09T08:00:00Z'),
      ck('r5', 'missed'),
    ];
    srv.history = [];
    sessionStorage.setItem('dua.counter-counselling.company', 'c1');
    const el = await open('profile', VIEW);
    set(el, '#cc-month', '2026-11');
    expect(el.textContent).toContain('66.7%');
    expect(el.textContent).not.toContain('80%');
  });

  it('reads the timeline filter dates from cc-from and cc-to', async () => {
    srv.history = [hist('h9', 'a3', 'c1', 'appointment_created', null, null)];
    sessionStorage.setItem('dua.counter-counselling.company', 'c1');
    const el = await open('profile', VIEW);
    expect(el.textContent).toContain('1 event');
    set(el, '#cc-from', '2027-01-01');
    expect(el.textContent).toContain('0 events');
  });

  it('opens on the current Karachi month and counts only that month', async () => {
    srv.apps = [
      ap('m1', 'c1', '2026-11-30', 'morning', 'completed'),
      ap('m2', 'c1', '2026-12-02', 'morning', 'completed'),
      ap('m3', 'c1', '2026-12-30', 'evening'),
    ];
    srv.checkins = [ck('m1', 'checked_in', '2026-11-30T08:00:00Z'), ck('m2', 'checked_in', '2026-12-02T08:00:00Z')];
    srv.history = [];
    sessionStorage.setItem('dua.counter-counselling.company', 'c1');
    const el = await open('profile', VIEW);
    expect(q(el, '.cc-month').textContent).toBe('December 2026');
    expect(q(el, '.cc-attendance').textContent).toContain('1 checked in of 2 scheduled');
    expect(q(el, '.cc-all').textContent).toContain('1 checked in of 2 scheduled');
    q(el, '[data-act="prev"]').click();
    expect(q(el, '.cc-month').textContent).toBe('November 2026');
    expect(q(el, '.cc-attendance').textContent).toContain('1 checked in of 1 scheduled');
    set(el, '#cc-month', '2027-03');
    expect(el.textContent).toContain('No visits for this company in March 2027');
  });

  it('works for a view-only user and writes nothing', async () => {
    await open('profile', VIEW);
    expect(names(srv.calls).filter((n) => /^(save|create|reschedule|cancel|record|prepare|mark)/.test(n))).toEqual([]);
  });
});

describe('Reports layout', () => {
  const seed = () => {
    srv.apps = [
      ap('r1', 'c1', '2026-12-02', 'morning', 'completed'),
      ap('r2', 'c1', '2026-12-04', 'evening', 'completed'),
      ap('r3', 'c1', '2026-12-06', 'morning', 'completed'),
      ap('r4', 'c1', '2026-12-09', 'morning', 'completed'),
      ap('r5', 'c1', '2026-12-11', 'morning'),
      ap('r6', 'c1', '2026-12-13', 'morning', 'cancelled'),
      ap('r7', 'c1', '2026-12-21', 'evening'),
    ];
    srv.checkins = [
      ck('r1', 'checked_in', '2026-12-02T08:00:00Z'),
      ck('r2', 'checked_in', '2026-12-04T14:00:00Z'),
      ck('r3', 'checked_in', '2026-12-06T08:00:00Z'),
      ck('r4', 'checked_in', '2026-12-09T08:00:00Z'),
      ck('r5', 'missed'),
    ];
    srv.history = [hist('h1', 'r1', 'c1', 'appointment_created', null, null)];
    sessionStorage.setItem('dua.counter-counselling.company', 'c1');
  };

  it('leads with the attendance figure and what it is made of', async () => {
    seed();
    const el = await open('profile', VIEW);
    const head = q(el, '.cc-attendance');
    expect(head.textContent).toContain('57.1%');
    expect(head.textContent).toContain('4 checked in of 7 scheduled');
  });

  it('shows Scheduled, Checked in, Missed, Cancelled and Still to come, and no Completed figure', async () => {
    seed();
    const el = await open('profile', VIEW);
    const figs = Object.fromEntries(
      [...el.querySelectorAll('.cc-figs > div')].map((d) => [d.querySelector('dt').textContent, d.querySelector('dd').textContent]),
    );
    expect(figs['Scheduled']).toBe('7');
    expect(figs['Checked in']).toBe('4');
    expect(figs['Missed']).toBe('1');
    expect(figs['Cancelled']).toBe('1');
    expect(figs['Still to come']).toBe('1');
    expect(figs['Completed']).toBeUndefined();
  });

  it('shows the Morning and Evening split, the next visit and the last check-in', async () => {
    seed();
    const el = await open('profile', VIEW);
    expect(q(el, '.cc-shifts').textContent).toContain('Morning');
    expect(q(el, '.cc-shifts').textContent).toContain('3/5');
    expect(q(el, '.cc-shifts').textContent).toContain('Evening');
    expect(q(el, '.cc-shifts').textContent).toContain('1/2');
    expect(q(el, '.cc-visits-line').textContent).toContain('Next visit: Monday, 21 December 2026');
    expect(q(el, '.cc-visits-line').textContent).toContain('Last check-in: Wednesday, 9 December 2026');
  });

  it('keeps Check-ins, Reminders and Timeline as folds, closed until opened', async () => {
    seed();
    const el = await open('profile', VIEW);
    const folds = [...el.querySelectorAll('details.cc-fold')];
    expect(folds.map((f) => f.querySelector('summary > span').textContent)).toEqual(['Check-ins', 'Reminders', 'Timeline']);
    expect(folds.every((f) => !f.open)).toBe(true);
  });

  it('keeps the date filter only inside the Timeline fold', async () => {
    seed();
    const el = await open('profile', VIEW);
    expect(el.querySelectorAll('#cc-from')).toHaveLength(1);
    expect(q(el, '#cc-from').closest('details').dataset.fold).toBe('timeline');
  });

  it('a fold you opened stays open when the filter redraws the page', async () => {
    seed();
    const el = await open('profile', VIEW);
    const fold = q(el, 'details[data-fold="timeline"]');
    fold.open = true;
    fold.dispatchEvent(new Event('toggle'));
    set(el, '#cc-from', '2026-01-01');
    expect(q(el, 'details[data-fold="timeline"]').open).toBe(true);
  });

  it('gives the all-companies line in one sentence', async () => {
    seed();
    const el = await open('profile', VIEW);
    expect(q(el, '.cc-all').textContent).toContain('All companies');
    expect(q(el, '.cc-all').textContent).toContain('57.1%');
  });

  it('lists check-ins with the shared state words', async () => {
    seed();
    const el = await open('profile', VIEW);
    const rows = q(el, 'details[data-fold="checkins"]').textContent;
    expect(rows).toContain('Checked in');
    expect(rows).toContain('Missed');
  });
});

describe('Review fixes', () => {
  const slowJanuary = () => {
    let release;
    const gate = new Promise((r) => (release = r));
    srv.slowIf = (name, [arg]) => (name === 'listAppointments' && arg?.month === '2027-01-01' ? gate : null);
    return release;
  };
  const seedMonths = () => {
    srv.apps = [ap('j1', 'c1', '2027-01-12', 'morning'), ap('f1', 'c2', '2027-02-10', 'evening')];
    srv.checkins = [];
    srv.shares = [];
  };

  it('Calendar: a slow earlier month never overwrites the month you moved on to', async () => {
    seedMonths();
    const el = await open('calendar', VIEW);
    const release = slowJanuary();
    q(el, '[data-act="next"]').click();
    await tick();
    q(el, '[data-act="next"]').click();
    await flush();
    release();
    await flush();
    expect(q(el, '[data-date="2027-02-10"]').getAttribute('aria-label')).toContain('Beta Health');
    expect(el.textContent).not.toContain('No visits this month');
  });

  it('Schedule: a slow earlier month never overwrites the month you moved on to', async () => {
    seedMonths();
    const el = await open('schedule');
    const release = slowJanuary();
    q(el, '#cc-month').value = '2027-01';
    q(el, '#cc-month').dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    q(el, '#cc-month').value = '2027-02';
    q(el, '#cc-month').dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    release();
    await flush();
    expect(q(el, '[data-act="edit"][data-id="f1"]')).not.toBeNull();
    expect(q(el, '[data-act="edit"][data-id="j1"]')).toBeNull();
    expect(q(el, '#cc-month').value).toBe('2027-02');
  });

  it('Reports: a check-in that is still pending reads Upcoming, never the raw database word', async () => {
    sessionStorage.setItem('dua.counter-counselling.company', 'c2');
    srv.checkins.push(ck('a4', 'pending'));
    const el = await open('profile', VIEW);
    const text = q(el, 'details[data-fold="checkins"]').textContent;
    expect(text).toContain('Upcoming');
    expect(text).not.toMatch(/pending/i);
  });

  it('Schedule: a failed "I sent it" keeps the reason on screen and keeps the button', async () => {
    stubProvider();
    srv.slowIf = (name) => (name === 'markScheduleShared' ? Promise.reject(Object.assign(new Error('x'), { code: '42501' })) : null);
    const el = await open('schedule');
    q(el, '[data-act="share-open"][data-company="c1"]').click();
    await flush();
    q(el, '[data-act="share-sent"][data-company="c1"]').click();
    await flush();
    expect(q(el, '[role="alert"]')).not.toBeNull();
    expect(q(el, '[data-act="share-sent"][data-company="c1"]')).not.toBeNull();
  });

  it('Upcoming: a failed check-in keeps the reason on screen', async () => {
    srv.slowIf = (name) => (name === 'recordCheckin' ? Promise.reject(Object.assign(new Error('x'), { code: '42501' })) : null);
    const el = await open('upcoming');
    q(el, '[data-act="checkin"][data-id="a3"]').click();
    await flush();
    expect(q(el, '[role="alert"]')).not.toBeNull();
    expect(q(el, '[data-act="checkin"][data-id="a3"]')).not.toBeNull();
  });
});
