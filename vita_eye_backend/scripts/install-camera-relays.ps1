# Run once in an Administrator PowerShell on the office PC.
# At every boot, cam12 and cam13 publish to MediaMTX on 10.0.50.1 and stay there.
# After Windows login, the installed Vita Eye PWA opens. A window cannot appear before someone is logged in.

$ErrorActionPreference = 'Stop'

$RelayHost = '10.0.50.1'
$RelayPort = 8554
$AppUrl = 'https://eye.vitastay.in/cameras'
$ffmpegPath = (Get-Command ffmpeg -ErrorAction Stop).Source
$scriptDir = Join-Path $env:ProgramData 'VitaEye\boot'
New-Item -ItemType Directory -Force -Path $scriptDir | Out-Null

$cams = @(
  @{
    Name = 'VitaEye-Cam12'
    Source = 'rtsp://admin:Skyin@123@192.168.0.12:554/video/live?channel=1&subtype=1'
    Publish = "rtsp://${RelayHost}:${RelayPort}/cam12"
  }
  @{
    Name = 'VitaEye-Cam13'
    Source = 'rtsp://admin:Skyin@123@192.168.0.13:554/video/live?channel=1&subtype=1'
    Publish = "rtsp://${RelayHost}:${RelayPort}/cam13"
  }
)

$camerasFile = Join-Path $scriptDir 'cameras.json'
$cams | ConvertTo-Json | Set-Content -Path $camerasFile -Encoding UTF8

$relay = Join-Path $scriptDir 'relay-camera.ps1'
@"
param([string]`$Name)
`$ErrorActionPreference = 'Continue'
`$ffmpeg = '$ffmpegPath'
`$relayHost = '$RelayHost'
`$relayPort = $RelayPort
`$logDir = '$scriptDir'
`$all = Get-Content -Raw (Join-Path `$PSScriptRoot 'cameras.json') | ConvertFrom-Json
`$cam = @(`$all) | Where-Object { `$_.Name -eq `$Name } | Select-Object -First 1
if (-not `$cam) { throw "No camera named `$Name" }
`$log = Join-Path `$logDir ("`$Name.log")
while (`$true) {
  for (`$n = 0; `$n -lt 30; `$n++) {
    `$up = `$false
    try {
      `$client = New-Object System.Net.Sockets.TcpClient
      `$wait = `$client.BeginConnect(`$relayHost, `$relayPort, `$null, `$null)
      `$up = `$wait.AsyncWaitHandle.WaitOne(2000, `$false) -and `$client.Connected
      `$client.Close()
    } catch { `$up = `$false }
    if (`$up) { break }
    Start-Sleep -Seconds 2
  }
  "`$(Get-Date -Format o) start `$Name -> `$(`$cam.Publish)" | Add-Content -Path `$log
  `$errLog = "`$log.err"
  `$ffArgs = @(
    '-hide_banner', '-loglevel', 'warning', '-rtsp_transport', 'tcp',
    '-fflags', 'nobuffer', '-flags', 'low_delay',
    '-analyzeduration', '10000000', '-probesize', '10000000',
    '-i', `$cam.Source, '-an', '-c:v', 'copy', '-f', 'rtsp', '-rtsp_transport', 'tcp', `$cam.Publish
  )
  `$proc = Start-Process -FilePath `$ffmpeg -ArgumentList `$ffArgs -Wait -PassThru -WindowStyle Hidden -RedirectStandardError `$errLog
  if (Test-Path `$errLog) { Get-Content `$errLog -Tail 20 | Add-Content -Path `$log }
  "`$(Get-Date -Format o) ffmpeg exit `$(`$proc.ExitCode)" | Add-Content -Path `$log
  Start-Sleep -Seconds 5
}
"@ | Set-Content -Path $relay -Encoding UTF8

$open = Join-Path $scriptDir 'open-vitaeye.ps1'
@"
`$ErrorActionPreference = 'Continue'
`$AppUrl = '$AppUrl'
Start-Sleep -Seconds 20
`$lnk = Get-ChildItem -Path @(
  "`$env:APPDATA\Microsoft\Windows\Start Menu\Programs",
  "`$env:ProgramData\Microsoft\Windows\Start Menu\Programs"
) -Filter *.lnk -Recurse -ErrorAction SilentlyContinue |
  Where-Object { `$_.Name -match 'Vita|vitastay|eye\.vitastay' } |
  Select-Object -First 1
if (`$lnk) {
  Start-Process `$lnk.FullName
  exit 0
}
`$chrome = @(
  "`$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "`${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "`$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path `$_ } | Select-Object -First 1
if (`$chrome) { Start-Process `$chrome "--app=`$AppUrl" }
"@ | Set-Content -Path $open -Encoding UTF8

foreach ($name in @('VitaEye-Cam12', 'VitaEye-Cam13', 'VitaEye-Stack', 'VitaEye-Open')) {
  Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue
}
Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe' OR Name = 'ffmpeg.exe'" | ForEach-Object {
  if ($_.CommandLine -and $_.CommandLine -match 'relay-camera|8554/cam1') {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  }
}

$bootTrigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
$system = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest

foreach ($cam in $cams) {
  $arg = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$relay`" -Name `"$($cam.Name)`""
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arg
  Register-ScheduledTask -TaskName $cam.Name -Action $action -Trigger $bootTrigger -Settings $settings -Principal $system -Force | Out-Null
  Start-ScheduledTask -TaskName $cam.Name
}

$who = "$env:USERDOMAIN\$env:USERNAME"
$logon = New-ScheduledTaskTrigger -AtLogOn -User $who
$logon.Delay = 'PT20S'
$user = New-ScheduledTaskPrincipal -UserId $who -LogonType Interactive -RunLevel Limited
$openAction = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$open`""
Register-ScheduledTask -TaskName 'VitaEye-Open' -Action $openAction -Trigger $logon -Settings $settings -Principal $user -Force | Out-Null
Start-Process powershell.exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$open`"" -WindowStyle Hidden

Write-Host "Cameras publish only to rtsp://${RelayHost}:${RelayPort}/cam12 and /cam13"
Write-Host "They start at boot. The Vita Eye app opens at login for $who."
Get-ScheduledTask -TaskName 'VitaEye-Cam12', 'VitaEye-Cam13', 'VitaEye-Open' | Select-Object TaskName, State | Format-Table -AutoSize
