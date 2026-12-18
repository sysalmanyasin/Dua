import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { messageFor } from '../../supabase/functions/_shared/ntfy.ts';
import { alertLabel } from '../../js/shared/alerts.js';

const mig = readFileSync(new URL('../../supabase/migrations/1601_counselling_reminder_push.sql', import.meta.url), 'utf8');

describe('counselling reminder push text', () => {
  const p = { name: 'Alpha Pharma', date: '2026-12-21' };
  it('names the company for each of the three reminders', () => {
    const a = messageFor('counselling.reminder_ready', { ...p, reminder: 'prev_day_4pm' });
    const b = messageFor('counselling.reminder_ready', { ...p, reminder: 'day_of_10am' });
    const c = messageFor('counselling.checkin_due', p);
    expect(a.title).toBe('Dua: Alpha Pharma - visit tomorrow');
    expect(a.message).toContain('4 PM');
    expect(b.title).toBe('Dua: Alpha Pharma - visit today');
    expect(c.title).toBe('Dua: Alpha Pharma - mark attendance');
    expect(c.message).toContain('mark their attendance');
    for (const m of [a, b, c]) expect(m.message).toContain('Alpha Pharma');
    expect(a.message).toContain('(2026-12-21)');
  });
  it('cleans and limits a company name, and survives a missing one', () => {
    const long = messageFor('counselling.reminder_ready', { name: `Bad\u0000\n${'x'.repeat(200)}`, reminder: 'day_of_10am' });
    expect(long.title.length).toBeLessThan(90);
    expect(long.title.includes('\u0000') || long.title.includes('\n')).toBe(false);
    expect(messageFor('counselling.reminder_ready', { reminder: 'day_of_10am' }).title).toContain('A company');
  });
  it('has an in-app label', () => {
    expect(alertLabel('counselling.reminder_ready')).toBe('A counselling reminder is ready to send');
    expect(alertLabel('counselling.checkin_due')).toBe('A company has not been checked in');
  });
});

describe('migration 1601', () => {
  it('pushes once per newly prepared reminder, never blocking preparation', () => {
    expect(mig).toContain("notify_owner('counselling.reminder_ready'");
    expect(mig).toContain("'dedupe_key'");
    expect(mig).toMatch(/exception when others then\s+raise warning 'counselling reminder alert failed/);
    expect(mig.indexOf('v_prepared := v_prepared + 1')).toBeLessThan(mig.indexOf('perform public.notify_owner'));
  });
  it('keeps the 6 PM rule and the Karachi windows', () => {
    expect(mig).toContain("continue when k.kind = 'checkin_6pm' and r.checkin_status = 'checked_in'");
    expect(mig).toContain("interval '18 hours'");
  });
  it('schedules a five-minute job and skips quietly where pg_cron is missing', () => {
    expect(mig).toContain("cron.schedule('counselling-reminders', '*/5 * * * *'");
    expect(mig).toContain('pg_cron not available');
  });
  it('does not push a phone number', () => {
    expect(mig).not.toMatch(/whatsapp_number/);
  });
});

describe('migration 1602: the 6 PM item is a staff alert', () => {
  const m2 = readFileSync(new URL('../../supabase/migrations/1602_counselling_checkin_staff_alert.sql', import.meta.url), 'utf8');
  it('raises counselling.checkin_due for the 6 PM reminder only', () => {
    expect(m2).toContain("case when k.kind = 'checkin_6pm' then 'counselling.checkin_due' else 'counselling.reminder_ready' end");
    expect(m2).toContain("continue when k.kind = 'checkin_6pm' and r.checkin_status = 'checked_in'");
  });
  it('refuses to mark the 6 PM reminder as sent to the company', () => {
    expect(m2).toContain('the 6 PM reminder goes to pharmacy staff, not to the company');
  });
  it('sends the staff alert to people holding counter_counselling.manage', () => {
    expect(m2).toMatch(/insert into public\.app_push_rules[\s\S]*'counselling\.checkin_due', 'counter_counselling\.manage'/);
  });
});
