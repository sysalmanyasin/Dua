import { describe, expect, it } from 'vitest';
import { overview } from '../../js/modules/tools/ui/overview.js';

const now = new Date('2026-12-15T06:00:00Z');
const h = (n) => new Date(now - n * 36e5).toISOString();
const good = () => ({
  backups: { last_ok_daily: h(5), last_failed: null, last_drill_ok: h(480), recent: [] },
  notifications: { failed: 0, unsent: 0, recent: [] },
  feed: { last_ok: h(1) },
});
const word = (v, key) => v.items.find((i) => i.key === key).word;

describe('the verdict', () => {
  it('is calm only when every part has reported and is well', () => {
    const v = overview(good(), now);
    expect(v).toMatchObject({ level: 'good', headline: 'Nothing needs your attention' });
    expect(v.items.map((i) => [i.key, i.tone])).toEqual([
      ['backup', 'good'],
      ['drill', 'good'],
      ['feed', 'good'],
      ['alerts', 'good'],
    ]);
  });
  it('never calls a part that has not reported healthy', () => {
    for (const [key, change] of [
      ['backup', (o) => (o.backups.last_ok_daily = null)],
      ['drill', (o) => (o.backups.last_drill_ok = null)],
      ['feed', (o) => (o.feed.last_ok = null)],
    ]) {
      const o = good();
      change(o);
      const v = overview(o, now);
      expect(v.level, key).toBe('warn');
      expect(word(v, key), key).toBe('Not recorded');
    }
  });
  it('treats a missing section as not reported, not as healthy', () => {
    const v = overview({}, now);
    expect(v.level).toBe('warn');
    expect(v.items.every((i) => i.tone !== 'good')).toBe(true);
    expect(word(v, 'alerts')).toBe('Not recorded');
  });
  it('a newer failed backup is a failure even though a good copy exists, and says both', () => {
    const o = good();
    o.backups = { ...o.backups, last_ok_daily: h(20), last_failed: h(2) };
    const v = overview(o, now);
    expect(v).toMatchObject({ level: 'bad', headline: 'The latest backup attempt failed' });
    expect(v.detail).toContain('A good backup from 20 h ago exists.');
    expect(word(v, 'backup')).toBe('Failed');
  });
  it('calls a backup late after 30 hours and does not claim a recent good one', () => {
    const o = good();
    o.backups.last_ok_daily = h(56);
    const v = overview(o, now);
    expect(word(v, 'backup')).toBe('Late');
    expect(v.detail).not.toContain('A good backup');
  });
  it('names the worst thing first: backup, then feed, then alerts, then restore test', () => {
    const o = good();
    o.notifications = { failed: 2, unsent: 1, recent: [] };
    o.backups.last_drill_ok = null;
    expect(overview(o, now).headline).toBe('2 alerts failed or are retrying');
    o.feed.last_ok = h(5);
    expect(overview(o, now).headline).toBe('Last good inventory sync was 5 h ago');
    o.backups.last_ok_daily = h(56);
    const v = overview(o, now);
    expect(v.headline).toBe('Last good backup was 2 d ago');
    expect(v.detail).toContain('3 other things need attention.');
  });
  it('counts waiting alerts as attention and words one alert correctly', () => {
    const o = good();
    o.notifications.unsent = 1;
    expect(overview(o, now)).toMatchObject({ level: 'warn', headline: '1 alert is waiting to send' });
    expect(word(overview(o, now), 'alerts')).toBe('1 not sent');
    o.notifications.failed = 1;
    expect(overview(o, now).headline).toBe('1 alert failed or is retrying');
  });
  it('marks a failed or overdue restore test', () => {
    const o = good();
    o.backups.last_drill_ok = h(24 * 130);
    expect(word(overview(o, now), 'drill')).toBe('Overdue');
    o.backups.recent = [{ kind: 'restore_drill', status: 'failed', created_at: h(3) }];
    expect(overview(o, now).level).toBe('bad');
    expect(word(overview(o, now), 'drill')).toBe('Failed');
  });
});
