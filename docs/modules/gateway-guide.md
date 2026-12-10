# Gateway guide (updated 10 Dec 2026)

> Generated from `js/modules/candela-sales/domain/guide.js`. It is also shown in the app (Candela Sales, Gateway, Setup and rollback guide). Edit the JS file, then run `node tools/gateway-guide-md.mjs`.

One step at a time. Do a step, check the "You should see" line, then go on. If anything looks different, stop and send a screenshot to Claude. "You" means you do it. "Claude" means you ask Claude to do it, because it touches the Supabase database.

**Golden rule.** Only one of them may write the stock at a time: the gateway (live) or the Dropbox pull (cron job 1). Never both.

## What it is made of

| Piece | Where | What it does |
|---|---|---|
| Gateway folder | D:\candela-gateway on SERVER16 | The programs and the approved reports. Safe to zip and keep. |
| Work folder | D:\file\gateway on SERVER16 | Logs, the last snapshot and the secrets folder with the device key. Never share it or send it to anyone. |
| Task CandelaGateway-Cycle | Windows Task Scheduler | Every hour at minute 57: reads Candela and sends the stock to Supabase. |
| Task CandelaGateway-Poller | Windows Task Scheduler | Every minute: answers Ask Candela questions and the Sync now button. |
| Old Dropbox route | Old script task SyncInventory + Supabase cron job 1 | The old way: the old script puts a file in Dropbox, Supabase picks it up every hour. |

## Part 1: Go back to Dropbox now

Do this when you want the old way back. About 15 minutes. Keep this order.

### 1. Check the old Dropbox script is still alive (You)

On SERVER16 open PowerShell (normal is fine) and paste:

```powershell
Get-ScheduledTask -TaskName SyncInventory | Get-ScheduledTaskInfo | Select-Object LastRunTime, LastTaskResult
```

**You should see:** A recent time and LastTaskResult 0. If the task does not exist or the result is not 0, stop and send Claude a screenshot: the old script must work before we go back.

### 2. Tell Claude you want to go back (You)

Write to Claude: "Rollback to Dropbox now." Then wait. Claude will ask you to do step 3, then do step 4.

### 3. Put the gateway into shadow mode (You)

Supabase dashboard, Edge Functions, Secrets: find GATEWAY_INGEST_MODE and change its value from live to shadow. Save. Do not delete it. Tell Claude "done".

**You should see:** The secret listed again with a new updated time.

**Warning:** Order matters. Shadow first, Dropbox second. Never turn the Dropbox pull on while the gateway is still live.

### 4. Claude switches the Dropbox pull back on (Claude)

Claude runs cron.alter_job(1, active := true), checks it shows active, then waits for the next hourly Dropbox sync to prove stock is updating again. You do nothing here.

### 5. Switch the on-demand reports off in the app (You)

Candela Sales, Gateway: turn the master switch off (and Stock update, if it is on). Without the poller, Sync now cannot be answered; the switch off makes the screens say so clearly instead of waiting.

**You should see:** Ask Candela says "On-demand reports are switched off."

### 6. Make your safe copy (zip) before deleting anything (You)

On SERVER16 PowerShell, paste:

```powershell
Compress-Archive -Path D:\candela-gateway -DestinationPath D:\candela-gateway-safe-copy.zip
```

**You should see:** No red text, and the file D:\candela-gateway-safe-copy.zip appears. Copy it to a USB stick too.

**Warning:** The zip holds your config.json. It does not hold the device key (that is in D:\file\gateway\secrets). Keep it private; never upload it to a chat or email it.

### 7. Remove the gateway tasks (You)

Open PowerShell as administrator (right-click, Run as administrator) and paste:

```powershell
Unregister-ScheduledTask -TaskName CandelaGateway-Cycle,CandelaGateway-Poller,CandelaGateway-Small -Confirm:$false -ErrorAction SilentlyContinue
```

```powershell
Get-ScheduledTask -TaskName CandelaGateway* -ErrorAction SilentlyContinue
```

**You should see:** The second line shows nothing at all.

### 8. Decide what to do with the folders (You)

Best: leave both folders where they are. Without the tasks they do nothing. You may delete D:\candela-gateway (you have the zip). Do not delete D:\file\gateway unless you accept that coming back needs a brand new device key (Part 2, step 4B), which needs Claude.

### 9. Check the day after (You)

Inventory, Sync: the newest run should say "dropbox" and be within the last hour. Overview shows a recent "as of" time. If not, tell Claude. The Sync screen has no Dropbox button any more; if you stay on Dropbox for long, ask Claude to bring back a manual one.

*Do not touch Supabase cron job 3 (the watchdog that warns you when stock is stale). It stays on both ways.*


## Part 2: Come back to the gateway later

Do this when you want the live gateway again. About 45 minutes. A pause between steps is fine.

### 1. Put the programs back (You)

Skip if D:\candela-gateway still exists. Otherwise paste:

```powershell
Expand-Archive D:\candela-gateway-safe-copy.zip -DestinationPath D:\
```

**You should see:** The folder D:\candela-gateway with files like Invoke-GatewayCycle.ps1.

### 2. Open the safety lock on the files (You)

Windows blocks scripts that came from a zip. In PowerShell as administrator:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force; Get-ChildItem D:\candela-gateway -Recurse | Unblock-File; cd D:\candela-gateway
```

**You should see:** No red text. Repeat the first part in every new PowerShell window. "not digitally signed" means this step was missed. In PowerShell the number 1 looks like the letter l: type .ps1 with the number.

### 3. Check the settings file and the programs (nothing is read from Candela) (You)

```powershell
.\Invoke-GatewayRun.ps1 -DryRun
```

**You should see:** A log line saying the dry run is OK. "config.json is missing" means the zip was not unpacked into D:\candela-gateway.

### 4A. The device key: normal case (You)

Check the key still exists:

```powershell
Test-Path D:\file\gateway\secrets
```

**You should see:** True. Then go to step 5.

### 4B. The device key: you deleted the work folder, or moved to another PC (You and Claude)

Run the line below. It never shows the key; it prints only a hash and one line of SQL. Send Claude a screenshot of that output (the hash is safe to share). Claude registers it in Supabase and removes the old device.

```powershell
.\New-GatewayToken.ps1
```

### 5. Check the internet line to Supabase (You)

```powershell
.\Send-Snapshot.ps1 -ConnectivityTest
```

**You should see:** A line saying the server answered 401. This is correct: a dummy key is sent on purpose and nothing is stored.

### 6. Cut over to the gateway, in this exact order (You and Claude)

6a Claude: say "Cut over to the gateway." Claude switches the Dropbox pull OFF first and shows you it is false. Wait for that. 6b You: Supabase, Edge Functions, Secrets: set GATEWAY_INGEST_MODE to live and Save. 6c You: run one full cycle by hand:

```powershell
.\Invoke-GatewayCycle.ps1
```

**You should see:** HTTP 200 and mode=live. If it says mode=shadow, wait one minute and run .\Send-Snapshot.ps1.

**Warning:** Never set the secret to live while Dropbox job 1 is still on. If unsure, stop and ask Claude to check job 1.

### 7. Install the hourly task (You)

PowerShell as administrator, in D:\candela-gateway. A Windows box asks for the password of server16\fdpp: type it there, never in chat.

```powershell
.\Install-GatewayTask.ps1 -Cycle -AtMinute 57
```

**You should see:** Task CandelaGateway-Cycle created, with a first run time.

### 8. Install the question-answering task (You)

Same password box.

```powershell
.\Install-GatewayPollerTask.ps1
```

**You should see:** Task CandelaGateway-Poller created.

### 9. Switch it on in the app, then prove it (You)

Candela Sales, Gateway: SERVER16 should show green ("heard just now"). Turn the master switch on, and the reports you want (including Stock update for Sync now). Then Inventory, Sync, Sync now.

**You should see:** Done within about a minute, and stock matches Candela on one product you check.

### 10. Watch the next two hourly runs (You)

Inventory, Sync, Recent runs: two new "gateway" lines about an hour apart, both Updated or No change. Then you are done.

## If something goes wrong

| You see | Do this |
|---|---|
| Stock looks old, the Sync screen shows no new run for 2+ hours | Do Part 1 steps 3 and 4 (shadow, then Claude turns Dropbox on). Stock keeps updating through Dropbox while we look. |
| "not digitally signed" in PowerShell | Part 2 step 2, in the same window. |
| The cycle says mode=shadow | The secret is not saved yet or the function has not picked it up: wait one minute and run .\Send-Snapshot.ps1. |
| Ask Candela says "The shop computer has not checked in" | The poller task is missing or stopped. Run Get-ScheduledTask CandelaGateway-Poller; if empty, do Part 2 step 8. |
| SERVER16 was off or cannot be reached | Nothing is lost. Tasks restart after a reboot. Check Part 2 step 10. |

**Never paste into a chat: passwords, the secrets folder, the Supabase service key, the Dropbox app secret or a GitHub token. A screenshot of PowerShell output is always safe to send.**
