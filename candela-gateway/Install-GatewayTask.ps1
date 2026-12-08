<#
.SYNOPSIS
  Creates the Windows scheduled task "CandelaGateway-Small": runs the four SMALL queries (payments, credit, STR headers, STR lines)
  every 15 minutes, unattended, as the run-as account. It does NOT include the heavy product query.
  Needs an elevated PowerShell (Run as administrator). Windows asks for the account's password in its own box: the password is never
  typed into chat, never written to a file or a log, and is stored by Windows Task Scheduler.
.EXAMPLE
  .\Install-GatewayTask.ps1
  Remove it again:  Unregister-ScheduledTask -TaskName CandelaGateway-Small -Confirm:$false
#>
param(
    [string]$TaskName = 'CandelaGateway-Small',
    [int]$EveryMinutes = 15,
    [string]$RunAs = "$env:COMPUTERNAME\fdpp"
)
$ErrorActionPreference = 'Stop'
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { Write-Host 'STOP: open PowerShell with "Run as administrator" and try again.'; exit 4 }
if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'config.json'))) { Write-Host 'STOP: config.json is missing next to this script.'; exit 4 }

$cred = Get-Credential -UserName $RunAs -Message 'Windows password of the account that runs the gateway (kept by Windows Task Scheduler)'
if (-not $cred) { Write-Host 'Cancelled.'; exit 1 }
try {
    $script = Join-Path $PSScriptRoot 'Invoke-GatewayRun.ps1'
    $args = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $script + '" -Queries payment_summary,credit_by_customer,str_headers,str_line_items'
    $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $args -WorkingDirectory $PSScriptRoot
    $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) -RepetitionInterval (New-TimeSpan -Minutes $EveryMinutes) -RepetitionDuration (New-TimeSpan -Days 3650)
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    [void](Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -User $cred.UserName -Password $cred.GetNetworkCredential().Password -RunLevel Limited -Description 'Candela Gateway: small read-only queries, local files only' -Force)
    Write-Host "Task '$TaskName' created. First run in about 2 minutes, then every $EveryMinutes minutes."
    Write-Host 'Check later:  Get-ScheduledTaskInfo -TaskName CandelaGateway-Small'
    Write-Host 'Log file:     D:\file\gateway\logs\gateway.log (path from config.json)'
} catch {
    Write-Host "FAILED: $($_.Exception.Message)"
    exit 1
} finally { $cred = $null }
