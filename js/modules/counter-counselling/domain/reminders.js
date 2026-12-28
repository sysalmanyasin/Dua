// The three reminders. Codes day_of_10am and checkin_6pm are stable identifiers (history is append-only and already uses them): the real
// times are 9 AM on the day, and 1 PM (Morning shift) or 6 PM (Evening shift) for the staff attendance alert.
// The three reminders. The database prepares the records (counselling_reminder_prepare); these rules mirror it so the screens can
// show what is due, and tests/fixtures/counselling-reminder-cases.json pins both sides to the same boundaries.
import { addDays, karachiInstant, longDate } from './time.js';
import { SHIFTS, shiftLabel } from './shifts.js';

export const REMINDERS = Object.freeze({
  prev_day_4pm: { kind: 'prev_day_4pm', label: '4 PM the day before', short: 'Day before, 4 PM', toCompany: true },
  day_of_10am: { kind: 'day_of_10am', label: '9 AM on the day', short: 'Day of, 9 AM', toCompany: true },
  // Not a message to the company: at 6 PM, while the company has not checked in, pharmacy staff get a push to mark attendance.
  checkin_6pm: { kind: 'checkin_6pm', label: 'Staff alert: mark attendance', short: 'Staff alert', toCompany: false },
});
export const REMINDER_KINDS = Object.freeze(Object.keys(REMINDERS));

// [opens, closes) as instants, for an appointment date and shift.
export function reminderWindow(kind, date, shift = 'evening') {
  if (kind === 'prev_day_4pm') return { opens: karachiInstant(addDays(date, -1), 16), closes: karachiInstant(date, 0) };
  if (kind === 'day_of_10am') return { opens: karachiInstant(date, 9), closes: karachiInstant(addDays(date, 1), 0) };
  if (kind === 'checkin_6pm')
    return {
      opens: karachiInstant(date, (SHIFTS[shift] ?? SHIFTS.evening).attendanceAlertHour),
      closes: karachiInstant(addDays(date, 1), 0),
    };
  throw new Error(`Unknown reminder kind: ${kind}`);
}

// Which reminders should exist now for one appointment. `appointment` = { status, scheduled_date }, `checkin` = { status }.
// An appointment that is not upcoming or is marked missed, or a 6 PM reminder for someone already checked in, is never due.
export function dueReminders(appointment, checkin, now = new Date()) {
  if (!appointment || appointment.status !== 'upcoming' || checkin?.status === 'missed') return [];
  const at = new Date(now).getTime();
  return REMINDER_KINDS.filter((kind) => {
    if (kind === 'checkin_6pm' && checkin?.status === 'checked_in') return false;
    const w = reminderWindow(kind, appointment.scheduled_date, appointment.shift);
    return at >= w.opens.getTime() && at < w.closes.getTime();
  });
}

// The records (from counselling_history) of one reminder: { prepared, sent } for this appointment, kind and its current date.
export function reminderState(history, appointmentId, kind, date) {
  const mine = (history ?? []).filter(
    (h) => h.appointment_id === appointmentId && h.reminder_kind === kind && h.reminder_for_date === date,
  );
  return { prepared: mine.some((h) => h.event_type === 'reminder_prepared'), sent: mine.some((h) => h.event_type === 'reminder_sent') };
}

export function reminderMessage(kind, date, shift) {
  if (kind === 'prev_day_4pm')
    return [
      'Assalam-o-Alaikum,',
      '',
      'This is a reminder of your Counter Counselling session tomorrow.',
      '',
      `Date: ${longDate(date)}`,
      `Shift: ${shiftLabel(shift)}`,
      "Venue: Fazal Din's Pharma Plus, Bahria Town",
      '',
      'We look forward to seeing you.',
      'Thank you.',
    ].join('\n');
  if (kind === 'day_of_10am')
    return 'Assalam-o-Alaikum! A gentle reminder that your Counter Counselling session is scheduled for today. Thank you.';
  // checkin_6pm is a staff push (counselling.checkin_due), not a WhatsApp text, so it has no company message.
  if (kind === 'checkin_6pm') throw new Error('The 6 PM reminder is a staff alert and has no company message');
  throw new Error(`Unknown reminder kind: ${kind}`);
}
