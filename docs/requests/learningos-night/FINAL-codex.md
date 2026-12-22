# LearningOS 夜间 Core 交接

本轮完成契约、共用运行时、Coach 接入和四组服务的核心路径。以下为开发自测，界面联调和独立验收仍待进行。唯一接线依据见 [CONTRACT.md](CONTRACT.md)，过程见 [STATUS-codex.md](STATUS-codex.md)，跨窗口问题见 [ISSUES-codex.md](ISSUES-codex.md)。

## 改动与接口

- src/lib/types.ts、index.ts、contract.test.ts 增量扩展能力、工具结果和错误、页面上下文、界面效果与回执、对话事件、授权、记忆和通用阅读。保留原导出和断言。
- src/lib/ice/{names,context,manifest,gateway,runtime,turn}.ts 实现 listIceCapabilities、getIceToolSchemas、executeIceTool、runIceTurn、IceRuntime 以及页面上下文和宿主回执。两种模式合计 96 个注册名称，含 12 个 coach.*。通过 ice.list_capabilities、ice.search_capabilities、ice.current_context 探查。未知能力返回 not_supported，注册数量不代表每个操作都经过端到端验证。
- src/lib/ai.ts 与 chat-store.ts 增加可选原生工具流、会话持久化桥接和用量统计。原生调用按编号拼接并回传结果，通道不支持时切换兼容格式。普通 Ice 最多 8 轮，临时 502/503/504 在未输出时重试一次。同轮重复写入有保护，未提供跨重启幂等保证。课程授权由宿主确定，导航不会扩大写入范围。
- src/lib/english-coach/harness.ts 保留 sendEnglishCoachMessage 与旧卡片、播放、草稿、拒绝、过期回合处理。Coach 使用相同 IceRuntime 的模型循环和调度器，最多 3 轮。src/lib/ice/runtime.test.ts 通过原英语入口验证实际调度和未播放段落边界，也覆盖普通对话持久化、取消、回执、越权、重试、考试追问。
- exam.create_plan 和 exam.update_plan 复用考试服务。创建需名称、日期、课程，缺项返回追问。创建结果与是否打开页面分开记录。
- src/lib/ice/bookshelf.ts、src/lib/material-role.ts、src/lib/import/{index.ts,web-import.test.ts} 提供 get/setBookshelfSettings、refreshBookshelf、getBookshelfDaily、listReadingArticles、saveBookshelfItem、dismissBookshelfItem 以及四种导入的 readingNamespace。通用阅读与英语分开。默认不开启每日抓取，宿主触发时按本地日期、上限、网址与正文去重，逐来源隔离错误并保存离线正文。
- src/lib/ice/files.ts 的 files.request_permission、files.create/edit/undo 需要宿主明确同意，绑定会话、操作、路径和内容。单次 60 秒，会话 15 分钟。目录适配器限所选目录下单层 txt/md/json，撤销备份在内存中短期保留。无脚本执行。
- src/lib/ice/memory.ts 提供 recordIceMemoryEvent、getIceMemoryState、consolidateIceMemory、confirmIceMemory、rejectIceMemoryCandidate、resolveIceMemoryConflict、undoIceMemoryBatch、clearIceMemoryData、exportIceMemoryData 和 memory.*。本地事件、摘要、候选与既有长期记忆分开，沿用主开关。支持证据、去重、冲突、锁定、遗忘及按范围清理。仅未确认批次支持整理撤销，已确认记忆单独管理。src/lib/ice/services.test.ts 覆盖文件、书架与记忆边界。
- 文档和离线测试辅助仅在 docs/requests/learningos-night/ 下。未改 UI、依赖、构建配置、旧报告或 Git 状态。

## 已验证

npm 使用离线模式，NODE_OPTIONS 预加载本目录 offline.cjs 屏蔽环境文件探测。模型、抓取、文件授权使用合成响应和内存替身。未访问外网或真实模型。

| 命令 | 结果 |
|---|---|
| npx vitest run src/lib/contract.test.ts | 首轮退出 0，1 文件 502/502，后续新增集合断言包含在最终回归中 |
| npx vitest run src/lib/english-coach --maxWorkers=4 --minWorkers=1 | 退出 0，5 文件 46/46 |
| npx vitest run src/lib/ice/services.test.ts src/lib/import/web-import.test.ts | 退出 0，2 文件 9/9 |
| 下方最终定向命令 | 退出 0，26 文件 738/738，含 Ice 19 项 |
| npm run check | 最终退出 0，0 错误 0 警告 |

```powershell
npx vitest run src/lib/contract.test.ts src/lib/ice/ src/lib/english-coach src/lib/agent/ src/lib/memory src/lib/ai.test.ts src/lib/ai-endpoint.test.ts src/lib/ai-providers.test.ts src/lib/import/web-import.test.ts src/lib/import/html.test.ts src/lib/chat src/lib/material-role src/lib/articles.test.ts src/lib/exam-plans.test.ts --maxWorkers=4 --minWorkers=1
```

扩大回归首次 737/738，退出 1。共享重试改变 Coach C09 的 504 超时分类，已恢复 Coach 直接报告超时并复跑。并行开发期间 check 曾退出 1，先后发现测试 mock 类型问题和 MemoryDataPanel.svelte 的 state 诊断，前者在 Core 修复，后者最终检查已消失。旧 contract 与 agent-phase234 用例仍有本地 3000 端口连接拒绝的 stderr，未导致断言失败。

## 早晨联调与未完成项

1. Z1 的 CompanionPanel 已有条件传入 ice。请 Z2 核实 setIcePageContext 和 setIceUiHandler 实际挂载，检查导航、焦点、授权及真实回执。未传 ice 时普通聊天沿用旧路径。目录需用户主动选择并由宿主注入 setIceFileBackend(createIceDirectoryBackend(handle))，关闭会话撤销授权。未验证真实目录句柄、跨进程并发修改或桌面兼容性。
2. Z5 的来源发现限配置链接，未实现 RSS 或自动轮换发现。每日抓取限已配置的公开 HTTPS 正文直链，不带凭据、查询或重定向。跨域和 CSP 可能阻止读取。未放宽服务器代理或浏览器策略。由宿主在启动、跨日或用户刷新时调用。
3. Z6 可继续接入已筛选的行为和对话线索。当前自动记录以成功工具标签为主，事件满 10 条或跨日后收到新事件时触发整理，也可手动整理。摘要为本地文本提炼，隐私筛选为启发式，调用方不要传密钥或整段私密对话。尚无全站行为接线、独立后台定时器、完整语义压缩或自动归档。
4. 按夜间分工未跑全量 npm test、构建、真实模型、桌面或大规模浏览器走查。请总指挥在各窗口落盘后统一做全量和界面专项。
