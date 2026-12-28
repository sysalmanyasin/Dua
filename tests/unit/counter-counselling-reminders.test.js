import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  karachiDate,
  karachiInstant,
  addDays,
  longDate,
  karachiStamp,
  monthOf,
  isIsoDate,
} from '../../js/modules/counter-counselling/domain/time.js';
import { dueReminders, reminderWindow, reminderMessage, reminderState } from '../../js/modules/counter-counselling/domain/reminders.js';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/counselling-reminder-cases.json', import.meta.url), 'utf8'));
const sql = ['1600_counselling_core', '1601_counselling_reminder_push', '1603_counselling_shifts']
  .map((n) => readFileSync(new URL(`../../supabase/tests/${n}_test.sql`, import.meta.url), 'utf8'))
  .join('\n');

describe('Asia/Karachi time helpers', () => {
  it('uses the Karachi calendar day, not the UTC day', () => {
    expect(karachiDate(new Date('2026-12-20T18:59:59Z'))).toBe('2026-12-20');
    expect(karachiDate(new Date('2026-12-20T19:00:00Z'))).toBe('2026-12-21');
  });
  it('converts Karachi wall-clock time to the right instant', () => {
    expect(karachiInstant('2026-12-21', 16).toISOString()).toBe('2026-12-21T11:00:00.000Z');
    expect(karachiInstant('2026-12-21', 0).toISOString()).toBe('2026-12-20T19:00:00.000Z');
  });
  it('moves dates across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(monthOf('2026-12-21')).toBe('2026-12-01');
  });
  it('formats dates and stamps in Karachi time', () => {
    expect(longDate('2026-12-21')).toBe('Monday, 21 December 2026');
    expect(karachiStamp('2026-12-21T13:05:00Z')).toBe('21 Dec 2026, 6:05 PM');
    expect(karachiStamp('2026-12-20T19:30:00Z')).toBe('21 Dec 2026, 12:30 AM');
  });
  it('rejects impossible dates', () => {
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-12-21')).toBe(true);
  });
});

describe('reminder windows (4 PM day before, 10 AM day of, 6 PM unchecked)', () => {
  for (const c of fixture.cases) {
    it(`${c.shift}: ${c.pkt} PKT, check-in ${c.checkin}`, () => {
      const due = dueReminders({ status: 'upcoming', scheduled_date: fixture.date, shift: c.shift }, { status: c.checkin }, new Date(c.at));
      expect(due).toEqual(c.expected);
    });
  }
  it('windows are half-open: [opens, closes)', () => {
    const w = reminderWindow('checkin_6pm', fixture.date, 'evening');
    expect(w.opens.toISOString()).toBe('2026-12-21T13:00:00.000Z');
    expect(reminderWindow('checkin_6pm', fixture.date, 'morning').opens.toISOString()).toBe('2026-12-21T08:00:00.000Z');
    expect(reminderWindow('day_of_10am', fixture.date, 'morning').opens.toISOString()).toBe('2026-12-21T04:00:00.000Z');
    expect(w.closes.toISOString()).toBe('2026-12-21T19:00:00.000Z');
  });
  it('nothing is due for cancelled or completed appointments', () => {
    for (const status of ['cancelled', 'completed'])
      expect(dueReminders({ status, scheduled_date: fixture.date }, { status: 'pending' }, new Date('2026-12-21T13:00:00Z'))).toEqual([]);
  });
  it('the 6 PM reminder is skipped as soon as the check-in is recorded', () => {
    const at = new Date('2026-12-21T14:00:00Z');
    const a = { status: 'upcoming', scheduled_date: fixture.date, shift: 'evening' };
    expect(dueReminders(a, { status: 'pending' }, at)).toContain('checkin_6pm');
    expect(dueReminders(a, { status: 'checked_in' }, at)).not.toContain('checkin_6pm');
  });
  it('the database test file exercises the same boundaries', () => {
    for (const lit of fixture.sqlBoundaryLiterals) expect(sql, lit).toContain(lit);
  });
  it('the database function uses the same windows (latest migration, 1603)', () => {
    const mig = readFileSync(new URL('../../supabase/migrations/1603_counselling_shifts.sql', import.meta.url), 'utf8');
    expect(mig).toContain("interval '16 hours'");
    expect(mig).toContain("interval '9 hours'");
    expect(mig).toContain("interval '13 hours'");
    expect(mig).toContain("interval '18 hours'");
    expect(mig).toContain("'Asia/Karachi'");
  });
});

describe('reminder messages and records', () => {
  it('uses the agreed wording', () => {
    for (const [shift, label] of [
      ['morning', 'Morning'],
      ['evening', 'Evening'],
    ])
      expect(reminderMessage('prev_day_4pm', '2026-12-29', shift)).toBe(
        `Assalam-o-Alaikum,\n\nThis is a reminder of your Counter Counselling session tomorrow.\n\nDate: Tuesday, 29 December 2026\nShift: ${label}\nVenue: Fazal Din's Pharma Plus, Bahria Town\n\nWe look forward to seeing you.\nThank you.`,
      );
    expect(reminderMessage('day_of_10am', '2026-12-21')).toBe(
      'Assalam-o-Alaikum! A gentle reminder that your Counter Counselling session is scheduled for today. Thank you.',
    );
    expect(() => reminderMessage('checkin_6pm', '2026-12-21')).toThrow(/staff alert/);
    expect(() => reminderMessage('nope', '2026-12-21')).toThrow();
  });
  it('reads prepared and sent from history for the current date only', () => {
    const h = [
      { appointment_id: 'a', reminder_kind: 'day_of_10am', reminder_for_date: '2026-12-21', event_type: 'reminder_prepared' },
      { appointment_id: 'a', reminder_kind: 'day_of_10am', reminder_for_date: '2026-12-20', event_type: 'reminder_sent' },
    ];
    expect(reminderState(h, 'a', 'day_of_10am', '2026-12-21')).toEqual({ prepared: true, sent: false });
    expect(reminderState(h, 'a', 'day_of_10am', '2026-12-20')).toEqual({ prepared: false, sent: true });
  });
});
