<#
.SYNOPSIS
  Creates the scheduled task "CandelaGateway-Poller": every minute, as the account that holds the device token. Starts again after a reboot.
  Needs an elevated PowerShell. Windows asks for the password in its own box; it is never typed into chat or written to a file.
  Remove:  Unregister-ScheduledTask -TaskName CandelaGateway-Poller -Confirm:$false
#>
param([string]$RunAs = "$env:COMPUTERNAME\fdpp")
$ErrorActionPreference = 'Stop'
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { Write-Host 'STOP: open PowerShell with "Run as administrator" and try again.'; exit 4 }
$cred = Get-Credential -UserName $RunAs -Message 'Windows password of the account that runs the gateway'
if (-not $cred) { Write-Host 'Cancelled.'; exit 1 }
try {
    $script = Join-Path $PSScriptRoot 'Invoke-GatewayPoller.ps1'
    $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $script + '"') -WorkingDirectory $PSScriptRoot
    $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1) -RepetitionDuration (New-TimeSpan -Days 3650)
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    [void](Register-ScheduledTask -TaskName 'CandelaGateway-Poller' -Action $action -Trigger $trigger -Settings $settings -User $cred.UserName -Password $cred.GetNetworkCredential().Password -RunLevel Limited -Description 'Candela Gateway: answers report requests (read-only)' -Force)
    Write-Host "Task 'CandelaGateway-Poller' created: starts in about a minute, then every minute."
} catch { Write-Host "FAILED: $($_.Exception.Message)"; exit 1 } finally { $cred = $null }
