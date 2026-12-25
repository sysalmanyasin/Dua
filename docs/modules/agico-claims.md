# AGICO Claims

Claims read from AGICO e-mails. Migration `1800`, permissions `agico.view` and `agico.edit`, module `js/modules/agico-claims`.

- **Screens:** `/agico` totals, `/agico/claims` search, correction, history, Excel and PDF, `/agico/review`, `/agico/mail`.
- **Import:** `integrations/agico-gmail` (mailbox script, every 15 minutes) → Edge Function `agico-ingest` (secret `AGICO_INGEST_KEY`) → `agico_ingest_email`.
- **Access:** admins have it; give other staff the two permissions in Access.
- **Not done:** attachment files are not stored (they stay in Gmail), and card images are not read, so many employee CNICs are empty.

## AGICO portal status

Migrations `1803`–`1805`. A private job (repository `portal-status-check`) runs daily at 4 pm Pakistan time, looks claims up on the AGICO portal and saves the answer in `agico_portal_status`. This is the only status the screens and exports show. The older `agico_claims.status` column (approved, billed, paid, rejected) is still in the database but is no longer shown or edited.

- **Screens:** each claim row shows portal status, portal account, cheque number and last checked time; `/agico/claims` filters by portal status; `/agico` counts each one. REJECTED and Not found are highlighted. A claim with no row is "Not checked"; unknown values are shown as saved.
- **Read access:** `agico.view`. The app cannot write it.
- **Job interface (do not change names, parameters or results):** `agico_checker_claims(p_key, p_limit)`, `agico_checker_open_claims(p_key)` (all but CHEQUE GENERATED) and `agico_checker_save(p_key, p_rows)`. They are the only functions a signed-out visitor may run, and refuse without the access key.
- **Key:** only its SHA-256 hash is stored, in `agico_checker_key`, and it is not in this repository. Setup and rotation: `docs/RUNBOOK.md`.
- **Excel and PDF exports** show the portal status.
