// The top of the Tools page: one verdict and one line per part. It only combines what the domain rules and the server's counts
// already say; there is no score and no new threshold. A part that has not reported is never called healthy.
import { ageText, backupStatus, drillStatus, feedStatus } from '../domain/tools.js';

const item = (key, name, tone, word, text) => ({ key, name, tone, word, text });
const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;

function backupItem(b, now) {
  const { tone, text } = backupStatus(b, now);
  const newerFailure = b?.last_failed && (!b.last_ok_daily || new Date(b.last_failed) > new Date(b.last_ok_daily));
  const word = tone === 'good' ? 'Healthy' : newerFailure ? 'Failed' : b?.last_ok_daily ? 'Late' : 'Not recorded';
  return item('backup', 'Backup', tone, word, text);
}
export function drillItem(b, now) {
  const { tone, text } = drillStatus(b, now);
  const word = tone === 'good' ? 'Tested' : tone === 'bad' ? 'Failed' : b?.last_drill_ok ? 'Overdue' : 'Not recorded';
  return item('drill', 'Restore test', tone, word, text);
}
export function feedItem(feed, now) {
  const { tone, text } = feedStatus(feed, now);
  const word = tone === 'good' ? 'Up to date' : feed?.last_ok ? 'Late' : 'Not recorded';
  return item('feed', 'Inventory feed', tone, word, text);
}
function alertsItem(n) {
  if (typeof n?.failed !== 'number' || typeof n?.unsent !== 'number')
    return item('alerts', 'Alerts', 'warn', 'Not recorded', 'No alert information came back');
  if (n.failed > 0)
    return item(
      'alerts',
      'Alerts',
      'bad',
      `${n.failed} failed`,
      many(n.failed, 'alert failed or is retrying', 'alerts failed or are retrying'),
    );
  if (n.unsent > 0)
    return item(
      'alerts',
      'Alerts',
      'warn',
      `${n.unsent} not sent`,
      many(n.unsent, 'alert is waiting to send', 'alerts are waiting to send'),
    );
  return item('alerts', 'Alerts', 'good', 'Clear', 'Nothing has failed or is waiting to send');
}

// Which problem is named first. A failure always comes before something that only needs attention.
const WORST = { bad: ['backup', 'feed', 'alerts', 'drill'], warn: ['backup', 'feed', 'drill', 'alerts'] };

export function overview(o, now = new Date()) {
  const items = [backupItem(o?.backups, now), drillItem(o?.backups, now), feedItem(o?.feed, now), alertsItem(o?.notifications)];
  const level = ['bad', 'warn'].find((t) => items.some((i) => i.tone === t)) ?? 'good';
  if (level === 'good')
    return {
      level,
      items,
      headline: 'Nothing needs your attention',
      detail: 'Backup, restore test, inventory feed and alerts have all reported.',
    };
  const worst = WORST[level].map((k) => items.find((i) => i.key === k)).find((i) => i.tone === level);
  const others = items.filter((i) => i !== worst && i.tone !== 'good').length;
  const b = o?.backups;
  // "The latest attempt failed" must not read as "there is no backup" while a recent good one exists.
  // Whether that copy is recent enough is asked of the same backup rule, without the newer failure.
  const hasGood =
    worst.key === 'backup' && worst.word === 'Failed' && backupStatus({ last_ok_daily: b?.last_ok_daily }, now).tone === 'good';
  const detail = [
    hasGood ? `A good backup from ${ageText(b.last_ok_daily, now)} exists.` : '',
    others ? many(others, 'other thing needs attention.', 'other things need attention.') : '',
  ]
    .filter(Boolean)
    .join(' ');
  return { level, items, headline: worst.text, detail };
}
