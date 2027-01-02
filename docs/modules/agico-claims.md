# AGICO Claims

Claims read from AGICO e-mails. Migration `1800`, permissions `agico.view` and `agico.edit`, module `js/modules/agico-claims`.

- **Screens:** `/agico` needs action (rejected, not found, missing details or warning, e-mails not processed), money at each portal status, months; `/agico/claims` search, portal switch, more filters, Excel and PDF; a claim opens to its details, **Correct details** (needs `agico.edit`), e-mails and history; `/agico/review` with the reason on each claim; `/agico/mail` says when the last e-mail was saved and warns after 3 quiet days.
- **Import:** `integrations/agico-gmail` (mailbox script, every 15 minutes) → Edge Function `agico-ingest` (secret `AGICO_INGEST_KEY`) → `agico_ingest_email`.
- **Access:** admins have it; give other staff the two permissions in Access.
- **Not done:** attachment files are not stored (they stay in Gmail), and card images are not read, so many employee CNICs are empty.

## AGICO portal status

Migrations `1803`, `1805` and `1810`. A person downloads the claim file of each portal account (`hospital-claims.xlsx`, any time, about weekly) and uploads both on `/agico` under **Update from portal files** (needs `agico.edit`). Nothing signs in to the portal automatically; the earlier automated check was retired on 2 Jan 2027.

- **Reading** (`domain/portalFile.js`, in the browser): only claim numbers, states, cheque and bunch numbers and amounts are taken and sent. Only claims already in `agico_claims` are saved. Patient names stay in the file; never commit these files.
- **Status:** a cheque number → CHEQUE GENERATED; else STATUS `REJECTED` → REJECTED; else a bunch number → UNDER PROCESS; else Pending bill. A claim with several rows adds up its amounts. A claim in both files takes the state that has gone furthest.
- **Never backwards** (`agico_portal_file_save`): a cheque is not removed, Pending bill does not replace a later state, and CLEARED FOR PAYMENT (which the files cannot show) is not replaced by UNDER PROCESS.
- **Screens:** each claim row shows the portal status (cheque number and last updated time are inside the opened claim). A claim with no row is "Not checked". Read with `agico.view`.
- **Excel and PDF exports** show the portal status.
