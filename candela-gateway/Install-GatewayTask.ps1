<#
.SYNOPSIS
  Creates a Windows scheduled task. Default: "CandelaGateway-Small": runs the four SMALL queries (payments, credit, STR headers, STR lines)
  every 15 minutes, unattended, as the run-as account. It does NOT include the heavy product query.
  Needs an elevated PowerShell (Run as administrator). Windows asks for the account's password in its own box: the password is never
  typed into chat, never written to a file or a log, and is stored by Windows Task Scheduler.
.EXAMPLE
  .\Install-GatewayTask.ps1
  .\Install-GatewayTask.ps1 -Cycle -AtMinute 3   # the hourly full cycle: read everything, then send to Supabase
  Re-running with the same name replaces the task (use that to move -AtMinute from 3 to 57 at cutover).
  Remove one:  Unregister-ScheduledTask -TaskName CandelaGateway-Small -Confirm:$false
#>
param(
    [string]$TaskName,
    [switch]$Cycle,                 # the hourly full cycle (read all five queries, then send) instead of the 15-minute small task
    [int]$AtMinute = 3,             # -Cycle only: minute of every hour (3 = test days, after the :00 live sync; 57 = after cutover)
    [int]$EveryMinutes = 15,        # small task only
    [string]$RunAs = "$env:COMPUTERNAME\fdpp"
)
$ErrorActionPreference = 'Stop'
if (-not $TaskName) { $TaskName = if ($Cycle) { 'CandelaGateway-Cycle' } else { 'CandelaGateway-Small' } }
if ($AtMinute -lt 0 -or $AtMinute -gt 59) { Write-Host 'STOP: -AtMinute must be 0 to 59.'; exit 4 }
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { Write-Host 'STOP: open PowerShell with "Run as administrator" and try again.'; exit 4 }
if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'config.json'))) { Write-Host 'STOP: config.json is missing next to this script.'; exit 4 }

$cred = Get-Credential -UserName $RunAs -Message 'Windows password of the account that runs the gateway (kept by Windows Task Scheduler)'
if (-not $cred) { Write-Host 'Cancelled.'; exit 1 }
try {
    if ($Cycle) {
        $script = Join-Path $PSScriptRoot 'Invoke-GatewayCycle.ps1'
        $taskArgs = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $script + '"'
        $now = Get-Date
        $at = $now.Date.AddHours($now.Hour).AddMinutes($AtMinute)
        if ($at -lt $now.AddMinutes(2)) { $at = $at.AddHours(1) }
        $trigger = New-ScheduledTaskTrigger -Once -At $at -RepetitionInterval (New-TimeSpan -Hours 1) -RepetitionDuration (New-TimeSpan -Days 3650)
        $limit = New-TimeSpan -Minutes 15
        $when = ("first run at {0:HH:mm}, then every hour at minute {1:00}" -f $at, $AtMinute)
        $desc = 'Candela Gateway: hourly full read (read-only) and upload to Supabase'
    } else {
        $script = Join-Path $PSScriptRoot 'Invoke-GatewayRun.ps1'
        $taskArgs = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $script + '" -Queries payment_summary,credit_by_customer,str_headers,str_line_items'
        $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) -RepetitionInterval (New-TimeSpan -Minutes $EveryMinutes) -RepetitionDuration (New-TimeSpan -Days 3650)
        $limit = New-TimeSpan -Minutes 10
        $when = "first run in about 2 minutes, then every $EveryMinutes minutes"
        $desc = 'Candela Gateway: small read-only queries, local files only'
    }
    $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $taskArgs -WorkingDirectory $PSScriptRoot
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit $limit -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    [void](Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -User $cred.UserName -Password $cred.GetNetworkCredential().Password -RunLevel Limited -Description $desc -Force)
    Write-Host "Task '$TaskName' created: $when."
    Write-Host "Check later:  Get-ScheduledTaskInfo -TaskName $TaskName"
    Write-Host 'Log file:     D:\file\gateway\logs\gateway.log (path from config.json)'
} catch {
    Write-Host "FAILED: $($_.Exception.Message)"
    exit 1
} finally { $cred = $null }
