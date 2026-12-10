<#
.SYNOPSIS
  Makes the gateway's device token ONCE, on the machine and under the Windows account that will use it (the scheduled task's account).
  The token is 64 random hex characters, protected with Windows DPAPI (only this account on this PC can read it back), saved under
  <workDir>\secrets, and NEVER shown. The script prints only its SHA-256 hash and the one SQL line that registers that hash in Supabase.
  The hash alone cannot be used to send data. Run it while signed in as the account that runs the task.
.EXAMPLE
  .\New-GatewayToken.ps1            # first time
  .\New-GatewayToken.ps1 -Replace   # new token (then register the new hash and revoke the old device)
#>
param([string]$ConfigPath = (Join-Path $PSScriptRoot 'config.json'), [switch]$Replace)
. (Join-Path $PSScriptRoot 'Gateway.ps1')
try { $cfg = Get-GwConfig $ConfigPath; Initialize-GwDirs $cfg } catch { Write-Host "CONFIG ERROR: $($_.Exception.Message)"; exit 4 }
$dir = Join-Path $cfg.workDir 'secrets'
$file = Join-Path $dir 'gateway-token.dpapi'
if ((Test-Path -LiteralPath $file) -and -not $Replace) { Write-Host 'A token already exists. Nothing was changed. Use -Replace only if you really want a new one.'; exit 1 }
if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }

$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create(); $rng.GetBytes($bytes); $rng.Dispose()
$token = ([BitConverter]::ToString($bytes) -replace '-', '').ToLower()
$secure = ConvertTo-SecureString -String $token -AsPlainText -Force
Set-Content -LiteralPath $file -Value (ConvertFrom-SecureString -SecureString $secure) -Encoding ASCII
# Only this account, Administrators and SYSTEM may even open the file (DPAPI already limits who can decrypt it).
& icacls.exe $file /inheritance:r /grant:r "$($env:USERDOMAIN)\$($env:USERNAME):(F)" 'SYSTEM:(F)' 'Administrators:(F)' | Out-Null

$sha = [System.Security.Cryptography.SHA256]::Create()
$hash = ([BitConverter]::ToString($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($token))) -replace '-', '').ToLower()
$token = $null; $bytes = $null
Write-Host "Token saved (protected for $($env:USERDOMAIN)\$($env:USERNAME) on this PC). It is not shown anywhere."
Write-Host ''
Write-Host 'Register its hash in Supabase (SQL editor), exactly this one line:'
Write-Host ("select public.gw_register_device('SERVER16', '{0}');" -f $hash)
exit 0
