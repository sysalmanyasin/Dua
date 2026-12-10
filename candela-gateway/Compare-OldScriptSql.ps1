<#
.SYNOPSIS
  Proves that the .sql files in this library are the same queries as in your existing export script (ignoring only spaces and line breaks).
  Reads two local things only: the old script and the .sql files. Makes no connection.
.EXAMPLE
  .\Compare-OldScriptSql.ps1 -OldScript D:\file\YourOldScript.ps1
.NOTES
  The old script holds five @" ... "@ here-strings in this order: products, payment summary, credit by customer, STR headers, STR line items.
  This script never prints anything from the old script except the names of queries that differ (so it never shows secrets).
#>
param([Parameter(Mandatory)][string]$OldScript)
$registry = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'queries.json')) | ConvertFrom-Json
$old = [System.IO.File]::ReadAllText($OldScript)
$blocks = [regex]::Matches($old, '@"\s*\r?\n(.*?)\r?\n"@', 'Singleline')
$queries = @($registry.queries)
if ($blocks.Count -ne $queries.Count) { Write-Host "FAIL: found $($blocks.Count) SQL blocks in the old script, expected $($queries.Count)."; exit 1 }
function Normalize([string]$t) {
    $t = [regex]::Replace($t, '--[^\r\n]*', ' ')     # comments do not matter
    return ([regex]::Replace($t, '\s+', ' ')).Trim()
}
$bad = 0
for ($i = 0; $i -lt $queries.Count; $i++) {
    $mine = Normalize ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot $queries[$i].file)))
    $theirs = Normalize $blocks[$i].Groups[1].Value
    if ($mine -ceq $theirs) { Write-Host ("SAME      {0}" -f $queries[$i].id) }
    else {
        $bad++
        $n = 0; while ($n -lt $mine.Length -and $n -lt $theirs.Length -and $mine[$n] -ceq $theirs[$n]) { $n++ }
        Write-Host ("DIFFERENT {0}  (first difference at character {1} of the normalized text)" -f $queries[$i].id, $n)
    }
}
if ($bad -eq 0) { Write-Host 'All five queries are identical to the old script (apart from spaces, line breaks and comments).'; exit 0 }
exit 1
