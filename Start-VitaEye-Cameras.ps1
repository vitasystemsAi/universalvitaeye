# Restarts the camera relays until Windows shuts down.
# Waits for the LAN after a power cut so ffmpeg does not exit before the cameras are up.
$ffmpeg = (Get-Command ffmpeg -ErrorAction SilentlyContinue).Source
if (-not $ffmpeg) { exit 1 }

function Wait-Host([string] $Name) {
  while (-not (Test-Connection -ComputerName $Name -Count 1 -Quiet -ErrorAction SilentlyContinue)) {
    Start-Sleep -Seconds 5
  }
}

$relays = @(
  @{
    Name = 'cam12'
    Source = 'rtsp://admin:Skyin@123@192.168.0.12:554/video/live?channel=1&subtype=1'
    Wait = '192.168.0.12'
  },
  @{
    Name = 'cam13'
    Source = 'rtsp://admin:Skyin@123@192.168.0.13:554/video/live?channel=1&subtype=1'
    Wait = '192.168.0.13'
  }
)

foreach ($relay in $relays) {
  Start-Process powershell -WindowStyle Hidden -ArgumentList @(
    '-NoProfile', '-Command',
    @"
`$ffmpeg = '$ffmpeg'
while (`$true) {
  while (-not (Test-Connection -ComputerName '$($relay.Wait)' -Count 1 -Quiet -ErrorAction SilentlyContinue)) { Start-Sleep 5 }
  while (-not (Test-Connection -ComputerName '10.0.50.1' -Count 1 -Quiet -ErrorAction SilentlyContinue)) { Start-Sleep 5 }
  & `$ffmpeg -rtsp_transport tcp -fflags nobuffer -flags low_delay -analyzeduration 100000 -probesize 100000 -i '$($relay.Source)' -c copy -f rtsp 'rtsp://10.0.50.1:8554/$($relay.Name)'
  Start-Sleep 5
}
"@
  )
}
