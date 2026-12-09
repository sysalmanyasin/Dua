# Runbook (how to operate, fix and change things)

> **Re-checked against the repository on 27-28 Nov 2026 (Audit 0).** `main` has 143 migration files (`0001` to `1406`; `0015` and `0017` are on `main`; re-counted 28 Nov). Statements about the live project's registry, secrets and jobs are recorded, not re-verified. **Before applying any migration, compare `supabase/migrations/*.sql` with the live `supabase_migrations.schema_migrations` and never re-apply one that is already registered.**



## 1. Where things are
| Thing | Where |
|---|---|
| The app | https://sysalmanyasin.github.io/Dua/ (GitHub Pages, branch `main`, root folder) |
| Code | https://github.com/sysalmanyasin/Dua |
| Database, login, server functions | Supabase project **DuaPharmaPlus** (`sdsynzsflubdxnelgthh`, region ap-south-1, free plan) |
| Gmail sending | Google Cloud client ID in `js/core/config.js` |
| Old apps | `BT-Sale-Data2`, `Closing`, `Random` repos: untouched, still running |

## 2. Deploying
Pushing to `main` does two independent things: GitHub Actions runs the checks (`.github/workflows/ci.yml`), and GitHub Pages publishes the site from `main` through its built-in branch deployment. **Pages does not wait for CI**, so a failing check does not stop a publish (KI-4). Look at the CI result for the exact commit after every push, and fix or revert at once if it is red. There is no deploy workflow in the repository.

Database migrations and Edge Functions are **not** deployed by the push. Apply a migration by hand (see section 4) and deploy functions with the Supabase CLI or dashboard. The Android app is built only by `.github/workflows/android-build.yml` (tag `android-v*` or manual run); web changes never need a new APK.

If the repository is renamed or transferred, update `.github/workflows/backup.yml` (line 21 hard-codes `sysalmanyasin/Dua`), or the daily backup will silently stop running (KI-6).

## 3. Secrets and keys
| Secret | Lives in | Never in |
|---|---|---|
| Service-role key | Supabase (Edge Functions get it automatically) | Git, the browser, chat |
| `IP_HASH_SECRET`, `ALLOWED_ORIGIN` | Supabase → Edge Functions → Secrets | Git |
| GitHub token | the person pushing; short-lived, one repo, Contents read/write | the repo, chat (if pasted, revoke) |
| Publishable key and Google client ID | `js/core/config.js` (public by design) | — |
| `NTFY_TOPIC` (works like a password), `NOTIFY_DRAIN_SECRET`, `OPS_REPORT_SECRET` | Supabase → Edge Functions → Secrets | Git, chat |
| Vault: `notify_drain_secret` (same value as `NOTIFY_DRAIN_SECRET`), `ops_function_base_url` (a plain `https://…/functions/v1`, no Markdown link), `inventory_sync_secret` | Supabase → Database → Vault | Git, chat |
| GitHub environment `backup`: secrets `SUPABASE_DB_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `OPS_REPORT_SECRET`, and either `BACKUP_PASSPHRASE` (no-computer mode) or the variable `BACKUP_AGE_RECIPIENT` (public key); variable `OPS_FUNCTION_URL` | GitHub → Settings → Environments → backup (restricted to `main`) | Git, chat |
| age **private** key (decrypts backups; key mode only) or the backup **passphrase** | offline, two places (password manager + a second copy). The private key is **never** on GitHub, Supabase or this repo; the passphrase also lives in the GitHub secret. Losing it makes every backup unreadable | Git, chat |
To rotate `IP_HASH_SECRET`, set a new value and save (old lockout history becomes irrelevant). To rotate the publishable key, create a new one in Supabase, update `config.js`, push, then disable the old one.

## 4. Changing the database
1. Read `docs/MODULES.md` §7 and the module brief. Use the **next unused number inside that module's reserved migration range** (Foundation/core changes use the Foundation range). Check both repository filenames and the live `supabase_migrations.schema_migrations` registry first. Never allocate a number from another module's range and never edit an applied migration.
2. Add or extend a SQL test in `supabase/tests/`. Run `bash supabase/tests/run.sh`.
3. Push. If the live registry shows the migration did not apply (check `select version from supabase_migrations.schema_migrations`), apply it **by hand**: run the file's SQL in the SQL editor (or the connected tool's SQL runner), then record it under its repo version:
   `insert into supabase_migrations.schema_migrations (version, name, statements) values ('00NN','name', array['applied by hand from supabase/migrations/00NN_name.sql']);`
   Do **not** use a tool that invents a timestamp version for the file's content; that creates the mismatch described below.
4. Check afterwards: RLS on every table, no `anon` grants, the new function works.

**Resolved baseline (12 Nov 2026, D-35):** the core registry was reconciled to repo-numbered migrations. Inventory migrations 0301–0307 are recorded live and in `main` (0307 was applied by hand and registered on 17 Nov 2026); see `docs/PROJECT_STATUS.md`. **Update (24 Nov 2026):** `0222_closing_day_feed` and `0901_candela_day_feed` were applied by hand with `execute_sql` (function SQL plus the registry insert in one batch) and registered under their repo versions; registry 113 rows (112 files on `main` plus `0017`, whose file is not on `main`), none with a timestamp version. **Update (22 Nov 2026):** `0412_audit_individual_autocompile` was applied with `apply_migration`, which registered it as `20261122035159`. The same day the row was backed up (`supabase_migrations.schema_migrations_backup_20261122`, 92 rows) and renamed to `0412` with the Step 2 guard (exactly one row or nothing). Afterwards: 92 rows, none with a timestamp version, 91 rows identical to the backup. The SQL was verified by function-body hash (D-47). **Finding of the 21 Nov 2026 audit (since resolved):** 12 repo-numbered migrations (`0014`, `0215`, `0216`, `0217`, `0309`, `0409`, `0410`, `0411`, `1000`–`1003`) were reported under timestamp versions. When the registry was read on 22 Nov none of them was; all carried their repo version. Registry now: 92 rows for 91 files; the extra row `0015_core_trigger_search_path` had its file only on branch `ops-redesign-stage1`; the file arrives in `main` with the Operations Redesign merge (never reapply it). The 12 timestamp rows of the 21 Nov audit, plus `0218`, were renamed on 21 Nov 2026 by the guarded procedure in `docs/ops/f7-registry-reconciliation.md` (backup `..._20261121`, 91 rows), which is why they were already four-digit when read on 22 Nov. Migration `0214_closing_staff_see_all` is present in both the repository and live registry; older docs saying it was missing are wrong. Do not insert duplicate rows or rename applied history casually. No further reconciliation is needed. Details and the exact SQL are in `docs/ops/f6-registry-reconciliation.md`. Keep applying by hand (step 3) until Supabase's automatic apply is confirmed to work on a pushed migration. **Never use a tool that registers a timestamp version** (such as `apply_migration`); that is exactly how D-35 happened.

## 5. Adding a module or page
Copy the pattern of `js/modules/sales/`: `manifest.js`, `domain/`, `data/`, `ui/`; list the module id in `js/modules/index.js`; add its permissions in a migration; write tests; read `docs/MODULES.md` first. Pages that draw bars or positions must set widths from script (the security policy blocks inline styles).

## 6. Backups and restore
**What runs (live since 13 Nov 2026):** `.github/workflows/backup.yml` at 18:00 Pakistan time (13:00 UTC) from `main`. The first good encrypted Drive backup was recorded on 13 Nov; monitoring and owner alerts are live. It takes one consistent snapshot, dumps `public`, `auth` and `supabase_migrations` (grants and RLS included), fingerprints the same snapshot, encrypts everything with the **public** age key, uploads to Google Drive (`Dua Backups/daily`, a Sunday copy to `weekly`), verifies size and checksum, then prunes to 30 daily and 12 weekly. Each result is recorded in `backup_log` through `notify-push` and shows on the Tools tab. A failure sends a push; so does 30 hours without a good backup (`ops_check_backups`, 07:00 UTC daily; it starts after the first good backup). Anything saved after 18:00 is covered by the next day's backup.

**One-time setup (needs a computer for step 1 only; the rest works from a phone browser in "desktop site" mode):**
1. **Choose how backups are locked.**
   - *Best (needs a computer once):* make an age key pair with `age-keygen -o dua-backup-key.txt`, keep the file offline in two places, and set the GitHub variable `BACKUP_AGE_RECIPIENT` to the `age1…` public key. The runner can then never read old backups.
   - *Phone-only fallback (what is used while there is no computer):* in your password manager generate a random passphrase of **30+ characters**, save it in **two** places, and set it as the GitHub environment secret `BACKUP_PASSPHRASE`. Leave `BACKUP_AGE_RECIPIENT` unset. Files are named `.tar.gpg` (AES-256, authenticated). Weaker than a key pair because the runner holds the passphrase, which is why the environment is locked to `main`. Lose the passphrase and every backup is unreadable. Restoring needs someone with a computer (`gpg` or `tools/backup/restore-test.sh`), so line one up before you need it.
2. **Google Drive access** (Google Cloud Console → your project): enable the **Google Drive API**; under the consent screen set the app to **In production** (in "Testing" the token dies after 7 days). Open the OAuth client, add the redirect URI `https://developers.google.com/oauthplayground`, and add a client secret (copy it at once). Then open the OAuth Playground → gear → *Use your own OAuth credentials* (client ID + secret) → Step 1: type the scope `https://www.googleapis.com/auth/drive.file` → Authorize with the Gmail that will hold the backups (continue past the "unverified" warning) → Step 2: *Exchange authorization code for tokens* → copy the **Refresh token**.
3. **GitHub:** repo → Settings → Environments → New `backup` → deployment branches: `main` only. Add the secrets and variables listed in §3. `SUPABASE_DB_URL` is the **Session pooler** string (Supabase → Connect), with the database password filled in (GitHub runners cannot use the IPv6-only direct host).
4. Merge the branch to `main`, then Actions → *Daily backup* → *Run workflow* once. Check the Tools tab shows "Last good backup", and that a file appears in Drive → Dua Backups → daily.

**Restore drill (do it after the first good backup, then quarterly; needs a computer):**
1. Download the newest `dua-YYYY-MM-DD.tar.age` (or `.tar.gpg`) from Drive.
2. Make a **separate, empty** target: a spare Supabase project, or a local Postgres (`MODE=local`). The script refuses the live project and any target whose `public` schema is not empty.
3. `MODE=supabase bash tools/backup/restore-test.sh dua-….tar.age dua-backup-key.txt "<target connection string>"` (use `MODE=local` for a plain Postgres). For a `.tar.gpg` file pass `-` instead of the key file and set the passphrase in the environment variable `BACKUP_PASSPHRASE`.
4. It prints `PASS`/`FAIL` per item and `RESTORE VERIFIED` only if every table's row count and content hash, the registry, the users, and the **security shape** (RLS flags, grants, policies, function permissions) match what was backed up. It prints names only, never values.
5. Record a good drill so the Tools tab shows it: `curl -X POST "$OPS_FUNCTION_URL/notify-push" -H "x-ops-secret: $OPS_REPORT_SECRET" -H 'Content-Type: application/json' -d '{"action":"backup_report","kind":"restore_drill","status":"ok","day":"YYYY-MM-DD"}'` (the secret from your own terminal, never pasted into chat).
6. Local result: a restore round trip passed 39 of 39 items. The first Drive upload is now verified by checksum. **Still pending:** restore a real Drive backup into a separate, empty Supabase project using `MODE=supabase`.

**Emergency restore:** same steps into a fresh Supabase project, then point `js/core/config.js` at it, re-create Vault and Edge secrets from the offline secrets list, and re-create the cron jobs. The migrations create ten: `0011` inventory-hourly-sync, `0012` notify-drain and ops-check-inventory-feed, `0013` ops-check-backups, `0501` str-archive-hourly, `0503` str-overdue-check, `1202` task-generate-daily, `1204` task-overdue-reminders, `1300` ntf-prune-daily, `1404` attendance-health-check (they skip anything that exists, so re-running them on the new project is safe; check `select jobname, schedule from cron.job` afterwards and compare with this list). Vault values are not in a dump.

**Why a backup failed:** the Tools tab and the push now carry the real reason (for example "uses port 6543", "Direct connection (IPv6 only)", "must be percent-encoded", or a database/Drive error line). Fixes: `SUPABASE_DB_URL` must be the **Session pooler** string (port 5432, host ends `pooler.supabase.com`), with any special character in the password percent-encoded (`@` becomes `%40`). The Transaction pooler (6543) cannot give a consistent dump.

**If backups stop:** the Tools tab and Needs attention say so. Common causes: Google refresh token revoked (re-do step 2 and replace the secret), database password changed (update `SUPABASE_DB_URL`), GitHub paused scheduled runs after 60 days of repo inactivity (run the workflow once by hand).

## 7. Local development
`npm ci` · `npm run serve` (http://localhost:8080; `localhost` uses the same Supabase config) · `npm run verify` · `bash supabase/tests/run.sh` (needs `PGUSER` and a running Postgres; the script builds `dua_test` from scratch).

## 8. Troubleshooting
| Symptom | Likely cause | Fix |
|---|---|---|
| Page shows "Not configured" | `config.js` empty | Fill URL and publishable key |
| Staff cannot sign in, "Too many attempts" | 5 wrong PINs | Wait 15 minutes, or clear the person's `login_attempts` rows |
| Staff sign-in fails for everyone | Edge Function secrets missing / `ALLOWED_ORIGIN` wrong | Check Supabase secrets; the value must equal the site origin exactly |
| New page shows an error or "Could not load" for data that exists | A migration did not apply | §4 step 3; compare registry with `supabase/migrations/` |
| Send via Gmail: "origin_mismatch" | Site address not in the Google client's authorized origins | `docs/SETUP.md` Gmail section |
| Send via Gmail: "access blocked" | Sending address not a test user / scope missing | same |
| Charts missing | `vendor/chart-…` blocked or offline | Reload; check the browser console |
| CI red on lint | an unsafe DOM call or unused variable | fix the line; never push red |
| Everything slow / paused | Free project paused after inactivity | Open the Supabase dashboard to resume |
| Stock numbers old, or the Stock pill time is not moving | Sync failing, or Candela stopped writing the Dropbox file | Inventory → Sync screen; then `select synced_at, status, error from inventory_sync_log order by synced_at desc limit 5;`. The feed watchdog alerts after 3 hours without a success |
| Sync log shows "statement timeout" | The API role's 8-second limit was hit | Should not happen since `0307` (17 Nov 2026). If it returns, check `pg_stat_statements` for `inventory_apply_sync_body` and the project's compute load |
| Sync refused: "would remove more than 20%" | The Dropbox file is much smaller than the stock | Check the Candela export first; a signed-in person with `inventory.sync` can confirm a real removal |

### Inventory hourly sync
- It is the pg_cron job `inventory-hourly-sync` (job id 1). It calls the Edge Function `sync-inventory-from-dropbox` with the sync secret from Vault every hour, at minute 0.
- To change the time: `select cron.alter_job(1, schedule := '7 * * * *');` (minute 7). To undo: `select cron.alter_job(1, schedule := '0 * * * *');`. Check the clock first so you do not change it just before a run. This is live-only state, not a migration, so add a line to the incident log or `docs/modules/inventory.progress.md` when you change it.
- Entry points: `inventory_apply_sync_body(jsonb)` is the one the function calls (one unnamed jsonb parameter, so the request body is not re-parsed); `inventory_apply_sync(...)` is the older named-argument call, kept as a fallback. Both are service-role only.
- Fix database functions by hand with SQL, then register the version in `supabase_migrations.schema_migrations` (see §4). Never use `apply_migration`.

### Candela gateway (client on SERVER16; Supabase side not applied yet)
Design: `docs/modules/gateway-design.md`. State on 7 Dec 2026: the client runs by hand on SERVER16 and writes `D:\file\gateway\out\snapshot.json`; nothing is scheduled; nothing is sent to Supabase; migrations `1500`–`1502` and the Edge Function `ingest-candela-snapshot` exist in the repo only.
**Housekeeping (owner, before anything else):**
1. Rotate the Dropbox App Secret in the Dropbox App Console (KI-14), put the new value only into the old export script, and delete `sync.txt` from the BT01 copy of the folder and from anywhere else it was copied. Never paste the value in chat.
2. On SERVER16, restrict `D:\candela-gateway` (Properties > Security) so only Administrators can modify it. Anyone who can edit the scripts or `queries.json` can run anything as `fdpp` (KI-13).
3. Copy the latest `Compare-Snapshot.ps1` from the repo to SERVER16 (the first version compared different products by mistake).
**Commands on SERVER16** (PowerShell opened from the `D:\candela-gateway` address bar; one at a time):
- `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force` (lasts for that window only)
- `.\Invoke-GatewayRun.ps1 -DryRun` checks the five files without touching the database.
- `.\Invoke-GatewayRun.ps1 -Queries payment_summary,credit_by_customer,str_headers,str_line_items` runs the four small queries (about 2 s).
- `.\Invoke-GatewayRun.ps1 -AllowBillingHours` runs all five including the product query (about 18 s on its own, about 35 s in all). The shop is open 24 hours, so run it at the quietest hour with someone watching billing. It is never retried automatically; if it fails, look at `D:\file\gateway\logs\gateway.log` (counts and timings only) before running it again.
- `.\Test-GatewayAccess.ps1` lists what the account can do. It is expected to end "ACCEPTED BY OWNER" while `allowElevatedAccount` is true.
**State of the Supabase side (read-only check, 8 Dec 2026).** Merging PR #185 into `main` made the Supabase GitHub integration apply migrations `1500`, `1501`, `1502` (registered under their repo versions) and deploy `ingest-candela-snapshot` v1 (`verify_jwt = false`) within a minute. This was not expected from the older text in §1 ("not deployed by the push"); see KI-15. What is live: `gw_devices`, `gw_status`, `gw_shadow_report` (RLS on, 0 rows) and the function, which answers 401 to every call because no device is registered. `sync-inventory-from-dropbox` (v69), the cron job and all other tables were not touched. `GATEWAY_INGEST_MODE` is unset, which means shadow. **Hourly cycle (built 8 Dec 2026).** `Install-GatewayTask.ps1 -Cycle -AtMinute 3` creates `CandelaGateway-Cycle` on SERVER16: every hour a full read, then the upload (`Invoke-GatewayCycle.ps1`). While the server is in shadow mode this only produces comparison reports.

**Cutover checklist (planned for 9 Dec 2026; the owner decides, one step at a time; the owner chose to cut over knowing the 8-second database limit below).**
Known limit: the API database role cancels any request over 8 s. The existing Dropbox sync already fails about 1 run in 12 that way ("previous data kept"), and the gateway's apply uses the same function, so it can too. A failed or cancelled apply changes nothing; the cycle tries the send up to 3 times and the next hour tries again; the feed watchdog (`ops_check_inventory_feed`) alerts after 3 hours without an `ok` row in `inventory_sync_log`, and every gateway apply writes such a row. A function-level `SET statement_timeout` does NOT help (tested 8 Dec 2026: the running statement is still cancelled at 8 s). Real fixes (direct DB connection in the Edge Function, or a PostgREST pre-request timeout) are a separate reviewed change.
1. **Go/no-go, morning of the cutover (read-only):** many hourly `gw_shadow_report` rows from the :03 runs; no field difference in any 30/60/90-day column; only today's fast-moving fields (stock, today's sales, last sale date) differ; `gw_status.last_error` empty or only the 8-second timeout; the first run after midnight looks like the others.
2. **Choose a calm hour.** Start right after a :00 live sync, at about :05. In the first live apply only about five minutes of sales differ from the Dropbox data, so few rows change and the apply is light. Avoid the midnight hour (about 1,700 rows change when the 30/60/90 windows shift).
3. **Within a few minutes, in this order:** (a) disable the Dropbox pull so only one writer remains: `select cron.alter_job(1, active := false);` then check it with `select jobname, active from cron.job where jobid = 1;` (it must show false; if not, stop here). Do not press "Sync now" in Inventory after this: it still applies the Dropbox file (b) set the Edge Function secret `GATEWAY_INGEST_MODE` to `live` (Dashboard > Edge Functions > Secrets; the owner does this, no one else needs the value). (c) On SERVER16 run `.\Invoke-GatewayCycle.ps1` by hand once. The log line must say `mode=live`. If it still says `mode=shadow`, the function has not picked up the secret yet: wait one minute and run `.\Send-Snapshot.ps1` again.
4. **Check (read-only):** `inventory_sync_log` has a new row with source `gateway`, status `ok`; `gw_status.last_mode = live`; `inventory_sync_state.last_checked_at` is recent; the app shows the same products and stock as before; the owner spot-checks three products against Candela.
5. **Move the schedule:** elevated PowerShell, `.\Install-GatewayTask.ps1 -Cycle -AtMinute 57` (same name replaces the task), then `Disable-ScheduledTask -TaskName CandelaGateway-Small`. Watch the next two hourly runs.
6. **Way back at any time:** set `GATEWAY_INGEST_MODE` to `shadow` (or `off`) and run `select cron.alter_job(1, active := true);`. The old script keeps writing Dropbox the whole time, so the Dropbox path is always fresh.
7. **After one calm week:** remove the old script's task `SyncInventory`, the Dropbox credentials and the token cache file; retire `sync-inventory-from-dropbox` and its cron job in a reviewed PR (a merge deploys, KI-15).

**Next, only when the owner says so:** register the device from the SQL editor with the hash only: `select public.gw_register_device('SERVER16', '<64 hex characters, the SHA-256 of the token>');`. The token is made on SERVER16, stored there protected by DPAPI, and never shown or sent anywhere except in the `x-gateway-token` header (the client's upload step is `Send-Snapshot.ps1`, written 8 Dec 2026 and not yet run on SERVER16; the token is made by `New-GatewayToken.ps1`). Revoke at once with `select public.gw_revoke_device('<device id>');`.
**Reading shadow mode** (SQL editor): `select dataset, last_ok_at, last_error_at, last_error, row_count, last_mode from public.gw_status order by dataset;` and `select created_at, summary #>> '{products,gateway_rows}' as gateway, summary #>> '{products,live_rows}' as live, summary #>> '{products,only_in_gateway}' as only_gateway, summary #>> '{products,only_in_live}' as only_live, summary #> '{products,field_differences}' as product_field_differences, summary #> '{payment_summary,field_differences}' as payment_differences from public.gw_shadow_report order by created_at desc limit 10;`. Differences in `qty`, `last_sale_date`, `net_qty_today` and today's payment row are expected (the two exports run at different minutes). Anything else is investigated before cut-over. Reports hold counts, keys and a few sample values only; the latest 500 are kept.
**Cut-over (do the steps in this order):** (1) disable the Dropbox sync: `select cron.alter_job(1, active := false);` and add a line to the incident log; (2) set the function secret `GATEWAY_INGEST_MODE` to `live`; (3) wait for the next client run and check `gw_status` (`last_mode` = live) and `inventory_sync_log` (source `gateway`). **Never run `live` while job 1 is active.** Rollback: set the secret back to `shadow` and run `select cron.alter_job(1, active := true);`. Keep the Dropbox function and secrets one rollback week, then remove them.
**Not built yet:** Task Scheduler on SERVER16 (run as `fdpp`, "run whether logged on or not", "do not start a new instance", start after reboot; the owner types the Windows password into Task Scheduler, never in chat) and the upload step. Run the new client at a different minute from the old hourly script.

### Automatic attendance: the stay time and turning recording on
**Faster arrival (the stay time).** In Manager > Attendance > Places and limits the owner sets the **stay time**: how long a phone must stay inside the place before an arrival is recorded, and how long it must stay outside before a leaving is recorded (one value for both; the database allows 30 to 600 seconds; the default is 120). Setting it to **30 seconds** makes an arrival appear about 1.5 minutes sooner, but: (a) Google may still deliver its "stayed inside" signal a minute or two late, so the gain is smaller than it looks; (b) a short stay time also confirms a **leaving** after 30 seconds, so someone walking along the edge of the radius, or a weak GPS fix, can cause a wrong out followed by a new in (the server ignores exact repeats, but the day then shows extra records); (c) each phone picks up the new value only when Dua is opened **while online** (the phone compares the saved stay time with its own and registers its geofences again, which restarts any waiting timers). No code and no new APK are needed. Suggested: change it to 30, watch two or three days of arrivals and leavings, and go back up (60 or 90) if extra records appear.

**Turning recording on (do not do this before the phone test).** Recording is OFF today; phones only list what they detect. The owner turns it on only after phone test steps 10 to 12 (and 13 to 16 for the quiet notice, the owner push and the hidden Sign out) have passed on the staff phones:
1. In Manager > Attendance tick *Record arrivals and leaving automatically* and save (this calls `mgmt_attendance_auto_set` with a reason, and needs the owner's authenticator code).
2. **Every phone must open Dua once while online.** That is when it sees the switch, receives its own key and starts the "Dua is active" notice. Until then that phone records nothing. Ask each person to open Dua once that day.
3. Watch the "Who is at work" list: each phone should say *Tracking works* within a few minutes; a phone that says *no phone set up* or *no report yet* has not opened the new app.
4. To go back: untick and save. Phones go back to test mode the next time they open Dua online; the key stays on each phone but the server stops recording.

## 9. Incident log
| Date | What happened | Cause | Result |
|---|---|---|---|
| 5 Nov | GitHub refused automated browsing of the old repos' code pages | site rules | Cloned the public repos instead (no token needed) |
| 5 Nov | Sales history import | one-time, token-protected function | 2,379 days; 79/80 months exact; helper removed by migration 0004 |
| 7 Nov | A push went out with a lint error in a test file (red CI for a few minutes) | push was not gated on the checks | Fixed within minutes; pushes are now gated on `npm run verify` |
| 7 Nov | The Cover page would have crashed for everyone | built every card body eagerly | Caught by the test before release |
| 10 Nov | New migrations did not apply automatically | Registry mismatch (§4) | Applied by hand and registered; fix needs the Foundation owner |
| 12 Nov | Registry reconciled (D-35); owner alerts went live | planned work | Registry backed up, `0009` renamed, timestamp row removed, `0011`–`0013` applied by hand; cron job untouched |
| 12 Nov | First alert test did not send | the Vault secret `ops_function_base_url` had been pasted as a Markdown link (`[https://…](https://…)`), so the URL was invalid; visible in `cron.job_run_details` as "Bad scheme" | Value corrected to a plain URL; the alert then sent. Always save URLs as plain text |
| 12 Nov | Daily backup workflow failed on every push, with no steps run | `runner.temp` is not allowed in job-level `env`, so GitHub rejected the whole file | Fixed; `actionlint` now runs in CI so an invalid workflow cannot reach `main` |
| 12 Nov | `main` briefly red (`c8a6a96`) | a lint error was pushed because the push was not gated on `npm run verify` | Fixed in `1c87c8b`. Always chain verify and push with `&&` |
| 12 Nov | Push alerts answered 429 by ntfy.sh | anonymous senders are limited per shared IP; Supabase Edge Functions share IPs | Add a free ntfy.sh account token as the Edge secret `NTFY_TOKEN` (already supported) |
| 11–17 Nov | About 7% of hourly inventory syncs failed with "statement timeout"; the retry did not help | The API call carrying the 6.7 MB file spent a mean 4.8 s (1.9–7.9 s) parsing the request body before the sync started, against an 8 s limit | `0307` and Edge Function v23 (17 Nov): the body goes in whole to a single-parameter function. Mean call time 2.4 s afterwards; the next five scheduled syncs all succeeded. The cron was moved to minute 7 for a few hours as a precaution, then back to minute 0 |
| 17 Nov | The Home stock row and the Excel / PDF reports were missing from `main` after their pull request was merged | The pull request had been opened on top of another pull request's branch, so it merged into that branch and not into `main` | Found by checking `main` for the files; re-merged to `main`. Open pull requests against `main`, and after merging check that the files are on `main` |
| 10 Nov | Two sessions changing the same repo | parallel work | Rebased onto the other session's commit; shared contract in `docs/MODULES.md` |
