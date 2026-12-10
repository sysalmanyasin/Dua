# Shared by Invoke-Report.ps1 (by hand) and Invoke-GatewayPoller.ps1 (on demand). Dot-source after Gateway.ps1.
# Only reports listed in reports.json can run; their SQL is hash-locked; every value is bound as a SQL parameter.

function Get-GwReport([string]$root, [string]$id) {
    $list = [System.IO.File]::ReadAllText((Join-Path $root 'reports.json')) | ConvertFrom-Json
    $q = @($list.reports | Where-Object { $_.id -ceq $id })
    if ($q.Count -ne 1) { throw "Unknown report '$id'." }
    return $q[0]
}

# Reads one named value from a request's params (the JSON the app sent). A missing value is an empty string.
function Get-GwParam($params, [string]$name) {
    if ($null -eq $params) { return '' }
    if ($params.PSObject.Properties.Name -notcontains $name) { return '' }
    $v = $params.$name
    if ($null -eq $v) { return '' }
    return [string]$v
}

# Returns the checked values, or throws. A report takes only the values its entry in reports.json declares (from + to, code, top, invoice).
function Get-GwReportValues($q, [string]$From, [string]$To, [string]$Code, [string]$Top = '', [string]$Invoice = '') {
    $inv = [System.Globalization.CultureInfo]::InvariantCulture
    $names = @($q.params.PSObject.Properties.Name)
    $values = @{ From = $null; To = $null; Code = $null; Top = $null; Invoice = $null }
    if (($names -contains 'from') -or ($names -contains 'to')) {
        if (-not (($names -contains 'from') -and ($names -contains 'to'))) { throw "Report $($q.id) must take both dates or neither." }
        if ($q.PSObject.Properties.Name -notcontains 'maxDays') { throw "Report $($q.id) has no day limit." }
        $d1 = [datetime]::ParseExact($From, 'yyyy-MM-dd', $inv)
        $d2 = [datetime]::ParseExact($To, 'yyyy-MM-dd', $inv)
        if ($d2 -lt $d1 -or $d2 -gt (Get-Date).Date) { throw 'Dates: the end must not be before the start or in the future.' }
        if (($d2 - $d1).Days + 1 -gt [int]$q.maxDays) { throw "This report allows at most $($q.maxDays) days." }
        $values.From = $d1
        $values.To = $d2
    }
    if ($names -contains 'code') {
        if ([string]::IsNullOrWhiteSpace($Code) -or $Code.Length -gt 50) { throw 'This report needs a product code.' }
        $values.Code = $Code
    }
    if ($names -contains 'invoice') {
        $t = $Invoice.Trim()
        if ($t.Length -lt [int]$q.params.invoice.min -or $t.Length -gt [int]$q.params.invoice.max -or $t -match '[\x00-\x1f\x7f]') { throw 'This report needs a bill number.' }
        $values.Invoice = $t
    }
    if ($names -contains 'top') {
        $n = 0
        $lo = [int]$q.params.top.min
        $hi = [int]$q.params.top.max
        if (-not [int]::TryParse($Top, [System.Globalization.NumberStyles]::None, $inv, [ref]$n) -or $n -lt $lo -or $n -gt $hi) { throw "How many must be a whole number from $lo to $hi." }
        $values.Top = $n
    }
    return $values
}

# Runs one approved report on an open connection and returns its rows (a list of ordered tables).
function Invoke-GwReportQuery($conn, $q, [string]$sql, $values, [int]$rowCap) {
    $cmd = $conn.CreateCommand()
    $cmd.CommandText = $sql
    $cmd.CommandTimeout = [int]$q.timeoutSec
    # Only the values this report declared are bound, and always as parameters. The bill number is bound as varchar so an indexed bill column can still be used.
    if ($null -ne $values.From) { $cmd.Parameters.Add('@From', [System.Data.SqlDbType]::DateTime).Value = $values.From }
    if ($null -ne $values.To) { $cmd.Parameters.Add('@To', [System.Data.SqlDbType]::DateTime).Value = $values.To }
    if ($null -ne $values.Code) { $cmd.Parameters.Add('@Code', [System.Data.SqlDbType]::NVarChar, 50).Value = $values.Code }
    if ($null -ne $values.Top) { $cmd.Parameters.Add('@Top', [System.Data.SqlDbType]::Int).Value = [int]$values.Top }
    if ($null -ne $values.Invoice) { $cmd.Parameters.Add('@Invoice', [System.Data.SqlDbType]::VarChar, 50).Value = [string]$values.Invoice }
    $reader = $cmd.ExecuteReader()
    try {
        if ($reader.FieldCount -ne @($q.columns).Count) { throw "Returned $($reader.FieldCount) columns, expected $(@($q.columns).Count)." }
        $rows = New-Object System.Collections.ArrayList
        while ($reader.Read()) {
            if ($rows.Count -ge $rowCap) { throw "TOOBIG: more than $rowCap rows. Choose fewer days or a smaller number." }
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
