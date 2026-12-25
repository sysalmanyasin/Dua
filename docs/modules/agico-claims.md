# AGICO Claims

Claims read from AGICO e-mails. Migration `1800`, permissions `agico.view` and `agico.edit`, module `js/modules/agico-claims`.

- **Screens:** `/agico` totals, `/agico/claims` search, correction, history, Excel and PDF, `/agico/review`, `/agico/mail`.
- **Import:** `integrations/agico-gmail` (mailbox script, every 15 minutes) → Edge Function `agico-ingest` (secret `AGICO_INGEST_KEY`) → `agico_ingest_email`.
- **Access:** admins have it; give other staff the two permissions in Access.
- **Not done:** attachment files are not stored (they stay in Gmail), and card images are not read, so many employee CNICs are empty.
