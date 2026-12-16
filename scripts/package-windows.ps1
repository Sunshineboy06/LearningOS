$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

& npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw "npm run build failed" }
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot '..\launcher\build.ps1')

$releaseRoot = Join-Path $root 'release'
$pkg = Join-Path $releaseRoot 'LearningOS-Windows'
if (Test-Path $pkg) { Remove-Item -Recurse -Force $pkg }
New-Item -ItemType Directory -Path $pkg -Force | Out-Null
Copy-Item -Recurse -Force (Join-Path $root 'dist') (Join-Path $pkg 'app')
Copy-Item -Force (Join-Path $root 'launcher\LearningOS.exe') (Join-Path $pkg 'LearningOS.exe')
Copy-Item -Force (Join-Path $root 'launcher\Install.cmd') (Join-Path $pkg 'Install.cmd')
Copy-Item -Force (Join-Path $root 'launcher\install.ps1') (Join-Path $pkg 'install.ps1')

$readme = @(
  'Learning OS Offline Package (Windows)',
  '=======================================',
  '1. Run Install.cmd once. It installs to %LOCALAPPDATA%\LearningOS and creates a Learning OS icon on the Desktop and Start Menu.',
  '2. Double-click the Desktop icon to launch. No Node.js, browser extension, or network connection is required.',
  '3. Bundled offline Piper English voice (en_US-lessac-medium); the local voice model loads automatically on first read.',
  '4. Works with Microsoft Edge or Google Chrome on Windows 10/11.'
) -join "`r`n"
Set-Content -Path (Join-Path $pkg 'README.txt') -Value $readme -Encoding UTF8

$zip = Join-Path $releaseRoot 'LearningOS-Windows.zip'
if (Test-Path $zip) { Remove-Item -Force $zip }
Compress-Archive -Path (Join-Path $pkg '*') -DestinationPath $zip -CompressionLevel Optimal
$sizeMb = [Math]::Round((Get-Item $zip).Length / 1MB, 1)
Write-Output "Packaged $zip ($sizeMb MB)"
