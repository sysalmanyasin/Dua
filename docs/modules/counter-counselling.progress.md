# Counter Counselling — progress

| Part | State |
|---|---|
| Range 1600–1650 reserved in `docs/MODULES.md` | Done |
| Migration `1600_counselling_core.sql` and DB test `1600_counselling_core_test.sql` | Done, passes on PostgreSQL 16 |
| Domain (`time`, `reminders`, `whatsapp`, `reporting`, `validation`) | Done, unit tested |
| Data layer and the five screens (Upcoming, Calendar, Monthly Schedule, Companies, Reports) | Done; redrawn 19 Dec 2026 (D-82), not yet tried on a real phone |
| Migration `1601` (owner push per reminder, 5-minute schedule) and DB test | Done, applied live 17 Dec 2026 |
| Calendar view (month grid, day detail) | Done, unit tested; owner tried counselling on a phone 18 Dec 2026 |
| Migration `1603` (Morning/Evening shifts, 9 AM reminder, 1 PM / 6 PM attendance alert) | Done, DB tested |
| Migration `1602` (6 PM staff alert; marks past unattended visits missed on the check-in record) | Done, DB tested, applied live 17 Dec 2026 |
| Migration `1605` (schedule sharing: `schedule_shared`, `counselling_schedule_mark_shared`) | Done, DB tested (#281) |
| Redesign of all five screens (`redesign/counter-counselling`, D-82) | Built and checked in a browser; owner merges; real-phone try-out pending |
| WhatsApp V2 (Cloud API provider) | Not started by design |

Update 19 Dec 2026: the five screens are redrawn on `redesign/counter-counselling` (look and layout only; spec `docs/superpowers/specs/2026-12-19-counter-counselling-redesign-design.md`, plan `docs/superpowers/plans/2026-12-19-counter-counselling-redesign.md`). Migrations in this range: `1600` to `1603` and `1605`.

Update 18 Dec 2026: migration `1603` is live (registry version renamed to match), `notify-push` v38 carries the shift label, owner phone try-out done. Next: decide CCS-6; optional server-side scheduled preparation.
