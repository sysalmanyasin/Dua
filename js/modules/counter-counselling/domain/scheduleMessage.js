import { longDate, monthLabel } from './time.js';
import { shiftLabel } from './shifts.js';

const live = (visits) => visits.filter((v) => v.status !== 'cancelled').sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date));

// The WhatsApp text that tells a company rep their visits for the month.
export function scheduleMessage({ companyName, repName, month, visits }) {
  const lines = live(visits).map((v) => `• ${longDate(v.scheduled_date)} – ${shiftLabel(v.shift)} shift`);
  return [
    `Assalam-o-Alaikum ${repName}!`,
    `Counter Counselling schedule for ${monthLabel(month)} (${companyName}):`,
    ...lines,
    'Please confirm. Thank you.',
  ].join('\n');
}

// Same shape the database logs ({ date, shift }), so "sent" can be told from "changed since sent".
const sig = (list) => list.map((v) => `${v.date}|${v.shift}`).join(',');
export const visitSignature = (visits) => sig(live(visits).map((v) => ({ date: v.scheduled_date, shift: v.shift })));

// shares: this company's schedule_shared rows for the month, newest first.
export function shareState(visits, shares) {
  const last = shares?.[0];
  if (!last) return 'not_sent';
  return sig(last.detail?.visits ?? []) === visitSignature(visits) ? 'sent' : 'changed';
}
export const SHARE_LABEL = Object.freeze({ not_sent: '○ Not sent', sent: '✓ Sent', changed: '⚠ Changed since sent' });
