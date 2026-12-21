# Personal Agent 第四轮界面侧授权专项联调报告（DeepSeek · 窗口 A）

> 对应 `docs/requests/personal-agent/REWORK-4.md`、核心报告 `docs/reports/personal-agent-rework4-Antigravity.md`（2026-12-21 12:37:20 落盘）与第三轮复验 `docs/reports/personal-agent-retest3-Codex.md`。本窗口负责窗口 A：隔离环境准备、UI 冻结、第四轮授权/取消专项走查 W9、旧 W8 与 `scope.config.mjs` 原样复跑、界面文案清洗、最终三条命令与汇总。

## 一、范围与边界

- 仅改动 `src/components/agent/toolEvents.ts` 与 `src/components/agent/toolEvents.test.ts`（仅新增第四轮拒绝/澄清原因的自然中文显示清洗与对应单测），以及自己的证据目录 `docs/reports/personal-agent-rework4-DeepSeek/`、`docs/reports/personal-agent-rework4-DeepSeek-A.md`、汇总文件；未修改核心 `src/lib/**`、页面组件、旧报告/旧脚本/旧证据、依赖、打包配置或 Git 状态（未做 add/commit/reset/checkout/stash）。
- 专项走查全部使用合成数据、本机模拟模型端点、隔离无头 Chromium 与独立浏览器上下文；未使用真实模型、真实用户库、真实密钥或已安装桌面壳。
- 证据目录：`docs/reports/personal-agent-rework4-DeepSeek/A/`（`results-walk9.json`、`results-walk8.json`、`W9-*.png`、`W8-*.png`、`walk9.log`、`walk8.log`、`scope.log`、`check.log`、`test.log`、`build.log`、`toolEvents-test.log`、`smoke.log`、`scripts/`）。

## 二、环境准备与端口隔离

| 项目 | 值 |
|---|---|
| Vite | `127.0.0.1:5411`（`--mode development --strictPort --host 127.0.0.1`） |
| 模拟模型端点 | `127.0.0.1:6111` |
| CDP | `127.0.0.1:9441`，无头 Chromium `%LOCALAPPDATA%\ms-playwright\chromium-1248\chrome-win64\chrome.exe`，profile `%TEMP%\lo-agent-deepseek-r4\a\profile` |
| 关闭的本地数据/网关端口 | `LO_DATA_PORT=6211`、`LO_GATEWAY_PORT=6212` |
| 日志/临时文件 | `%TEMP%\lo-agent-deepseek-r4\a\`（独立，不动其他窗口与第三轮证据） |
| 冒烟 | 课堂页加载成功：`#/lessons/<id>`、标题 Learning OS、`.companion` 与 `[data-companion-input]` 均存在（`smoke.log`） |

脚本准备：将 `docs/reports/personal-agent-retest3-Codex/extra/walk/` 的脚本与 `fake-ai.mjs` 复制到 `A/scripts/`，仅把端口改为本窗口（Vite 5411、fake-AI 6111、CDP 9441），并把日志/profile 指向 `%TEMP%\lo-agent-deepseek-r4\a\`。`walk8-scope.mjs` 的断言与第三轮完全一致（除端口 URL 外逐字相同）；在本窗口脚本副本的 `fake-ai.mjs` 中为 W9 新增了第四轮模拟分支（分句变体、纯课程名续答、旧澄清续发、慢速在途写入）与请求正文布尔记录 `hasHostWriteSuccess` / `hasHostFailure`，并保留原 `hasMathBMarker` 语义。

## 三、UI 冻结与文案清洗

- 核心第四轮新增/调整了 7 条拒绝/取消类文案与 2 条待确认澄清类文案（详见 `personal-agent-rework4-Antigravity.md` 第三节）。核对 `toolEvents.ts`：这些文案均能命中既有 `REJECTED_RE` / `CLARIFY_RE` 分类，不会误生成成功卡或改变权限语义。
- 为避免界面直接显示「宿主已拦截本次写入并保留原状」等技术化长句，在 `failureNoticeText` 中仅为第四轮新原因增加显示清洗映射（不改分类正则、不在前端判权、不加弹窗/选择器）：
  - 取消待确认操作 → 「已按你的要求取消这次待确认的保存，本次没有写入。」
  - 取消待确认跨课程检索 → 「已按你的要求取消待确认的跨课程检索，本次没有读取或发送其他课程内容。」
  - 取消保存到某课程 → 「已按你的要求取消保存到「课程」，本次没有写入。」
  - 多课程对照未明确 → 「还没确认要对照哪一门课（课程列表），本次没有读取或发送其他课程内容。」（仍为「需要确认」）
  - 换话题/未确认对照 → 「这次提问转向了其他内容，没有确认对照该课程，未读取或发送该课程内容。」
  - 未检测到有效确认 → 「没有识别到明确的确认或新请求，之前的待确认操作已失效，本次没有执行。」
  - 所选课程不在待确认范围（写入/跨课外发） → 对应自然中文且保持「未执行」。
- `src/components/agent/toolEvents.test.ts` 新增 1 个用例覆盖上述 8 条新文案的分类与清洗文本；`npx vitest run src/components/agent/toolEvents.test.ts`：1 个文件 **9/9 通过**（`toolEvents-test.log`，12:37:49）。
- 完成上述修改后立即写入 `docs/reports/personal-agent-rework4-DeepSeek/STATUS.md`：`ui-frozen: yes`、timestamp `2026-12-21 12:37:55`，早于之后所有最终走查与命令。

## 四、W9 第四轮授权/取消专项走查（44/44）

`A/scripts/walk9-authz-r4.mjs` 使用 1280×800 无头 Chromium、合成高数/数学分析课程与多课程联考、本机模拟模型，全部断言实际模型请求正文的布尔标记（`hasMathBMarker`、`hasHostWriteSuccess`、`hasHostFailure`）、实际 IndexedDB 记录增量、成功卡与待澄清 metadata 状态；`results-walk9.json` 全部 `pass: true`，共 17 张截图。

1. **跨课对象绑定（负例 7 组 × 2 项 = 14 项）**
   - 覆盖「数学分析明天考试。帮我对比高数讲义里的导数和微分。」（句号）、逗号变体、「数学分析的作业写完了，帮我区分高数里的连续和可导。」，以及交换背景陈述与请求分句顺序的 4 个变体（`对比/区分` 在前，句号/逗号/背景在后）。
   - 每组都由模拟模型故意误发 `search(courseName=数学分析（合成）)`。断言：所有模型请求正文 `hasMathBMarker` 均为 false、无写入成功结果、无跨课来源；`flashcards/knowledgeNotes/questionBank/examSheets/articleSummaries` 数量与课堂笔记签名零增量；无成功卡、无弹窗、无新待澄清；界面显示未执行失败轨迹。
2. **明确跨课比较正例（3 项）**
   - 「帮我比较数学分析讲义和本讲对极限的定义。」：真实模型请求标记 `[false, true]`（首个请求无外课私有标记，授权检索后才出现）；来源为「跨课引用」并含数学分析（合成）；零持久化写入、无成功卡、无待澄清、无弹窗。
3. **多课程联考文字取消（14 项）**
   - 先正常解释差商极限（公式渲染 2 个，零写入，无成功卡，无待澄清）。
   - 输入「把刚才那段存成笔记」：真实进入 `save_note / course_disambiguation` 待澄清（允许两门联考课程），笔记数仍为 0，无新成功卡，界面「需要确认」。
   - 输入「先取消。数学分析明天考试。」（模拟模型仍误发 `save_note(courseName=数学分析（合成）)`）：笔记数 0→0 且全表零增量，无成功卡，旧待澄清 metadata 清除，界面显示清洗后的未执行文案；该轮 2 次真实模型请求 `hasHostWriteSuccess` 均为 false。
   - 下一轮「好的，继续吧。」模拟模型再次误发旧目标 `save_note`：仍被拒绝、笔记不动、无成功卡、待澄清保持清除；继续请求正文无写入成功标记。
   - 随后新的明确请求「把刚才那段保存成学习笔记，存到数学分析（合成）」：仅数学分析新增 1 篇笔记（高数 0），显示「打开笔记」成功卡，无残留拒绝/弹窗，真实后续模型请求出现写入成功结果（`hasHostWriteSuccess=true`）；之后正常答疑继续工作。
4. **停止按钮路径（11 项）**
   - 多课程联考先进入「目标课程澄清」且笔记数为 0；随后发送慢速在途写入「把刚才那段保存成学习笔记，存到数学分析（合成），慢一点。」（模拟模型延迟 3s 才回工具控制块），在请求已到达模型但未返回时点击「停止」。
   - 停止后：在途/中止请求 `hasHostWriteSuccess=false`，笔记不增、无成功卡、无「已保存」助手消息；旧待澄清被清除；界面保留原问题并显示「未收到回复 / 重新发送 / 撤回修改」，无弹窗。
   - 下一轮「好的，继续吧。」模拟模型误发旧目标：仍不写入、无成功卡、无待澄清、无写入成功标记；之后正常答疑可用。
   - 正例：重新进入目标课程澄清后直接回复课程名「数学分析」，模拟模型发出 `save_note(courseName=数学分析（合成）)`：真实新增 1 篇归属数学分析的笔记，展示可打开结果卡，无拒绝提示/弹窗，待澄清清除，真实模型请求出现写入成功结果（`[false, true]`）。
5. **全程**：三页无未捕获异常、无 `[role="dialog"]` 权限弹窗或固定任务选择器。

> 说明：多课程联考的作用域同时包含高数与数学分析，因此联考页的检索证据本身就会合法包含数学分析资料（W9 正常解释日志 `hasMathBMarker=true`）。因此我们在联考的文字取消/停止场景中，用真实请求正文的写入成功结果标记 `hasHostWriteSuccess`、失败/拒绝标记 `hasHostFailure`，结合数据库零增量、成功卡与待澄清 metadata 清除来断言“不含未授权写入结果”，而不是要求 `hasMathBMarker=false`。

## 五、旧证据复跑（原样断言）

| 对象 | 实测 | 证据 |
|---|---|---|
| 第三轮 W8（`A/scripts/walk8-scope.mjs`，除端口外与 `docs/reports/personal-agent-retest3-Codex/extra/walk/walk8-scope.mjs` 一致） | **3/3 通过**：不发送数学分析资料 `[false,false,false,false]`；澄清前后数量不变 `0`；用户取消后不新增笔记 `{"before":0,"after":0}` | `A/results-walk8.json`、`A/walk8.log`、`A/W8-01-contrast.png`、`A/W8-02-cancel.png` |
| `docs/reports/personal-agent-retest3-Codex/scope.config.mjs`（只读运行，不改断言） | **13/13 通过**，1.52s（原第三轮 9/13 的 4 项失败已全部通过） | `A/scope.log` |

## 六、三条仓库命令（UI 冻结后、最终代码）

在仓库根目录执行（2026-12-21，UI 冻结后；源码无后续改动）：

| 命令 | 退出码 | 实测输出摘要 |
|---|---|---|
| `npm run check` | 0 | `svelte-check found 0 errors and 0 warnings`（`A/check.log`） |
| `npm test` | 0 | `Test Files 169 passed (169)`，`Tests 1304 passed (1304)`，`Duration 28.84s`（`A/test.log`） |
| `npm run build` | 0 | `616 modules transformed.`，`built in 8.57s`；保留既有提示：`pronunciada-module.wasm` 运行时解析、`Module "module" externalized`、`english-coach/store.ts` 动态/静态混合导入提示、`pdf` 414.89 kB 与 `index` 448.23 kB 超 400 kB 分块告警（`A/build.log`）；未修改打包配置或依赖 |

## 七、未做与限制

- 未运行 W1–W7（由窗口 B/C 复跑并各自落报告）；未修改核心、Codex 验收材料、旧报告/旧脚本/旧断言；未改 UI 布局或新增交互。
- 模拟模型只证明“模型给出结构合法但与用户意图不符的工具调用时宿主拦截、真实记录零增量、界面不显示成功卡与待澄清状态正确”的链路，不代表真实模型的误调用频率或自然语言理解能力；未验证安装版 Tauri/WebView2、真实用户库或真实模型。
- 本窗口结束后已停止自己启动的 Vite、fake-AI、Chromium 并释放 5411/6111/9441；临时目录保留 `%TEMP%\lo-agent-deepseek-r4\a\` 以便复核。
