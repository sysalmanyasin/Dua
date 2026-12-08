# Candela Gateway: shared functions (dot-source this file). Windows PowerShell 5.1 compatible.
# Rules this code enforces: SELECT-only (guard below + a read-only Windows account), one connection, one query at a time,
# no connection pooling, no writes to SERVER16 of any kind, logs only on THIS PC, nothing logged from query results.
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Web.Extensions

# Keep identical to candela-gateway/tools/sql-guard.mjs (FORBIDDEN).
$script:ForbiddenSql = '\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|CREATE|TRUNCATE|EXEC|EXECUTE|GRANT|REVOKE|DENY|INTO|BACKUP|RESTORE|SHUTDOWN|OPENROWSET|OPENQUERY|OPENDATASOURCE|BULK|WAITFOR|DBCC|KILL|USE|RECONFIGURE)\b|\b(xp|sp)_\w+'

# ---------- config, registry, logging ----------
function Read-GwJson([string]$path) {
    if (-not (Test-Path -LiteralPath $path)) { throw "File not found: $path" }
    $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $ser.MaxJsonLength = [int]::MaxValue
    $ser.RecursionLimit = 100
    return $ser.DeserializeObject([System.IO.File]::ReadAllText($path))
}

# Small config/registry files: real PowerShell objects (missing optional settings get safe defaults).
function Get-GwConfig([string]$path) {
    if (-not (Test-Path -LiteralPath $path)) { throw "File not found: $path" }
    $cfg = [System.IO.File]::ReadAllText($path) | ConvertFrom-Json
    $defaults = [ordered]@{ trustServerCertificate = $true; applicationName = ''; heavyBlockedWindows = @(); delayBetweenQueriesMs = 3000; lockTimeoutMs = 5000;
        retries = 2; allowElevatedAccount = $false; keepPartialFiles = 20; ingestUrl = 'https://sdsynzsflubdxnelgthh.supabase.co/functions/v1/ingest-candela-snapshot'; minProductsPercentOfPrevious = 80; logMaxBytes = 1048576; logKeepFiles = 5 }
    foreach ($k in $defaults.Keys) { if (-not ($cfg.PSObject.Properties.Name -contains $k)) { $cfg | Add-Member -NotePropertyName $k -NotePropertyValue $defaults[$k] } }
    foreach ($k in @('sqlServer', 'database', 'workDir')) { if (-not ($cfg.PSObject.Properties.Name -contains $k) -or [string]::IsNullOrWhiteSpace([string]$cfg.$k)) { throw "config.json: '$k' is required" } }
    return $cfg
}

function Initialize-GwDirs($cfg) {
    foreach ($d in @($cfg.workDir, (Join-Path $cfg.workDir 'logs'), (Join-Path $cfg.workDir 'out'), (Join-Path $cfg.workDir 'tmp'))) {
        if (-not (Test-Path -LiteralPath $d)) { New-Item -ItemType Directory -Path $d | Out-Null }
    }
}

function Write-GwLog($cfg, [string]$level, [string]$message) {
    # Never pass SQL results, tokens or secrets here. Counts, timings and error texts only.
    $logDir = Join-Path $cfg.workDir 'logs'
    $file = Join-Path $logDir 'gateway.log'
    $line = '{0} {1} {2}' -f (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'), $level.PadRight(5), $message
    try {
        if ((Test-Path -LiteralPath $file) -and ((Get-Item -LiteralPath $file).Length -gt [long]$cfg.logMaxBytes)) {
            for ($i = [int]$cfg.logKeepFiles - 1; $i -ge 1; $i--) {
                $from = "$file.$i"; $to = "$file." + ($i + 1)
                if (Test-Path -LiteralPath $from) { Move-Item -LiteralPath $from -Destination $to -Force }
            }
            Move-Item -LiteralPath $file -Destination "$file.1" -Force
            $old = "$file." + ([int]$cfg.logKeepFiles + 1)
            if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Force }
        }
        Add-Content -LiteralPath $file -Value $line -Encoding UTF8
    } catch { }
    Write-Host $line
}

# ---------- read-only guard and approved-query integrity ----------
function Remove-SqlNoise([string]$sql) {
    $s = [regex]::Replace($sql, '/\*.*?\*/', ' ', 'Singleline')
    $s = [regex]::Replace($s, '--[^\r\n]*', ' ')
    $s = [regex]::Replace($s, "'([^']|'')*'", "''")
    return $s
}

function Assert-ReadOnlySql([string]$sql, [string]$id) {
    $clean = Remove-SqlNoise $sql
    if ([regex]::IsMatch($clean, $script:ForbiddenSql, 'IgnoreCase')) { throw "Query '$id' contains a forbidden keyword. Refusing to run." }
    foreach ($stmt in ($clean -split ';')) {
        $t = $stmt.Trim()
        if ($t -eq '') { continue }
        if (-not [regex]::IsMatch($t, '^(DECLARE|SET|WITH|SELECT)\b', 'IgnoreCase')) { throw "Query '$id' has a statement that is not DECLARE, SET, WITH or SELECT. Refusing to run." }
    }
}

function Get-ApprovedQuery([string]$root, $q) {
    $path = Join-Path $root $q.file
    $text = ([System.IO.File]::ReadAllText($path)) -replace "`r`n", "`n"
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $hash = ([BitConverter]::ToString($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($text))) -replace '-', '').ToLower()
    if ($hash -ne $q.sha256) { throw "Query '$($q.id)': file does not match the approved hash. It was changed without review. Refusing to run." }
    Assert-ReadOnlySql $text $q.id
    return $text
}

# ---------- billing-hours guard ----------
function Test-InWindow([string]$window, [datetime]$now) {
    $p = $window -split '-'
    $s = [datetime]::ParseExact($p[0].Trim(), 'HH:mm', $null).TimeOfDay
    $e = [datetime]::ParseExact($p[1].Trim(), 'HH:mm', $null).TimeOfDay
    $t = $now.TimeOfDay
    if ($s -le $e) { return ($t -ge $s -and $t -lt $e) }
    return ($t -ge $s -or $t -lt $e)   # window crosses midnight
}

function Test-BillingWindow($cfg) {
    foreach ($w in @($cfg.heavyBlockedWindows)) { if ($w -and (Test-InWindow ([string]$w) (Get-Date))) { return $true } }
    return $false
}

# ---------- connection ----------
function Open-GwConnection($cfg) {
    # Plain connection string (PowerShell cannot set SqlConnectionStringBuilder properties by name).
    $trust = if ([bool]$cfg.trustServerCertificate) { 'True' } else { 'False' }
    $cs = "Server=$($cfg.sqlServer);Database=$($cfg.database);Integrated Security=True;TrustServerCertificate=$trust;Pooling=False;Connect Timeout=15;"
    if ($cfg.applicationName -and $cfg.applicationName -ne '') { $cs += "Application Name=$($cfg.applicationName);" }   # pooling off: the session ends when we close it
    $conn = New-Object System.Data.SqlClient.SqlConnection($cs)
    $conn.Open()
    # Session-only settings (they vanish when the connection closes; nothing is stored on the server):
    #   - dirty reads, as the NOLOCK hints already do;
    #   - if the gateway ever gets into a deadlock it is the one that loses, never a billing session;
    #   - give up on a lock after lockTimeoutMs instead of waiting.
    $pre = $conn.CreateCommand()
    $pre.CommandText = 'SET NOCOUNT ON; SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED; SET DEADLOCK_PRIORITY LOW; SET LOCK_TIMEOUT ' + [int]$cfg.lockTimeoutMs + ';'
    $pre.CommandTimeout = 15
    [void]$pre.ExecuteNonQuery()
    $pre.Dispose()
    return $conn
}

# ---------- value conversion (SQL value -> JSON value, same conventions as the existing export) ----------
function Convert-GwValue($v, [string]$type) {
    $isNull = ($v -is [System.DBNull])
    switch ($type) {
        'string'   { if ($isNull) { return '' } else { return [string]$v } }
        'int'      { if ($isNull) { return 0 } else { return [int]$v } }
        'double'   { if ($isNull) { return [double]0 } else { return [double]$v } }
        'double_or_null' { if ($isNull) { return $null } else { return [double]$v } }
        'date'     { if ($isNull) { return '' } else { return ([datetime]$v).ToString('yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture) } }
        'bool'     { if ($isNull) { return $false } else { return [System.Convert]::ToBoolean($v) } }
        default    { throw "Unknown column type '$type'" }
    }
}

# Streams one query's rows into $partPath as  "jsonKey":[ {...},{...} ]  and returns the row count.
function Invoke-GwQueryToPart($conn, $q, [string]$sql, [string]$partPath) {
    $cmd = $conn.CreateCommand()
    $cmd.CommandText = $sql
    $cmd.CommandTimeout = [int]$q.timeoutSec      # 60 s at most (the registry check enforces it)
    $reader = $null
    $writer = $null
    try {
        $reader = $cmd.ExecuteReader()
        if ($reader.FieldCount -ne @($q.columns).Count) { throw "Query '$($q.id)' returned $($reader.FieldCount) columns, the registry lists $(@($q.columns).Count)." }
        $ords = @()
        foreach ($c in $q.columns) { $ords += $reader.GetOrdinal($c.sql) }   # throws if a listed column is missing
        $writer = New-Object System.IO.StreamWriter($partPath, $false, (New-Object System.Text.UTF8Encoding($false)))
        $writer.Write('"' + $q.jsonKey + '":[')
        $n = 0
        while ($reader.Read()) {
            $n++
            if ($n -gt [int]$q.rowCap) { throw "Query '$($q.id)' exceeded its row cap of $($q.rowCap). Stopped." }
            $row = [ordered]@{}
            for ($i = 0; $i -lt @($q.columns).Count; $i++) {
                $c = $q.columns[$i]
                $row[$c.json] = Convert-GwValue $reader.GetValue($ords[$i]) $c.type
            }
            if ($n -gt 1) { $writer.Write(',') }
            $writer.Write((ConvertTo-Json -InputObject $row -Compress))
        }
        $writer.Write(']')
        return $n
    } finally {
        if ($writer) { $writer.Dispose() }
        if ($reader) { $reader.Dispose() }
        $cmd.Dispose()
    }
}

function Get-GwFileSha256([string]$path) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $fs = [System.IO.File]::OpenRead($path)
    try { return ([BitConverter]::ToString($sha.ComputeHash($fs)) -replace '-', '').ToLower() } finally { $fs.Dispose() }
}

# Refuses to run with a powerful account (sysadmin / db_owner / write roles) unless the owner has explicitly accepted that in config.json
# (allowElevatedAccount = true). One tiny metadata SELECT; it reads no business data and writes nothing.
function Assert-GwAccountPolicy($conn, $cfg) {
    $sql = "SELECT IS_SRVROLEMEMBER('sysadmin'), IS_MEMBER('db_owner'), IS_MEMBER('db_datawriter'), IS_MEMBER('db_ddladmin')"
    Assert-ReadOnlySql $sql 'account-policy'
    $cmd = $conn.CreateCommand(); $cmd.CommandText = $sql; $cmd.CommandTimeout = 15
    $r = $cmd.ExecuteReader(); [void]$r.Read()
    $elevated = ($r.GetValue(0) -eq 1 -or $r.GetValue(1) -eq 1 -or $r.GetValue(2) -eq 1 -or $r.GetValue(3) -eq 1)
    $r.Dispose(); $cmd.Dispose()
    if ($elevated -and -not [bool]$cfg.allowElevatedAccount) {
        throw 'ACCOUNT: this Windows account can write to the database and the owner has not accepted that (allowElevatedAccount in config.json). Refusing to run.'
    }
    if ($elevated) { Write-GwLog $cfg 'WARN' 'Running with a powerful account (accepted by the owner). Safety rests on the hash-locked queries and the read-only guard.' }
}

# Keeps only the newest N partial result files (scheduled small runs would otherwise pile up). Never touches snapshot.json.
function Remove-GwOldPartials($cfg) {
    $dir = Join-Path $cfg.workDir 'out'
    Get-ChildItem -LiteralPath $dir -Filter 'partial-*.json' -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -Skip ([int]$cfg.keepPartialFiles) |
        Remove-Item -Force -ErrorAction SilentlyContinue
}
