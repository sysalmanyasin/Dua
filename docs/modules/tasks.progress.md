# Tasks (Task Master) — progress

Database layer: applied live. `1200`–`1203` on 24 Nov 2026 (D-65). `1204` (inbox messages and overdue reminders) on 25 Nov 2026 (D-68). `1205` (owner-only permissions can no longer be granted to staff) and `1206` ("work handed in" goes to the Owner only; the waiting-to-check message is marked read once the task is decided) on 27 Nov 2026.

Screens: Stage 3b, built 24 Nov 2026 (D-67). Redrawn in the Dispensary Register on branch `redesign/tasks` (16 Dec 2026, D-80): look and layout only, no change to the domain layer, the data layer, the manifest, the database or any permission. Not merged yet.

Done and tested (unit, jsdom, data layer mocked): My Tasks, To Verify, All Tasks, Requests, Schedules, Team, the Owner guide (it had no test before the redraw) and the Home sections. Action Centre rules in migration 0703 (applied live 25 Nov 2026). Notices and reminders are live (1204, 1206); this progress file used to list them as "not done"; that was out of date.

Checked in a browser, against a stub backend with invented people and tasks (never production), at 360, 390, 768, 1024 and 1280 px in Light and Dark: no horizontal scroll, no console error, no tap target under 44 px, text contrast at least 4.5:1, plus the hand-in, send-back, approve, change-request, schedule and cancel workflows, a refresh while typing, and the keyboard.

Not done on purpose: attendance (D-51); announcements that need acknowledgement (D-68 (3)).

Not verified: the screens on a real phone or in the Android app's browser engine; whether the Owner's login holds `tasks.view_own` (in the stub the Owner sees "Tasks are not set up for your login" on My Tasks, as the database answers when there is no staff record); the Action Centre task rules with real overdue tasks (none existed when checked); realtime (the pages refresh every 60 seconds, on return and when back online); the messages and the 08:00 reminder on live data in this branch.

Known limits: the Owner has no screen to edit Action Centre rule severity yet (the database function exists). A task's detail opens inside the list, so there is no link to one task (D-67 (2)). Two parts use CSS `:has()` (the schedule form shows only the fields of the chosen repeat; the result message stays in view): a browser without it shows all the fields and the message at the top, as before. The list of tasks does not carry why a task was sent back, so My Tasks reads it from each returned task (at most five); if that read fails the row simply has no reason line. The old unscoped `tk-` rules in `css/tasks.css` are kept, fenced and frozen, for Home and the Inbox until they are redrawn.
