<#
.SYNOPSIS
  Compares a gateway snapshot with the file the existing Candela export produced (same five keys). Reads two local files only.
  Use it to prove the ported queries give the same figures, and to confirm the output formats of the columns marked assumed=true.
  Compare files made close together (ideally when nobody is billing), because stock and today's sales move.
.EXAMPLE
  .\Compare-Snapshot.ps1 -Old D:\file\upload_buffer.json -New D:\file\gateway\out\snapshot.json
#>
param(
    [Parameter(Mandatory)][string]$Old,
    [string]$New,
    [switch]$NewLatestPartial,     # use the newest partial-*.json in the gateway's out folder
    [string[]]$Only,               # compare only these keys, e.g. strLast7Days (default: all five)
    [switch]$IncludeToday,
    [double]$Tolerance = 0.01,
    [int]$Samples = 8
)
. (Join-Path $PSScriptRoot 'Gateway.ps1')
if ($NewLatestPartial) {
    $cfg = Get-GwConfig (Join-Path $PSScriptRoot 'config.json')
    $latest = Get-ChildItem -LiteralPath (Join-Path $cfg.workDir 'out') -Filter 'partial-*.json' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $latest) { Write-Host 'No partial-*.json found in the out folder.'; exit 4 }
    $New = $latest.FullName
    Write-Host "New file: $($latest.Name)"
}
if (-not $New) { Write-Host 'Give -New <file> or -NewLatestPartial.'; exit 4 }
Write-Host ("Old file last written: {0}   (compare when it is recent; today's rows move)" -f (Get-Item -LiteralPath $Old).LastWriteTime)
$a = Read-GwJson $Old
$b = Read-GwJson $New
$specs = @(
    @{ key = 'products'; id = @('code') },
    @{ key = 'paymentSummaryLast4Days'; id = @('saleDay') },
    @{ key = 'creditByCustomerLast4Days'; id = @('saleDay', 'customerName') },
    @{ key = 'strLast7Days'; id = @('strId') },
    @{ key = 'strLineItemsLast7Days'; id = @('strId', 'strItemId') }
)
if ($Only) { $specs = @($specs | Where-Object { $Only -contains $_.key }) }
function Get-Index($rows, $idFields) {
    $h = @{}
    foreach ($r in $rows) { $h[(($idFields | ForEach-Object { if ($r.ContainsKey($_)) { [string]$r[$_] } else { '' } }) -join '|')] = $r }
    return $h
}
# JSON kind of a value: all numbers (whole or decimal) are just 'number'. Row order differs between files, so first rows are different products.
function Get-JsonKind($v) {
    if ($null -eq $v) { return 'null' }
    if ($v -is [bool]) { return 'bool' }
    if ($v -is [ValueType]) { return 'number' }
    if ($v -is [string]) { return 'string' }
    return $v.GetType().Name
}
function Test-SameValue($x, $y) {
    if ($null -eq $x -and $null -eq $y) { return $true }
    if ($null -eq $x -or $null -eq $y) { return $false }
    $nx = $x -is [ValueType] -and -not ($x -is [bool]); $ny = $y -is [ValueType] -and -not ($y -is [bool])
    if ($nx -and $ny) { return ([math]::Abs([double]$x - [double]$y) -le $Tolerance) }
    return ([string]$x -ceq [string]$y)
}
$bad = 0
foreach ($d in $specs) {
    $k = $d.key
    if (-not $a.ContainsKey($k)) { Write-Host "[$k] missing in OLD"; $bad++; continue }
    if (-not $b.ContainsKey($k)) { Write-Host "[$k] missing in NEW"; $bad++; continue }
    $ra = @($a[$k]); $rb = @($b[$k])
    Write-Host ("[{0}] old={1} rows, new={2} rows" -f $k, $ra.Count, $rb.Count)
    if ($ra.Count -gt 0 -and $rb.Count -gt 0) {
        $fa = @($ra[0].Keys | Sort-Object); $fb = @($rb[0].Keys | Sort-Object)
        $diff = Compare-Object $fa $fb
        if ($diff) { Write-Host ("   field names differ: " + (($diff | ForEach-Object { "$($_.InputObject)($($_.SideIndicator))" }) -join ', ') + "   (<= only in OLD, => only in NEW)"); $bad++ }
        # Format check on the first row: JSON type of each field, old vs new.
        foreach ($f in ($fa | Where-Object { $fb -contains $_ })) {
            $ta = Get-JsonKind $ra[0][$f]
            $tb = Get-JsonKind $rb[0][$f]
            if ($ta -ne $tb -and $ta -ne 'null' -and $tb -ne 'null') { Write-Host "   type differs for '$f': old=$ta new=$tb  (first row; check only that kinds agree)"; $bad++ }
        }
    }
    $ia = Get-Index $ra $d.id; $ib = Get-Index $rb $d.id
    $onlyOld = @($ia.Keys | Where-Object { -not $ib.ContainsKey($_) }); $onlyNew = @($ib.Keys | Where-Object { -not $ia.ContainsKey($_) })
    if ($onlyOld.Count -gt 0) { Write-Host ("   only in OLD: {0}  e.g. {1}" -f $onlyOld.Count, (($onlyOld | Select-Object -First $Samples) -join ', ')); $bad++ }
    if ($onlyNew.Count -gt 0) { Write-Host ("   only in NEW: {0}  e.g. {1}" -f $onlyNew.Count, (($onlyNew | Select-Object -First $Samples) -join ', ')); $bad++ }
    $fieldDiffs = @{}; $examples = New-Object System.Collections.ArrayList
    foreach ($key in $ia.Keys) {
        if (-not $ib.ContainsKey($key)) { continue }
        $x = $ia[$key]; $y = $ib[$key]
        foreach ($f in $x.Keys) {
            if (-not $y.ContainsKey($f)) { continue }
            if (-not $IncludeToday -and $f -match 'Today') { continue }
            if (-not (Test-SameValue $x[$f] $y[$f])) {
                $fieldDiffs[$f] = 1 + [int]$(if ($fieldDiffs.ContainsKey($f)) { $fieldDiffs[$f] } else { 0 })
                if ($examples.Count -lt $Samples) { [void]$examples.Add(("{0}.{1}: old={2} new={3}" -f $key, $f, $x[$f], $y[$f])) }
            }
        }
    }
    if ($fieldDiffs.Count -gt 0) {
        $bad++
        Write-Host ("   value differences by field: " + (($fieldDiffs.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join ', '))
        foreach ($e in $examples) { Write-Host "     $e" }
    } else { Write-Host '   values match (Today columns skipped unless -IncludeToday)' }
}
if ($bad -eq 0) { Write-Host 'MATCH'; exit 0 } else { Write-Host "DIFFERENCES in $bad place(s). Explain each one before trusting the new client."; exit 1 }
