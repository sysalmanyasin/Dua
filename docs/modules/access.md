# Access — module brief

> **Reading this file (11 Dec 2026):** status lines and counts in this document are dated snapshots (most are from 22 Nov 2026) and are **not** kept current. For what the code contains now (routes, permissions, migration ranges, tests) see [MODULE_FACTS.md](../MODULE_FACTS.md); for what is deployed, tested or accepted see [PROJECT_STATUS.md](../PROJECT_STATUS.md) and [TEST_ACCEPTANCE_MATRIX.md](../TEST_ACCEPTANCE_MATRIX.md).

**Purpose:** provide the owner with one permission-gated place to manage staff logins and each person's effective application access.

## Current implementation

- Registered module id: `access`; route: `/access`; manifest permission: `users.manage`.
- The Users & Access page lists profiles linked to Staff Registry people, role templates and disabled/locked state.
- A **By person | By permission** toggle switches the page between each person's permissions and, for every permission, who holds it (read-only; role preset plus personal override, owner left out). The By permission view reads all `user_permissions` rows, which RLS allows for `users.manage`.
- Owner actions include changing a staff role, setting a new 4-digit PIN, unlocking a PIN lockout, enabling/disabling a login, and setting per-person permission overrides.
- Effective access is role preset plus personal override; an explicit deny wins over the role default. Admin access remains governed by the database MFA/aal2 rule.
- Login creation is owner-managed from the Staff Registry; self-sign-up and public access-request onboarding have been removed.
- `staff-login` authenticates username/PIN and applies rate/lockout controls. `admin-users` verifies the caller's `users.manage` permission before create/set-PIN/unlock/disable actions.

## Code ownership

- `js/modules/access/manifest.js`: route and permission metadata.
- `js/modules/access/data/api.js`: profile, permission catalog and override reads; RPC/Edge Function actions.
- `js/modules/access/ui/page.js`: Users & Access page, including the By permission view (`buildPermissionRows` / `filterPermissionRows` in `permissionGroups.js`).
- `js/shared/permissionPanel.js` + `permissionGroups.js` + `css/permissions.css`: the grouped checkbox list (also used by Audit team access). A checkbox shows the final result; the stored value is the smallest change (nothing when it matches the role preset, else a personal Allow or Deny). One logged `set_user_permission` call per change; the list updates in place and a failed save puts the row back.
- `supabase/functions/staff-login/` and `admin-users/`: staff authentication and owner-managed account operations.
- `tests/unit/permission-groups.test.js`, `permission-panel.test.js`: grouping, checkbox rules and the panel in a DOM; `tests/unit/edge-admin-users.test.js`, `edge-staff-login.test.js`, `manager-staff-login.test.js`: the account functions and the registry login screen. (A file `access-domain.test.js` named here before 11 Dec 2026 does not exist; the module has no `domain/` folder.) Since 15 Dec 2026 the module's look and page also have tests: `access-look.test.js` (stylesheet token guards and a dead-class guard), `access-page.test.js` (the behaviour record: every action, message and refusal), `access-parts.test.js`, `access-rows.test.js`, `access-pin.test.js` (the Set PIN dialog), `access-bypermission.test.js`, `permission-panel-layout.test.js` and `access-review-fixes.test.js`. `data/api.js` still has no test file of its own. The UI is `ui/page.js` (events and state), `ui/parts.js` (rows, state words, notices, holders) and `ui/pinDialog.js`.

## Security boundaries

- Do not expose PINs or derived passwords to the browser, logs or activity records.
- Do not create a second permission engine. Database `has_perm` and RLS/function checks remain authoritative; the UI calculation is presentation only.
- Owner/admin actions require `users.manage`; administrative permissions require MFA at the database layer.
- Keep username/PIN validation, weak-PIN rejection, lockout and disable semantics consistent between Edge Functions, database and UI.

## Remaining work

- Owner/staff sign-in, 5-wrong-PIN lockout, owner unlock and disable were confirmed by the owner on a real phone on 1 Dec 2026. A staff-side PIN change on a real phone is not recorded separately.
- Review staff PIN lifecycle, lockout abuse/recovery and account-expiry operations.
- Review authenticated-callable SECURITY DEFINER functions for explicit permission checks and least-privilege grants; do not blanket-revoke them.

See [Access progress](access.progress.md), [Security Model](../SECURITY_MODEL.md) and [Master Module Progress Register](../MODULE_PROGRESS_REGISTER.md).
