// What the five screens share: one vocabulary for a visit's state, the shift marks, weekdays and weeks.
// Pure view helpers. No data access, no rules: the rules live in ../domain and ../data.
import { html } from '../../../shared/html.js';
import { addDays, longDate } from '../domain/time.js';
import { shiftLabel } from '../domain/shifts.js';

export const STATE = Object.freeze({
  done: { word: 'Checked in', mark: '✓', tone: 'is-ok' },
  upcoming: { word: 'Upcoming', mark: '○', tone: '' },
  due: { word: 'Not checked in', mark: '!', tone: 'is-attention' },
  missed: { word: 'Missed', mark: '▲', tone: 'is-bad' },
  cancelled: { word: 'Cancelled', mark: '✕', tone: '' },
});

// Migration 1602 marks a past unattended visit missed on its check-in record; the appointment itself stays upcoming.
export function visitState(appointment, checkin, today) {
  if (appointment.status === 'cancelled') return 'cancelled';
  if (appointment.status === 'completed' || checkin?.status === 'checked_in') return 'done';
  if (checkin?.status === 'missed') return 'missed';
  if (appointment.scheduled_date <= today) return 'due';
  return 'upcoming';
}

const word = ({ word: w, mark, tone }) =>
  html`<span class="status-word${tone ? ` ${tone}` : ''}"><span aria-hidden="true">${mark}</span> ${w}</span>`;
// A thin boxed word with a mark, for any state that is not a visit state (a reminder, a share).
export const tag = (mark, text, tone = '') => word({ word: text, mark, tone });
export const stateWord = (state) => word(STATE[state]);

export const SHARE_WORD = Object.freeze({
  not_sent: { word: 'Not sent', mark: '○', tone: '' },
  sent: { word: 'Sent', mark: '✓', tone: 'is-ok' },
  changed: { word: 'Changed since sent', mark: '!', tone: 'is-attention' },
});
export const shareWord = (state) => word(SHARE_WORD[state]);

// Morning is a rounded square, Evening a diamond (the same marks as the Closing module). Decorative: the shift is always written too.
const MARK = { morning: 'cc-mark-morning', evening: 'cc-mark-evening' };
export const shiftMark = (shift) => html`<span class="cc-mark ${MARK[shift] ?? ''}" aria-hidden="true"></span>`;

export const shortWeekday = (iso) => longDate(iso).slice(0, 3);

const SHIFT_ORDER = { morning: 0, evening: 1 };
// Weeks start on Monday, like buildMonthGrid, so a Sunday visit sits at the end of its week.
export function groupByWeek(visits) {
  const weeks = new Map();
  for (const v of visits) {
    const offset = (new Date(`${v.scheduled_date}T00:00:00Z`).getUTCDay() + 6) % 7;
    const monday = addDays(v.scheduled_date, -offset);
    if (!weeks.has(monday)) weeks.set(monday, []);
    weeks.get(monday).push(v);
  }
  return [...weeks.keys()].sort().map((monday) => ({
    monday,
    rows: weeks.get(monday).sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date) || SHIFT_ORDER[a.shift] - SHIFT_ORDER[b.shift]),
  }));
}

// The sentence a screen reader hears for one calendar day.
export function dayLabel({ date, items, nameOf, stateOf }) {
  const [weekday, rest] = longDate(date).split(', ');
  const head = `${weekday} ${rest.replace(/ \d{4}$/, '')}`;
  if (items.length === 0) return `${head}, no visits`;
  const each = items.map((a) => `${nameOf(a.company_id)} ${shiftLabel(a.shift)}, ${STATE[stateOf(a)].word}`);
  return `${head}, ${items.length} visit${items.length === 1 ? '' : 's'}: ${each.join('; ')}`;
}
