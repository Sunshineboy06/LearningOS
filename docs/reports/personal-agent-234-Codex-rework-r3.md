# LearningOS Personal Agent R3 返工报告（Codex）

- **仅新增回归测试，无产品逻辑改动**。新增 10 项，B3 八项、F6 两项。未复现新的 Coach 缺陷。
- 基线 HEAD 为 `8fe2fd8081bf82f61f46c6bfea8be2220d933397`，工作区为 `C:\Users\21715\Desktop\learningosNext`，main 领先 10 个提交。已有未提交修改。见 [baseline.txt](./personal-agent-234-Codex-rework-r3/baseline.txt) 和 [diff-stat.txt](./personal-agent-234-Codex-rework-r3/diff-stat.txt)。
- 工作树指纹只核验本窗口范围。R3 独立快照的总指纹为 `ac5d26c42125c0b97136f5c045ccad6fd08257f98f982330746f3e364250fc0c`，本窗口 16 个既有文件逐个 SHA-256 与该快照一致。见 r3-compare.csv。before.csv 的 SHA-256 为 `7A3A0E768905CA6F2DA42AA5A0E274D98F26A8015E4AC05057C7817A9BA9B13F`。未推断并行窗口的其他文件保持不变。
- 源码仅新增 [src/lib/english-coach/rework-r3.test.ts](../../src/lib/english-coach/rework-r3.test.ts)。其余写入为本报告、同名证据目录与指定交接文件。未修改既有测试、产品实现、契约、UI、Agent、词典、包配置或原验收目录。未执行 Git 写操作或依赖变更。
- 本轮使用合成会话、测试数据库及 fetch stub。没有启动浏览器、Vite 开发服务器、模型网关或真实评测。未读取 .env、真实密钥、账户和私人学习数据。npm 离线运行，NODE_OPTIONS 预载证据目录 offline.cjs，拦截 .env 文件读取和非回环 TCP 连接。

## 1. 逐项修复与验收探针对照

下表“修前”指 R3 独立结论或新增前已有覆盖，“修后”指同一产品逻辑上的开发自测。未修改既有探针断言。

| 编号/探针 | 修前 | 修后 | 证据 |
|---|---|---|---|
| B3 末段与首尾裁剪 | R3 末段探针通过 | 1/1。初始材料与工具回传均精确匹配块 1、2，拒绝仅取块 3，范围不变 | r3.log |
| B3 否定顺序 | R3 首段否定探针通过 | 3/3。每例三次请求，首段越界被拒，合法读取和出题均成功 | r3.log |
| B3 改写 | R2-AUDIT-B3-MATERIAL 已转绿 | 1/1。两包均无首尾标记，二次请求 baseMaterial 仅含已听两段 | r3.log |
| B3 直接出题 | R2-AUDIT-B3-QUIZ-API 已转绿 | 1/1。合法与覆盖全篇各发一包，左右无交集均零请求，保留原题组 | r3.log |
| B3 播放控制 | R2-AUDIT-B3-CONTROL-PLAYBACK 已转绿 | 1/1。范围内缩放指令和单句重播不改授权，越界播放及重播被拒，真实播放事件可扩展 | r3.log |
| B3 同材料切换和旧证据 | 既有 API 切换回归通过 | 1/1。先证明旧提示含首段，再经工具同模式、新模式、按任务恢复。旧提示和提交失效，四包无首尾标记 | r3.log |
| F6 待判与身份 | R2-AUDIT-F6-PENDING 已转绿 | 1/1。拒绝与待判混合批次不降级，重载两张同题号历史卡，拒绝旧题组、错材料、歧义和重复重试，最终一次尝试、分母一 | r3.log |
| F6 真拒绝 | 既有拒绝语义 | 1/1。纯拒绝保留 ok=false、原因和 invalid-action，不生成卡片 | r3.log |
| 既有探针选跑 | R3 报告已通过 | ADV-A1 至 A5 共 6 项、R2 B3/F6 共 7 项、R3 B3 两项全部通过 | probes.log 及四份结果 JSON |

### 新增测试名称

- `R3 B3 > clips a full read and rejects a tail-only read after a last-paragraph mention`
- `R3 B3 > blocks the first paragraph but permits a scoped read and quiz (前置)`
- `R3 B3 > blocks the first paragraph but permits a scoped read and quiz (中置)`
- `R3 B3 > blocks the first paragraph but permits a scoped read and quiz (后置)`
- `R3 B3 > sends only the two played paragraphs in the rewrite request`
- `R3 B3 > intersects direct quiz ranges and rejects disjoint ranges without replacing the quiz`
- `R3 B3 > keeps model play and replay inside scope until actual playback expands it`
- `R3 B3 > carries scope across same-mode, new-mode and resume tools without reviving old evidence`
- `R3 F6 > persists pending feedback alongside a rejection and retries only the bound q-1 once`
- `R3 F6 > keeps an entirely rejected tool batch distinct from a stored pending attempt`

## 2. 命令精确结果

日志路径均相对 [docs/reports/personal-agent-234-Codex-rework-r3/](./personal-agent-234-Codex-rework-r3/)，退出码另存同名 .exit。设置 VITEST_MIN_FORKS=1、VITEST_MAX_FORKS=3。$d 表示该证据目录，$outDir 为 outdir.txt 中的独立临时目录。

| 命令 | 退出码 | 文件与结果 | 日志 |
|---|---:|---|---|
| `npm run check` | 0 | 0 错误、0 警告，工具未输出文件总数 | [check.log](./personal-agent-234-Codex-rework-r3/check.log) |
| `npm test` | 1 | 179/180 文件通过，1663/1664 测试通过，153.92 秒。Coach 内核 5 文件 46/46，含 rework-a1-a5.test.ts 10/10 | [test.log](./personal-agent-234-Codex-rework-r3/test.log) |
| `npm run build -- --outDir "$outDir"` | 0 | 630 模块、780 个输出文件，32.37 秒 | [build.log](./personal-agent-234-Codex-rework-r3/build.log) |
| `npm test -- src/lib/english-coach/rework-r3.test.ts --reporter=verbose` | 0 | 1 文件、10/10，3.91 秒 | [r3.log](./personal-agent-234-Codex-rework-r3/r3.log) |
| `node node_modules/vitest/vitest.mjs run --config "$d/probe.config.mjs" -t 'R[23]-(AUDIT-)?(B3\|F6)\|ADV-A[1-5]-' --reporter=verbose` | 0 | 4 文件、选中 15/15，另 25 项未选，4.60 秒 | [probes.log](./personal-agent-234-Codex-rework-r3/probes.log) |
| `npm test -- scripts/build-dict.test.mjs -t "cleans dangling English-definition"` | 1 | 1 文件、1 失败，另 19 项未选，2.63 秒 | [dict-recheck.log](./personal-agent-234-Codex-rework-r3/dict-recheck.log) |

隔离输出为 `C:\Users\21715\AppData\Local\Temp\learningos-coach-r3-74d4b925e7ec4ddf870b8c52b3b9e9c6`。Vite 提示发音模块 WASM 路径留待运行时解析、module 外部化、项目外目录不自动清空及部分压缩分块超过 400 kB。未写入共享 dist。

## 3. 跨窗口接口与请求

[R3-COACH-HANDOFF.md](../requests/personal-agent-234/R3-COACH-HANDOFF.md) 已列出 5 条 B4 转述与委托对照、3 条 B2 否定课程与语序用例，供 Antigravity 补测。未变更契约，无 Coach UI 接口请求。

全测唯一失败位于 scripts/build-dict.test.mjs:158。第二个释义期望 `resisting weight or pressure`，实际为 `weight or pressure`。单测复跑也失败。已在交接文件请求 ZCode 核对，没有改动词典代码或断言。

## 4. 未完成项、风险与未验证项

- 全仓测试未全绿。独占范围外的词典问题待对应窗口处理。测试期间多人并行工作，全仓结果只代表该次运行。
- B01–B10 的 45/45 是 R3 独立报告已有记录。本轮按 mock/fetch stub 限制未重跑浏览器走查，没有真实模型评测或教学质量结论。复跑的 15 项探针来自重定向输出路径的副本，不替代独立验收。
- 收尾 HEAD 未变。before.csv、after.csv 与 delta.csv 核对结果仅新增一个测试文件。合并与发布由协调者和独立验收决定。

