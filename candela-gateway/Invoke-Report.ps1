<#
.SYNOPSIS
  Runs ONE approved report by hand (read-only), writes <workDir>\out\report-<id>.json and shows the last rows for checking.
  Nothing is uploaded. Values are bound as SQL parameters, never put into the SQL text.
.EXAMPLE
  .\Invoke-Report.ps1 -Report sales_range -From 2026-12-01 -To 2026-12-07
  .\Invoke-Report.ps1 -Report product_ledger -Code 000817 -From 2026-11-30 -To 2026-12-01
.NOTES
  Exit codes: 0 ok, 1 the read failed, 4 config/guard/parameter problem, 5 another gateway run is active.
#>
param(
    [Parameter(Mandatory = $true)][string]$Report,
    [Parameter(Mandatory = $true)][string]$From,
    [Parameter(Mandatory = $true)][string]$To,
    [string]$Code,
    [int]$Show = 25,
    [string]$ConfigPath = (Join-Path $PSScriptRoot 'config.json'),
    [switch]$DryRun
)
. (Join-Path $PSScriptRoot 'Gateway.ps1')
try {
    $cfg = Get-GwConfig $ConfigPath
    Initialize-GwDirs $cfg
    $list = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'reports.json')) | ConvertFrom-Json
    $q = @($list.reports | Where-Object { $_.id -ceq $Report })
    if ($q.Count -ne 1) { throw "Unknown report '$Report'." }
    $q = $q[0]
    $sql = Get-ApprovedQuery $PSScriptRoot $q
    $inv = [System.Globalization.CultureInfo]::InvariantCulture
    $d1 = [datetime]::ParseExact($From, 'yyyy-MM-dd', $inv)
    $d2 = [datetime]::ParseExact($To, 'yyyy-MM-dd', $inv)
    if ($d2 -lt $d1 -or $d2 -gt (Get-Date).Date) { throw 'Dates: the end must not be before the start or in the future.' }
    if (($d2 - $d1).Days + 1 -gt [int]$q.maxDays) { throw "This report allows at most $($q.maxDays) days." }
    $needsCode = ($q.params.PSObject.Properties.Name -contains 'code')
    if ($needsCode -and ([string]::IsNullOrWhiteSpace($Code) -or $Code.Length -gt 50)) { throw 'This report needs -Code (the product code).' }
} catch { Write-Host "STOP: $($_.Exception.Message)"; exit 4 }
if ($DryRun) { Write-GwLog $cfg 'INFO' "Report dry run ok: $Report. No connection was made."; exit 0 }

$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, 'Global\CandelaGatewaySnapshot', [ref]$createdNew)
if (-not $createdNew) { Write-GwLog $cfg 'WARN' 'Another gateway run is active. Try again in a minute.'; exit 5 }
$rc = 0
$conn = $null
$reader = $null
try {
    $conn = Open-GwConnection $cfg
    Assert-GwAccountPolicy $conn $cfg
    $cmd = $conn.CreateCommand()
    $cmd.CommandText = $sql
    $cmd.CommandTimeout = [int]$q.timeoutSec
    $cmd.Parameters.Add('@From', [System.Data.SqlDbType]::DateTime).Value = $d1
    $cmd.Parameters.Add('@To', [System.Data.SqlDbType]::DateTime).Value = $d2
    if ($needsCode) { $cmd.Parameters.Add('@Code', [System.Data.SqlDbType]::NVarChar, 50).Value = $Code }
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $reader = $cmd.ExecuteReader()
    if ($reader.FieldCount -ne @($q.columns).Count) { throw "Returned $($reader.FieldCount) columns, expected $(@($q.columns).Count)." }
    $rows = New-Object System.Collections.ArrayList
    while ($reader.Read()) {
        if ($rows.Count -ge [int]$q.rowCap) { throw "More than $($q.rowCap) rows. Choose fewer days." }
        $row = [ordered]@{}
        foreach ($c in $q.columns) { $row[$c.json] = Convert-GwValue $reader.GetValue($reader.GetOrdinal($c.sql)) $c.type }
        [void]$rows.Add((New-Object PSObject -Property $row))
    }
    $sw.Stop()
    $final = Join-Path $cfg.workDir ("out\report-{0}.json" -f $q.id)
    $doc = [ordered]@{ report = $q.id; from = $From; to = $To; extracted_at_utc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'); row_count = $rows.Count; rows = @($rows.ToArray()) }
    [System.IO.File]::WriteAllText($final, (ConvertTo-Json -InputObject $doc -Depth 4 -Compress), (New-Object System.Text.UTF8Encoding($false)))
    Write-GwLog $cfg 'INFO' ("Report {0}: {1} rows in {2} ms" -f $q.id, $rows.Count, $sw.ElapsedMilliseconds)
    $rows | Select-Object -Last $Show | Format-Table -AutoSize | Out-String -Width 200 | Write-Host
} catch {
    Write-GwLog $cfg 'ERROR' ("Report failed: " + $_.Exception.Message)
    $rc = $(if ($_.Exception.Message -like 'ACCOUNT*') { 4 } else { 1 })
} finally {
    if ($reader) { $reader.Dispose() }
    if ($conn) { try { $conn.Close() } catch { } }
    $mutex.ReleaseMutex(); $mutex.Dispose()
}
exit $rc
