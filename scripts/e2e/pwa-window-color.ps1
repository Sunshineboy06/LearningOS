param(
  [Parameter(Mandatory = $true)][int]$BrowserPid,
  [Parameter(Mandatory = $true)][string]$Screenshot
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class PwaWindow {
  [StructLayout(LayoutKind.Sequential)]
  public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr window, out Rect bounds);
  [DllImport("user32.dll")]
  public static extern bool PrintWindow(IntPtr window, IntPtr target, uint flags);
}
'@
$window = (Get-Process -Id $BrowserPid).MainWindowHandle
$bounds = New-Object PwaWindow+Rect
if ($window -eq 0 -or -not [PwaWindow]::GetWindowRect($window, [ref]$bounds)) { exit 1 }
$bitmap = New-Object Drawing.Bitmap ($bounds.Right - $bounds.Left), ($bounds.Bottom - $bounds.Top)
try {
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  try {
    $dc = $graphics.GetHdc()
    try { $captured = [PwaWindow]::PrintWindow($window, $dc, 2) }
    finally { $graphics.ReleaseHdc($dc) }
  }
  finally { $graphics.Dispose() }
  if (-not $captured) { exit 1 }
  $bitmap.Save($Screenshot, [Drawing.Imaging.ImageFormat]::Png)
  $pixel = $bitmap.GetPixel([int]($bitmap.Width / 2), 23)
  '#{0:x2}{1:x2}{2:x2}' -f $pixel.R, $pixel.G, $pixel.B
}
finally { $bitmap.Dispose() }
