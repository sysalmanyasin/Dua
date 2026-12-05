# Candela Live — brief (replaces the Dropbox feed, adds live screens)

Status: Briefed (draft for owner, revision 2)        Owner approval: no
Branch: module/candela-live (never `main`; Pages publishes `main` without waiting for CI, KI-4)
Migration range: 0900–0999 (Candela Sales, already assigned)        Prefix: candela_        Permissions: candela.view (owner only), existing `inventory.sync` unchanged

## 1. Scope
**One system instead of two.** SERVER16 pushes Candela data straight to Supabase. Dropbox and the hourly pull are retired after a safe overlap.
1. **Replace the feed:** the same data that fills today's tables (inventory with 30/60/90-day sales, payment summary, credit by customer, STR headers and lines) arrives from SERVER16 every 15 minutes (only when it changed), instead of hourly through Dropbox.
2. **Add live screens (owner only):** Live Sale, Bills for any day, Watch (voids, deleted lines, discounts, returns, adjustments, price changes), stock and STR lookups.

Does NOT: write to Candela, change any existing table, trigger, history rule or screen, or show anything new to staff (staff keep "Candela today").

## 2. Why this is a small change (what the code review found)
- `sync-inventory-from-dropbox` only downloads the file, reshapes it (`buildPayload`) and calls the database function `inventory_apply_sync_body` (migration 0307). That function, the tables, the Candela history triggers (0900), the changed-rows feed and the phones' local copy stay exactly as they are.
- The function already accepts a secret header (`x-sync-secret`), so a server can call it without a signed-in user.
- Only the **transport** changes: Dropbox is replaced by a direct, outbound HTTPS push from SERVER16. Nothing is opened on the shop network and no VPN is needed.

## 3. Rules
- KEEP: Candela is the source of truth (D-07); history is permanent (CS-1, CS-2); windows end yesterday, "today" is separate; inventory latest-only (OD-3).
- KEEP: a bill's total = Cash + Card + Credit. Verified 4 Dec 2026: 313 receipts and 233,893.97 matched Candela exactly.
- KEEP: the same safety guards (20% removal guard, advisory lock, atomic apply, failure log), because the same database function runs.
- NEW: **SQL text never travels through Supabase.** For live screens the cloud holds only a report id and checked parameters; the agent owns the SQL, rejects anything that is not a plain SELECT, and connects as the read-only login `SERVER16\pharmreader`.
- NEW: live results are transient (deleted after 30 minutes), never cached on phones (MODULES rule 9). Limits: 500 rows and 256 KB per result, 30-second query timeout, 6 requests a minute per user.

## 4. Structure
**Slice 1 needs no migration.** One new Edge Function folder `candela-agent` with two kinds of request, both authenticated by a new secret `CANDELA_AGENT_KEY` (constant-time compare):
- `sync`: body is the existing export shape, sent gzipped (about 1 MB instead of 6.7 MB; header `x-body-encoding: gzip`). The function applies the same `buildPayload` rules, skips when the content hash equals `inventory_sync_state.content_hash` (calls `inventory_note_unchanged`), otherwise calls `inventory_apply_sync_body`. Failures go to `inventory_log_sync_failure`, so Tools and the 3-hour watchdog keep working.
- `exchange` (slice 3): live snapshot and on-demand reports.

Later migrations (0910–0929, with database tests): `candela_live_snapshot`, `candela_live_state`, `candela_report_catalog` (whitelist), `candela_report_requests` (result 256 KB cap, idempotency key). All RLS, `anon` no grants, no client writes, readable with `candela.view`. Browser RPCs: `candela_live_ping()`, `candela_report_request(report, params, key)`, `candela_report_result(id)`. Internal: `candela_agent_exchange(jsonb)`. A scheduled job prunes requests older than 30 minutes.

## 5. The agent (on SERVER16, outside Git, like today's script)
Your current export query stays as it is. The Dropbox upload part is replaced by the push. PowerShell, Windows authentication, scheduled task running as `pharmreader`.
- Feed: runs the export every 15 minutes (CLV-3), pushes only when the content changed; at night once an hour.
- Live: idle check-in every 30 seconds; while someone watches, every 3 seconds.
- Agent offline: Dua shows "Server offline, last seen 14:02"; the other data simply ages. Nothing breaks.
- The agent key lives in a file only `pharmreader` and administrators can read. Never in Git.

## 6. Cutover plan (nothing is switched off until the new feed proves itself)
1. Deploy `candela-agent`; set `CANDELA_AGENT_KEY`.
2. Run the agent **alongside** the old Dropbox task for 7 days. The apply is idempotent (row hashes), so both can write the same data safely.
3. Compare each day: product count, today's totals, credit, STR counts against Candela and the old log.
4. Then: disable the pg_cron job `inventory-hourly-sync`, stop the Dropbox upload task, delete the Dropbox secrets, and **revoke the Dropbox app** (its app secret was pasted into a chat on 4 Dec 2026 and must be treated as exposed). Keep `sync-inventory-from-dropbox` deployed but unscheduled for 30 days as the rollback.
5. Rollback at any time: re-enable the cron job and the old task.

## 7. Screens (all need candela.view; phone first)
| Route | Content |
|---|---|
| `/candela-sales/live` | Today so far, by hour, last 20 receipts, top items, credit customers; "as of" time and agent status |
| `/candela-sales/bills` | Date picker (default yesterday), month totals, receipt lookup |
| `/candela-sales/watch` | Voids, deleted lines, edited bills, discounts, returns, adjustments, price changes, activity |
| `/candela-sales/lookup` | Live stock search, negative stock, below minimum, out of stock but selling, STR differences |

## 8. Interfaces and requests
- Provides nothing new to other modules. Existing interfaces (`inventory_*`, `candela_day_feed`, `candela_today_total`) are untouched.
- Foundation requests: add `candela-agent` to the Edge Function loop in `ci.yml`; update `docs/MODULE_PROGRESS_REGISTER.md`, `docs/TEST_ACCEPTANCE_MATRIX.md` and the repo-facts block in `docs/PROJECT_STATUS.md` (tests fail on drift); once the cutover is done, update ARCHITECTURE and RUNBOOK ("Inventory hourly sync").
- To verify first: the largest request body the Edge Function accepts (gzip makes this a small risk); how long `inventory_apply_sync_body` takes now (the old run needed 8 s at most).

## 9. Egress and load (estimates, to be measured)
Phones: unchanged design (changed rows only). Pushes from SERVER16 are inbound traffic. Live screens: about 30 MB a month for an hour of watching a day. Edge Function calls: about 86,000 a month idle, plus feed runs (limit 500,000). SERVER16: the export is the same query you run today; live reports use NOLOCK, timeouts and row caps.

## 10. Decisions (owner)
| ID | Question | Suggested |
|---|---|---|
| CLV-1 | Home: inside Candela Sales (range 0900–0999) or a new module | Inside Candela Sales |
| CLV-2 | Relay through Supabase (transient results) or VPN direct | Relay |
| CLV-3 | Feed interval: 5, 15 or 60 minutes | 15 minutes by day, 60 at night |
| CLV-4 | Live results kept 30 minutes, then deleted | Yes |
| CLV-5 | Owner only in slice 1 (`candela.view`) | Yes |
| CLV-6 | Agent runs as `pharmreader` (not `FDPP`) | Yes |
| CLV-7 | Customer names in live reports pass through Supabase transiently | Allowed (same data is already stored) |
| CLV-8 | Run old and new feeds side by side for 7 days before retiring Dropbox | Yes |

## 11. Slices
1. `candela-agent` function (`sync` kind) with handler tests, plus the agent script. No migration, no screens. Overlap week starts.
2. Cutover checks and retire Dropbox.
3. Live tables, `exchange`, database tests.
4. Live Sale screen. 5. Bills. 6. Watch. 7. Lookups.
Each slice: `npm run verify`, `bash supabase/tests/run.sh`, owner try-out on a real phone.

## 12. Handoff
Slice 1 is on this branch: `supabase/functions/candela-agent/index.ts`, `tests/unit/candela-agent.test.js` (15 tests), the CI loop entry, `config.toml` (`verify_jwt = false`), and the repo-facts count (10 functions). Checks run on this branch: `npm run verify` (lint, formatting, 4,500 unit tests, secret and vendor scans) and `deno check`. **Not run:** the database suite (`supabase/tests/run.sh`; no migration changed), a real deploy, a real push from SERVER16.
The agent-side script `candela-push.ps1` lives on SERVER16, not in Git. Reference SQL is `reports.sql` (28 read-only reports; only the total and receipt count are verified so far). SERVER16 already has the read-only login `SERVER16\pharmreader` with passwords, card numbers and tokens denied.
To verify at first deploy: that `inventory_sync_log.source` accepts the value `agent` (0009 has no check on it; later migrations were not read in full), the largest upload the function accepts, and how long the apply takes.
