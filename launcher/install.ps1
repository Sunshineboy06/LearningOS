$ErrorActionPreference = 'Stop'
$source = $PSScriptRoot
$installDir = Join-Path $env:LOCALAPPDATA 'LearningOS'

if (Test-Path $installDir) {
  Remove-Item -Recurse -Force $installDir
}
New-Item -ItemType Directory -Path $installDir | Out-Null
Copy-Item -Recurse -Force (Join-Path $source 'app') (Join-Path $installDir 'app')
Copy-Item -Force (Join-Path $source 'LearningOS.exe') (Join-Path $installDir 'LearningOS.exe')

$ws = New-Object -ComObject WScript.Shell
function New-Shortcut([string]$linkPath) {
  $dir = Split-Path -Parent $linkPath
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  $sc = $ws.CreateShortcut($linkPath)
  $sc.TargetPath = Join-Path $installDir 'LearningOS.exe'
  $sc.WorkingDirectory = $installDir
  $sc.IconLocation = (Join-Path $installDir 'LearningOS.exe') + ',0'
  $sc.Description = 'Learning OS - English reading and offline read-aloud'
  $sc.Save()
}

$desktop = [Environment]::GetFolderPath('Desktop')
New-Shortcut (Join-Path $desktop 'Learning OS.lnk')
$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
New-Shortcut (Join-Path $startMenu 'Learning OS.lnk')

Write-Output "Learning OS installed to $installDir"
Write-Output "Desktop and Start Menu shortcuts created. Double-click the Learning OS icon to launch."
