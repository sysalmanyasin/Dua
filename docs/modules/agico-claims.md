# AGICO Claims

Claims read from AGICO e-mails. Migration `1800`, permissions `agico.view` and `agico.edit`, module `js/modules/agico-claims`.

- **Screens:** `/agico` needs action (rejected, not found, missing details or warning, e-mails not processed), money at each portal status, months; `/agico/claims` search, portal switch, more filters, Excel and PDF; a claim opens to its details, **Correct details** (needs `agico.edit`), e-mails and history; `/agico/review` with the reason on each claim; `/agico/mail` says when the last e-mail was saved and warns after 3 quiet days.
- **Import:** `integrations/agico-gmail` (mailbox script, every 15 minutes) → Edge Function `agico-ingest` (secret `AGICO_INGEST_KEY`) → `agico_ingest_email`.
- **Access:** admins have it; give other staff the two permissions in Access.
- **Not done:** attachment files are not stored (they stay in Gmail), and card images are not read, so many employee CNICs are empty.

## AGICO portal status

Migrations `1803`–`1805`. A private job (repository `portal-status-check`) runs daily at 4 pm Pakistan time, looks claims up on the AGICO portal and saves the answer in `agico_portal_status`. This is the only status the screens and exports show. The older `agico_claims.status` column (approved, billed, paid, rejected) is still in the database but is no longer shown or edited.

- **Screens:** each claim row shows the portal status (account, cheque number and last checked time are inside the opened claim); `/agico/claims` switches by portal status; `/agico` shows the count and amount at each one. REJECTED and Not found are highlighted. A claim with no row is "Not checked"; unknown values are shown as saved.
- **Read access:** `agico.view`. The app cannot write it.
- **Job interface (do not change names, parameters or results):** `agico_checker_claims(p_key, p_limit)`, `agico_checker_open_claims(p_key)` (all but CHEQUE GENERATED) and `agico_checker_save(p_key, p_rows)`. They are the only functions a signed-out visitor may run, and refuse without the access key.
- **Key:** only its SHA-256 hash is stored, in `agico_checker_key`, and it is not in this repository. Setup and rotation: `docs/RUNBOOK.md`.
- **Excel and PDF exports** show the portal status.
