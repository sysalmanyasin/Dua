# Access — progress

Updated: 15 December 2026  
Status: integrated foundation module on `main`; look and layout redrawn in the Dispensary Register (branch `redesign/access`, part of it already on `main` through pull request #247).

## Implemented source

The Access manifest registers the Users & Access page. The foundation implements authentication, MFA-gated administrative permissions, role templates, per-person allow/deny permissions, owner-managed user administration and staff username/PIN login. Self-sign-up has been removed; staff accounts are created by an authorized owner.

## Live evidence

The live registry contains the staff-login PIN migration `0014_staff_logins_pin4`, but it is recorded under timestamp version `20261121032408`. The live project has six active Edge Functions, including `staff-login`, `claim-account`, `admin-users` and `request-access`.

## Redesign (14 to 15 December 2026)

Web only, no database change, no behaviour change. `js/modules/access/data/api.js`, `js/shared/permissionGroups.js`, `supabase/` and the login screen were not touched.

- **By person:** ruled rows, one per person, with a summary line ("30 people · 2 locked · 3 disabled"). The state is a word with a separate mark (`✓ Active`, `! Locked`, `✕ Disabled`, `Owner account`), locked people float to the top with a red rule, and the one filled button is the one the state calls for (Unlock on a locked row, outlined Enable on a disabled one). Disable is quiet, last and never red; it still has no confirmation, as before.
- **Permissions** open inside that person's own row (as on the Audit team page). The shared panel's pinned bar is now one find row (search, save status, the failed-save message) about 64 px tall; the role choice and filters scroll away. Targets are 44 px and the checkbox is 28 px.
- **Set PIN** is the shared modal dialog. A refusal ("Choose a PIN that is not a year.") shows inside it as written, both fields are emptied, focus goes back to that person's Set PIN button however the dialog closes, and the dialog cannot be left while the save is in flight.
- **By permission:** the bold line is who holds it (six names, then "and N more"; a disabled holder says so); each person under an opened permission has a word and a mark.
- Notices are pinned under the header (the success one has Done); the panel's find row pins just below a showing notice.
- Tests added: `access-look`, `access-page` (behaviour record), `access-parts`, `access-rows`, `access-pin`, `access-bypermission`, `permission-panel-layout`, `access-review-fixes`.

Still rough: not tried on a real phone. See `docs/CHANGELOG.md`.

## Remaining

- Review staff PIN lifecycle, lockout, disable and recovery procedures as a single operational workflow.
- Review the 219 authenticated-callable SECURITY DEFINER RPC findings against the actual permission checks and intended callers.

## Verification boundary

CI run #401 passed the configured app, database and functions jobs on main commit `9669497`. This does not replace an owner/staff sign-in acceptance test on real devices.
