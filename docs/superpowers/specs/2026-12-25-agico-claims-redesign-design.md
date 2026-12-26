# AGICO Claims screens: redesign (approved 25 Dec 2026)

**Intent:** staff open the module to see which claims need chasing. The screens should say that first.

**Goals:** a "Needs action" list and "where the money is" on the first page; one clear portal status per claim; no sideways sliding on phones; same look as the rest of the app (`hero`, tokens, underlined switches, ₨).

**Not changing:** database, permissions, import, portal checker interface, Excel and PDF files.

**Screens**
- Overview: total; Needs action (rejected, not found, missing details or warning, e-mails not processed), each a link to that list; portal stages with count and amount; months.
- Claims: search and portal status switch on top, other filters folded; a row shows patient, amount and the portal status (since #322 the only status); account, cheque and check time when opened.
- Opened claim: details, then "Correct details" (folded form), e-mails, history.
- Review: each claim says why it is there.
- E-mail: one line on whether imports are arriving, then the list.

**Approaches:** (a) restyle only: cheap, keeps the hard-to-act-on first page. (b) reorganise around chasing (chosen): same data, new order and words. (c) one single page: fewer taps, but too long on a phone.
