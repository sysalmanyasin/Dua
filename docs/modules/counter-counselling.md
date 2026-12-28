# Counter Counselling Scheduler — module brief

Route prefix `/counter-counselling` · tables `counselling_*` · permissions `counter_counselling.view` and `counter_counselling.manage` · migrations `1600`–`1650` (reserved 16 Dec 2026, recorded in `docs/MODULES.md`) · all times Asia/Karachi.

## Scope
Companies and their WhatsApp representative, monthly counselling dates (5–8 companies a month), reschedule and cancel, check-in, three WhatsApp reminders, and a reporting dashboard computed from the records. It does not touch Tasks, Notifications or Foundation code and uses no paid service.

- **Calendar** (`/counter-counselling/calendar`): a read-only month grid (Monday start, Sunday kept) of every visit. Each day is a button; a visit is a pin with a shift mark and a state mark, and the picked day's visits sit in a sheet under the grid (on a wide screen, beside it). Neighbouring-month days show too. Built by `domain/calendar.js`; changes are still made in Monthly Schedule.
- **Screens (redrawn 19 Dec 2026, D-82):** Upcoming (Today and Coming up; a visit leaves once its date passes), Calendar, Monthly Schedule (daily load strip, "Needs a date", visits by week, Add and Change in a dialog, schedule sharing below the visits), Companies (list first, form on demand) and Reports (one month at a time, opening on the current month; attendance and figures first; Check-ins, Reminders and Timeline are closed folds). Look and layout only: no rule, permission, RPC or migration changed. One vocabulary for a visit: Checked in, Upcoming, Not checked in, Missed, Cancelled; a share is Sent, Not sent or Changed since sent. Shared view helpers are in `ui/view.js`; styles are in `css/counter-counselling.css` (all `cc-` classes).

## Structure
- `counselling_companies` — name, representative, WhatsApp number (digits with country code), active.
- `counselling_appointments` — company, date, month, status `upcoming | completed | cancelled`, metadata. One live appointment per company per day.
- `counselling_checkins` — one per appointment: `pending | checked_in | missed`, `checked_in_at`, `reminder_status` (`none | prepared | sent`, for the 6 PM reminder).
- `counselling_history` — append-only (trigger refuses update, delete and truncate). Also the idempotency ledger (unique key) and the reminder ledger (unique per appointment, reminder kind, appointment date and event).
- Reads: RLS for `view` or `manage`. Writes: RPCs only, each checking `counter_counselling.manage`, each taking an idempotency key.

## Rules (CCS-1 to CCS-10)
- CCS-1 Reminders (Asia/Karachi): the company gets WhatsApp reminders at 4 PM the day before and 9 AM on the day, for both shifts. Pharmacy staff get a push to mark attendance at 1 PM (Morning shift) or 6 PM (Evening shift) while the company has not checked in; the company gets no message for that. Windows are half-open: the 4 PM reminder closes at midnight, the others close at the end of the appointment day. The codes `day_of_10am` and `checkin_6pm` are stable identifiers kept from before the times changed (history is append-only); the screens show the real times.
- CCS-9 Shifts: each visit is in the Morning or Evening shift (`counselling_appointments.shift`, required). A company has one live visit per day. Reschedule can change the date, the shift, or both. Visits that existed before shifts were added became Morning. Reports add a Morning versus Evening split; the calendar and day list group by shift; pushes name the shift.
- CCS-10 Schedule sharing (migration 1605): on the Schedule screen, each company with live visits in the month has "Open WhatsApp" (the month's dates and shifts, manual `wa.me`) and "I sent it", which logs `schedule_shared` through `counselling_schedule_mark_shared`. The database builds the logged visit list from the appointments. A company shows "Changed since sent" when its dates or shifts no longer match the latest share, so the schedule can be sent again.
- CCS-2 The 6 PM staff alert is raised only while the check-in is not `checked_in`. It cannot be marked as sent (`counselling_reminder_mark_sent` refuses `checkin_6pm`).
- CCS-3 `counselling_reminder_prepare()` is idempotent; opening the Upcoming screen runs it. It also marks past, unattended appointments `missed`.
- CCS-4 Rescheduling gives the new date a clean reminder state (reminders are keyed by appointment date).
- CCS-5 Recording a check-in completes the appointment and logs two history rows. No screen offers a late check-in once the date has passed (owner, 28 Dec 2026); the database RPC still accepts one. On the appointment day staff can also mark a visit missed (migration 1607); no more reminders are prepared for it, and a check-in still undoes it.
- CCS-6 Attendance rate = checked-in ÷ all scheduled appointments of the company (cancelled ones included, as specified). **ASK owner:** should cancelled visits leave the denominator?
- CCS-7 WhatsApp V1 is manual: `wa.me` opens with the text filled in; the person presses Send, then taps "I sent it", which logs `reminder_sent`. The app cannot see whether Send was pressed, so it asks.
- CCS-8 Reporting stores no counters; `domain/reporting.js` recomputes from rows.

## WhatsApp provider interface
`domain/whatsapp.js`: a provider has `id`, `mode` (`manual` or `automatic`), `prepare({ number, message })` (no side effects) and `deliver(prepared)`. V1 is `createManualWaMeProvider()`. A Cloud API provider later is a new provider object (calling an Edge Function, credentials in Supabase secrets only), swapped in with `setWhatsAppProvider`; appointment, check-in and reminder logic do not change.

## Push notifications and schedule (migration 1601)
- A `pg_cron` job `counselling-reminders` runs `counselling_reminder_prepare_at(now())` every 5 minutes, so reminders are prepared on time with the app closed.
- Each newly prepared reminder calls `notify_owner` once: `counselling.reminder_ready` (4 PM and 10 AM, for the owner to send the WhatsApp) or `counselling.checkin_due` (6 PM, mark attendance; migration 1602) (the unique prepared row guarantees once; `dedupe_key` is a second guard). The 6 PM push is never made for a company that has checked in.
- The push names the company (owner exception, 17 Dec 2026, like the arrival alert). It carries no phone number. Wording: `supabase/functions/_shared/ntfy.ts`; tapping it opens `#/counter-counselling` (`hrefFor` in `_shared/fcm.ts`).
- `counselling.checkin_due` goes to everyone holding `counter_counselling.manage` (rule seeded by 1602) and, as with every alert, the owner/admin. Staff need the Dua Android app signed in.
- Recipients follow `app_push_rules` (default `%` to `notifications.view`, the owner). To also push to staff who manage counselling, add the rule `counselling.%` to `counter_counselling.manage` (`app_push_rule_set`).
- `notify-push` was redeployed with the new wording on 17 Dec 2026 (version 35).

## Foundation requests
1. **Menu entry.** Done on the owner's instruction: `'counter-counselling'` is in the `Admin & Tools` group of `DEFAULT_LAYOUT` (`js/shared/navLayout.js`, a one-line Foundation edit).
2. **Push wording and route.** Done on the owner's instruction: the `counselling.reminder_ready` wording in `supabase/functions/_shared/ntfy.ts`, its tap route in `_shared/fcm.ts`, and its label in `js/shared/alerts.js`.

## Handoff
Open items: real-phone try-out of the 19 Dec 2026 redraw (it was checked in a browser at 360 to 1280 px in light and dark, not on a phone); owner answer on CCS-6; the 6 PM reminder wording is ours (only 4 PM and 10 AM wording was specified). `npm run verify` and `npm run test:db` passed on the commit that introduced this file.
