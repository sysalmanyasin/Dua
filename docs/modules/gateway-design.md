# Candela Gateway: design

Status (7 Dec 2026): **Phase 0 and the local client are built and tested on SERVER16. Phase 1's Supabase pieces (migrations `1500`–`1502`, Edge Function `ingest-candela-snapshot`, tests) are written and tested locally; nothing of Phase 1 is applied to the live project, deployed, or called by the client yet.** Migration range `1500`–`1599`, prefix `gw_`. Decisions: D-74, D-75 in `docs/DECISIONS.md`.
Goal: see Candela data and ask questions from a phone, with nothing added inside SQL Server, and retire Dropbox.

```
SERVER16 (Candela + the gateway client, runs as the Windows account fdpp)  --outbound HTTPS-->  Supabase  <-->  DUA
```

## 0. Where things stand and in what order
The client was built and proven on its own before any Supabase work (owner decision, 6 Dec 2026). It reads the approved queries and writes a JSON file on SERVER16; it adds no objects, jobs, logins or settings inside SQL Server. See `candela-gateway/README.md`.

Proven on SERVER16 on 7 Dec 2026 (all read-only): the five queries are identical to the old export script (`Compare-OldScriptSql.ps1`); timings of 0.02 s, 0.02 s, 0.3 s, 1.3 s and **18 to 19 s** (the product query, 5,886 rows); a full run of about 35 s; the output matches the old Dropbox file except for rows that changed in the hour between the two runs (stock and last sale date on some products, today's payment row, one new STR). Not confirmed: whether billing staff noticed anything during the 18-second product query.

Order from here: owner housekeeping (RUNBOOK §8, Candela gateway) → scheduling the client on SERVER16 → Phase 1 go-live in shadow mode → compare for several days → cut over → retire Dropbox → Phase 2 and 3.

## 1. Hard rules (owner, 6–7 Dec 2026)
1. Every query is a read-only SELECT. Never write, insert, update, delete, DDL or EXEC.
2. Nothing is added inside SQL Server: no logins, jobs, objects or settings. The client is a folder of files on SERVER16 (`D:\candela-gateway`, output in `D:\file\gateway`) and runs as the existing Windows account `fdpp` (D-74).
3. The client makes outbound HTTPS only. No open ports, no inbound server.
4. DUA never sends SQL text, only `query_id` + parameters.
5. No service-role key on SERVER16. It holds one revocable device token (only its SHA-256 is stored in Supabase).
6. The SQL library may stay in this public repo. It holds no secrets and no real figures (D-16).
7. Never print or store secrets. The old script's Dropbox App Secret was pasted in chat twice and must be rotated (RUNBOOK §8, Candela gateway).

**What actually enforces read-only.** (a) Every `.sql` file is hash-locked in `candela-gateway/queries.json`; the client refuses a file whose hash differs, and CI (`tools/check-gateway-queries.mjs`, `tests/unit/gateway-queries.test.js`) rejects any file that holds anything but `DECLARE`, `SET`, `WITH`, `SELECT` and comments, or any forbidden keyword. (b) The client re-checks the same rule before every run. (c) The Windows account's permission. **(c) is not in place:** `fdpp` is sysadmin, `db_owner`, `db_datawriter` and `db_ddladmin`, and the owner knowingly accepted that (`allowElevatedAccount: true` in `config.json`; the client refuses to run with such an account unless that is set, and says so in its output). So today safety rests on (a) and (b) plus keeping the client folder writable by administrators only, **not on the account.** A read-only login (`db_datareader` on `CandelaFdpp`) created once by whoever manages SERVER16 remains the recommended fix (KI-13). Nothing in DUA can choose what SQL runs.

## 2. What exists today (do not break)
Candela script (hourly, on SERVER16) → Dropbox `/inventory.json` → cron `inventory-hourly-sync` → `sync-inventory-from-dropbox` → `inventory_apply_sync_body(jsonb)` (0307). The apply function treats the payload as the full truth: missing products become inactive, payment/credit/STR landing tables are replaced, history triggers (0900) copy payment and credit rows in the same transaction. Guards: 20% removal refusal, advisory lock (409), failure rows in `inventory_sync_log` (`source` is free text, so `'gateway'` needs no schema change).
Constraint: the 6.7 MB body must stay a single unnamed jsonb parameter (statement limit 8 s).

## 3. Phase 1: direct ingest to Supabase (applied live on 8 Dec 2026 by the GitHub integration at merge; shadow mode, no device registered)
### 3.1 Supabase pieces
| Piece | What it is |
|---|---|
| `1500_gw_tables.sql` | `gw_devices` (name, `token_hash`, enabled, `last_seen_at`, `revoked_at`), `gw_status` (one row per dataset plus one named `snapshot`: last ok time, last error, duration, row count), `gw_shadow_report` (counts, keys and a few sample values; the latest 500 are kept). RLS on, no policy, no grant to browsers. |
| `1501_gw_functions.sql` | Service role only (execute revoked from `public, anon, authenticated` in the same migration): `gw_register_device(name, token_hash)`, `gw_revoke_device(id)`, `gw_auth_device(token_hash)` (returns the device id for an enabled, not revoked device; unknown, disabled and revoked all look the same), `gw_record_run(...)`. |
| `1502_gw_shadow_compare.sql` | `gw_shadow_report_body(jsonb)` (one unnamed jsonb parameter, like 0307) compares a snapshot with the live tables read-only and saves only the comparison; `gw_compare_rows` is its internal helper. About 0.3 s for 5,900 products on a local database. |
| Edge Function `ingest-candela-snapshot` | `verify_jwt = false` in `config.toml`; it checks its own credential. Header `x-gateway-token` (64 lowercase hex characters); the function hashes it and asks `gw_auth_device`. Body gzip or plain JSON, read as a stream with a cap of 8 MB compressed and 40 MB unpacked (413 over either; gzip is recognised by its first two bytes). The snapshot must have `source = candela-gateway`, `schema_version = 1`, `completed = true`, all five arrays, and `row_counts` that match what it holds (422 otherwise). The five keys are mapped by `_shared/inventory-payload.ts`. Answers: 401 bad token, 413, 400, 422, 409 (another sync running), 500, 503 (off), 200. |
| Tests | `supabase/tests/1500_gw_test.sql` (90 checks: grants, RLS, token lifecycle, status, comparison, shadow writes nothing live); `tests/unit/edge-ingest-candela-snapshot.test.js` (55 tests, including a parity test that runs one file through the Dropbox function and this one and compares the payloads). |

`buildPayload` was **copied** into `_shared/inventory-payload.ts` (option B): the live Dropbox function is untouched until Dropbox is retired, and the parity test guards the copy. Option A (move it and use it from both) would edit a live function, and KI-9 warns that editing `_shared` can redeploy functions.

The token is checked by looking up its SHA-256 in the database, not with a constant-time string compare: the token is 256 random bits, so nothing useful can be learned from timing.

### 3.2 Mode is a server decision (D-75)
The function secret `GATEWAY_INGEST_MODE` decides what an accepted snapshot does. The client cannot choose or change it (the first sketch had the client send `meta.shadow = true`; a client bug could then write live data, so the choice was moved to the server).
- **`shadow`** (the default when the secret is unset): compare against the live tables and save only the comparison. The Dropbox sync stays the only live writer. Failures are recorded in `gw_status` only, never in `inventory_sync_log`.
- **`live`**: apply through `inventory_apply_sync_body` with `meta.source = 'gateway'`, never forcing a large removal. A snapshot older than 3 hours or dated more than 10 minutes ahead is refused, so a stale file cannot overwrite newer data. Failures are also written to `inventory_sync_log` (source `gateway`).
- **`off`** (or any other value): 503, nothing read, nothing written.

### 3.3 Parallel run without two writers, and cut-over
Two sources writing the same tables would let an older file overwrite newer data. So:
1. **Shadow mode** for several days, including a day roll-over and a busy billing hour. Differences that are only timing (stock, today's sales, last sale date, because the two exports run at different minutes) are written up; anything else is fixed in the gateway, not in DUA. Read the reports with the queries in RUNBOOK §8, Candela gateway.
2. **Cut over in this order:** (i) disable the cron job `inventory-hourly-sync` (live-only state, log it in the RUNBOOK); (ii) set `GATEWAY_INGEST_MODE` to `live`; (iii) the next client run applies. Between (i) and (iii) nothing writes for up to an hour, which is safe. Never set `live` while the cron job is still enabled.
3. Keep the Dropbox function and secrets for one rollback week (rollback: set mode `shadow`, re-enable the cron job), then remove them and delete the old script's credentials and refresh-token cache file.

### 3.4 The client on SERVER16 (PowerShell, Task Scheduler)
```
candela-gateway/
  queries/*.sql            five approved queries, verbatim from the old script, hash-locked
  queries.json             registry: id, file, sha256, jsonKey, heavy flag, row cap, timeout <= 60 s, column map with types
  Gateway.ps1              shared functions (guard, connection, conversion, logging)
  Invoke-GatewayRun.ps1    run queries -> part files -> assemble -> validate -> atomic replace of out\snapshot.json
  Test-GatewayAccess.ps1, Compare-Snapshot.ps1, Compare-OldScriptSql.ps1
  config.example.json      no secrets (config.json is git-ignored)
```
Behaviour (built and tested): sequential, one connection, pooling off, 60 s command timeout, 5 s lock timeout, `DEADLOCK_PRIORITY LOW`, read uncommitted (as the existing `NOLOCK` hints); a named mutex prevents two runs; the assembled snapshot is validated (keys, row counts, products not below 80% of the previous run) before the previous good one is atomically replaced; a partial run (`-Queries`) never touches the last good snapshot; the log `logs\gateway.log` holds counts and timings only and rotates at 1 MB × 5. The heavy product query is **never retried automatically**. The output keeps the five legacy keys and adds `source, schema_version, extracted_at_utc, completed, row_counts`.

**The shop is open 24 hours**, so there is no quiet window and `heavyBlockedWindows` is not meaningful; the heavy query is started by hand with `-AllowBillingHours`, at the quietest hour, with someone watching billing.

**Still to build:** (1) Task Scheduler on SERVER16 as `fdpp` ("run whether logged on or not", "do not start a new instance", start after a reboot; the owner types the Windows password into Task Scheduler, never in chat); (2) the upload step: gzip POST to `ingest-candela-snapshot` with the token stored by DPAPI under `fdpp` (the token is generated on SERVER16, shown nowhere, and only its SHA-256 is given to `gw_register_device`); (3) how often the heavy product query runs (section 5).

### 3.5 DUA frontend (Phase 1, not built)
A freshness badge on Candela-fed screens reading `gw_status` through a small permissioned function. It needs a permission key and a page change, so it is a separate piece of work. No existing module is changed by Phase 1.

## 4. Phase 2 and 3 (outline only)
Phase 2: `gw_requests` queue (idempotent request id, lease on claim, expiry, never replayed after expiry), a user-facing request function checking `has_perm` and the allow-list, device endpoints poll/claim/submit/heartbeat, a reports screen, an owner gateway health screen with an enable switch. Phase 3: natural language to approved `query_id` only, refuse unsupported, show source and timestamp. Designed in detail when Phase 1 is accepted.

## 5. Measured, and what is still to decide
Measured on SERVER16 on 7 Dec 2026 (read-only): `payment_summary` 22–81 ms, `credit_by_customer` 18–59 ms, `str_headers` 0.24–0.35 s, `str_line_items` 1.3 s, `products_inventory` 18.0–18.8 s. Only the product query is heavy. The old script already runs the same five queries every hour, so a run every hour adds the same load a second time; during the parallel period run the new client at a different minute from the old script.
To decide: how often the product query runs (every run, or less often). A split into a cheap frequent job and a heavy infrequent one needs a new partial-apply path in the database (section 2), designed and tested separately. No index changes.

## 6. Open items kept as they are (not changed silently)
- Query 1 does not filter `IsVoided`; payment/credit queries do. Query 1 matched Candela's C-19 report and product ledgers. A comparison query will quantify any difference before anyone decides.
- `Cash_amt + Card_amt + CreditAmount` is NULL if any term is NULL.
- `NOLOCK` stays for reporting queries (dirty reads accepted: figures can be off by in-flight transactions).
- `TrustServerCertificate=True` stays on the LAN; accepted risk, to be revisited.

## 7. Acceptance gates
Candela and DUA figures reconcile (shadow reports explained); billing unaffected (query timings, no blocking, staff asked); a failed run keeps the last good snapshot; the client survives a reboot and runs unattended; a revoked token is refused; stale data shows as stale; nothing new exists inside SQL Server. **Not met by design:** "the Windows account cannot write" (D-74, KI-13).

## 8. Owner's manual steps
All listed with exact steps in RUNBOOK §8, Candela gateway: rotate the Dropbox App Secret; delete `sync.txt` copies; restrict the client folder to administrators; apply migrations `1500`–`1502` and deploy the function when ready (not before the owner says so); register the device (hash only); set `GATEWAY_INGEST_MODE`; create the Task Scheduler task; disable the Dropbox cron job at cut-over.
