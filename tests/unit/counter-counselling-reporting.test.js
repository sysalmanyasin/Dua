import { describe, it, expect } from 'vitest';
import { companyReport, combinedReport, filterTimeline } from '../../js/modules/counter-counselling/domain/reporting.js';
import { karachiDate } from '../../js/modules/counter-counselling/domain/time.js';

const apps = [
  { id: 'a1', company_id: 'c1', scheduled_date: '2026-11-10', status: 'completed' },
  { id: 'a2', company_id: 'c1', scheduled_date: '2026-11-24', status: 'cancelled' },
  { id: 'a3', company_id: 'c1', scheduled_date: '2026-12-08', status: 'completed' },
  { id: 'a4', company_id: 'c1', scheduled_date: '2026-12-22', status: 'upcoming' },
  { id: 'a5', company_id: 'c2', scheduled_date: '2026-12-09', status: 'upcoming' },
  { id: 'a6', company_id: 'c2', scheduled_date: '2026-12-02', status: 'upcoming' },
];
const checkins = [
  { appointment_id: 'a1', status: 'checked_in' },
  { appointment_id: 'a2', status: 'pending' },
  { appointment_id: 'a3', status: 'checked_in' },
  { appointment_id: 'a4', status: 'pending' },
  { appointment_id: 'a5', status: 'pending' },
  { appointment_id: 'a6', status: 'missed' },
];
const history = [
  {
    id: 'h1',
    company_id: 'c1',
    appointment_id: 'a4',
    event_type: 'reminder_prepared',
    reminder_kind: 'prev_day_4pm',
    reminder_for_date: '2026-12-22',
    created_at: '2026-12-21T11:00:00Z',
  },
  {
    id: 'h2',
    company_id: 'c1',
    appointment_id: 'a4',
    event_type: 'reminder_sent',
    reminder_kind: 'prev_day_4pm',
    reminder_for_date: '2026-12-22',
    created_at: '2026-12-21T11:05:00Z',
  },
  {
    id: 'h3',
    company_id: 'c1',
    appointment_id: 'a4',
    event_type: 'reminder_prepared',
    reminder_kind: 'day_of_10am',
    reminder_for_date: '2026-12-22',
    created_at: '2026-12-22T05:00:00Z',
  },
  {
    id: 'h5',
    company_id: 'c1',
    appointment_id: 'a4',
    event_type: 'reminder_prepared',
    reminder_kind: 'checkin_6pm',
    reminder_for_date: '2026-12-22',
    created_at: '2026-12-22T13:00:00Z',
  },
  { id: 'h4', company_id: 'c2', appointment_id: 'a5', event_type: 'appointment_created', created_at: '2026-12-01T05:00:00Z' },
];
const data = { appointments: apps, checkins, history };

describe('company report', () => {
  const r = companyReport('c1', data);
  it('counts every status from the records', () => {
    expect(r).toMatchObject({ total: 4, completed: 2, cancelled: 1, pending: 1, missed: 0, checkedIn: 2 });
  });
  it('attendance rate is checked-in over total, to one decimal', () => {
    expect(r.attendanceRate).toBe(50);
    expect(companyReport('c2', data).attendanceRate).toBe(0);
    expect(companyReport('c3', data).attendanceRate).toBeNull();
  });
  it('separates missed from pending', () => {
    expect(companyReport('c2', data)).toMatchObject({ total: 2, pending: 1, missed: 1 });
  });
  it('summarises reminders', () => {
    expect(r.reminders).toEqual({ prepared: 2, sent: 1, waiting: 1, staffAlerts: 1 });
    expect(r.reminderHistory.map((e) => e.id)).toEqual(['h5', 'h3', 'h2', 'h1']);
  });
  it('lists check-ins newest first with their dates', () => {
    expect(r.checkins.map((c) => c.scheduled_date)).toEqual(['2026-12-22', '2026-12-08', '2026-11-24', '2026-11-10']);
  });
  it('changes when the records change (nothing is cached)', () => {
    const more = {
      ...data,
      appointments: [...apps, { id: 'a7', company_id: 'c1', scheduled_date: '2027-01-05', status: 'upcoming' }],
      checkins: [...checkins, { appointment_id: 'a7', status: 'pending' }],
    };
    expect(companyReport('c1', more).total).toBe(5);
    expect(companyReport('c1', more).attendanceRate).toBe(40);
  });
});

describe('combined report', () => {
  it('adds every company', () => {
    expect(combinedReport(data)).toMatchObject({
      companies: 2,
      total: 6,
      completed: 2,
      cancelled: 1,
      pending: 2,
      missed: 1,
      checkedIn: 2,
      remindersSent: 1,
    });
    expect(combinedReport(data).attendanceRate).toBe(33.3);
  });
  it('handles no records', () => {
    expect(combinedReport({})).toMatchObject({ companies: 0, total: 0, attendanceRate: null });
  });
});

describe('date-filtered timeline', () => {
  const dateOf = (e) => karachiDate(e.created_at);
  it('filters by inclusive Karachi dates, newest first', () => {
    const rows = filterTimeline(
      history.filter((h) => h.company_id === 'c1'),
      { from: '2026-12-21', to: '2026-12-22', dateOf },
    );
    expect(rows.map((e) => e.id)).toEqual(['h5', 'h3', 'h2', 'h1']);
    expect(filterTimeline(history, { from: '2026-12-22', dateOf }).map((e) => e.id)).toEqual(['h5', 'h3']);
  });
  it('uses the Karachi day for events near midnight UTC', () => {
    const late = [{ id: 'x', created_at: '2026-12-21T20:00:00Z' }]; // 22 Dec 01:00 PKT
    expect(filterTimeline(late, { from: '2026-12-22', to: '2026-12-22', dateOf })).toHaveLength(1);
    expect(filterTimeline(late, { to: '2026-12-21', dateOf })).toHaveLength(0);
  });
});
