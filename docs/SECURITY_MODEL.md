# Security Model (as built)

> **Live security shape re-read on 10 Dec 2026 (read-only, project `DuaPharmaPlus`, 167 migrations):** 148 public tables, 0 without RLS; 8 views, all `security_invoker`; 477 routines, 409 SECURITY DEFINER, 0 without a pinned `search_path`; `anon` can execute 0 public functions and read 0 public tables; 80 permission keys; 111 policies. **Not verified in this reconciliation:** Auth settings (MFA enforcement, password policy, rate limits), CORS behaviour of each function, deployed function bodies versus the repository (KI-10), the Supabase security advisor, the Windows server hardening, real-device behaviour. The paragraph below is the earlier local-database check and is kept as history.
>
> **Earlier check, 28 Nov 2026 (Audit 0 follow-up, `main` at `8b637be`, 143 migrations including `1004` and `1405`).** Checked on a locally migrated PostgreSQL 16 database built from all 143 migrations: 142 public tables, all with RLS (31 have no policy, so they are closed to browsers); 382 SECURITY DEFINER functions, none without a pinned `search_path`; 8 views, all `security_invoker`; no grant to `anon` on any table, view or sequence; **five non-definer functions were executable by `anon` until `1004` and `1405` (KI-1, closed 28 Nov)**. These are guarded by `supabase/tests/0999_global_exposure_test.sql`. **Statements about the live project below (counts, advisor findings, applied migrations) are recorded from earlier sessions and were not re-checked.** The 22 Nov live figures (124 tables, 283 definer functions) pre-date later migrations and are not comparable with the local count. Handler tests for the Edge Functions are in `tests/unit/edge-*.test.js` (11 function folders on 11 Dec 2026; `_shared` helpers have their own tests).






> The complete list of permission keys, role templates and where each is used: [PERMISSIONS.md](PERMISSIONS.md).


## Authentication and function surface: source-verified facts (11 Dec 2026)

Read from the code on `main` (`757e3c2`); not tested against a live browser or real Auth for this audit.

- **Staff PIN lockout:** 5 failed attempts per username and 30 per address (hashed) within 60 minutes (`MAX_FAILS_PER_USER`, `MAX_FAILS_PER_IP`, `LOCK_WINDOW_MIN` in `supabase/functions/_shared/validate.ts`). The attempt is reserved in the database before Supabase Auth is called, under per-username and per-address advisory locks (`login_attempt_reserve`, migration `1409`), and a locked caller records nothing, so it cannot extend the lock. `isWeakPin` (same file) refuses 0000 and simple runs when the owner sets a PIN.
- **Owner and admin rights:** an admin holds every permission only at MFA level `aal2`; this is enforced inside `has_perm` in the database (migration `0001`, `coalesce(auth.jwt() ->> 'aal', '') = 'aal2'`), so `admin-users` and every `has_perm` check inherit it. Whether the owner account has a verified second factor in Supabase Auth, and the Auth password and rate-limit settings, were **not read** here.
- **CORS (browser-called functions):** `corsHeaders` in `_shared/http.ts` allows exactly one origin, the Edge secret `ALLOWED_ORIGIN`; any other origin (including the text `null`) gets no `Access-Control-Allow-Origin`. Allowed methods `POST, OPTIONS`. Device and scheduler endpoints are not browser endpoints and rely on their own secret or token instead. Not exercised against the live origin here.
- **Shared secrets:** the scheduler and backup calls to the push sender send `x-ops-secret` and are compared in constant time (`safeEqual`) against `NOTIFY_DRAIN_SECRET` or `OPS_REPORT_SECRET`. Secret values were never read.
- **Function surface:** 11 function folders; `supabase/config.toml` sets `verify_jwt = false` for the functions that check their own credential; `notify-ntfy` is not listed there and is not deployed.

## Identity
| Who | Sign-in | Notes |
|---|---|---|
| Owner / manager | email + password + **authenticator code (MFA)** | Without MFA the database grants **no** permission (`has_perm` requires aal2). Created only in the Supabase dashboard, then made owner once. |
| Staff | **username + 4-digit PIN** | Supabase needs an e-mail, so a hidden address `username@staff.dua.invalid` is used. The stored password is derived from the PIN, username and the server secret `PIN_PEPPER` (Auth needs 6+ characters). Repeats, runs, pairs and years are refused. Login runs through the `staff-login` function: 5 wrong PINs lock the account 1 hour (30 per address per hour); the owner can unlock. Older 6-digit PINs still work until reset. |
| New people | owner creates the login from the Staff Registry | No self sign-up. Only `users.manage` (owner, with MFA) can create a login, set a PIN, unlock or disable. The PIN is chosen by the owner, never shown back and never written to the activity log. |
No public sign-up exists. A disabled person loses access immediately (database check) and cannot refresh a session.

## Authorisation
Roles are **templates**; real access is a set of named permissions with per-person *Allow* / *Deny* (deny wins). `has_perm(key)` is used inside every row-level-security policy and every function, so hiding a menu is only a convenience. The live catalog contained 70 permission keys on 21 Nov 2026; see the full catalog in `docs/ADMIN_GUIDE.md`.

What a **basic staff member** can reach, by design: their own sign-in, the Last Day total (one function that returns only the latest *closed* day), and whatever the owner explicitly grants. They cannot read sales history, targets, credit, salaries or other people's data; the tests prove each of those is refused.

## Database rules
1. RLS on every table; `anon` has no table grants and no function grants (verified locally and on the live project on 28 Nov; five functions that kept the built-in PUBLIC execute right were revoked by `1004` and `1405`, KI-1); browsers have no direct write access to business tables.
2. Writes go through functions that check the permission, validate, and log. Corrections keep the old version and a reason. The activity log is append-only (a trigger refuses changes, even for the owner of the database).
3. `security definer` functions have a fixed `search_path` and execute only for the roles that need them.
4. Idempotency keys make retried saves safe.
5. Views run with the caller's permissions (`security_invoker`).
6. Internal functions that only other `security definer` functions call have every execute grant revoked (`public`, `anon`, `authenticated`). Example: `audit_compile_round_core` (0412) lets an Individual Audit compile itself on submit without giving staff the `audit.compile` permission; a test proves a counter gets "permission denied" on it and still cannot compile by hand.

## Browser
Strict Content Security Policy (see `index.html`; it allows `'wasm-unsafe-eval'` for the barcode scanner's WebAssembly reader, Google's sign-in script and frame, and connections to Supabase, Gmail and Google sign-in only), vendored libraries with recorded hashes, escaped templates, no inline handlers or styles, only the public publishable key in the code, the service-role key only inside Edge Function secrets. Sign-out removes unsent drafts and page hand-offs from the phone.

## Gmail
Google sign-in is used **only to send mail from the owner's own Gmail** (scope `gmail.send`: it cannot read mail). The access token is kept in memory only and never stored. Message headers cannot be injected (line breaks in subjects/addresses are removed; addresses are validated; up to 10 recipients).

## Own-phone (BYOD) controls
The owner can disable any person at once. Check-list drafts on a phone are cleared at sign-out. No sales totals, credit or salary data are cached on a staff phone.

## What is tested to fail
Anonymous reads nothing · a basic staff member cannot read sales history, salaries, credit, targets, monthly or client summaries, or another person's preferences · cannot enter, correct or set targets without the permission · cannot forge the activity log · cannot promote themselves · an owner without MFA has no permissions · disabled and expired logins stop · second use of an idempotency key by another person is refused · the check-list and field functions refuse people without the matching permission. (Database suite: 3,000+ checks across 119 files; see `docs/TESTING.md`. The PIN lockout, the owner-only login management and the device-secret endpoints are also covered at handler level in `tests/unit/edge-*.test.js`.)

## Known gaps and accepted risks
| Item | Status |
|---|---|
| **Automatic backups** | **Live since 13 Nov 2026**; first good encrypted Drive backup recorded and checksum verified. Passphrase mode (D-38a). **Still unproven:** restore from an actual Drive backup into a separate real Supabase project (RUNBOOK §6). Local 39/39 restore is not a substitute. |
| Backup credential | The database password is a GitHub environment secret limited to `main`. A leak would allow reading the database. Rotate it by resetting the database password and updating the secret. |
| Push transport | **Current: Firebase Cloud Messaging** through `notify-push` (live `notify-drain` cron posts to it, read 10 Dec 2026). The service-account JSON (`FCM_SERVICE_ACCOUNT`) is an Edge Function secret; phones are registered in `app_devices` and routed by `app_push_rules`; a dead push address is switched off automatically. Message text is generic except the closing push (D-62), the closing-correction push (D-63), the audit-round push (D-64) and the arrival push with the person's name (D-72), so those figures and names pass through Google. **Retired: the public ntfy topic** (`notify-ntfy`, not deployed): while it was in use, anyone who learned the topic could read or fake pushes. Whether the `NTFY_TOPIC` secret was removed from the project is **not verified** (secret values are not readable). |
| `public.rls_auto_enable()` | **Hardened 13 Nov 2026** (execute revoked from `PUBLIC` and `anon`) **and 23 Nov 2026** (migration `0017` also revokes `authenticated`). The earlier note that `authenticated` had to keep execute because of an event-trigger constraint was re-tested: on PostgreSQL 16 an event trigger does not need the DDL-running role to hold execute, and on the live project a probe table created after the change still received row level security (probe table dropped). The owner and `service_role` keep execute. Rollback: `grant execute on function public.rls_auto_enable() to authenticated;`. |
| Deployment is not gated by CI | GitHub Pages publishes from `main` on its own, in parallel with CI (KI-4). Branch protection not verified. |
| Functions callable by the visitor role | None (KI-1 closed 28 Nov by `1004` and `1405`; `0999` now fails if any function becomes callable by `anon`). New functions must revoke `execute` from `public, anon` themselves. |
| Retired Edge Functions still deployed | `claim-account` and `request-access` are still deployed on the live project as inert stubs that return `410 Gone`, with `verify_jwt = true` since 29 Nov 2026 (version 39), and no source in the repo. They need deleting in the dashboard (KI-9). |
| Edge Function auth surface | `supabase/config.toml` sets `verify_jwt = false` for the functions listed there; each checks its own credential (PIN lockout, `users.manage`, shared secret or per-device secret). `notify-ntfy` is not listed there. Handler tests cover all nine. |
| Candela Gateway client runs with an over-powered account | The client on SERVER16 runs as Windows account `fdpp`, which is sysadmin, `db_owner`, `db_datawriter` and `db_ddladmin` on the Candela database. The owner accepted this on 7 Dec 2026 (D-74, KI-13). Read-only is therefore enforced by the code, not by the account: every query file is hash-locked in `candela-gateway/queries.json` (the client refuses a changed file), a guard rejects anything but `DECLARE/SET/WITH/SELECT`, CI repeats the check, and the client refuses to start with an elevated account unless `allowElevatedAccount` is set in `config.json`. The folder `D:\candela-gateway` must be writable by administrators only, because anyone who can edit `queries.json` or the scripts can run anything as `fdpp`. Fix: a `db_datareader` login created once by whoever manages SERVER16. |
| Gateway device token | One token per device (64 hex characters); only its SHA-256 is stored (`gw_devices`). `New-GatewayToken.ps1` stores the token on the shop server protected with Windows DPAPI, readable only by the `fdpp` account on that PC (source-verified; the install on the server itself was not inspected). No service-role key and no Dropbox secret is held by the client. Revoke with `gw_revoke_device`; a revoked, disabled or unknown token all answer 401. `gw_*` tables have row level security and no policy; every `gw_*` function is executable by the service role only (tests `1500`, `1503`, `1504`, `1505`, `1507`; migrations `1502`, `1506`, `1508` have no test file of their own). The ingest and request functions have `verify_jwt = false` and check the token themselves. The client's SQL is limited by a read-only text guard plus per-query hashes; **the guard is a defence in depth, not a substitute for a read-only SQL login, and the login is not read-only**: on 7 Dec 2026 `Test-GatewayAccess.ps1` on SERVER16 showed the Windows account `fdpp` holds sysadmin, `db_owner`, `db_datawriter` and `db_ddladmin` on the Candela database (65 write-type permissions); the owner accepted this (KI-13, open). The client refuses elevated accounts unless `allowElevatedAccount` is true. The fix is a `db_datareader`-only login. |
| Error monitoring (Sentry) | Not yet. |
| Real-device and real-Google verification of the newest pages | Owner try-out pending. |
| 4-digit PIN | Only 10,000 combinations, weaker than a password. Mitigated by the weak-PIN list, a 1-hour lockout that is counted in the database before each PIN is tried (migration 1409), so parallel guesses cannot outrun it (about 40 days on average to guess one PIN at 5 tries an hour), rate limits and instant disable. Lockout can be abused to lock someone out for an hour; the owner can unlock. `PIN_PEPPER` leaking would remove the extra protection on stored PINs, so keep it private. |
| Public repository | Business rules are visible to anyone; no secrets or real figures are in it. |
| Free-plan limits | Storage, egress and a pause after a week of inactivity; the app reads small summaries to stay within them. |
| Staff sign-in shares Supabase's per-address limit | Fine for one shop; a flood of bad attempts could briefly block logins. |
| GitHub tokens pasted in chat | Treated as exposed; **revoke after each session**. |


## Status note (13 Nov 2026)
Manager migrations 0101–0103 and Inventory migrations 0301–0307 are recorded as live in their module progress evidence and their source is on `main`. Inventory's sync entry points (`inventory_apply_sync` and `inventory_apply_sync_body`) can be run by the service role only; nobody signed in, and no anonymous caller, can write product data. `anon` has no grants on any inventory table. See [PROJECT_STATUS.md](PROJECT_STATUS.md).

## Candela Sales (14 Nov 2026)
Candela history and customer credit are readable only with `candela.view` (owner, at MFA level 2); no role preset carries it and no staff SELECT exists on the history tables. Staff may be granted `candela.today_total`, which allows one function, `candela_today_total()`, returning today's total (Pakistan date, decided in the database). History tables have no write grants; only security-definer triggers write them. The older landing-table policies still use `sales.view_history` and `credit.view`; if either is ever granted to staff for another reason, those raw rows would be visible to them.

## Dua Workspace (18–19 Nov 2026)
Access is per document, not per module. `workspace_role(document)` returns owner, editor, viewer or nothing and is the single decision used by every policy, function and (later) Storage rule; it returns nothing unless the caller holds `workspace.use` (so disabled, expired and not-yet-MFA admin accounts get nothing at once) and the document is not deleted. There is no admin override. Browsers have SELECT only on Workspace tables; every write is a function with an idempotency key. Sharing, ownership transfer, restore, archive, delete and rename are owner-only and sharing, unsharing, transfer, restore and state changes are written to the activity log. Note content is validated by the database (nodes, marks, link protocols http/https/mailto/tel, ids, size, depth), pasted content is reduced by the editor schema, and nothing is rendered as HTML. The editor library is vendored and hash-checked; it makes no network calls.
**Known gaps:** nothing is cached offline yet, so offline copies and sign-out wiping are future work (Phase 8) and need a Foundation sign-out hook; removing a member does not (yet) purge a copy that person already opened on their own device; Realtime and Storage are not used yet and need the CSP `wss:` question and a Storage test stub; the real-browser Content-Security-Policy behaviour of the editor has been checked only by reading the code and bundle; no break-glass for documents whose owner is disabled has been built (owner decision N-4 approved it for a later step).
