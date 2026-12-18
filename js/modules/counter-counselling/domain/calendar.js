// A month as weeks of day cells, with each day's visits. Pure: the screen only draws it.
import { addDays, monthOf } from './time.js';

const dayOfWeek = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 = Sunday

export function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 10);
}

// Weeks start on Monday by default. Cells outside the month are kept so every week has seven days.
export function buildMonthGrid(month, appointments = [], { today = '', weekStartsOn = 1 } = {}) {
  const first = monthOf(month);
  const next = shiftMonth(first, 1);
  const lead = (dayOfWeek(first) - weekStartsOn + 7) % 7;
  const start = addDays(first, -lead);
  const byDate = new Map();
  for (const a of appointments) {
    if (!byDate.has(a.scheduled_date)) byDate.set(a.scheduled_date, []);
    byDate.get(a.scheduled_date).push(a);
  }
  const weeks = [];
  for (let cursor = start; cursor < next || weeks.length === 0 || weeks[weeks.length - 1].length < 7;) {
    const week = [];
    for (let i = 0; i < 7; i++, cursor = addDays(cursor, 1)) {
      const items = (byDate.get(cursor) ?? []).slice().sort((x, y) => x.id.localeCompare(y.id));
      week.push({
        date: cursor,
        day: Number(cursor.slice(8, 10)),
        inMonth: cursor >= first && cursor < next,
        isToday: cursor === today,
        items,
      });
    }
    weeks.push(week);
    if (cursor >= next) break;
  }
  return weeks;
}

export const weekdayLabels = (weekStartsOn = 1) => {
  const all = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return [...all.slice(weekStartsOn), ...all.slice(0, weekStartsOn)];
};

// Cancelled visits stay visible (struck through) so a day's history is not hidden.
export const dayCounts = (items) => ({
  live: items.filter((a) => a.status !== 'cancelled').length,
  cancelled: items.filter((a) => a.status === 'cancelled').length,
});

// A day's visits split by shift, in the order Morning then Evening.
export const byShift = (items) => ({
  morning: items.filter((a) => a.shift === 'morning'),
  evening: items.filter((a) => a.shift === 'evening'),
});
