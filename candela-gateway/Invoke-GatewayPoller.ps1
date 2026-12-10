<#
.SYNOPSIS
  Asks Supabase for report requests for about 55 seconds, runs each one read-only, and sends the answer back. Outbound HTTPS only.
  Task Scheduler starts it every minute; only one copy runs at a time, and only one report query at a time.
  It waits while the hourly read is running and never blocks it.
  The server holds the on/off switch: while reports are switched off it hands out nothing.
.NOTES
  Never logs the token or any row. Exit codes: 0 ok, 4 setup problem.
#>
param(
    [string]$ConfigPath = '',
    [int]$RunSeconds = 55,
    [int]$EverySeconds = 12
)
# $PSScriptRoot can be empty inside a param block on Windows PowerShell 5.1, so find this folder here.
$Here = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $ConfigPath) { $ConfigPath = Join-Path $Here 'config.json' }
. (Join-Path $Here 'Gateway.ps1')
. (Join-Path $Here 'ReportRunner.ps1')
try { $cfg = Get-GwConfig $ConfigPath; Initialize-GwDirs $cfg } catch { Write-Host "CONFIG ERROR: $($_.Exception.Message)"; exit 4 }
if (-not $cfg.ingestUrl -or $cfg.ingestUrl -notmatch '^https://.+/ingest-candela-snapshot$') { Write-GwLog $cfg 'ERROR' 'ingestUrl in config.json is not the expected https address.'; exit 4 }
$url = $cfg.ingestUrl -replace 'ingest-candela-snapshot$', 'gateway-requests'
$tokenFile = Join-Path (Join-Path $cfg.workDir 'secrets') 'gateway-token.dpapi'
if (-not (Test-Path -LiteralPath $tokenFile)) { Write-GwLog $cfg 'ERROR' 'No device token on this PC.'; exit 4 }
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$own = $false
$single = New-Object System.Threading.Mutex($true, 'Global\CandelaGatewayPoller', [ref]$own)
if (-not $own) { exit 0 }

$secure = ConvertTo-SecureString -String ((Get-Content -LiteralPath $tokenFile -Raw).Trim())
$bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
$headers = @{ 'x-gateway-token' = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
[System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)

function Send-GwJson([string]$json) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $resp = Invoke-WebRequest -Uri $url -Method Post -Headers $headers -Body $bytes -ContentType 'application/json' -UseBasicParsing -TimeoutSec 30
    return ($resp.Content | ConvertFrom-Json)
}

# "Sync now": runs the same full read and upload as the hourly task (Invoke-GatewayCycle.ps1) and reports only that it finished.
# The server decides what the upload does. The request's lease is 90 s, so we wait at most 80 s; a slow update is reported honestly
# and keeps running by itself (the upload is atomic, so finishing late is safe).
function Invoke-GwStockRefresh($job) {
    $id = [guid]::Parse([string]$job.id).ToString()
    $body = $null
    try {
        if (-not (Wait-GwQuiet 20)) { throw 'BUSY: the hourly update is running right now. It will finish in a minute; look at the sync history.' }
        $cycle = Join-Path $Here 'Invoke-GatewayCycle.ps1'
        $proc = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $cycle + '"')) -WindowStyle Hidden -PassThru
        $null = $proc.Handle   # keeps the exit code readable on Windows PowerShell 5.1
        if (-not $proc.WaitForExit(80000)) { throw 'BUSY: the update is taking longer than usual. It keeps running; look at the sync history in a minute.' }
        if ($proc.ExitCode -ne 0) { throw 'FAILED: the update did not finish. The previous stock data is still in place.' }
        $at = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
        $body = '{"action":"submit","id":"' + $id + '","extracted_at_utc":"' + $at + '","rows":[{"updated":true}]}'
        Write-GwLog $cfg 'INFO' 'Stock update requested from the app: done.'
    } catch {
        $text = $_.Exception.Message
        Write-GwLog $cfg 'ERROR' ('Stock update request: ' + $text)
        $message = if ($text -match '^(BUSY|FAILED): (.+)$') { $Matches[2] } else { 'The shop computer could not run the update.' }
        $body = ConvertTo-Json -InputObject @{ action = 'submit'; id = $id; error = $message } -Compress
    }
    foreach ($try in 1..3) {
        try { [void](Send-GwJson $body); return } catch { Write-GwLog $cfg 'WARN' ("Sending the answer failed (try $try): " + $_.Exception.Message); Start-Sleep -Seconds (2 * $try) }
    }
}

function Invoke-GwJob($job) {
    if ([string]$job.query_id -eq 'stock_refresh') { Invoke-GwStockRefresh $job; return }
    $id = [guid]::Parse([string]$job.id).ToString()
    $message = $null
    $body = $null
    $conn = $null
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    try {
        $q = Get-GwReport $Here ([string]$job.query_id)
        if ([int]$q.schemaVersion -ne [int]$job.schema_version) { throw 'VERSION: the shop computer has a different version of this report.' }
        $sql = Get-ApprovedQuery $Here $q
        $p = $job.params
        $values = Get-GwReportValues $q (Get-GwParam $p 'from') (Get-GwParam $p 'to') (Get-GwParam $p 'code') (Get-GwParam $p 'top') (Get-GwParam $p 'invoice')
        # wait for the hourly read to finish first
        if (-not (Wait-GwQuiet 20)) { throw 'BUSY: the shop computer is doing its hourly read. Try again in a minute.' }
        $conn = Open-GwConnection $cfg
        Assert-GwAccountPolicy $conn $cfg
        $rows = Invoke-GwReportQuery $conn $q $sql $values ([Math]::Min([int]$q.rowCap, [int]$job.row_cap))
        $parts = foreach ($row in $rows) { ConvertTo-Json -InputObject $row -Compress }
        $at = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
        $body = '{"action":"submit","id":"' + $id + '","extracted_at_utc":"' + $at + '","rows":[' + (@($parts) -join ',') + ']}'
        Write-GwLog $cfg 'INFO' ("Report {0}: {1} rows in {2} ms" -f $q.id, $rows.Count, $sw.ElapsedMilliseconds)
    } catch {
        $text = $_.Exception.Message
        Write-GwLog $cfg 'ERROR' ("Report request failed: " + $text)
        # only our own short messages leave this PC; database error text stays in the local log
        $message = if ($text -match '^(TOOBIG|VERSION|BUSY): (.+)$') { $Matches[2] } else { 'The shop computer could not read this report.' }
        $body = ConvertTo-Json -InputObject @{ action = 'submit'; id = $id; error = $message } -Compress
    } finally {
        if ($conn) { try { $conn.Close() } catch { } }
    }
    foreach ($try in 1..3) {
        try { [void](Send-GwJson $body); return } catch { Write-GwLog $cfg 'WARN' ("Sending the answer failed (try $try): " + $_.Exception.Message); Start-Sleep -Seconds (2 * $try) }
    }
}

$clock = [System.Diagnostics.Stopwatch]::StartNew()
$wait = $EverySeconds
try {
    while ($clock.Elapsed.TotalSeconds -lt $RunSeconds) {
        try {
            $answer = Send-GwJson '{"action":"claim"}'
            $wait = $EverySeconds
            if ($answer.job) { Invoke-GwJob $answer.job; continue }
        } catch {
            # server or network trouble: wait longer each time, and log only the first
            if ($wait -eq $EverySeconds) { Write-GwLog $cfg 'WARN' ("Asking for work failed: " + $_.Exception.Message) }
            $wait = [Math]::Min($wait * 2, 60)
        }
        if ($clock.Elapsed.TotalSeconds + $wait -ge $RunSeconds) { break }
        Start-Sleep -Seconds $wait
    }
} finally {
    $headers = $null
    $single.ReleaseMutex(); $single.Dispose()
}
exit 0
