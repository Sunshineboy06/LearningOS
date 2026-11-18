# Starts the Codex core engineer interactively in this terminal, so every step is visible.
# User's choice: gpt-6.2-sol, reasoning effort high, EMBEDDED mode. The -c overrides make Codex
# run inside this window instead of the Codex desktop app's shared server; it shows a one-time
# "Running without the shared background server" warning, which is expected.
#   .\run-codex.ps1 -Task core-M1b            new conversation for a task
#   .\run-codex.ps1 -Resume <session-id>      continue an earlier conversation
param([string]$Task = 'core-M1b', [string]$Resume)

$repo = Split-Path $PSScriptRoot -Parent
$codex = Join-Path $env:LOCALAPPDATA 'OpenAI\Codex\bin\9e1da79431da526b\codex.exe'
Set-Location $repo
$Host.UI.RawUI.WindowTitle = "Codex - $Task"
$common = @(
  '-a', 'never',   # user asked not to approve by hand; the workspace-write sandbox still confines it
  '-c', 'model="gpt-6.2-sol"',
  '-c', 'model_reasoning_effort="high"',
  '-c', 'sandbox_mode="workspace-write"',
  '-c', 'sandbox_workspace_write.network_access=true'
)

Write-Host '嵌入模式启动：模型 gpt-6.2-sol，推理强度 high。启动时那条 shared background server 警告是正常的。' -ForegroundColor Cyan

if ($Resume) {
  & $codex resume @common $Resume '会话已移到新的终端窗口，请从停下的地方继续，过程说明和报告都用简体中文。'
} else {
  $prompt = @"
你是 Learning OS 项目（当前目录）的核心层（"后端"）工程师，由总指挥分派和验收工作。
请先读 AGENTS.md，然后完整完成 docs/tasks/$Task.md，最后写 docs/reports/$Task.md。

这个任务之前做到一半被用户中断过，未提交的改动还在工作区里（scripts/build-dict.mjs、scripts/build-dict.test.mjs、scripts/fixtures/ecdict-small.csv、public/dict/*）。请先用 git diff 查看这些改动，正确的保留，没做完的接着做，不要重做已经正确的部分。

规则：只改你负责的文件（src/lib/** 中除 types.ts、index.ts、contract.test.ts 以外的文件，scripts/**，public/dict/**）；不改对外接口；不改 package.json；不运行任何会改变 git 状态的命令。前端工程师正在同时修改 src/views、src/components、src/styles、src/App.svelte，不要碰它们。
如果 PowerShell 拦截 npm.ps1，请改用 npm.cmd；如果沙箱里默认的 Vite 配置加载失败，加上 --configLoader runner，并在报告里说明。
所有过程说明、提问和报告都用简体中文。
"@
  & $codex @common $prompt
}

Write-Host ''
Write-Host "Codex 已退出（退出码 $LASTEXITCODE）。如果不是你主动退出的，请把上面的报错发给总指挥。" -ForegroundColor Yellow
