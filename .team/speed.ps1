# Live speed / usage monitor for the two engineers. Refreshes every 10 s.
#   Codex: exact token numbers from its session log (~/.codex/sessions/**/rollout-*.jsonl).
#   Antigravity: its logs carry no token counts, so this shows steps per minute and quota from `agy -p /usage`.
$ErrorActionPreference = 'SilentlyContinue'
$agy = 'D:\learningosdata\tools\antigravity\agy.exe'
$quota = ''; $quotaAt = [datetime]::MinValue

function Fmt([double]$n) { if ($n -ge 1e6) { '{0:N1}M' -f ($n / 1e6) } elseif ($n -ge 1e3) { '{0:N1}k' -f ($n / 1e3) } else { '{0:N0}' -f $n } }

while ($true) {
  $now = Get-Date
  $lines = @()

  # ---------- Codex ----------
  $f = Get-ChildItem "$env:USERPROFILE\.codex\sessions" -Recurse -Filter 'rollout-*.jsonl' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  $events = @(Get-Content $f.FullName -Tail 600 | Where-Object { $_ -match '"type":"token_count"' } | ForEach-Object { $_ | ConvertFrom-Json })
  $lines += "Codex  会话 $($f.BaseName.Substring($f.BaseName.Length - 12))   最后更新 $($f.LastWriteTime.ToString('HH:mm:ss'))"
  if ($events.Count -ge 1) {
    $last = $events[-1]; $u = $last.payload.info.total_token_usage; $lu = $last.payload.info.last_token_usage
    $t1 = [datetime]$last.timestamp
    $win = @($events | Where-Object { ([datetime]$_.timestamp) -ge $t1.AddMinutes(-5) })
    $first = $win[0]; $t0 = [datetime]$first.timestamp
    $outRate = if ($t1 -gt $t0) { ($u.output_tokens - $first.payload.info.total_token_usage.output_tokens) / ($t1 - $t0).TotalSeconds } else { 0 }
    $cache = if ($lu.input_tokens -gt 0) { 100 * $lu.cached_input_tokens / $lu.input_tokens } else { 0 }
    $rl = $last.payload.rate_limits.primary
    $lines += ('  输出速度(近5分钟平均)  {0,6:N1} token/秒' -f $outRate)
    $lines += ('  本会话累计            输入 {0}（缓存命中 {1}）  输出 {2}  其中思考 {3}' -f (Fmt $u.input_tokens), (Fmt $u.cached_input_tokens), (Fmt $u.output_tokens), (Fmt $u.reasoning_output_tokens))
    $lines += ('  最近一次调用          输入 {0}  输出 {1}  缓存命中 {2:N0}%' -f (Fmt $lu.input_tokens), (Fmt $lu.output_tokens), $cache)
    if ($rl) { $lines += ('  额度                  已用 {0}%  （{1} 分钟窗口）' -f $rl.used_percent, $rl.window_minutes) }
    if (($now - $f.LastWriteTime).TotalMinutes -gt 3) { $lines += '  （超过 3 分钟没有新调用：空闲、在等你，或在跑长命令）' }
  } else { $lines += '  还没有用量记录' }

  # ---------- Antigravity ----------
  $t = Get-ChildItem "$env:USERPROFILE\.gemini\antigravity-cli\brain" -Recurse -Filter 'transcript.jsonl' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  $steps = @(Get-Content $t.FullName -Encoding UTF8 | ForEach-Object { $_ | ConvertFrom-Json })
  $recent = @($steps | Where-Object { ([datetime]$_.created_at).ToLocalTime() -ge $now.AddMinutes(-10) })
  $errs = @($recent | Where-Object { $_.type -eq 'ERROR_MESSAGE' })
  $lines += ''
  $lines += "Antigravity  对话 $($t.Directory.Parent.Parent.Name.Substring(0,8))   最后一步 $($t.LastWriteTime.ToString('HH:mm:ss'))"
  $lines += ('  近 10 分钟步数        {0}（约 {1:N1} 步/分钟）   报错 {2}' -f $recent.Count, ($recent.Count / 10), $errs.Count)
  if ($errs.Count) { $lines += '  最近报错              ' + ([string]$errs[-1].error).Substring(0, [Math]::Min(90, ([string]$errs[-1].error).Length)) }
  if (($now - $quotaAt).TotalSeconds -ge 60) {
    $quota = (& $agy -p '/usage' 2>$null | Where-Object { $_ -match 'Gemini|Argon|Hydrogen' } | ForEach-Object { ($_ -split "`t")[1..2] -join ' ' }) -join '；'
    $quotaAt = $now
  }
  $lines += '  额度剩余              ' + $(if ($quota) { $quota } else { '（读取失败）' })
  $lines += '  注：Antigravity 的记录里没有 token 数，只能看步数和额度变化'

  Clear-Host
  Write-Host "== Learning OS 工程师速度监视   $($now.ToString('HH:mm:ss'))   每 10 秒刷新，Ctrl+C 退出 ==" -ForegroundColor Cyan
  $lines | ForEach-Object { Write-Host $_ }
  Start-Sleep -Seconds 10
}
