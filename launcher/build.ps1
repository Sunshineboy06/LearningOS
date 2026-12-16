$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$srcPath = Join-Path $root 'public\icons\icon-512.png'
$icoPath = Join-Path $PSScriptRoot 'LearningOS.ico'
$exePath = Join-Path $PSScriptRoot 'LearningOS.exe'
$csPath = Join-Path $PSScriptRoot 'LearningOS.cs'

$src = [System.Drawing.Image]::FromFile($srcPath)
try {
  $size = 256
  $bmp = New-Object System.Drawing.Bitmap($size, $size)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($src, 0, 0, $size, $size)
  $g.Dispose()
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $png = $ms.ToArray()
  $bmp.Dispose()
  $ms.Dispose()

  $fs = [System.IO.File]::Open($icoPath, [System.IO.FileMode]::Create)
  $bw = New-Object System.IO.BinaryWriter($fs)
  $bw.Write([UInt16]0)
  $bw.Write([UInt16]1)
  $bw.Write([UInt16]1)
  $bw.Write([Byte]0)
  $bw.Write([Byte]0)
  $bw.Write([Byte]0)
  $bw.Write([Byte]0)
  $bw.Write([UInt16]1)
  $bw.Write([UInt16]32)
  $bw.Write([UInt32]$png.Length)
  $bw.Write([UInt32]22)
  $bw.Write($png)
  $bw.Close()
  $fs.Close()
} finally {
  $src.Dispose()
}

$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) {
  $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
}
& $csc /nologo /target:winexe /optimize+ "/out:$exePath" "/win32icon:$icoPath" /r:System.dll /r:System.Core.dll /r:System.Security.dll /r:System.Web.Extensions.dll $csPath (Join-Path $PSScriptRoot 'Gateway.cs') (Join-Path $PSScriptRoot 'RequestLog.cs') (Join-Path $PSScriptRoot 'WorkBuddyCommon.cs') (Join-Path $PSScriptRoot 'WorkBuddy.cs') (Join-Path $PSScriptRoot 'WorkBuddyIntl.cs') (Join-Path $PSScriptRoot 'Trae.cs') (Join-Path $PSScriptRoot 'CodeArts.cs')
if ($LASTEXITCODE -ne 0) { throw "csc failed with exit code $LASTEXITCODE" }
Write-Output "Built $exePath"
