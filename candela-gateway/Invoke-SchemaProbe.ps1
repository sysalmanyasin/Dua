<#
.SYNOPSIS
  Reads the table and column NAMES of the Candela database (INFORMATION_SCHEMA only, no business rows) and writes them to
  <workDir>\out\schema.json on this PC. Nothing is uploaded and nothing is written to SQL Server. Run by hand, only when needed.
.EXAMPLE
  .\Invoke-SchemaProbe.ps1 -DryRun   # checks the hash and the read-only guard; does NOT connect
  .\Invoke-SchemaProbe.ps1
.NOTES
  Exit codes: 0 ok, 1 the read failed, 4 config/guard problem, 5 another gateway run is active.
#>
param(
    [string]$ConfigPath = (Join-Path $PSScriptRoot 'config.json'),
    [switch]$DryRun
)
. (Join-Path $PSScriptRoot 'Gateway.ps1')
try {
    $cfg = Get-GwConfig $ConfigPath
    Initialize-GwDirs $cfg
    $q = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'probe\probe.json')) | ConvertFrom-Json
    $sql = Get-ApprovedQuery $PSScriptRoot $q
} catch { Write-Host "CONFIG ERROR: $($_.Exception.Message)"; exit 4 }
if ($DryRun) { Write-GwLog $cfg 'INFO' 'Schema probe dry run ok. No connection was made.'; exit 0 }

# The same lock as the snapshot run: the gateway never has two connections reading at once.
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, 'Global\CandelaGatewaySnapshot', [ref]$createdNew)
if (-not $createdNew) { Write-GwLog $cfg 'WARN' 'Another gateway run is active. Try again in a minute.'; exit 5 }

$rc = 0
$conn = $null
$part = Join-Path $cfg.workDir 'tmp\schema_columns.part'
try {
    $conn = Open-GwConnection $cfg
    Assert-GwAccountPolicy $conn $cfg
    $n = Invoke-GwQueryToPart $conn $q $sql $part
    $final = Join-Path $cfg.workDir 'out\schema.json'
    $body = '{"extracted_at_utc":"' + (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ') + '",' + [System.IO.File]::ReadAllText($part) + '}'
    [System.IO.File]::WriteAllText($final, $body, (New-Object System.Text.UTF8Encoding($false)))
    Write-GwLog $cfg 'INFO' "Schema probe: $n column names written to $final"
} catch {
    Write-GwLog $cfg 'ERROR' ("Schema probe failed: " + $_.Exception.Message)
    $rc = $(if ($_.Exception.Message -like 'ACCOUNT*') { 4 } else { 1 })
} finally {
    if ($conn) { try { $conn.Close() } catch { } }
    if (Test-Path -LiteralPath $part) { Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue }
    $mutex.ReleaseMutex(); $mutex.Dispose()
}
exit $rc
