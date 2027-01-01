# Draws simple pictures and plants made-up metadata in them. Everything here is fictional.
param([string]$Out, [string]$Exif)
Add-Type -AssemblyName System.Drawing
function New-Picture($name, $w, $h, $sky, $land, $sun) {
  $bmp = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $rect = New-Object System.Drawing.Rectangle 0, 0, $w, $h
  $grad = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.ColorTranslator]::FromHtml($sky)), ([System.Drawing.ColorTranslator]::FromHtml('#f6e3c0')), 90
  $g.FillRectangle($grad, $rect)
  $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($sun))), [int]($w*0.65), [int]($h*0.2), [int]($h*0.2), [int]($h*0.2))
  $b = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($land))
  $pts = @((0,0.75),(0.25,0.5),(0.45,0.68),(0.7,0.45),(1,0.72),(1,1),(0,1)) | ForEach-Object { New-Object System.Drawing.PointF ([float]($_[0]*$w)), ([float]($_[1]*$h)) }
  $g.FillPolygon($b, [System.Drawing.PointF[]]$pts)
  $bmp.Save((Join-Path $Out $name), [System.Drawing.Imaging.ImageFormat]::Jpeg)
  $g.Dispose(); $bmp.Dispose()
}
New-Picture '1.jpg' 1200 800 '#5d8fb8' '#3f5b45' '#fff3cf'
New-Picture '2.jpg' 1200 800 '#c96f4a' '#4a3a4f' '#ffd27a'
New-Picture '3.jpg' 900 900 '#7fa7a0' '#59614a' '#ffffff'
New-Picture '4.jpg' 1200 675 '#33415c' '#1f2a33' '#e8e8ff'
New-Picture '5.jpg' 800 600 '#9a9a9a' '#6a6a6a' '#dddddd'
New-Picture 'thumb.jpg' 160 107 '#c96f4a' '#4a3a4f' '#ffd27a'
