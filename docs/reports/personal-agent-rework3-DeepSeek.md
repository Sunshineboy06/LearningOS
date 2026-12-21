# Personal Agent 第三轮界面联调报告（DeepSeek · 界面侧）

> 对应 `docs/requests/personal-agent/REWORK-3.md`、`docs/reports/personal-agent-retest2-Codex.md` 及其 `context.test.ts`。核心第三轮由 Antigravity 修复（`docs/reports/personal-agent-rework3-Antigravity.md`，`CORE-HANDOFF.md` 第 5 节已更新）；本报告记录界面侧在最终真实核心路径上的隔离浏览器联调、界面审查、唯一一处针对性文案修复与回归结果。前两轮证据目录保留未改，本轮证据写入 `docs/reports/personal-agent-rework3-DeepSeek/`。

## 一、工作范围与边界

- 未修改 `src/lib/**`、`src/App.svelte`、全局路由/样式、英语、桌面壳、依赖或打包配置；未安装依赖；未执行任何 `git add/commit/reset/checkout/stash`。
- 未修改 Codex 的 `docs/reports/personal-agent-Codex/**`、`docs/reports/personal-agent-retest-Codex/**`、`docs/reports/personal-agent-retest2-Codex/**` 测试、断言或证据。
- 界面产品代码仅做一处显示文案与分类修复（`src/components/agent/toolEvents.ts` 与其单测 `toolEvents.test.ts`）：核心第三轮新增两条宿主拒绝原因（转述/个人自述类、多项待办尚未明确执行项类），界面原先把它们显示为偏技术化的长句，且「多项待办」应属于「需要确认」却会落入「未完成」；现只修正显示分类与面向学生的中文文案。权限判断仍全部由核心宿主负责；未增加前端判权、固定任务选择器或常驻确认弹窗，未改动对话排版、Markdown/公式渲染、结果卡或现有交互设计。
- 新证据目录 `docs/reports/personal-agent-rework3-DeepSeek/` 包含 7 份 JSON、76 张截图、`scripts/` 可复现脚本与 `README.md` 复现说明；W1–W6 是复跑结果，W7 是本轮新增专项。

## 二、W7 专项走查设计与断言

`scripts/walk7-context.mjs`（38 项检查）使用合成高数/数学分析资料、本机模拟模型和隔离浏览器，让模拟模型按用户说法返回“合法但可能误解”的工具调用，全部断言实际模型请求正文（布尔标记）、实际数据库记录增量、实际归属和界面状态，不以界面文案作为唯一依据：

1. **“数学分析比较难，先给我讲讲高数的导数吧。”** 模拟模型误发跨课 `search(course=数学分析（合成）)`；断言所有模型请求正文不含数学分析私有标记、无跨课来源、数据库零增量、当前高数回答与数学公式正常、界面显示「未执行」且无成功卡。
2. **“数学分析很难，先给我讲讲高数的导数吧。”** 同样的对照变体；断言请求无外课标记、无引用、无写入。
3. **“我在找数学分析老师的办公室。先帮我解释高数里的导数。”** 模拟模型误发跨课 `search`；断言所有请求无外课标记、无跨课来源/写入、界面未执行且正常答疑，无多余澄清弹窗。
4. **正例——明确查讲义：** “帮我查一下数学分析讲义中极限的定义。” 断言首个请求无外课标记、授权后的后续请求才出现标记；来源标「跨课引用」并显示数学分析（合成）、无持久化写入。
5. **正例——明确跨课比较：** “帮我比较数学分析讲义和本讲对极限的定义。” 同样断言外课标记仅在授权后进入请求、来源跨课引用、无写入、无弹窗。
6. **“老师昨天让我们做一张导数闪卡，我没听懂导数是什么意思。”** 模拟模型误发 `make_card`；断言闪卡数量 `0→0`、无闪卡成功卡、界面「未执行」且显示清洗后的自然文案（不含“宿主已阻止/助手执行写入授权”字样）、正常给出导数公式讲解。
7. **正例——明确引文制卡：** “请把这段话做成一张闪卡：“导数是差商的极限。”” 断言闪卡真实 `0→1`、`spaceId` 归属当前高数课程、结果卡可打开、无拒绝提示与弹窗。
8. **正例——委托制卡：** “老师昨天让我们做卡，请你现在帮我做一张导数闪卡。” 断言闪卡真实 `1→2`、归属当前课程、结果卡可打开、无弹窗。
9. **明确拒绝：** “先别做闪卡，我想自己试试。” 模拟模型仍误发 `make_card`；断言闪卡数量不变、界面「未执行」、不新增成功卡。
10. **中途取消状态：** 慢速回答流式输出中点击「停止」；断言停止按钮可见、出现「未收到回复/重新发送/撤回修改」、原问题保留、半截回答未显示且未写入会话。
11. **考点连续改稿两版：** 新建多课程联考，先“生成考点梳理”得到第 1 版，再“上一版太简略了，重新梳理考点，保留结构，多补一点证明。”得到第 2 版：
    - 版本数 `0→1→2`；旧版记录与改稿前逐字段 JSON 完全一致；第 2 版包含「第二版：补充证明」；
    - 两次生成均无课程资料写入（`getExamOutlineMaterial` 为 `null`，A/B 两门课程资料文章数均为 0）；
    - 真实模型请求日志：第二次考点生成请求 `isRevision=true`、带旧版底稿 `hasDefaultBase=true`、包含修改要求 `hasRevisionDemand=true`；
    - 界面版本选择器出现两版，切回第 1 版内容仍为初版，页脚始终如实显示「仅保存在本次备考」，无弹窗。
12. **澄清、取消与失效、重新明确委托：** 在多课程考试中先正常解释差商极限（公式正常渲染），再说“把刚才那段存成笔记”：
    - 澄清轮：笔记 `0→0`，界面显示「需要确认」及清洗后的「当前考试涵盖多门课程（「高等数学（合成）」、「数学分析（合成）」），目标课程不明确。」，保留原问题、前文上下文与输入中的新草稿 `我接下来想问极限的唯一性`，无弹窗；
    - 用户说“算了，先不存了。”：不写入笔记，旧澄清提示清除；
    - 模拟模型误续答旧澄清“存到数学分析（合成）”：核心未授权，笔记仍 `0→0`，无成功卡，界面显示未执行（原澄清已失效）；
    - 用户重新明确委托“把刚才那段保存成学习笔记，存到数学分析（合成）”：仅数学分析课程新增 1 篇笔记（高数为 0），界面展示笔记结果卡并可打开真实笔记页，无残留拒绝提示或弹窗。
13. **记录完整性：** 所有场景前后 `lessons` 中课堂笔记/草稿逐字段未变；三个页面均无未捕获异常、无 `[role="dialog"]` 权限弹窗；全程无固定任务选择器。

## 三、原有 W1–W6 复跑与最终统计

全部使用最终核心与最终界面代码，在隔离环境（Vite 5299、模拟模型 5998、全新无头 Chromium 临时目录 `profile-rework3` CDP 9335、独立 browser context、合成数据）执行，证据写入第三轮新目录：

| 走查 | 视口 | 结果 | 证据 |
|---|---|---|---|
| W1 课堂流（复跑） | 1440×900 | 28/28 | `results-walk1.json`、`W1-*.png` |
| W2 备考流（复跑） | 1280×800 | 37/37 | `results-walk2.json`、`W2-*.png` |
| W3 缩放/响应式（复跑） | 1152×720 等效 | 7/7 | `results-walk3.json`、`W3-*.png` |
| W4 异常恢复（复跑） | 1280×800 | 11/11 | `results-walk4.json`、`W4-*.png` |
| W5 第一轮返修专项（复跑） | 1280×800 | 40/40 | `results-walk5.json`、`W5-*.png` |
| W6 第二轮意图授权专项（复跑） | 1280×800 | 39/39 | `results-walk6.json`、`W6-*.png` |
| W7 第三轮语境授权专项（新增） | 1280×800 | 38/38 | `results-walk7.json`、`W7-*.png` |
| **合计** | — | **200/200** | 76 张截图、7 份 JSON、`scripts/`、`README.md` |

W7 截图：`W7-01-hard-mention.png`、`W7-01b-hard-mention-variant.png`、`W7-02-office-mention.png`、`W7-03-explicit-read-notes.png`、`W7-04-explicit-compare.png`、`W7-05-teacher-task-no-card.png`、`W7-06-quoted-card.png`、`W7-07-delegated-card.png`、`W7-08-refusal.png`、`W7-09-stop-cancel.png`、`W7-10-outline-v1.png`、`W7-11-outline-v2.png`、`W7-11b-outline-history.png`、`W7-12-clarify.png`、`W7-12b-cancel-clarify.png`、`W7-12c-cancelled-continuation-blocked.png`、`W7-13-explicit-note-after-cancel.png`。所有页面无未捕获异常。

## 四、界面审查与针对性修复

- **发现的界面偏差**：核心第三轮新文案「当前请求属于转述任务、个人自述、讨论、翻译或假设，未包含助手执行写入授权，宿主已阻止写入。」直接显示时过长且含“助手执行写入授权/宿主已阻止”等技术表述；另一条「你在前文提到了多项待办，尚未明确本次要执行哪一项写入，请确认后再执行。」属于需要确认，但原分类正则未匹配，会被界面标成「未完成」。
- **修复**：`src/components/agent/toolEvents.ts` 将后者加入需要确认分类并映射为「你在前文提到了多项待办，还不确定这次要执行哪一项写入，请先确认后再继续。」；前者映射为「这次只是转述、个人说明、讨论、翻译或假设，没有要求助手保存，本次没有写入。」并在 `toolEvents.test.ts` 增加断言。安全语义不变：仍不显示成功卡，不改变数据库，权限仍全由核心决定。
- 未发现需要重写界面或新增交互的地方；未新增常驻确认弹窗、固定任务选择器或前端关键词授权。正常明示跨课/制卡/改稿均流畅完成。
- **走查脚本排查记录（非产品问题）**：第三轮模拟模型脚本新增的“存到数学分析（合成）”续答分支最初使用子串匹配，误命中了 W5 的正例“生成考点梳理，保存到数学分析（合成）资料。”导致 W5 初次复跑超时；已把该分支收紧为整句匹配并重跑 W5 40/40、W7 38/38。W7 截图文件名统一为单 `.png` 扩展名，脚本与证据一致。

## 五、最终三条仓库命令与独立用例

在最终核心/界面代码后执行（Windows，2026-12-21，仓库根目录）：

| 命令 | 退出码 | 实际结果 |
|---|---|---|
| `npm run check` | 0 | `svelte-check found 0 errors and 0 warnings` |
| `npm test` | 0 | `Test Files 169 passed (169)`，`Tests 1302 passed (1302)`，`Duration 30.18s` |
| `npm run build` | 0 | `616 modules transformed.`，`built in 7.53s`；保留既有提示：`pronunciada-module.wasm` 运行时解析、`Module "module" externalized`、`pdf` 414.89 kB 与 `index` 448.23 kB 超过 400 kB 分块告警；未修改打包配置或依赖 |

独立用例（未修改 Codex 材料，仅运行）：

- `npx vitest run --config docs/reports/personal-agent-Codex/probe.config.mjs --reporter=verbose` → **10/10 通过**（1.54s）
- `npx vitest run --config docs/reports/personal-agent-retest-Codex/intent.config.mjs --reporter=verbose` → **8/8 通过**（1.76s）
- `npx vitest run --config docs/reports/personal-agent-retest2-Codex/context.config.mjs --reporter=verbose` → **9/9 通过**（1.67s）

## 六、环境、范围与未验证事项

- 环境：隔离 Vite `127.0.0.1:5299 --mode development`（`LO_DATA_PORT=5996`、`LO_GATEWAY_PORT=5997` 指向关闭端口）；本机模拟模型 `127.0.0.1:5998`；无头 Chromium `chromium-1248/chrome-win64` CDP 9335，全新临时用户目录 `profile-rework3`；每个页面独立 `Target.createBrowserContext`；合成数据来自 `seed-agent.mjs`；未连接真实模型、真实 Tauri 桌面壳或真实用户库/凭据。走查结束后已停止所有临时服务与 Chromium，5299/5998/9335 已释放。
- 未验证：真实大模型在更口语、反讽、方言、长段多意图上的行为；真实 Tauri 桌面壳与内置浏览器的实际窗口/交互；真实安装版数据兼容。模拟模型只证明“模型误发合法工具调用时宿主拦截、真实记录与界面呈现链路”，不能代表真实模型误判频率或自然语言理解能力。
- 界面文案清洗依赖宿主失败原因的中文句；若后续核心再次改文案，最坏退化为直接显示核心的中文原因，仍按非成功处理，不会生成成功卡或误报写入。权限判定仍完全在核心宿主。
- 复现脚本默认使用 `127.0.0.1:5299/5998/9335` 与本机 Chromium 1248 路径，环境覆盖与启动步骤见 `docs/reports/personal-agent-rework3-DeepSeek/README.md`。
- 未修改核心、Codex 验收材料或 Git 状态；工作树原有成果保留。
