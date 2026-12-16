# Counter Counselling Scheduler — module brief

Route prefix `/counter-counselling` · tables `counselling_*` · permissions `counter_counselling.view` and `counter_counselling.manage` · migrations `1600`–`1650` (reserved 16 Dec 2026, recorded in `docs/MODULES.md`) · all times Asia/Karachi.

## Scope
Companies and their WhatsApp representative, monthly counselling dates (5–8 companies a month), reschedule and cancel, check-in, three WhatsApp reminders, and a reporting dashboard computed from the records. It does not touch Tasks, Notifications or Foundation code and uses no paid service.

## Structure
- `counselling_companies` — name, representative, WhatsApp number (digits with country code), active.
- `counselling_appointments` — company, date, month, status `upcoming | completed | cancelled`, metadata. One live appointment per company per day.
- `counselling_checkins` — one per appointment: `pending | checked_in | missed`, `checked_in_at`, `reminder_status` (`none | prepared | sent`, for the 6 PM reminder).
- `counselling_history` — append-only (trigger refuses update, delete and truncate). Also the idempotency ledger (unique key) and the reminder ledger (unique per appointment, reminder kind, appointment date and event).
- Reads: RLS for `view` or `manage`. Writes: RPCs only, each checking `counter_counselling.manage`, each taking an idempotency key.

## Rules (CCS-1 to CCS-8)
- CCS-1 Reminders: 4 PM the day before, 10 AM on the day, 6 PM on the day. Windows are half-open: the 4 PM reminder closes at midnight (never sent as "tomorrow" on the day), the others close at the end of the appointment day.
- CCS-2 The 6 PM reminder is prepared only while the check-in is not `checked_in`.
- CCS-3 `counselling_reminder_prepare()` is idempotent; opening the Upcoming screen runs it. It also marks past, unattended appointments `missed`.
- CCS-4 Rescheduling gives the new date a clean reminder state (reminders are keyed by appointment date).
- CCS-5 Recording a check-in completes the appointment and logs two history rows. A missed visit can still be checked in late.
- CCS-6 Attendance rate = checked-in ÷ all scheduled appointments of the company (cancelled ones included, as specified). **ASK owner:** should cancelled visits leave the denominator?
- CCS-7 WhatsApp V1 is manual: `wa.me` opens with the text filled in; the person presses Send, then taps "I sent it", which logs `reminder_sent`. The app cannot see whether Send was pressed, so it asks.
- CCS-8 Reporting stores no counters; `domain/reporting.js` recomputes from rows.

## WhatsApp provider interface
`domain/whatsapp.js`: a provider has `id`, `mode` (`manual` or `automatic`), `prepare({ number, message })` (no side effects) and `deliver(prepared)`. V1 is `createManualWaMeProvider()`. A Cloud API provider later is a new provider object (calling an Edge Function, credentials in Supabase secrets only), swapped in with `setWhatsAppProvider`; appointment, check-in and reminder logic do not change.

## Foundation requests
1. **Menu entry.** Add `'counter-counselling'` to a group in `DEFAULT_LAYOUT` (`js/shared/navLayout.js`), for example `Admin & Tools`, then remove `hidden: true` from this module's `manifest.js`. Until then `tests/unit/nav-layout.test.js` fails for a visible module that is in no default group, so the manifest keeps it out of the side menu and the pages open by route only.
2. (A scheduled server-side preparation job could be added later in this module's range; V1 prepares when the screen opens.)

## Handoff
Open items: real-phone try-out; owner answer on CCS-6; the 6 PM reminder wording is ours (only 4 PM and 10 AM wording was specified). `npm run verify` and `npm run test:db` passed on the commit that introduced this file.
