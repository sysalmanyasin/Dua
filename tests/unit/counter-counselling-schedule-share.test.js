import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { scheduleMessage, shareState, visitSignature, SHARE_LABEL } from '../../js/modules/counter-counselling/domain/scheduleMessage.js';

const mig = readFileSync(new URL('../../supabase/migrations/1605_counselling_schedule_share.sql', import.meta.url), 'utf8');
const v = (date, shift, status = 'upcoming') => ({ scheduled_date: date, shift, status });

describe('scheduleMessage', () => {
  const visits = [v('2026-12-29', 'evening'), v('2026-12-22', 'morning'), v('2026-12-24', 'morning', 'cancelled')];
  const text = scheduleMessage({ companyName: 'Alpha Pharma', repName: 'Rep One', month: '2026-12-01', visits });
  it('names the rep, the company and the month', () => {
    expect(text).toContain('Rep One');
    expect(text).toContain('Alpha Pharma');
    expect(text).toContain('December 2026');
  });
  it('lists live visits in date order and leaves out cancelled ones', () => {
    const lines = text.split('\n').filter((l) => l.startsWith('•'));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('Morning');
    expect(lines[1]).toContain('Evening');
  });
  it('does not reorder or mutate the input', () => {
    expect(visits[0].scheduled_date).toBe('2026-12-29');
  });
});

describe('shareState', () => {
  const visits = [v('2026-12-22', 'morning')];
  const share = (list) => ({ detail: { visits: list } });
  it('is not_sent with no share', () => expect(shareState(visits, [])).toBe('not_sent'));
  it('is sent when the newest share matches the schedule', () =>
    expect(shareState(visits, [share([{ date: '2026-12-22', shift: 'morning' }])])).toBe('sent'));
  it('is changed when a date or shift moved after sending', () => {
    expect(shareState(visits, [share([{ date: '2026-12-21', shift: 'morning' }])])).toBe('changed');
    expect(shareState(visits, [share([{ date: '2026-12-22', shift: 'evening' }])])).toBe('changed');
  });
  it('has a label for every state', () => {
    for (const k of ['not_sent', 'sent', 'changed']) expect(SHARE_LABEL[k]).toBeTruthy();
  });
  it('signature ignores cancelled visits', () =>
    expect(visitSignature([...visits, v('2026-12-30', 'morning', 'cancelled')])).toBe('2026-12-22|morning'));
});

describe('migration 1605 contract', () => {
  it('checks the manage permission, fixes search_path and is idempotent', () => {
    expect(mig).toContain("has_perm('counter_counselling.manage')");
    expect(mig).toContain('set search_path = public, pg_temp');
    expect(mig).toContain('idempotency_key = p_key');
  });
  it('reads the visits from the appointments, not from the caller', () => {
    expect(mig).toContain('from public.counselling_appointments');
    expect(mig).not.toMatch(/p_visits/);
  });
  it('is callable by authenticated only', () => {
    expect(mig).toMatch(/revoke all on function public\.counselling_schedule_mark_shared[^;]*from public, anon, authenticated;/);
    expect(mig).toMatch(/grant execute on function public\.counselling_schedule_mark_shared[^;]*to authenticated;/);
  });
});
