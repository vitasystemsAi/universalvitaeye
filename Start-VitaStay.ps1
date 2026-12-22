# Starts after Windows sign-in. Safe to run again; it skips anything already running.
$ErrorActionPreference = 'Continue'
$root = 'C:\Users\user\Desktop\VitaStayGit\universalvitaeye'
$node = 'C:\Program Files\nodejs\node.exe'
$npm = 'C:\Program Files\nodejs\npm.cmd'

function Test-Port([int] $Port) {
  try {
    $client = New-Object System.Net.Sockets.TcpClient
    $client.Connect('127.0.0.1', $Port)
    $client.Close()
    return $true
  } catch { return $false }
}

if (-not (Test-Port 5000) -and (Test-Path $node)) {
  Start-Process -FilePath $node -ArgumentList 'server.js' -WorkingDirectory (Join-Path $root 'backend') -WindowStyle Hidden
}

if (-not (Test-Port 3001) -and (Test-Path $npm)) {
  Start-Process -FilePath $npm -ArgumentList 'run dev' -WorkingDirectory (Join-Path $root 'frontend') -WindowStyle Hidden
}

$cams = 'C:\Users\user\Desktop\Start-VitaEye-Cameras.ps1'
if ((Get-Command ffmpeg -ErrorAction SilentlyContinue) -and (Test-Path $cams)) {
  $already = Get-CimInstance Win32_Process -Filter "Name = 'ffmpeg.exe'" -ErrorAction SilentlyContinue
  if (-not $already) {
    Start-Process powershell -ArgumentList "-NoProfile -WindowStyle Hidden -File `"$cams`"" -WindowStyle Hidden
  }
}

$deadline = (Get-Date).AddSeconds(90)
while ((Get-Date) -lt $deadline -and -not (Test-Port 3001)) { Start-Sleep -Seconds 2 }
Start-Process 'http://localhost:3001'
