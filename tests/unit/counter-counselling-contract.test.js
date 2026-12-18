import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const mig = readFileSync(new URL('../../supabase/migrations/1600_counselling_core.sql', import.meta.url), 'utf8');

describe('migration 1600 contract', () => {
  it('enables RLS on all four tables and gives anon nothing', () => {
    for (const t of ['companies', 'appointments', 'checkins', 'history'])
      expect(mig).toContain(`alter table public.counselling_${t} enable row level security;`);
    expect(mig).toMatch(/revoke all on public\.counselling_companies[\s\S]*from anon;/);
  });
  it('defines no insert, update or delete policy (writes are RPC only)', () => {
    expect(mig).not.toMatch(/create policy[^;]*for (insert|update|delete|all)/i);
  });
  it('every browser-facing write RPC checks counter_counselling.manage and fixes its search_path', () => {
    for (const fn of [
      'company_save',
      'appointment_create',
      'appointment_reschedule',
      'appointment_cancel',
      'checkin_record',
      'reminder_prepare',
      'reminder_mark_sent',
    ]) {
      const body = mig.slice(mig.indexOf(`create function public.counselling_${fn}(`)).split(/\n end \$\$;|\nend \$\$;/)[0];
      expect(body, fn).toContain("has_perm('counter_counselling.manage')");
      expect(body, fn).toContain('set search_path = public, pg_temp');
    }
  });
  it('seeds exactly the two permissions in the shape the consistency test reads', () => {
    expect(mig).toMatch(
      /insert into public\.permissions \(key, description\) values\s+\('counter_counselling\.view'[^)]*\),\s+\('counter_counselling\.manage'/,
    );
  });
  it('keeps the clock-taking prepare function and the logger away from client roles', () => {
    expect(mig).toContain('revoke all on function public.counselling_reminder_prepare_at(timestamptz) from public, anon, authenticated;');
    expect(mig).toContain(
      'revoke all on function public.counselling_log(uuid, uuid, text, text, date, jsonb, uuid) from public, anon, authenticated;',
    );
    expect(mig).not.toMatch(/grant execute on function public\.counselling_(log|reminder_prepare_at)/);
  });
  it('makes history append-only', () => {
    expect(mig).toContain('before update or delete on public.counselling_history');
  });
});

describe('manifest', () => {
  it('lives under /counter-counselling and uses only the two seeded permissions', async () => {
    const m = (await import('../../js/modules/counter-counselling/manifest.js')).default;
    expect(m.id).toBe('counter-counselling');
    for (const r of m.routes) {
      expect(r.path.startsWith('/counter-counselling')).toBe(true);
      expect(['counter_counselling.view', 'counter_counselling.manage']).toContain(r.permission);
    }
  });
});

describe('data layer', () => {
  it('writes only through RPCs with idempotency keys', async () => {
    const calls = [];
    vi.resetModules();
    vi.doMock('../../js/core/supabase.js', () => ({
      db: () => ({ rpc: async (n, a) => (calls.push([n, a]), { data: 'ok', error: null }) }),
    }));
    const api = await import('../../js/modules/counter-counselling/data/api.js');
    await api.saveCompany({ name: 'A' }, 'k1');
    await api.createAppointment('c', '2026-12-21', 'morning', 'k2');
    await api.rescheduleAppointment('a', '2026-12-22', 'evening', 'k3');
    await api.cancelAppointment('a', 'why', 'k4');
    await api.recordCheckin('a', 'k5');
    await api.prepareReminders();
    await api.markReminderSent('a', 'day_of_10am', 'k6');
    expect(calls.map((c) => c[0])).toEqual([
      'counselling_company_save',
      'counselling_appointment_create',
      'counselling_appointment_reschedule',
      'counselling_appointment_cancel',
      'counselling_checkin_record',
      'counselling_reminder_prepare',
      'counselling_reminder_mark_sent',
    ]);
    expect(calls[1][1]).toEqual({ p_company: 'c', p_date: '2026-12-21', p_shift: 'morning', p_key: 'k2' });
    expect(calls[2][1]).toEqual({ p_appointment: 'a', p_date: '2026-12-22', p_shift: 'evening', p_key: 'k3' });
    vi.doUnmock('../../js/core/supabase.js');
  });
  it('turns a database error into an exception', async () => {
    vi.resetModules();
    vi.doMock('../../js/core/supabase.js', () => ({
      db: () => ({ rpc: async () => ({ data: null, error: { code: '42501', message: 'x' } }) }),
    }));
    const api = await import('../../js/modules/counter-counselling/data/api.js');
    await expect(api.recordCheckin('a', 'k')).rejects.toMatchObject({ code: '42501' });
    vi.doUnmock('../../js/core/supabase.js');
  });
});
