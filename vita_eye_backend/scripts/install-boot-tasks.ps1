# Run once in an Administrator PowerShell on the client PC.
# After a power cut: Docker and the camera relays start at boot.
# Vita Eye opens in the browser when Windows reaches the login desktop.
# A screen cannot appear before somebody is logged in.

$ErrorActionPreference = 'Stop'

# --- edit these for this PC ---
$VitaEyeDir = 'C:\VitaEye'
$AppUrl = 'http://10.0.50.1'
$Cameras = @(
  @{
    Name = 'VitaEye-Cam12'
    Source = 'rtsp://admin:Skyin@123@192.168.0.12:554/video/live?channel=1&subtype=1'
    Publish = 'rtsp://10.0.50.1:8554/cam12'
  }
  @{
    Name = 'VitaEye-Cam13'
    Source = 'rtsp://admin:Skyin@123@192.168.0.13:554/video/live?channel=1&subtype=1'
    Publish = 'rtsp://10.0.50.1:8554/cam13'
  }
)

$ffmpeg = (Get-Command ffmpeg -ErrorAction Stop).Source
$docker = (Get-Command docker -ErrorAction SilentlyContinue).Source
$scriptDir = Join-Path $env:ProgramData 'VitaEye\boot'
New-Item -ItemType Directory -Force -Path $scriptDir | Out-Null

# Docker engine comes back after power loss. The compose file uses restart: unless-stopped.
if (Get-Service -Name 'com.docker.service' -ErrorAction SilentlyContinue) {
  Set-Service -Name 'com.docker.service' -StartupType Automatic
}

$stack = Join-Path $scriptDir 'start-stack.ps1'
@"
`$ErrorActionPreference = 'Continue'
for (`$i = 0; `$i -lt 60; `$i++) {
  if (Get-NetAdapter | Where-Object { `$_.Status -eq 'Up' }) { break }
  Start-Sleep -Seconds 5
}
Start-Sleep -Seconds 20
if (Test-Path '$docker') {
  Set-Location '$VitaEyeDir'
  & '$docker' compose up -d
}
"@ | Set-Content -Path $stack -Encoding UTF8

$relay = Join-Path $scriptDir 'relay-camera.ps1'
@'
param([string]$Source, [string]$Publish)
$ErrorActionPreference = 'Continue'
while ($true) {
  & ffmpeg -hide_banner -loglevel warning -rtsp_transport tcp -fflags nobuffer -flags low_delay -analyzeduration 100000 -probesize 100000 -i $Source -c copy -f rtsp $Publish
  Start-Sleep -Seconds 15
}
'@ | Set-Content -Path $relay -Encoding UTF8

$open = Join-Path $scriptDir 'open-vitaeye.ps1'
$chrome = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $chrome) { $chrome = 'msedge' }
@"
Start-Sleep -Seconds 25
Start-Process '$chrome' '$AppUrl'
"@ | Set-Content -Path $open -Encoding UTF8

$bootTrigger = New-ScheduledTaskTrigger -AtStartup
$bootTrigger.Delay = 'PT1M'
$logonTrigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)

function Install-Task($Name, $Execute, $Argument, $Triggers, $User) {
  Unregister-ScheduledTask -TaskName $Name -Confirm:$false -ErrorAction SilentlyContinue
  $action = New-ScheduledTaskAction -Execute $Execute -Argument $Argument
  $principal = if ($User -eq 'SYSTEM') {
    New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
  } else {
    New-ScheduledTaskPrincipal -UserId $User -LogonType Interactive -RunLevel Limited
  }
  Register-ScheduledTask -TaskName $Name -Action $action -Trigger $Triggers -Settings $settings -Principal $principal -Force | Out-Null
}

Install-Task 'VitaEye-Stack' 'powershell.exe' "-NoProfile -ExecutionPolicy Bypass -File `"$stack`"" @($bootTrigger) 'SYSTEM'

foreach ($cam in $Cameras) {
  $arg = "-NoProfile -ExecutionPolicy Bypass -File `"$relay`" -Source `"$($cam.Source)`" -Publish `"$($cam.Publish)`""
  Install-Task $cam.Name 'powershell.exe' $arg @($bootTrigger) 'SYSTEM'
  Start-ScheduledTask -TaskName $cam.Name
}

$who = "$env:USERDOMAIN\$env:USERNAME"
Install-Task 'VitaEye-Open' 'powershell.exe' "-NoProfile -ExecutionPolicy Bypass -File `"$open`"" @($logonTrigger) $who
Start-ScheduledTask -TaskName 'VitaEye-Stack'

Write-Host "Installed. Cameras and Vita Eye start at boot. The browser opens at login for $who."
Write-Host "App URL: $AppUrl"
Write-Host "Compose directory: $VitaEyeDir"
Get-ScheduledTask -TaskName 'VitaEye-Stack', 'VitaEye-Cam12', 'VitaEye-Cam13', 'VitaEye-Open' |
  Select-Object TaskName, State
