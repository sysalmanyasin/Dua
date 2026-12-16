# Counter Counselling — progress

| Part | State |
|---|---|
| Range 1600–1650 reserved in `docs/MODULES.md` | Done |
| Migration `1600_counselling_core.sql` and DB test `1600_counselling_core_test.sql` | Done, passes on PostgreSQL 16 |
| Domain (`time`, `reminders`, `whatsapp`, `reporting`, `validation`) | Done, unit tested |
| Data layer and four screens (Upcoming, Monthly Schedule, Companies, Reports) | Done, not yet tried on a real phone |
| WhatsApp V2 (Cloud API provider) | Not started by design |

Next: owner phone try-out; decide CCS-6; optional server-side scheduled preparation.
