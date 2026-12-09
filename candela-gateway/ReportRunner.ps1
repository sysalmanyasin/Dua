# Shared by Invoke-Report.ps1 (by hand) and Invoke-GatewayPoller.ps1 (on demand). Dot-source after Gateway.ps1.
# Only reports listed in reports.json can run; their SQL is hash-locked; every value is bound as a SQL parameter.

function Get-GwReport([string]$root, [string]$id) {
    $list = [System.IO.File]::ReadAllText((Join-Path $root 'reports.json')) | ConvertFrom-Json
    $q = @($list.reports | Where-Object { $_.id -ceq $id })
    if ($q.Count -ne 1) { throw "Unknown report '$id'." }
    return $q[0]
}

# Returns the checked values, or throws.
function Get-GwReportValues($q, [string]$From, [string]$To, [string]$Code) {
    $inv = [System.Globalization.CultureInfo]::InvariantCulture
    $d1 = [datetime]::ParseExact($From, 'yyyy-MM-dd', $inv)
    $d2 = [datetime]::ParseExact($To, 'yyyy-MM-dd', $inv)
    if ($d2 -lt $d1 -or $d2 -gt (Get-Date).Date) { throw 'Dates: the end must not be before the start or in the future.' }
    if (($d2 - $d1).Days + 1 -gt [int]$q.maxDays) { throw "This report allows at most $($q.maxDays) days." }
    $needsCode = ($q.params.PSObject.Properties.Name -contains 'code')
    if ($needsCode -and ([string]::IsNullOrWhiteSpace($Code) -or $Code.Length -gt 50)) { throw 'This report needs a product code.' }
    return @{ From = $d1; To = $d2; Code = $(if ($needsCode) { $Code } else { $null }) }
}

# Runs one approved report on an open connection and returns its rows (a list of ordered tables).
function Invoke-GwReportQuery($conn, $q, [string]$sql, $values, [int]$rowCap) {
    $cmd = $conn.CreateCommand()
    $cmd.CommandText = $sql
    $cmd.CommandTimeout = [int]$q.timeoutSec
    $cmd.Parameters.Add('@From', [System.Data.SqlDbType]::DateTime).Value = $values.From
    $cmd.Parameters.Add('@To', [System.Data.SqlDbType]::DateTime).Value = $values.To
    if ($null -ne $values.Code) { $cmd.Parameters.Add('@Code', [System.Data.SqlDbType]::NVarChar, 50).Value = $values.Code }
    $reader = $cmd.ExecuteReader()
    try {
        if ($reader.FieldCount -ne @($q.columns).Count) { throw "Returned $($reader.FieldCount) columns, expected $(@($q.columns).Count)." }
        $rows = New-Object System.Collections.ArrayList
        while ($reader.Read()) {
            if ($rows.Count -ge $rowCap) { throw "TOOBIG: more than $rowCap rows. Choose fewer days." }
            $row = [ordered]@{}
            foreach ($c in $q.columns) { $row[$c.json] = Convert-GwValue $reader.GetValue($reader.GetOrdinal($c.sql)) $c.type }
            [void]$rows.Add($row)
        }
        return , $rows
    } finally { $reader.Dispose() }
}

# True once no hourly or hand run holds the gateway lock. A report only LOOKS at that lock and never takes it: the hourly scripts skip
# their turn when the lock exists, and a report must never make the inventory upload miss an hour.
function Wait-GwQuiet([int]$seconds) {
    $until = (Get-Date).AddSeconds($seconds)
    while ($true) {
        $m = $null
        if (-not [System.Threading.Mutex]::TryOpenExisting('Global\CandelaGatewaySnapshot', [ref]$m)) { return $true }
        $m.Dispose()
        if ((Get-Date) -ge $until) { return $false }
        Start-Sleep -Seconds 2
    }
}
