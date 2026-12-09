<#
.SYNOPSIS
  Local-only snapshot run. Reads the approved Candela queries from SERVER16 (SELECT only) and writes a JSON snapshot on THIS PC.
  No Dropbox, no Supabase, no upload. A failed or invalid run never touches the last good snapshot.
.EXAMPLE
  .\Invoke-GatewayRun.ps1 -DryRun                       # checks config, hashes and the read-only guard; does NOT connect
  .\Invoke-GatewayRun.ps1 -Queries payment_summary      # one cheap query; writes a partial file, never the last-good snapshot
  .\Invoke-GatewayRun.ps1                               # all queries; refuses to run the heavy one during billing hours
.NOTES
  Exit codes: 0 ok, 1 a query failed, 2 validation failed, 3 blocked (billing hours), 4 config/guard problem, 5 another run is active.
#>
param(
    [string]$ConfigPath = (Join-Path $PSScriptRoot 'config.json'),
    [string[]]$Queries,
    [switch]$DryRun,
    [switch]$AllowBillingHours
)
. (Join-Path $PSScriptRoot 'Gateway.ps1')
# Task Scheduler (-File) hands a comma list over as ONE string; accept both forms.
if ($Queries) { $Queries = @($Queries | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ }) }

$cfg = $null
try {
    $cfg = Get-GwConfig $ConfigPath
    $registry = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'queries.json')) | ConvertFrom-Json
    Initialize-GwDirs $cfg
} catch { Write-Host "CONFIG ERROR: $($_.Exception.Message)"; exit 4 }

$all = @($registry.queries)
$selected = $all
$isFull = $true
if ($Queries -and $Queries.Count -gt 0) {
    $selected = @($all | Where-Object { $Queries -contains $_.id })
    if ($selected.Count -ne $Queries.Count) { Write-GwLog $cfg 'ERROR' 'Unknown query id requested.'; exit 4 }
    $isFull = ($selected.Count -eq $all.Count)
}

# 1. Integrity and read-only guard for every selected query, before any connection is made.
$sqlById = @{}
try { foreach ($q in $selected) { $sqlById[$q.id] = Get-ApprovedQuery $PSScriptRoot $q } }
catch { Write-GwLog $cfg 'ERROR' $_.Exception.Message; exit 4 }
if ($DryRun) { Write-GwLog $cfg 'INFO' ("Dry run ok: {0} queries pass the hash and read-only checks. No connection was made." -f $selected.Count); exit 0 }

# 2. Never two runs at once.
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, 'Global\CandelaGatewaySnapshot', [ref]$createdNew)
if (-not $createdNew) { Write-GwLog $cfg 'WARN' 'Another gateway run is active. Exiting.'; exit 5 }

$blocked = $false
$health = [ordered]@{ lastRunUtc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'); ok = $false; mode = $(if ($isFull) { 'full' } else { 'partial' }); queries = @() }
$tmp = Join-Path $cfg.workDir 'tmp'
$out = Join-Path $cfg.workDir 'out'
$rc = 0
$conn = $null
try {
    # 3. Heavy queries stay out of billing hours unless the owner says so.
    if ((Test-BillingWindow $cfg) -and -not $AllowBillingHours) {
        $heavy = @($selected | Where-Object { $_.heavy })
        if ($heavy.Count -gt 0) {
            Write-GwLog $cfg 'WARN' ("Inside billing hours: not running heavy query: {0}. Use -AllowBillingHours only if the owner agrees." -f (($heavy | ForEach-Object { $_.id }) -join ', '))
            $health['blocked'] = $true
            $rc = 3
            $blocked = $true
        }
    }

    if (-not $blocked) {
    $conn = Open-GwConnection $cfg
    Assert-GwAccountPolicy $conn $cfg
    Write-GwLog $cfg 'INFO' ("Connected. Running {0} query(ies), one at a time." -f $selected.Count)
    $counts = [ordered]@{}
    $parts = @()
    foreach ($q in $selected) {
        $partPath = Join-Path $tmp ($q.id + '.part')
        $attempt = 0
        $done = $false
        while (-not $done) {
            $attempt++
            $sw = [System.Diagnostics.Stopwatch]::StartNew()
            try {
                $n = Invoke-GwQueryToPart $conn $q $sqlById[$q.id] $partPath
                $sw.Stop()
                Write-GwLog $cfg 'INFO' ("{0}: {1} rows in {2} ms" -f $q.id, $n, $sw.ElapsedMilliseconds)
                $health['queries'] += [ordered]@{ id = $q.id; rows = $n; ms = $sw.ElapsedMilliseconds; error = $null }
                $counts[$q.jsonKey] = $n
                $parts += $partPath
                $done = $true
            } catch {
                $sw.Stop()
                $msg = $_.Exception.Message
                Write-GwLog $cfg 'WARN' ("{0}: attempt {1} failed after {2} ms: {3}" -f $q.id, $attempt, $sw.ElapsedMilliseconds, $msg)
                $guardFailure = ($msg -match 'row cap|columns, the registry|forbidden|hash|ACCOUNT')
                if ($guardFailure -or $q.heavy -or $attempt -gt [int]$cfg.retries -or $conn.State -ne 'Open') {   # the heavy query is never retried: a retry would double the load
                    $health['queries'] += [ordered]@{ id = $q.id; rows = 0; ms = $sw.ElapsedMilliseconds; error = $msg }
                    $rc = 1
                    throw "Query $($q.id) failed; last good snapshot kept."
                }
                Start-Sleep -Seconds ([int]([math]::Pow(3, $attempt) * 2))   # 6 s, 18 s backoff
            }
        }
        Start-Sleep -Milliseconds ([int]$cfg.delayBetweenQueriesMs)
    }
    $conn.Close()
    $conn = $null

    # 4. Assemble into a temp file, validate, and only then replace the last good snapshot atomically.
    $stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
    $assembled = Join-Path $tmp ("snapshot-$stamp.tmp")
    $w = New-Object System.IO.StreamWriter($assembled, $false, (New-Object System.Text.UTF8Encoding($false)))
    try {
        $w.Write('{"source":"' + $registry.source + '","schema_version":' + $registry.schemaVersion + ',"extracted_at_utc":"' + (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ') + '","completed":true,"row_counts":')
        $w.Write((ConvertTo-Json -InputObject $counts -Compress))
        foreach ($p in $parts) { $w.Write(','); $w.Write([System.IO.File]::ReadAllText($p)) }
        $w.Write('}')
    } finally { $w.Dispose() }

    $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $ser.MaxJsonLength = [int]::MaxValue
    $doc = $ser.DeserializeObject([System.IO.File]::ReadAllText($assembled))
    foreach ($q in $selected) {
        if (-not $doc.ContainsKey($q.jsonKey)) { throw "VALIDATION: missing key $($q.jsonKey)" }
        if (@($doc[$q.jsonKey]).Count -ne $counts[$q.jsonKey]) { throw "VALIDATION: row count mismatch for $($q.jsonKey)" }
    }
    $final = Join-Path $out 'snapshot.json'
    if ($isFull) {
        if (@($doc['products']).Count -eq 0) { throw 'VALIDATION: products is empty' }
        if (Test-Path -LiteralPath $final) {
            $prev = Read-GwJson $final
            $prevN = @($prev['products']).Count
            $minN = [math]::Floor($prevN * [int]$cfg.minProductsPercentOfPrevious / 100)
            if (@($doc['products']).Count -lt $minN) { throw "VALIDATION: products dropped from $prevN to $(@($doc['products']).Count) (below $($cfg.minProductsPercentOfPrevious)%)" }
        }
        if (Test-Path -LiteralPath $final) { [System.IO.File]::Replace($assembled, $final, (Join-Path $out 'snapshot.previous.json')) }
        else { Move-Item -LiteralPath $assembled -Destination $final }
        $sha = Get-GwFileSha256 $final
        $meta = [ordered]@{ file = 'snapshot.json'; sha256 = $sha; bytes = (Get-Item -LiteralPath $final).Length; extractedUtc = $health['lastRunUtc']; rowCounts = $counts }
        Set-Content -LiteralPath (Join-Path $out 'snapshot.meta.json') -Value (ConvertTo-Json -InputObject $meta) -Encoding UTF8
        Write-GwLog $cfg 'INFO' "Snapshot replaced (last good kept as snapshot.previous.json). sha256=$sha"
    } else {
        $partial = Join-Path $out ("partial-$stamp.json")
        Move-Item -LiteralPath $assembled -Destination $partial
        Write-GwLog $cfg 'INFO' "Partial run saved as $([System.IO.Path]::GetFileName($partial)); the last good snapshot was not touched."
        Remove-GwOldPartials $cfg
    }
    $health['ok'] = $true
    }
} catch {
    if ($rc -eq 0) { $rc = $(if ($_.Exception.Message -like 'VALIDATION*') { 2 } elseif ($_.Exception.Message -like 'ACCOUNT*') { 4 } else { 1 }) }
    if ($rc -ne 3) { Write-GwLog $cfg 'ERROR' $_.Exception.Message }
} finally {
    if ($conn) { try { $conn.Close() } catch { } }
    Get-ChildItem -LiteralPath $tmp -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
    try { Set-Content -LiteralPath (Join-Path $out 'health.json') -Value (ConvertTo-Json -InputObject $health -Depth 5) -Encoding UTF8 } catch { }
    $mutex.ReleaseMutex(); $mutex.Dispose()
}
exit $rc
