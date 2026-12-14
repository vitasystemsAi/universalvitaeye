# Alternative to install-boot-tasks.ps1.
# Runs ffmpeg directly and publishes to the MediaMTX on AWS (10.0.50.1).
# Paste into an Administrator PowerShell on the office PC, or run this file.

$ErrorActionPreference = 'Stop'

$ffmpegPath = (Get-Command ffmpeg -ErrorAction Stop).Source
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Days 365)
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest

foreach ($name in @('VitaEye-Cam12', 'VitaEye-Cam13')) {
  Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue
}

Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe' OR Name = 'ffmpeg.exe'" | ForEach-Object {
  if ($_.CommandLine -and $_.CommandLine -match 'relay-camera|8554/cam1') {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  }
}

$cams = @(
  @{
    Name = 'VitaEye-Cam12'
    Argument = '-rtsp_transport tcp -fflags nobuffer -flags low_delay -analyzeduration 10000000 -probesize 10000000 -i "rtsp://admin:Skyin@123@192.168.0.12:554/video/live?channel=1&subtype=1" -c copy -f rtsp rtsp://10.0.50.1:8554/cam12'
  }
  @{
    Name = 'VitaEye-Cam13'
    Argument = '-rtsp_transport tcp -fflags nobuffer -flags low_delay -analyzeduration 10000000 -probesize 10000000 -i "rtsp://admin:Skyin@123@192.168.0.13:554/video/live?channel=1&subtype=1" -c copy -f rtsp rtsp://10.0.50.1:8554/cam13'
  }
)

foreach ($cam in $cams) {
  $action = New-ScheduledTaskAction -Execute $ffmpegPath -Argument $cam.Argument
  Register-ScheduledTask -TaskName $cam.Name -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
  Start-ScheduledTask -TaskName $cam.Name
}

$chrome = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $chrome) { $chrome = "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe" }
$who = "$env:USERDOMAIN\$env:USERNAME"
Unregister-ScheduledTask -TaskName 'VitaEye-Open' -Confirm:$false -ErrorAction SilentlyContinue
$openAction = New-ScheduledTaskAction -Execute $chrome -Argument 'https://eye.vitastay.in/cameras'
$openTrigger = New-ScheduledTaskTrigger -AtLogOn -User $who
$openPrincipal = New-ScheduledTaskPrincipal -UserId $who -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'VitaEye-Open' -Action $openAction -Trigger $openTrigger -Settings $settings -Principal $openPrincipal -Force | Out-Null
Start-Process $chrome 'https://eye.vitastay.in/cameras'

Get-ScheduledTask -TaskName 'VitaEye-Cam12', 'VitaEye-Cam13', 'VitaEye-Open' | Select-Object TaskName, State
