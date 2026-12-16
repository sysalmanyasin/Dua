// Pure rules for the Tools tab: what counts as healthy, late or overdue, in plain words.
const HOUR = 36e5;
const DAY = 24 * HOUR;

export function ageText(iso, now = new Date()) {
  if (!iso) return 'never';
  const ms = now - new Date(iso);
  if (ms < 0 || ms < 2 * 60e3) return 'just now';
  if (ms < HOUR) return `${Math.round(ms / 60e3)} min ago`;
  if (ms < DAY) return `${Math.round(ms / HOUR)} h ago`;
  return `${Math.round(ms / DAY)} d ago`;
}

// tone: good | warn | bad
export function backupStatus(b, now = new Date()) {
  if (!b?.last_ok_daily)
    return {
      tone: b?.last_failed ? 'bad' : 'warn',
      text: b?.last_failed ? 'No good backup yet, and the last try failed' : 'No backup has run yet',
    };
  const late = now - new Date(b.last_ok_daily) > 30 * HOUR;
  if (late) return { tone: 'bad', text: `Last good backup was ${ageText(b.last_ok_daily, now)}` };
  if (b.last_failed && new Date(b.last_failed) > new Date(b.last_ok_daily))
    return { tone: 'bad', text: 'The latest backup attempt failed' };
  return { tone: 'good', text: `Last good backup ${ageText(b.last_ok_daily, now)}` };
}

// A restore test proves the backups can really be used. Overdue after about a quarter.
// A failed test newer than the last good one is said out loud. Only the records sent to the page can be seen (the newest ten).
export function drillStatus(b, now = new Date()) {
  const failed = (b?.recent ?? []).find(
    (r) => r.kind === 'restore_drill' && r.status === 'failed' && (!b.last_drill_ok || new Date(r.created_at) > new Date(b.last_drill_ok)),
  );
  if (failed) return { tone: 'bad', text: `The latest restore test failed (${ageText(failed.created_at, now)})` };
  if (!b?.last_drill_ok) return { tone: 'warn', text: 'A restore test has never been recorded' };
  if (now - new Date(b.last_drill_ok) > 100 * DAY)
    return { tone: 'warn', text: `Restore test is overdue (last ${ageText(b.last_drill_ok, now)})` };
  return { tone: 'good', text: `Restore tested ${ageText(b.last_drill_ok, now)}` };
}

// Has the restore test the owner just started reported yet? Looks only at restore-test records created after it was started (with a
// minute of slack for clock differences). 'waiting' until one appears; 'lost' once 20 minutes have passed with none.
export function drillWatch(b, startedAt, now = new Date()) {
  const since = new Date(startedAt).getTime() - 60e3;
  const mine = (b?.recent ?? []).filter((r) => r.kind === 'restore_drill' && new Date(r.created_at).getTime() >= since);
  const latest = mine.sort((a, c) => new Date(c.created_at) - new Date(a.created_at))[0];
  if (latest?.status === 'ok') return { state: 'ok', message: 'The restore test passed. The backup can be restored.' };
  if (latest) return { state: 'failed', message: `The restore test failed.${latest.error ? ` ${latest.error}` : ''}` };
  if (now - new Date(startedAt) > 20 * 60e3)
    return {
      state: 'lost',
      message: 'No result after 20 minutes. Open the GitHub Actions page for the restore test to see what happened.',
    };
  return { state: 'waiting', message: '' };
}

export function feedStatus(feed, now = new Date()) {
  if (!feed?.last_ok) return { tone: 'warn', text: 'No inventory sync recorded yet' };
  if (now - new Date(feed.last_ok) > 3 * HOUR) return { tone: 'bad', text: `Last good inventory sync was ${ageText(feed.last_ok, now)}` };
  return { tone: 'good', text: `Inventory synced ${ageText(feed.last_ok, now)}` };
}

export function notificationState(n) {
  if (n.acked_at) return 'Acknowledged';
  if (n.status === 'sent') return 'Delivered';
  if (n.status === 'failed') return n.attempts >= 5 ? 'Could not be delivered' : 'Retrying';
  return 'Waiting to send';
}
// Only alerts that still need the owner's eyes can be acknowledged.
export const canAck = (n) => !n.acked_at && (n.status === 'failed' || n.status === 'pending');

// What an alert in the list says. New alerts carry the exact title and message that was sent; older ones only have their kind.
export function alertText(n, labelFor) {
  const title = typeof n?.title === 'string' && n.title.trim() ? n.title.trim() : labelFor(n?.kind);
  const body = typeof n?.body === 'string' && n.body.trim() ? n.body.trim() : '';
  return { title, body };
}

// How many alerts the Tools tab shows before the rest are folded away.
export const ALERTS_SHOWN = 3;
export const splitAlerts = (list) => ({ shown: (list ?? []).slice(0, ALERTS_SHOWN), older: (list ?? []).slice(ALERTS_SHOWN) });

// What opens under "Show message": the saved message, and the reason when delivery failed (kept out of the list so it stays short).
export function alertDetail(n) {
  const body = typeof n?.body === 'string' ? n.body.trim() : '';
  const problem = typeof n?.last_error === 'string' ? n.last_error.trim() : '';
  return [body, problem ? `Problem: ${problem}` : ''].filter(Boolean).join('\n\n');
}
