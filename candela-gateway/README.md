# Candela Gateway: client

> **Status, live read 10 Dec 2026 (about 19:00 UTC):** this client uploaded the stock live from 9 Dec to 10 Dec 06:17 UTC; since then the database shows shadow mode, no check-in after 06:58 UTC and on-demand reports switched off, so the Dropbox path is the live writer again. Whether the scheduled tasks on SERVER16 are still registered is not visible from the database. Current state and the way back and forward: `docs/RUNBOOK.md` and `docs/modules/gateway-guide.md`. this client is live on SERVER16: the hourly cycle (`CandelaGateway-Cycle`, minute 57) uploads the stock to Supabase (mode live), and the poller (`CandelaGateway-Poller`, every minute) answers Ask Candela and the Sync now button. The text below was written for the first local-only step; where it says "no upload" or "no Task Scheduler yet", read it as the history. How to go back to Dropbox and forward again: `docs/modules/gateway-guide.md`. (earlier status text, history)

This folder is the **client** that runs on the gateway PC. In this step it does only this: read the approved queries from SERVER16, write a JSON file on the gateway PC. **No Dropbox, no Supabase, no upload.** The existing export keeps running untouched.

## Rules it keeps
- SELECT only. Every query file is hash-locked and read-only-checked before any connection is made (`Gateway.ps1`, and in CI by `tools/check-gateway-queries.mjs`). The real protection is the account's permission: run `Test-GatewayAccess.ps1` first.
- One connection, one query at a time, connection pooling off, 60 s command timeout (the old script had none), 5 s lock timeout, deadlock priority LOW (the gateway loses, never a billing session), dirty reads as the existing `NOLOCK` hints already do.
- The heavy product query refuses to run inside `heavyBlockedWindows` (set your billing hours; uses this PC's clock).
- A failed or invalid run never replaces the last good snapshot (`out\snapshot.json`; the one before it is kept as `snapshot.previous.json`). A product count below 80% of the previous snapshot is refused.
- Logs live on this PC only (`logs\gateway.log`, rotated at 1 MB, 5 files). Only counts, timings and error texts are logged, never rows, secrets or SQL results, so a log is safe to paste into a chat.
- No Task Scheduler yet. Every run in this step is started by hand.

## What SERVER16 can still show (cannot be made zero, but nothing is written)
Any connection to SQL Server is visible to SQL Server itself while it lasts and in its own housekeeping: a login event if login auditing is on, a row in session views while connected, a plan in the plan cache, and entries in Query Store, Extended Events or traces **if someone already enabled those**. The existing export already does all of this every hour. This client adds no objects, no jobs, no logins, no settings, no temp tables, no hints that change the server, and writes nothing. The one visible difference would be the application name: it is left as the .NET default (same as the old script). Set `applicationName` in `config.json` if you would rather have it labelled, so a DBA can recognise the sessions.

## Shops open 24 hours
The shop never closes, so `heavyBlockedWindows` cannot protect anything and may stay at its default or be emptied. The heavy product query is run by hand, at the quietest hour, with someone watching the billing counters; `-AllowBillingHours` is the explicit per-run override. The heavy query is never retried automatically. Ctrl+C in the window stops it and drops the connection.

## Trial order (stop after any step that looks wrong)
1. Copy this folder to the gateway PC (for example `D:\candela-gateway`). Copy `config.example.json` to `config.json`; set `workDir` and `heavyBlockedWindows` (your billing hours, `"HH:mm-HH:mm"`, may cross midnight).
2. `.\Invoke-GatewayRun.ps1 -DryRun` : checks config, hashes and the read-only guard. **Makes no connection.**
3. `.\Test-GatewayAccess.ps1` : with the Windows account the task will later use. About 80 tiny metadata SELECTs. Must say PASS. If it says FAIL the account can write: stop.
4. `.\Invoke-GatewayRun.ps1 -Queries payment_summary,credit_by_customer` : two tiny queries. Writes a `partial-...json`, not the snapshot.
5. `.\Invoke-GatewayRun.ps1 -Queries str_headers,str_line_items`.
6. **After closing time**, `.\Invoke-GatewayRun.ps1 -Queries products_inventory -AllowBillingHours` is only needed if your window still covers that time; otherwise leave the switch out. This is the same query the existing script runs every hour. Note the time it takes in the log.
7. `.\Compare-OldScriptSql.ps1 -OldScript <path of your existing script>` : proves, on your PC, that the five `.sql` files are the same queries as in your old script (ignores only spaces, line breaks and comments; prints no secrets). Do this before step 4.
8. Run the existing export, then right away a full `.\Invoke-GatewayRun.ps1`, then `.\Compare-Snapshot.ps1 -Old <existing output file> -New D:\file\gateway\out\snapshot.json`. Do it at a quiet time: stock and today's sales move. Expected: MATCH, or each difference explained. The output formats were taken from your existing script's casts (no columns are left as assumptions). Compare only a file from a run that printed SUCCESS: a failed old run leaves a truncated `upload_buffer.json`.

## Using a powerful account (owner's decision, 7 Dec 2026)
SERVER16's `fdpp` account is sysadmin, so the access check cannot say PASS. The owner chose to use it, without creating a new login. That is accepted by setting `"allowElevatedAccount": true` in `config.json` (the example file keeps it `false`). Then: the access check ends with ACCEPTED BY OWNER and every run logs a WARN line; with the setting `false` the client refuses to run with such an account. What still protects the data: only the five hash-locked `.sql` files can run, each is checked to hold nothing but DECLARE/SET/WITH/SELECT, and nothing in DUA can send SQL text. What no longer protects it: the account itself. So keep this folder writable only by administrators (right-click the folder, Properties, Security), and never let anything outside this folder choose what SQL runs.

## Scheduling (small queries only)
`Install-GatewayTask.ps1` (elevated PowerShell) creates the task `CandelaGateway-Small`: the four small queries every 15 minutes, unattended, no new instance while one is running, 10 minute limit, catch up after a missed start. Windows asks for the run-as password in its own box. The heavy product query is not scheduled yet; it is run by hand until the measured plan (see design doc) is agreed. Only the newest `keepPartialFiles` (20) partial result files are kept. Remove the task: `Unregister-ScheduledTask -TaskName CandelaGateway-Small -Confirm:$false`.

## Hourly cycle (read everything, then send)
`Invoke-GatewayCycle.ps1` does one cycle: the full read of all five queries (the heavy product query too, passing `-AllowBillingHours` on purpose: the owner accepted an hourly 20-second read around the clock after seeing no slowness), then `Send-Snapshot.ps1`. Nothing is sent if the read failed, so a stale file is never uploaded; a failed send is retried once after 30 s; the next hour tries again. `Install-GatewayTask.ps1 -Cycle -AtMinute 3` creates the task `CandelaGateway-Cycle` (elevated PowerShell; Windows asks for the password). Test days: minute 3, after the :00 live sync, so the comparison is fair. After cutover: `-AtMinute 57`, so fresh data is in Supabase just before the hour. Re-running the installer with the same name replaces the task. The 15-minute `CandelaGateway-Small` task is no longer needed once the cycle runs: `Disable-ScheduledTask -TaskName CandelaGateway-Small`.

## Upload to Supabase (shadow mode first)
`New-GatewayToken.ps1` makes the device token once, as the account that runs the task: 64 random hex characters, protected with Windows DPAPI under `<workDir>\secrets`, never shown; it prints only the SHA-256 hash and the one SQL line that registers the hash. `Send-Snapshot.ps1` gzips `out\snapshot.json` and posts it (outbound HTTPS, token in the `x-gateway-token` header). `Send-Snapshot.ps1 -ConnectivityTest` sends a dummy token and expects 401: it proves the server is reachable and stores nothing. While the server is in shadow mode an upload only produces a comparison report; nothing live changes. The token is never logged; only the HTTP status and the server's short answer are.

## Dropbox credentials
The client has no Dropbox code and never reads your old script's secrets. Your old script keeps its App Secret in plain text in the file; that secret has now appeared in two chats. **Rotate it in the Dropbox App Console** and update only the old script. When the gateway replaces Dropbox, delete the old script's credentials and the refresh-token cache file.

## Send back after each step
The last lines of `logs\gateway.log` and the screen output. They contain no business data.

## Tested here, and not
Tested in CI: the read-only guard, the registry, the hash lock, and the business rules inside the SQL files (`tests/unit/gateway-queries.test.js`). **The PowerShell files were written for Windows PowerShell 5.1 but could not be run where they were written.** Expect to fix small things on the first run; steps 2 to 5 are made small for that reason.

## Changing a query
Edit the `.sql` file, run `node candela-gateway/tools/check-gateway-queries.mjs --write-hashes`, review the diff of `queries.json` and the SQL together. A changed query that is not re-hashed will not run.

## On-demand reports (phase 2, live since 9 Dec 2026)

| File | What it does |
|---|---|
| `reports.json`, `reports/*.sql` | The only reports that can run: hash-locked, read-only, values bound as SQL parameters |
| `Invoke-Report.ps1` | Run one report by hand and compare it with Candela |
| `Invoke-GatewayPoller.ps1` | Asks Supabase for requests every 12 seconds and answers them |
| `Install-GatewayPollerTask.ps1` | Scheduled task `CandelaGateway-Poller` (every minute; survives a reboot) |
| `Invoke-SchemaProbe.ps1` | Table and column names only |

Changing a report file: edit the `.sql`, then update its `sha256` in `reports.json` (the SHA-256 of the file with line endings as `\n`); `tests/unit/gateway-reports.test.js` fails until they match. A report change needs no migration unless a parameter or the allow-list row changes.

Reports: `sales_range`, `returns_by_date`, `product_ledger`, `bill_lines`, `top_bills`, `top_products_qty`, `top_products_value`, plus `stock_refresh` (the live Sync now: the poller runs `Invoke-GatewayCycle.ps1`). A bill number is `tblSales.sale_id` (what Candela prints as "Receipt #"), not `invoice_no`. Quantities are base units.

Order to switch on a new report: reconcile it by hand with `Invoke-Report.ps1` (`-DryRun` first), merge the database change, copy the changed files to `D:\candela-gateway` (the poller starts fresh every minute, no reinstall), then the owner turns the switch on in the app (Candela Sales, Gateway) only after the figures match Candela.

Safe copy and way back: `docs/modules/gateway-guide.md`. Keep a private zip of this folder; never zip or share `<workDir>\secrets`.
