// Every figure is computed from the underlying rows each time. Nothing here is stored.
// Attendance rate = checked-in check-ins / total appointments (cancelled ones included, as specified).
const pct = (n, d) => (d === 0 ? null : Math.round((n / d) * 1000) / 10);

// Per-shift totals and attendance for a set of appointments and their check-ins.
export function shiftSplit(apps, cks) {
  const out = {};
  for (const shift of ['morning', 'evening']) {
    const mine = apps.filter((a) => a.shift === shift);
    const ids = new Set(mine.map((a) => a.id));
    const checkedIn = cks.filter((c) => ids.has(c.appointment_id) && c.status === 'checked_in').length;
    out[shift] = { total: mine.length, checkedIn, attendanceRate: pct(checkedIn, mine.length) };
  }
  return out;
}

export function companyReport(companyId, { appointments = [], checkins = [], history = [] } = {}) {
  const apps = appointments.filter((a) => a.company_id === companyId);
  const ids = new Set(apps.map((a) => a.id));
  const cks = checkins.filter((c) => ids.has(c.appointment_id));
  const events = history.filter((h) => h.company_id === companyId);
  const total = apps.length;
  const completed = apps.filter((a) => a.status === 'completed').length;
  const cancelled = apps.filter((a) => a.status === 'cancelled').length;
  const pendingApps = apps.filter((a) => a.status === 'upcoming');
  const checkedIn = cks.filter((c) => c.status === 'checked_in').length;
  const missed = cks.filter((c) => c.status === 'missed' && apps.find((a) => a.id === c.appointment_id)?.status === 'upcoming').length;
  // WhatsApp reminders to the company are the 4 PM one (and, in old records, the retired day-of one). The 6 PM item is a staff alert, counted on its own.
  const toCompany = (e) => e.reminder_kind !== 'checkin_6pm';
  const prepared = events.filter((e) => e.event_type === 'reminder_prepared' && toCompany(e));
  const sent = events.filter((e) => e.event_type === 'reminder_sent' && toCompany(e));
  const staffAlerts = events.filter((e) => e.event_type === 'reminder_prepared' && !toCompany(e));
  return {
    total,
    completed,
    cancelled,
    pending: pendingApps.length - missed,
    missed,
    checkedIn,
    attendanceRate: pct(checkedIn, total),
    byShift: shiftSplit(apps, cks),
    checkins: cks
      .map((c) => ({ ...c, scheduled_date: apps.find((a) => a.id === c.appointment_id)?.scheduled_date }))
      .sort((a, b) => (b.scheduled_date ?? '').localeCompare(a.scheduled_date ?? '')),
    reminders: {
      prepared: prepared.length,
      sent: sent.length,
      waiting: Math.max(prepared.length - sent.length, 0),
      staffAlerts: staffAlerts.length,
    },
    reminderHistory: [...prepared, ...sent, ...staffAlerts].sort((a, b) => b.created_at.localeCompare(a.created_at)),
  };
}

export function combinedReport(data) {
  const ids = [...new Set((data.appointments ?? []).map((a) => a.company_id))];
  const parts = ids.map((id) => companyReport(id, data));
  const sum = (k) => parts.reduce((n, p) => n + p[k], 0);
  const total = sum('total');
  const checkedIn = sum('checkedIn');
  return {
    companies: ids.length,
    total,
    completed: sum('completed'),
    cancelled: sum('cancelled'),
    pending: sum('pending'),
    missed: sum('missed'),
    checkedIn,
    attendanceRate: pct(checkedIn, total),
    remindersSent: parts.reduce((n, p) => n + p.reminders.sent, 0),
    byShift: shiftSplit(data.appointments ?? [], data.checkins ?? []),
  };
}

// The records that belong to one month (YYYY-MM-01). A visit, its check-in and its history follow the visit's date;
// an event with no visit (a company change) follows the Karachi day it happened, given by `dateOf`.
export function inMonth({ appointments = [], checkins = [], history = [] }, month, { dateOf } = {}) {
  const key = month.slice(0, 7);
  const visitMonth = new Map(appointments.map((a) => [a.id, a.scheduled_date.slice(0, 7)]));
  return {
    appointments: appointments.filter((a) => visitMonth.get(a.id) === key),
    checkins: checkins.filter((c) => visitMonth.get(c.appointment_id) === key),
    history: history.filter((h) => (visitMonth.get(h.appointment_id) ?? dateOf(h).slice(0, 7)) === key),
  };
}

// Timeline for a company between two Karachi dates (inclusive), newest first. `dateOf` turns an event into its Karachi date.
export function filterTimeline(events, { from = '', to = '', dateOf } = {}) {
  return (events ?? [])
    .filter((e) => {
      const d = dateOf(e);
      return (!from || d >= from) && (!to || d <= to);
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export const EVENT_LABELS = {
  company_created: 'Company added',
  company_updated: 'Company details changed',
  company_activated: 'Company activated',
  company_deactivated: 'Company deactivated',
  appointment_created: 'Appointment scheduled',
  appointment_rescheduled: 'Appointment rescheduled',
  appointment_cancelled: 'Appointment cancelled',
  appointment_status_changed: 'Appointment status changed',
  checkin_recorded: 'Check-in recorded',
  checkin_missed: 'Check-in missed',
  reminder_prepared: 'Reminder prepared',
  reminder_sent: 'Reminder sent',
};
