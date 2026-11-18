# Live view of the Antigravity (UI) engineer.
# Its print mode only writes output when it finishes, so this shows what it is doing instead:
# whether the process is alive, when it last used a tool, and every UI file it creates or changes.
$repo = Split-Path $PSScriptRoot -Parent
$cliLog = Join-Path $env:USERPROFILE '.gemini\antigravity-cli\cli.log'
$paths = 'src\App.svelte', 'src\main.ts', 'index.html', 'src\views', 'src\components', 'src\styles', 'public'
$seen = @{}
Write-Host "== Antigravity 工作过程（每 10 秒刷新）: $repo ==" -ForegroundColor Magenta
while ($true) {
  $alive = [bool](Get-Process agy -ErrorAction SilentlyContinue)
  $lastTool = (Select-String -LiteralPath $cliLog -Pattern 'agy_tool_safety' -ErrorAction SilentlyContinue | Select-Object -Last 1).Line
  $toolTime = if ($lastTool -match '^\w(\d{4}) (\d{2}:\d{2}:\d{2})') { $Matches[2] } else { '—' }
  $files = foreach ($p in $paths) {
    $full = Join-Path $repo $p
    if (Test-Path $full -PathType Leaf) { Get-Item $full }
    elseif (Test-Path $full) { Get-ChildItem $full -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notmatch '\\public\\dict\\' } }
  }
  foreach ($f in $files) {
    $key = $f.FullName
    $stamp = $f.LastWriteTime.Ticks
    if (-not $seen.ContainsKey($key)) {
      if ($seen.Count -gt 0 -or $f.LastWriteTime -gt (Get-Date).AddHours(-2)) {
        Write-Host ("{0}  新建  {1}  ({2} 字节)" -f (Get-Date -Format HH:mm:ss), $key.Substring($repo.Length + 1), $f.Length) -ForegroundColor Green
      }
    } elseif ($seen[$key] -ne $stamp) {
      Write-Host ("{0}  修改  {1}  ({2} 字节)" -f (Get-Date -Format HH:mm:ss), $key.Substring($repo.Length + 1), $f.Length) -ForegroundColor Yellow
    }
    $seen[$key] = $stamp
  }
  $Host.UI.RawUI.WindowTitle = "Antigravity: " + ($(if ($alive) { '运行中' } else { '已结束' })) + "，最近工具调用 $toolTime"
  $status = "最近一次工具调用 $toolTime，UI 文件 $(@($files).Count) 个"
  if ($status -ne $lastStatus) {
    Write-Host ("{0}  [{1}] {2}" -f (Get-Date -Format HH:mm:ss), $(if ($alive) { '运行中' } else { '已结束' }), $status) -ForegroundColor DarkGray
    $lastStatus = $status
  }
  if (-not $alive) { Write-Host '进程已结束，等待总指挥验收。'; break }
  Start-Sleep -Seconds 10
}
