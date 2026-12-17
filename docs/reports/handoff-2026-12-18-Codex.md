# 2026-12-18 交接报告 · Codex

[分工与依赖](../tasks/handoff-2026-12-18.md) · [路线图](../tasks/roadmap-2026-12.md)

## P1 指定题目范围

`src/lib/chat-store.ts` 将题号定位结果限制在起始页及紧接的一页，最多 8000 字符（含段落间换行），按完整块保留。超限时在结束标记上附「（题目较长，已截取到第 N 页）」。若首块本身就超过题目预算，保留截取提示，避免拆公式。其他页独立的 BM25 命中仍可作为补充。未更改上轮已验收的题号解析。

`chat-page-context.test.ts` 新增三项。模拟 42 页教材从 3. Methods 到 4. Results，断言系统提示小于 15000 字符、来源仅第 1、2 页且含截取标记。另测跨页累计超过 8000 时排除整段，以及第 3 页开头恰好是下一题时不误报。模拟 streamComplete，未调用真实模型。

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
 Test Files  80 passed (80)
      Tests  757 passed (757)
   Start at  00:14:34
   Duration  12.71s (transform 16.47s, setup 12.85s, collect 59.13s, tests 55.75s, environment 132.11s, prepare 17.71s)

npm run build
✓ 452 modules transformed.
dist/assets/index-D9weADZg.js                                       370.95 kB │ gzip: 123.80 kB
✓ built in 8.08s
```

## 0.1 称呼与问候设置

在设置「通用与账号」最上方增加称呼输入和 AI 问候开关。上限 12 字，保存时去首尾空白，留空不使用代称。用 lo.nickname、lo.greeting.ai 在本机记录，默认开。改称呼或关闭时清理旧问候，未纳入备份。

全新测试源 http://127.0.0.1:58863，1440 和 375 两种宽度分别输入带空格的「小田」、关开关、重载，核对值和状态。再次输入 14 位数字验证只保留 12 位，清空并开启，确认本地值为空。无横向溢出，无 AI 调用。

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
 Test Files  80 passed (80)
      Tests  757 passed (757)
   Start at  00:15:36
   Duration  12.31s (transform 19.37s, setup 13.33s, collect 62.18s, tests 64.01s, environment 131.82s, prepare 18.38s)

npm run build
✓ 453 modules transformed.
dist/assets/index-CvDAYqf3.js                                       370.95 kB │ gzip: 123.80 kB
✓ built in 8.73s
```

## 0.2 首页问候

TodayView 保留天空、日期和重播，按五个时段显示标题，优先读取当日同称呼缓存。无缓存时各时段随机取三条本地句子之一。开场动画期间隐藏问候行，减少动效时无过渡。懒加载 generateGreeting，模块内共享同一次请求，摘要只含本地日期、时段、星期、称呼、最近未考的考试及天数、复习数和最近阅读的标题及页码。沿用现有服务商、轻量模型和硬预算。8 秒取消，失败保留原句。去除换行、引号和表情，最多 60 字，以文本节点显示。同步负责 A1 的首页旧冲刺按钮，有考试计划时直接进入该场备考，否则进入课程总览。A1 其余改动由 DeepSeek 负责。

`src/components/greeting.test.ts` 四项覆盖时段分界、缓存失效、请求复用与清理、开关及预算失败。浏览器复测源 http://127.0.0.1:53325，分别在 1440 和 375 宽度打开首页，核对「夜深了，小田」及去引号和换行后的句子。点击重播，在普通动效下确认问候隐藏并按 Esc 恢复，手机模拟减少动效。切设置再返回，请求数不变。清空称呼、停用、重载，只有时段标题和本地句子。每个隔离上下文只向本地假服务发送 1 次，模型 fake-light、上限 80、温度 0.9。无横向溢出。初次测试清理时测试脚本在空白页读 sessionStorage 报错，限定只对测试源注入后复跑通过。

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
 Test Files  81 passed (81)
      Tests  761 passed (761)
   Start at  00:17:59
   Duration  11.30s (transform 15.05s, setup 10.35s, collect 48.16s, tests 53.90s, environment 123.18s, prepare 16.65s)

npm run build
✓ 456 modules transformed.
dist/assets/index-DqG7UTXe.js                                       373.81 kB │ gzip: 125.29 kB
✓ built in 9.28s
```

## 边界与待核验

- 无新增契约、数据库升级或用户数据迁移。未安装依赖，未操作 Git，未打包。每项三条命令均通过，上面保留结果行。Vite 对按需加载的 PDF 大分块给出提示，首屏入口均在 126.42 kB 内。
- 浏览器使用独立随机端口静态服务、全新 Chromium 上下文，阻止 Service Worker 和外部加载，拦截网关与桌面服务探测。服务端收到的 /gw/ 请求为 0。结束时清空测试源全部站点存储并关闭隔离上下文。完整 npm test 按用户允许仅使用独立假网关夹具。未打开用户桌面程序或数据。
- 第 0 批按交接单第 6 节的已确认说明执行。未替 DeepSeek 确认 0.3、A1、A3、B2。未获确认的示意图不进入正式实现。

## 静态示意图，等待用户确认

- [A2](../design/mockups/A2.html) 保留复习入口，去掉打卡统计。[A4](../design/mockups/A4.html) 侧栏收拢，转换格式移到导入区。
- [B1](../design/mockups/B1.html) 首页主行动与三条次要事项。[B3](../design/mockups/B3.html) 英语读、词、练。[B4](../design/mockups/B4.html) 足迹成长。[B5](../design/mockups/B5.html) 设置四组。[B6](../design/mockups/B6.html) 学习和 AI 统计分别归入成长和设置。
- [C1](../design/mockups/C1.html) 选学习方向，[C2](../design/mockups/C2.html) 配置或跳过 AI，[C3](../design/mockups/C3.html) 回访状态。拟用 lo.onboarding 保存在本机。

在新源 http://127.0.0.1:57757 分别以 1440、375 宽度加载十个独立 HTML，展开折叠区后各页文档宽度均等于视口宽度。AI 和网关请求均为 0，已清理测试源。此处只检查示意图，未验收正式交互。D 批与 L4 按交接顺序留待前置项结束。路线图 0.3 的旧状态按交接单第 6 节同步为已确认待做。

## DeepSeek 交回后的联合检查

收到 [DeepSeek 报告](handoff-2026-12-18-DeepSeek.md)，同步 0.3、A1、A3 为已完成，待核验。两个问答面板已交还。DeepSeek 改动的 batchSafety.test.ts 超出原定同名测试范围。检查确认 Guide 仍覆盖按需、隐藏、回放，旧考试迁移用例已移到 ExamPrepView.test.ts，覆盖确认前不迁移、候选变化需再次确认。保留此次调整，不扩大后续分工。

[B2 示意图](../design/mockups/B2.html) 待确认。在新源 http://127.0.0.1:59744 的 1440 和 375 宽度分别点击资料、知识与练习、课堂，选中状态正确，无横向溢出，无 AI 或网关请求，已清理测试源。未重复执行 DeepSeek 的全部正式页面手测。

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
 Test Files  87 passed (87)
      Tests  781 passed (781)
   Start at  00:46:32
   Duration  9.84s (transform 11.73s, setup 9.79s, collect 40.46s, tests 45.05s, environment 116.83s, prepare 16.49s)

npm run build
✓ 461 modules transformed.
dist/assets/index-DAJFh95G.js                                     373.92 kB │ gzip: 125.33 kB
✓ built in 5.57s
```

## 可直接转发给 DeepSeek（首次分工原文，进度以上方为准）

请先读 AGENTS.md、docs/tasks/handoff-2026-12-18.md、docs/tasks/roadmap-2026-12.md 和 docs/design/product-review-2026-12.md。按 0.3 → A1 → A3 → B2 的顺序负责问答开场白、考试入口合一、按需引导和课程三分页。只改交接单第 1 节这四行列出的文件、同目录同名测试及 docs/reports/handoff-2026-12-18-DeepSeek.md。0.3 直接读 lo.nickname，完成后明确交还两个面板。A1 共用表单放在 src/components/exam/QuickExamForm.svelte。首页旧冲刺入口、App 路由、课程资料导入区、首页任务和足迹记忆归 Codex。不要改 src/lib、公共契约或路线图。

0.3 和 A1 已确认，A3 无需示意图。B2 先做 docs/design/mockups/B2.html，告知用户路径，等确认再实现。每项用全新测试源在 1440 和 375 宽度实际点击，拦截网关和外部请求，只用本地假 AI，测后清空测试源。禁止访问真实 /gw/、碰桌面数据、关用户程序、装依赖、动 Git 或打包。完整 npm test 中独立假网关夹具已获用户允许。每项跑 npm run check 零错误零警告、npm test、npm run build，首屏 gzip 不超过 126.42 kB。与 Codex 错开构建，每项回传结果给 Codex 更新路线图。每批在你的报告里记录改动、未做项及原因、契约、命令原样结果、实测步骤和已知问题。全程中文。

## A2

移除首页学习概览、书架统计面板、阅读目标与访问排行，保留底层统计。批量编辑误删相邻内容后，对照上次构建恢复书架、语音和回收站等区域并修复样式。实点书架筛选、首页和书架复习、阅读与朗读及回收站分类。未下载或试听语音。

隔离测试源 http://127.0.0.1:58510，1440、375 均通过。

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
 Test Files  87 passed (87)
      Tests  781 passed (781)
   Start at  00:54:31
   Duration  9.79s (transform 12.42s, setup 9.15s, collect 41.40s, tests 45.34s, environment 105.48s, prepare 15.28s)

npm run build
✓ 461 modules transformed.
dist/assets/index-dzEwaJAq.js                                     370.48 kB │ gzip: 124.15 kB
✓ built in 5.41s
```

## A4

侧栏和手机工具只留检索，书架和课程资料增加转换链接。实点书架转换、Ctrl+K 核对背单词命令、新建临时课程后从学习资料进入转换页。

隔离测试源 http://127.0.0.1:62367，1440、375 均通过。

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
 Test Files  87 passed (87)
      Tests  781 passed (781)
   Start at  00:55:26
   Duration  9.63s (transform 11.52s, setup 10.09s, collect 38.38s, tests 44.52s, environment 106.26s, prepare 15.27s)

npm run build
✓ 461 modules transformed.
dist/assets/index-DuYa7ryr.js                                     370.35 kB │ gzip: 124.11 kB
✓ built in 5.38s
```

## B1

天空下一个主行动，优先 14 天内最近考试、复习、未完成材料、导入。次要事项含卡点、任务，最多三项，保留缺原件修复。双宽度点击首页主按钮、新建课程与近期考试，再从首页继续备考。全新源有内置示例文章，未实测删空全部资料。

隔离测试源 http://127.0.0.1:56641，1440、375 均通过。

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
 Test Files  87 passed (87)
      Tests  781 passed (781)
   Start at  00:56:43
   Duration  9.89s (transform 10.88s, setup 9.84s, collect 37.92s, tests 41.79s, environment 112.19s, prepare 16.93s)

npm run build
✓ 461 modules transformed.
dist/assets/index-mqeGqaqy.js                                     361.30 kB │ gzip: 120.77 kB
✓ built in 5.64s
```

## B3

英语按读、词、练组织，保留原网址。书架仅展示英文阅读，导入区引导转到课程，未更改旧资料归属。实点发现、词、背单词、练、读、书架，确认练有表达库及两个导入选择器已移除。

隔离测试源 http://127.0.0.1:61424，1440、375 均通过。

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
 Test Files  87 passed (87)
      Tests  781 passed (781)
   Start at  00:58:04
   Duration  10.32s (transform 13.31s, setup 11.17s, collect 43.49s, tests 50.49s, environment 122.13s, prepare 17.17s)

npm run build
✓ 461 modules transformed.
dist/assets/index-B-5thkmy.js                                     362.12 kB │ gzip: 121.01 kB
✓ built in 5.63s
```

## B4

足迹归为问题、知识库、成长。成长内切换洞察、学习记忆、时间线。新建测试课并打开旧 memory 链接，核验按该课程筛选，逐一切换时间线和三分页。统计由 B6 接入。

隔离测试源 http://127.0.0.1:50932，1440、375 均通过。

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
 Test Files  87 passed (87)
      Tests  781 passed (781)
   Start at  00:59:25
   Duration  9.82s (transform 12.26s, setup 10.47s, collect 42.09s, tests 45.35s, environment 112.99s, prepare 17.19s)

npm run build
✓ 461 modules transformed.
dist/assets/index-DvVn-Hfh.js                                     361.62 kB │ gzip: 120.90 kB
✓ built in 5.64s
```
