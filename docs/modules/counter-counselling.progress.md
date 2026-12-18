# Counter Counselling — progress

| Part | State |
|---|---|
| Range 1600–1650 reserved in `docs/MODULES.md` | Done |
| Migration `1600_counselling_core.sql` and DB test `1600_counselling_core_test.sql` | Done, passes on PostgreSQL 16 |
| Domain (`time`, `reminders`, `whatsapp`, `reporting`, `validation`) | Done, unit tested |
| Data layer and four screens (Upcoming, Monthly Schedule, Companies, Reports) | Done, not yet tried on a real phone |
| Migration `1601` (owner push per reminder, 5-minute schedule) and DB test | Done, applied live 17 Dec 2026 |
| Calendar view (month grid, day detail) | Done, unit tested; owner tried counselling on a phone 18 Dec 2026 |
| Migration `1603` (Morning/Evening shifts, 9 AM reminder, 1 PM / 6 PM attendance alert) | Done, DB tested |
| WhatsApp V2 (Cloud API provider) | Not started by design |

Update 18 Dec 2026: migration `1603` is live (registry version renamed to match), `notify-push` v38 carries the shift label, owner phone try-out done. Next: decide CCS-6; optional server-side scheduled preparation.
