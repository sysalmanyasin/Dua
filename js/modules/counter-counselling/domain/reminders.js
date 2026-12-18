// The three reminders. The database prepares the records (counselling_reminder_prepare); these rules mirror it so the screens can
// show what is due, and tests/fixtures/counselling-reminder-cases.json pins both sides to the same boundaries.
import { addDays, karachiInstant, longDate } from './time.js';

export const REMINDERS = Object.freeze({
  prev_day_4pm: { kind: 'prev_day_4pm', label: '4 PM the day before', short: 'Day before, 4 PM', toCompany: true },
  day_of_10am: { kind: 'day_of_10am', label: '10 AM on the day', short: 'Morning, 10 AM', toCompany: true },
  // Not a message to the company: at 6 PM, while the company has not checked in, pharmacy staff get a push to mark attendance.
  checkin_6pm: { kind: 'checkin_6pm', label: '6 PM staff alert: mark attendance', short: 'Evening, 6 PM (staff)', toCompany: false },
});
export const REMINDER_KINDS = Object.freeze(Object.keys(REMINDERS));

// [opens, closes) as instants, for an appointment date.
export function reminderWindow(kind, date) {
  if (kind === 'prev_day_4pm') return { opens: karachiInstant(addDays(date, -1), 16), closes: karachiInstant(date, 0) };
  if (kind === 'day_of_10am') return { opens: karachiInstant(date, 10), closes: karachiInstant(addDays(date, 1), 0) };
  if (kind === 'checkin_6pm') return { opens: karachiInstant(date, 18), closes: karachiInstant(addDays(date, 1), 0) };
  throw new Error(`Unknown reminder kind: ${kind}`);
}

// Which reminders should exist now for one appointment. `appointment` = { status, scheduled_date }, `checkin` = { status }.
// An appointment that is not upcoming, or a 6 PM reminder for someone already checked in, is never due.
export function dueReminders(appointment, checkin, now = new Date()) {
  if (!appointment || appointment.status !== 'upcoming') return [];
  const at = new Date(now).getTime();
  return REMINDER_KINDS.filter((kind) => {
    if (kind === 'checkin_6pm' && checkin?.status === 'checked_in') return false;
    const w = reminderWindow(kind, appointment.scheduled_date);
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

export function reminderMessage(kind, date) {
  if (kind === 'prev_day_4pm')
    return `Assalam-o-Alaikum! This is a reminder that your company's Counter Counselling session is scheduled for tomorrow, ${longDate(date)}. We look forward to meeting you.`;
  if (kind === 'day_of_10am')
    return 'Assalam-o-Alaikum! A gentle reminder that your Counter Counselling session is scheduled for today. Thank you.';
  // checkin_6pm is a staff push (counselling.checkin_due), not a WhatsApp text, so it has no company message.
  if (kind === 'checkin_6pm') throw new Error('The 6 PM reminder is a staff alert and has no company message');
  throw new Error(`Unknown reminder kind: ${kind}`);
}
