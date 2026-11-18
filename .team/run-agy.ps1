# Starts the Antigravity UI engineer interactively in this terminal, so every step is visible.
# Model chosen by the user: Gemini 4 Hydrogen (High).
# Mode "auto" (user asked not to approve by hand): edits and safe commands are auto-approved,
# only irreversible actions still prompt in this window.
#   .\run-agy.ps1 -Task ui-M1       new conversation for a task
#   .\run-agy.ps1 -Continue         continue the most recent conversation
param([string]$Task = 'ui-M1', [switch]$Continue)

$repo = Split-Path $PSScriptRoot -Parent
$agy = 'D:\learningosdata\tools\antigravity\agy.exe'
Set-Location $repo
$Host.UI.RawUI.WindowTitle = "Antigravity - $Task"
$common = @('--model', 'gemini-4-hydrogen-high', '--mode', 'accept-edits')

if ($Continue) {
  & $agy --continue -i '会话已移到新的终端窗口，请从停下的地方继续，过程说明和报告都用简体中文。' @common
} else {
  $prompt = @"
你是 Learning OS 项目（当前目录）的界面（"前端"）工程师，由总指挥分派和验收工作。
1. 先读 AGENTS.md（团队规则和文件归属：你负责 src/App.svelte、src/main.ts、src/views/**、src/components/**、src/styles/**、index.html，以及 public/** 中除 public/dict/** 以外的文件）。
2. 再读 docs/BRIEF.md（里面的设计方向已经定了，请照做），然后完整完成 docs/tasks/$Task.md。
3. 这个任务之前做到一半被用户中断过，可能已经留下了部分界面文件（例如 src/styles/tokens.css）。请先看看已有的文件，对照设计要求决定保留还是重写，再完成其余部分。
4. 核心功能只能从 src/lib/index.ts 引入。不要修改 src/lib/（核心层工程师正在改），不要改 package.json 或安装依赖，不要运行任何会改变 git 状态的命令。
5. 反复运行 npm run check、npm test、npm run build 直到全部通过，然后按任务要求写 docs/reports/$Task.md，如实说明没做完的部分。
所有过程说明、提问和报告都用简体中文。
"@
  & $agy -i $prompt @common
}

Write-Host ''
Write-Host "Antigravity 已退出（退出码 $LASTEXITCODE）。如果不是你主动退出的，请把上面的报错发给总指挥。" -ForegroundColor Yellow
