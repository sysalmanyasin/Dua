<#
.SYNOPSIS
  Runs ONE approved report by hand (read-only), writes <workDir>\out\report-<id>.json and shows the last rows for checking.
  Nothing is uploaded. Values are bound as SQL parameters, never put into the SQL text.
.EXAMPLE
  .\Invoke-Report.ps1 -Report sales_range -From 2026-12-01 -To 2026-12-07
  .\Invoke-Report.ps1 -Report product_ledger -Code 000817 -From 2026-11-30 -To 2026-12-01
  .\Invoke-Report.ps1 -Report bill_lines -Invoice 2491872
  .\Invoke-Report.ps1 -Report top_bills -Top 10 -From 2026-12-01 -To 2026-12-07
  .\Invoke-Report.ps1 -Report top_products_value -Top 20 -From 2026-12-01 -To 2026-12-07
.NOTES
  Exit codes: 0 ok, 1 the read failed, 4 config/guard/parameter problem, 5 another gateway run is active.
#>
param(
    [Parameter(Mandatory = $true)][string]$Report,
    [string]$From = '',
    [string]$To = '',
    [string]$Code = '',
    [string]$Top = '',
    [string]$Invoice = '',
    [int]$Show = 25,
    [string]$ConfigPath = '',
    [switch]$DryRun
)
# $PSScriptRoot can be empty inside a param block on Windows PowerShell 5.1, so find this folder here.
$Here = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $ConfigPath) { $ConfigPath = Join-Path $Here 'config.json' }
. (Join-Path $Here 'Gateway.ps1')
. (Join-Path $Here 'ReportRunner.ps1')
try {
    $cfg = Get-GwConfig $ConfigPath
    Initialize-GwDirs $cfg
    $q = Get-GwReport $Here $Report
    $sql = Get-ApprovedQuery $Here $q
    $values = Get-GwReportValues $q $From $To $Code $Top $Invoice
} catch { Write-Host "STOP: $($_.Exception.Message)"; exit 4 }
if ($DryRun) { Write-GwLog $cfg 'INFO' "Report dry run ok: $Report. No connection was made."; exit 0 }

if (-not (Wait-GwQuiet 60)) { Write-GwLog $cfg 'WARN' 'Another gateway run is active. Try again in a minute.'; exit 5 }
$rc = 0
$conn = $null
try {
    $conn = Open-GwConnection $cfg
    Assert-GwAccountPolicy $conn $cfg
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $found = Invoke-GwReportQuery $conn $q $sql $values ([int]$q.rowCap)
    $sw.Stop()
    $rows = @($found | ForEach-Object { New-Object PSObject -Property $_ })
    $final = Join-Path $cfg.workDir ("out\report-{0}.json" -f $q.id)
    $doc = [ordered]@{ report = $q.id; from = $From; to = $To; top = $Top; invoice = $Invoice; extracted_at_utc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'); row_count = $rows.Count; rows = @($rows) }
    [System.IO.File]::WriteAllText($final, (ConvertTo-Json -InputObject $doc -Depth 4 -Compress), (New-Object System.Text.UTF8Encoding($false)))
    Write-GwLog $cfg 'INFO' ("Report {0}: {1} rows in {2} ms" -f $q.id, $rows.Count, $sw.ElapsedMilliseconds)
    $rows | Select-Object -Last $Show | Format-Table -AutoSize | Out-String -Width 200 | Write-Host
} catch {
    Write-GwLog $cfg 'ERROR' ("Report failed: " + $_.Exception.Message)
    $rc = $(if ($_.Exception.Message -like 'ACCOUNT*') { 4 } else { 1 })
} finally {
    if ($conn) { try { $conn.Close() } catch { } }
}
exit $rc
