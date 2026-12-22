# LearningOS Personal Agent R2 返工报告（Codex · Coach 内核）

- 基线为 main，HEAD `8fe2fd8081bf82f61f46c6bfea8be2220d933397`，领先 origin/main 10。工作区为 `C:\Users\21715\Desktop\learningosNext`。开始时已有大量修改及未跟踪文件，包含整个 Coach 子目录。未把与 HEAD 的全部差异归为本轮工作。
- [证据目录](./personal-agent-234-Codex-rework-r2/) 内 baseline.txt 的 SHA-256 为 `8004B16BBA1DD6CCDE98F54FCEEEC3A20B2BF1D81AECDCE4B38718E310ABD09A`。另存 diff-stat.txt、status-after.txt 和本窗口文件 SHA-256 清单 before.csv、after.csv。
- 修改 `src/lib/english-coach/` 下 context-builder.ts、tools.ts、store.ts、quiz-engine.ts、harness.ts、rework-a1-a5.test.ts，以及 `src/lib/types.ts` 中 quiz_grade 的两个可选字段。另写指定交接、报告及同名证据目录。
- 未操作 Git 写命令、依赖、共享 dist、安装版、UI、Agent、词典、离线代码、index.ts、contract.test.ts 或原验收目录。没有主动打开 .env、账户或真实密钥文件、私人学习库。**首次浏览器走查存在代理隔离失误**，详见第 4 节，不能声明本轮全程无外发。

## 1. 逐项修复与验收探针对照

仅为开发自测。独立脚本复制到 scripts/，只重定向证据路径，按名称选择 8 项，未选 27 项。修前 before.log 退出 1，1 通过、7 失败。修后 after.log 退出 0，8 通过。原始记录见 before/ 与本目录相应 JSON。

| 编号或探针 | 修前 | 修后 | 证据 |
|---|---|---|---|
| R2-B3-MENTION-FIRST | 首包泄露 | 首包及全部请求无标记 | extra-adversarial-results.json |
| R2-B3-CONTEXT-NEGATION | 否定仍泄露 | 未泄露 | 同上 |
| R2-B3-NEGATION-FIRST | 后置否定首包泄露 | 首包及全部请求无标记 | 同上 |
| R2-AUDIT-B3-CONTROL-PLAYBACK | 改成 [0,0] 并泄露 | 仍为 [1,2]，未泄露 | audit-confirm-results.json |
| R2-AUDIT-B3-MATERIAL | 首包干净，改写二次请求泄露 | 两次请求均无标记，保留授权内容 | 同上及 rework-a1-a5.test.ts |
| R2-AUDIT-B3-QUIZ-API | 显式 [0,0] 越界 | 空交集返回 stale 和原因，零请求。相交时只发送交集 | 同上及 rework-a1-a5.test.ts |
| R2-AUDIT-F6-PENDING | invalid-action，只有摘要 | 无降级，保留待判、不计分和重试说明 | audit-confirm-results.json |
| ADV-A5-SCOPE-LEAK | 通过 | 通过 | adversarial-results.json |
| B03 / B09 / B10 | 原 R2 报告 12/12、4/4、6/6，另有 F6 横幅误报 | 本次 12/12、4/4、6/6。全部 B01–B10 共 45/45 | walk-final.log、results-walk-coach.json、B09 截图 |

段号越界回落到已播放范围，草稿分支保留。改写在 tools.ts 传参前裁剪，出题在 quiz-engine.ts 统一求交。模型播放命令限定在范围内，已建立范围时 command 回调不能覆写，单句重播只更新重播信息。用户直接播放仍可记录新的实际区间，不跨未听间隙作并集。同材料切换继承最近范围，建范围时清掉旧题组，历史库读取和事务写入复核题组证据。范围更新之前的历史消息不再发给模型，可能减少重播后的历史上下文。否定或含糊请求按保守规则处理。

待判写入成功时 trace.ok=true，保留 pending_grade、未计分和重试提示。混合批次保留待判卡及反馈，拒绝轨迹仍为 false。新测覆盖同题号跨题组、错材料、无身份歧义重试、正常重试仅计一次、旧题提示与判题、切换模式、两次改写请求及三种首段说法的多轮请求。

## 2. 命令精确结果

- `npm run check` 初检 check-initial.log 退出 0，0 错误、0 警告。并行修改期间 check.log 退出 1，pendingGrade.test.ts 有 3 处错误、0 警告。之后该文件不再报错，check-final.log 退出 1，src/lib/agent/eval-runner.ts 第 716 行使用了不存在的 toolTraces，720–721 行回调隐式 any，共 3 错误、0 警告。
- `npm test` 退出 0，178/178 文件、1405/1405 测试通过，98.73 秒，含 rework-a1-a5.test.ts 10/10。见 test.log。设置 VITEST_MIN_FORKS=1、VITEST_MAX_FORKS=3。
- `npm run build -- --outDir "$outDir"` 退出 0，630 个模块、780 个输出文件，19.61 秒。目录为 `C:\Users\21715\AppData\Local\Temp\learningos-coach-r2-fa38ca2c9bac416994ecbc5787cb6fd5`，见 outdir.txt、build.log。Vite 提示发音 WASM 路径延迟解析、module 浏览器外部化、项目外目录未自动清空及分块超过 400 kB。
- 命令日志对应的 .exit 文件记录实际退出码。环境设置 npm_config_offline=true，NODE_OPTIONS 加载证据目录 offline.cjs 以拦截常用 .env 读取和非回环 TCP 连接。探针运行命令为 `node node_modules/vitest/vitest.mjs run --config "$d/probe.config.mjs" -t 'R2-(AUDIT-)?(B3|F6)|ADV-A5'`，其中 $d 为证据目录。该筛选只跑本窗口目标项。

## 3. 跨窗口接口与请求

见 [R2-COACH-HANDOFF.md](../requests/personal-agent-234/R2-COACH-HANDOFF.md)。DeepSeek 负责展示与交互，卡片按 quizId、materialId 和 questionId 绑定，缺身份的旧卡仅看快照。重试沿用 expectedQuizId、expectedMaterialId，存在同题号歧义时拒绝无身份重试。Antigravity 请从 EnglishCoachTurnResult.toolCalls 取轨迹。

## 4. 未完成项、风险与未验证项

首次走查配置了 5510 页面、5511 模拟服务和 5512 独立浏览器，未覆盖 Vite 本地网关与数据服务默认代理端口 5181。B01 发送了一条合成的 address 词义问题，页面显示了非预期回答，5511 记录为空，脚本等待预期文本超时退出（包装器退出 1）。无法确认回答来源，也无法排除本机网关向真实模型代发或访问本机服务。未查阅本机账户、服务日志或私人库来追溯。首轮结果作废，保留 first-walk/、walk.log 和 B01-zz-error.png。未将此回答作为真实模型或模拟服务验证结果。

修正后的 run-walk.mjs 将网关与数据端口设为 5519/5518，前置中间件阻止网关、数据、外部 AI 转发，只开放明确的 5511 模拟路由，Node 连接限制为 5510–5512，每次使用新临时浏览器配置。两轮隔离走查包装器均退出 0，以结果 JSON 的每项断言为准。只清理本窗口启动的进程，复查 5510–5512 无监听。未进行授权真实模型评测，教学质量和真实模型判题未验证。各窗口并行修改，本报告不构成独立验收、合并或发布结论。
