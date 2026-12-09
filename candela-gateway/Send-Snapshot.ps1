<#
.SYNOPSIS
  Sends the last good snapshot (out\snapshot.json) to Supabase over HTTPS (gzip, device token in a header). Outbound only.
  The server decides what happens: in SHADOW mode (the current setting) it only compares and stores a report, nothing live changes.
  Never logs the token or any row data; logs the HTTP status and the server's short answer only.
.EXAMPLE
  .\Send-Snapshot.ps1 -ConnectivityTest    # sends a dummy token; expects "401 auth" = server reachable, nothing stored
  .\Send-Snapshot.ps1                      # sends out\snapshot.json
.NOTES
  Exit codes: 0 sent and accepted, 1 failed, 4 setup problem (no token, no snapshot, bad config).
#>
param(
    [string]$ConfigPath = (Join-Path $PSScriptRoot 'config.json'),
    [string]$SnapshotPath,
    [switch]$ConnectivityTest
)
. (Join-Path $PSScriptRoot 'Gateway.ps1')
try { $cfg = Get-GwConfig $ConfigPath; Initialize-GwDirs $cfg } catch { Write-Host "CONFIG ERROR: $($_.Exception.Message)"; exit 4 }
if (-not $cfg.ingestUrl -or $cfg.ingestUrl -notmatch '^https://') { Write-GwLog $cfg 'ERROR' 'ingestUrl in config.json must be an https address.'; exit 4 }
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Read-ErrorBody($ex) {
    try {
        $resp = $ex.Response
        if ($resp) { $sr = New-Object System.IO.StreamReader($resp.GetResponseStream()); $t = $sr.ReadToEnd(); $sr.Dispose(); return $t }
    } catch { }
    return ''
}

if ($ConnectivityTest) {
    $dummy = ('0' * 64)    # matches no device: the server answers 401 and stores nothing
    try {
        Invoke-WebRequest -Uri $cfg.ingestUrl -Method Post -Headers @{ 'x-gateway-token' = $dummy } -Body '{}' -ContentType 'application/json' -UseBasicParsing -TimeoutSec 30 | Out-Null
        Write-GwLog $cfg 'WARN' 'Unexpected: the server accepted a dummy token. Stop and tell the owner.'; exit 1
    } catch {
        $status = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 0 }
        if ($status -eq 401) { Write-GwLog $cfg 'INFO' 'Connectivity test OK: the server is reachable and refused the dummy token (401). Nothing was stored.'; exit 0 }
        Write-GwLog $cfg 'ERROR' ("Connectivity test: unexpected answer (status {0}): {1}" -f $status, $_.Exception.Message); exit 1
    }
}

$tokenFile = Join-Path (Join-Path $cfg.workDir 'secrets') 'gateway-token.dpapi'
if (-not (Test-Path -LiteralPath $tokenFile)) { Write-GwLog $cfg 'ERROR' 'No device token on this PC. Run New-GatewayToken.ps1 first (as the account that runs the task).'; exit 4 }
if (-not $SnapshotPath) { $SnapshotPath = Join-Path (Join-Path $cfg.workDir 'out') 'snapshot.json' }
if (-not (Test-Path -LiteralPath $SnapshotPath)) { Write-GwLog $cfg 'ERROR' 'No snapshot file to send. Run Invoke-GatewayRun.ps1 (all queries) first.'; exit 4 }

$gz = Join-Path (Join-Path $cfg.workDir 'tmp') 'snapshot.json.gz'
$bstr = [IntPtr]::Zero
try {
    # gzip into tmp (the original is never modified)
    $in = [System.IO.File]::OpenRead($SnapshotPath); $out = [System.IO.File]::Create($gz)
    $z = New-Object System.IO.Compression.GZipStream($out, [System.IO.Compression.CompressionMode]::Compress)
    try { $in.CopyTo($z) } finally { $z.Dispose(); $out.Dispose(); $in.Dispose() }
    $kb = [math]::Round((Get-Item -LiteralPath $gz).Length / 1KB)

    $secure = ConvertTo-SecureString -String ((Get-Content -LiteralPath $tokenFile -Raw).Trim())
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    $token = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)

    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    try {
        $resp = Invoke-WebRequest -Uri $cfg.ingestUrl -Method Post -InFile $gz -Headers @{ 'x-gateway-token' = $token } -ContentType 'application/gzip' -UseBasicParsing -TimeoutSec 180
        $sw.Stop()
        $answer = $resp.Content | ConvertFrom-Json
        $props = $answer.PSObject.Properties.Name
        $mode = if ($props -contains 'mode') { $answer.mode } else { '' }
        $rid = if ($props -contains 'reportId') { $answer.reportId } else { '' }
        Write-GwLog $cfg 'INFO' ("Sent {0} KB in {1} ms: HTTP {2}, mode={3}, report={4}" -f $kb, $sw.ElapsedMilliseconds, [int]$resp.StatusCode, $mode, $rid)
        if (($props -contains 'headline') -and $answer.headline) { Write-GwLog $cfg 'INFO' ("Server summary: {0}" -f ($answer.headline | ConvertTo-Json -Compress)) }
        exit 0
    } catch {
        $sw.Stop()
        $status = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 0 }
        $body = Read-ErrorBody $_.Exception
        $short = if ($body.Length -gt 200) { $body.Substring(0, 200) } else { $body }
        Write-GwLog $cfg 'ERROR' ("Send failed after {0} ms: HTTP {1} {2}" -f $sw.ElapsedMilliseconds, $status, $short)
        exit 1
    }
} finally {
    $token = $null
    if ($bstr -ne [IntPtr]::Zero) { [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
    Remove-Item -LiteralPath $gz -Force -ErrorAction SilentlyContinue
}
