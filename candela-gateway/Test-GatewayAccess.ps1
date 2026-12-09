<#
.SYNOPSIS
  Checks, read-only, that the Windows account running the gateway can read the tables it needs and can NOT write anything.
  Sends a handful of tiny metadata SELECTs. Changes nothing on SERVER16. Run it first, with the account the scheduled task will use.
.NOTES
  Exit codes: 0 pass, 1 FAIL (the account can write, or cannot read a needed table), 4 config problem.
  This is the real security boundary. The read-only guard in the scripts only protects against mistakes.
#>
param([string]$ConfigPath = (Join-Path $PSScriptRoot 'config.json'))
. (Join-Path $PSScriptRoot 'Gateway.ps1')
try {
    $cfg = Get-GwConfig $ConfigPath
    $registry = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'queries.json')) | ConvertFrom-Json
    Initialize-GwDirs $cfg
} catch { Write-Host "CONFIG ERROR: $($_.Exception.Message)"; exit 4 }

function Get-Scalar($conn, [string]$sql, [hashtable]$p) {
    Assert-ReadOnlySql $sql 'access-check'
    $cmd = $conn.CreateCommand(); $cmd.CommandText = $sql; $cmd.CommandTimeout = 15
    foreach ($k in $p.Keys) { [void]$cmd.Parameters.AddWithValue($k, $p[$k]) }
    try { $v = $cmd.ExecuteScalar() } finally { $cmd.Dispose() }
    if ($v -is [System.DBNull]) { return $null } else { return $v }
}

$fail = @(); $warn = @(); $elev = @()
$conn = Open-GwConnection $cfg
try {
    $cmd = $conn.CreateCommand()
    $cmd.CommandText = "SELECT SUSER_SNAME(), DB_NAME(), IS_MEMBER('db_datareader'), IS_MEMBER('db_owner'), IS_MEMBER('db_datawriter'), IS_MEMBER('db_ddladmin'), IS_SRVROLEMEMBER('sysadmin')"
    $r = $cmd.ExecuteReader(); [void]$r.Read()
    $who = $r.GetValue(0); $db = $r.GetValue(1)
    $isReader = $r.GetValue(2); $isOwner = $r.GetValue(3); $isWriter = $r.GetValue(4); $isDdl = $r.GetValue(5); $isSa = $r.GetValue(6)
    $r.Dispose(); $cmd.Dispose()
    Write-Host "Connected as: $who   database: $db"
    Write-Host ("Roles  db_datareader={0} db_owner={1} db_datawriter={2} db_ddladmin={3} sysadmin={4}" -f $isReader, $isOwner, $isWriter, $isDdl, $isSa)
    if ($isSa -eq 1) { $elev += 'The account is sysadmin.' }
    if ($isOwner -eq 1) { $elev += 'The account is db_owner.' }
    if ($isWriter -eq 1) { $elev += 'The account is in db_datawriter.' }
    if ($isDdl -eq 1) { $elev += 'The account is in db_ddladmin.' }

    foreach ($perm in @('INSERT', 'UPDATE', 'DELETE', 'ALTER', 'CREATE TABLE')) {
        $v = Get-Scalar $conn "SELECT HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', @perm)" @{ '@perm' = $perm }
        Write-Host ("Database-wide {0}: {1}" -f $perm, $(if ($v -eq 1) { 'YES (bad)' } else { 'no' }))
        if ($v -eq 1) { $elev += "The account holds database-wide $perm permission." }
    }
    $v = Get-Scalar $conn "SELECT HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', @perm)" @{ '@perm' = 'EXECUTE' }
    if ($v -eq 1) { $warn += 'The account can EXECUTE stored procedures. Candela procedures could write; prefer removing this permission.' }

    foreach ($t in @($registry.tablesUsed)) {
        $obj = 'dbo.' + $t
        $sel = Get-Scalar $conn "SELECT HAS_PERMS_BY_NAME(@o, 'OBJECT', @perm)" @{ '@o' = $obj; '@perm' = 'SELECT' }
        $line = "{0,-32} SELECT={1}" -f $t, $(if ($sel -eq 1) { 'yes' } elseif ($null -eq $sel) { 'NOT FOUND as dbo.' + $t } else { 'NO' })
        if ($sel -ne 1) { $fail += "Cannot read $obj." }
        foreach ($perm in @('INSERT', 'UPDATE', 'DELETE', 'ALTER')) {
            $w = Get-Scalar $conn "SELECT HAS_PERMS_BY_NAME(@o, 'OBJECT', @perm)" @{ '@o' = $obj; '@perm' = $perm }
            if ($w -eq 1) { $line += " $perm=YES(bad)"; $elev += "The account can $perm on $obj." }
        }
        Write-Host $line
    }
} finally { $conn.Close() }

foreach ($w in $warn) { Write-Host "WARN: $w" }
if ($fail.Count -gt 0) {
    Write-Host ''
    foreach ($f in ($fail | Select-Object -Unique)) { Write-Host "FAIL: $f" }
    exit 1
}
if ($elev.Count -gt 0) {
    Write-Host ''
    Write-Host ("This account is powerful ({0} write-type permissions found; first: {1})." -f $elev.Count, ($elev | Select-Object -First 1))
    if ([bool]$cfg.allowElevatedAccount) {
        Write-Host 'ACCEPTED BY OWNER (allowElevatedAccount = true in config.json). Nothing was written. Safety then rests on the hash-locked queries and the read-only guard, not on the account.'
        exit 0
    }
    Write-Host 'STOP: do not run the gateway with this account unless you accept that (set allowElevatedAccount to true in config.json), or use a read-only account (db_datareader on CandelaFdpp, nothing else).'
    exit 1
}
Write-Host 'PASS: read access to every needed table, no write permission found.'
exit 0
