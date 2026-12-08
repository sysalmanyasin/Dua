<#
.SYNOPSIS
  One hourly cycle: read all five queries from SERVER16 (read-only, including the heavy product query), then send the result to
  Supabase with Send-Snapshot.ps1. What the server does with it (compare only, or apply live) is decided on the SERVER side by the
  GATEWAY_INGEST_MODE secret. Nothing is sent if the read failed, so a stale file is never uploaded.
  The owner accepted running the heavy query hourly around the clock (24-hour shop, no slowness seen), so this passes
  -AllowBillingHours on purpose. It is never retried inside the read; the next hour tries again.
.NOTES
  Exit codes: 0 ok; otherwise the exit code of the step that failed (see Invoke-GatewayRun.ps1 / Send-Snapshot.ps1).
#>
param([string]$ConfigPath = (Join-Path $PSScriptRoot 'config.json'))
. (Join-Path $PSScriptRoot 'Gateway.ps1')
try { $cfg = Get-GwConfig $ConfigPath; Initialize-GwDirs $cfg } catch { Write-Host "CONFIG ERROR: $($_.Exception.Message)"; exit 4 }
$run = Join-Path $PSScriptRoot 'Invoke-GatewayRun.ps1'
$send = Join-Path $PSScriptRoot 'Send-Snapshot.ps1'

Write-GwLog $cfg 'INFO' 'Cycle start.'
& $run -ConfigPath $ConfigPath -AllowBillingHours
$rc = $LASTEXITCODE
if ($rc -eq 5) {   # another run was active (for example the small task): wait once, then try again
    Write-GwLog $cfg 'WARN' 'Cycle: another run was active; waiting 60 s and trying once more.'
    Start-Sleep -Seconds 60
    & $run -ConfigPath $ConfigPath -AllowBillingHours
    $rc = $LASTEXITCODE
}
if ($rc -ne 0) {
    Write-GwLog $cfg 'ERROR' ("Cycle: the read failed (exit {0}). Nothing was sent; the last good snapshot is kept." -f $rc)
    exit $rc
}

# Up to 3 tries (waits of 30 s and 60 s): the server's database cancels any request over 8 seconds, so an occasional timeout is possible.
# A cancelled apply changes nothing (previous data is kept), so trying again is safe.
$waits = @(30, 60)
$attempt = 0
while ($true) {
    $attempt++
    & $send -ConfigPath $ConfigPath
    $rc = $LASTEXITCODE
    if ($rc -eq 0) { break }
    if ($rc -eq 4 -or $attempt -gt $waits.Count) { Write-GwLog $cfg 'ERROR' ("Cycle: the send failed (exit {0}) after {1} attempt(s)." -f $rc, $attempt); exit $rc }
    Write-GwLog $cfg 'WARN' ("Cycle: the send failed (exit {0}); trying again in {1} s." -f $rc, $waits[$attempt - 1])
    Start-Sleep -Seconds $waits[$attempt - 1]
}
Write-GwLog $cfg 'INFO' 'Cycle done.'
exit 0
