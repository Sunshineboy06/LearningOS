# Live view of the Codex (core) engineer: follows its newest run log.
$dirs = @(
  (Join-Path $PSScriptRoot 'logs'),
  'C:\Users\21715\AppData\Local\Temp\claude\bf86de8a9ff6444c\c628e90e-b3e9-4d67-bd32-12e9ad3aae02\scratchpad'
)
$log = Get-ChildItem $dirs -Filter 'codex-*.log' -File -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $log) { Write-Host 'No Codex run log yet.'; return }
$Host.UI.RawUI.WindowTitle = "Codex: $($log.Name)"
Write-Host "== Codex 工作过程: $($log.FullName) ==" -ForegroundColor Cyan
Get-Content -LiteralPath $log.FullName -Tail 60 -Wait -Encoding UTF8
