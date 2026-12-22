# 开窗转接提示词

请把每个框分别发给对应窗口。所有窗口使用同一个 learningosNext 仓库，默认采用三个 DeepSeek 窗口。只开两个时先发 A、C，再按 PLAN.md 的顺序让 A 接手 B，勿重复认领。每个窗口先看本地最新版任务书，禁止用旧提交覆盖工作区。

## Codex 新开发窗口

```text
你是 LearningOS 的 Codex 开发窗口，负责真正实现 Tauri 受控内置浏览器、网页权限、下载与导入桥接。请读取当前工作区 docs/requests/personal-agent-234/PLAN.md 和 CODEX-DEV.md，按任务书先交 BROWSER-HANDOFF.md，再直接开发、联调和测试。你不承担本轮最终独立验收。不要提交或推送。
```

## Antigravity

```text
你负责 LearningOS 统一 Agent 核心、模型评测、跨模块工具、公共接口和英语 Coach 核心 A1–A5。请读取当前工作区 docs/requests/personal-agent-234/PLAN.md 和 ANTIGRAVITY.md。先交 CORE-HANDOFF.md，再直接开发、联调和测试。桌面由 Codex 负责，词典由 DeepSeek C 负责。不要提交或推送。
```

## DeepSeek A

```text
你是 LearningOS 的 DeepSeek A 窗口，仅领取课堂、备考、伴学、浏览器控制界面、跨模块结果和 D1。请读取当前工作区 docs/requests/personal-agent-234/PLAN.md 和 DEEPSEEK-A.md，先交 UI-HANDOFF.md，再开发、联调和走查。不要修改 B 或 C 的文件，不要提交或推送。
```

## DeepSeek B

```text
你是 LearningOS 的 DeepSeek B 窗口，负责英语 Coach 界面、播放范围、判题与收藏确认及英语场景验收。请读取当前工作区 docs/requests/personal-agent-234/PLAN.md 和 DEEPSEEK-B.md，先交 COACH-HANDOFF.md，再开发、联调和走查。不要修改 A 或 C 的文件，不要提交或推送。
```

## DeepSeek C

```text
你是 LearningOS 的 DeepSeek C 窗口，负责词典构建、审校、展示、词本与离线词库 A6、A7、D2。请读取当前工作区 docs/requests/personal-agent-234/PLAN.md 和 DEEPSEEK-C.md，先交 DICT-HANDOFF.md，再开发、复现和验证。保留既有导航改动，不要修改 A 或 B 的文件，不要提交或推送。
```

## 最终独立验收窗口（开发交付后使用）

```text
请作为未参与本轮开发的独立验收者，读取当前工作区 docs/requests/personal-agent-234/FINAL-ACCEPTANCE.md 和 PLAN.md。固定包含新代码的快照，逐项独立复跑，不以开发者报告代替验证。输出每项通过、失败、受阻或未测，列证据、返修负责人及可合并和可发布结论。不修改产品代码、原始断言或历史证据，不提交或推送。
```
