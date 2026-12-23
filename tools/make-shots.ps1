# make-shots.ps1 — convert the four rendered scene PNGs to JPEGs under the 256 KiB cap,
# named for the dossier order, in screenshots/.
param()
Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'
$root = "C:\Users\dell\makefun\bubble-tank-grand-prix"
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$map = @{
  "grid"    = "1-grid-start.jpg"
  "play"    = "2-play-items-drift.jpg"
  "lastlap" = "3-final-lap.jpg"
  "results" = "4-results.jpg"
}
foreach ($scene in @("grid", "play", "lastlap", "results")) {
  $src = Join-Path $root ".shots\$scene.png"
  $dst = Join-Path $root "screenshots\$($map[$scene])"
  $img = [System.Drawing.Image]::FromFile($src)
  foreach ($q in @(90, 85, 80, 74, 68, 62, 56)) {
    $ep = New-Object System.Drawing.Imaging.EncoderParameters(1)
    $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$q)
    $img.Save($dst, $codec, $ep)
    $ep.Dispose()
    if ((Get-Item $dst).Length -lt 256KB) { break }
  }
  $img.Dispose()
  $len = (Get-Item $dst).Length
  Write-Output "$($map[$scene]): $len bytes"
}
