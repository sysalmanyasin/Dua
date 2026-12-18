import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { SHIFTS, isShift, shiftLabel, attendanceAlertTime } from '../../js/modules/counter-counselling/domain/shifts.js';
import { byShift, buildMonthGrid } from '../../js/modules/counter-counselling/domain/calendar.js';
import { companyReport, combinedReport } from '../../js/modules/counter-counselling/domain/reporting.js';
import { messageFor } from '../../supabase/functions/_shared/ntfy.ts';

describe('shifts', () => {
  it('knows Morning and Evening and their attendance-alert times', () => {
    expect(Object.keys(SHIFTS)).toEqual(['morning', 'evening']);
    expect(isShift('morning')).toBe(true);
    expect(isShift('night')).toBe(false);
    expect(shiftLabel('evening')).toBe('Evening');
    expect(attendanceAlertTime('morning')).toBe('1:00 PM');
    expect(attendanceAlertTime('evening')).toBe('6:00 PM');
  });
  it('the calendar splits a day by shift', () => {
    const apps = [
      { id: 'a', scheduled_date: '2026-12-21', shift: 'evening' },
      { id: 'b', scheduled_date: '2026-12-21', shift: 'morning' },
    ];
    const day = buildMonthGrid('2026-12-01', apps)
      .flat()
      .find((c) => c.date === '2026-12-21');
    expect(byShift(day.items).morning.map((a) => a.id)).toEqual(['b']);
    expect(byShift(day.items).evening.map((a) => a.id)).toEqual(['a']);
  });
});

describe('reports by shift', () => {
  const apps = [
    { id: '1', company_id: 'c', scheduled_date: '2026-12-01', shift: 'morning', status: 'completed' },
    { id: '2', company_id: 'c', scheduled_date: '2026-12-02', shift: 'morning', status: 'upcoming' },
    { id: '3', company_id: 'c', scheduled_date: '2026-12-03', shift: 'evening', status: 'completed' },
  ];
  const checkins = [
    { appointment_id: '1', status: 'checked_in' },
    { appointment_id: '2', status: 'pending' },
    { appointment_id: '3', status: 'checked_in' },
  ];
  it('splits attendance by shift for a company and for everyone', () => {
    const r = companyReport('c', { appointments: apps, checkins, history: [] });
    expect(r.byShift.morning).toEqual({ total: 2, checkedIn: 1, attendanceRate: 50 });
    expect(r.byShift.evening).toEqual({ total: 1, checkedIn: 1, attendanceRate: 100 });
    expect(combinedReport({ appointments: apps, checkins, history: [] }).byShift.morning.total).toBe(2);
  });
});

describe('push wording names the shift', () => {
  it('adds Morning or Evening to the titles', () => {
    expect(messageFor('counselling.reminder_ready', { name: 'Alpha', reminder: 'prev_day_4pm', shift: 'morning' }).title).toBe(
      'Dua: Alpha - visit tomorrow (Morning)',
    );
    expect(messageFor('counselling.reminder_ready', { name: 'Alpha', reminder: 'day_of_10am', shift: 'evening' }).title).toBe(
      'Dua: Alpha - visit today (Evening)',
    );
    expect(messageFor('counselling.checkin_due', { name: 'Alpha', shift: 'morning' }).title).toBe('Dua: Alpha - mark attendance (Morning)');
    expect(messageFor('counselling.checkin_due', { name: 'Alpha' }).title).toBe('Dua: Alpha - mark attendance');
  });
});

describe('migration 1603', () => {
  const m = readFileSync(new URL('../../supabase/migrations/1603_counselling_shifts.sql', import.meta.url), 'utf8');
  it('adds a checked shift column and requires a shift to schedule', () => {
    expect(m).toContain("add column shift text not null default 'morning' check (shift in ('morning', 'evening'))");
    expect(m).toContain('choose the Morning or Evening shift');
  });
  it('keeps the permission check and search path on the replaced write functions', () => {
    for (const fn of ['appointment_create', 'appointment_reschedule']) {
      const body = m.slice(m.indexOf(`create function public.counselling_${fn}(`)).split(/\nend \$\$;/)[0];
      expect(body, fn).toContain("has_perm('counter_counselling.manage')");
      expect(body, fn).toContain('set search_path = public, pg_temp');
    }
  });
  it('keeps the old 3-argument functions as wrappers so the deployed app keeps working', () => {
    expect(m).toContain('create or replace function public.counselling_appointment_create(p_company uuid, p_date date, p_key uuid)');
    expect(m).toContain(
      'create or replace function public.counselling_appointment_reschedule(p_appointment uuid, p_date date, p_key uuid)',
    );
    expect(m).not.toContain('drop function');
  });
  it('opens the staff alert at 1 PM for Morning and 6 PM for Evening', () => {
    expect(m).toContain("case when r.shift = 'morning' then interval '13 hours' else interval '18 hours' end");
  });
});
