# polish-P1 双浏览器体验走查

2026 年 11 月 20 日。Chrome 157.0.8103.40、Edge 158.0.4370.26。使用独立浏览器配置和 Vite 生产预览，通过应用入口走查。AI 请求送到本机假上游，使用 `test-key` 和用于触发 401 的 `invalid-test-key`。账号界面使用应用自带的内存账号夹具。开始时工作区的 HEAD 为 `02ebb52`，修复后与协作期间已落盘的代码一起构建。共修复三项核心 P1。未发现 P0，界面问题见下方清单。

首屏入口 JS 的 zlib level 6 gzip 为 **83,358 B**，基线为 83,119 B，距 85,000 B 上限还有 1,642 B。[最终构建测量](../../scripts/.cache/polish-P1/run-TGBKpq/results.json)

## 已修复

| 严重度和位置 | 复现与修复前 | 修复后与测试 |
| --- | --- | --- |
| **P1 · 文本文件乱码被保存** · `src/lib/import/index.ts` | 把西欧单字节编码的 `Français` 存为 TXT，从书架选择文件。Chrome、Edge 均直接打开正文 `Fran�ais`，书架新增损坏文章。 | TXT、MD、HTML 严格解码，UTF-8 与带 BOM 的 UTF-16 保持可读。无法识别的文件提示用文本编辑器另存为 UTF-8，书架保留原状态。Vitest 覆盖三种扩展名、UTF-16 大小端、二进制误命名和无写入。老式 CR 换行也保留段落，普通换行仍在同段内合并。[修复前](../../scripts/.cache/polish-P1/run-NBVxyQ/chrome-X03-encoding.png) · [修复后](../../scripts/.cache/polish-P1/run-Gj181M/chrome-X03-encoding.png) · [测试](../../src/lib/import/import.test.ts) |
| **P1 · 错填 AI 地址后产生同源请求** · `src/lib/ai.ts` | 设置的地址填 `mistyped-provider/v1`，输入假密钥，点「测试连接」。两款浏览器均请求了同源的 `/mistyped-provider/v1/chat/completions`，并显示 HTTP 404。 | 请求前校验完整 HTTP/HTTPS Base URL。无效地址直接给修正提示，浏览器不发请求。Vitest 同时覆盖测试连接和语境释义入口，以及相对地址、无协议、其他协议、内嵌凭据、查询和片段。已有本机转发、正常连接、401 和取消继续通过浏览器测试。[修复前](../../scripts/.cache/polish-P1/run-NBVxyQ/chrome-X11-bad-url.png) · [修复后](../../scripts/.cache/polish-P1/run-Gj181M/chrome-X11-bad-url.png) · [测试](../../src/lib/ai.test.ts) |
| **P1 · 默认朗读可选到在线音色** · `src/lib/tts.ts` | 在包含在线自然音色的 Edge 打开文章朗读，或保存一个在线英文音色后试听。原实现按自然音色优先，未读取浏览器的 `localService` 标记。采用这种音色时，正文可能被交给浏览器的外部语音服务。 | 设置、单词发音和文章朗读统一使用 `localService` 为真的英语音色。本机自然音色仍优先。用真实列表和拦截到的 `speak` 参数确认，旧版两端各选中已保存的在线音色，新版均回落到本机的 Microsoft David。只有在线音色时阅读页提示添加本机语音。Vitest 另覆盖音色延迟就绪。[修复前 Edge](../../scripts/.cache/polish-P1/run-dxIbDA/edge-X20-voice-selection.png) · [修复后 Edge](../../scripts/.cache/polish-P1/run-TGBKpq/edge-X20-voice-selection.png) · [无本机音色提示](../../scripts/.cache/polish-P1/run-E3Cm28/edge-X21-no-local-voice.png) · [测试](../../src/lib/tts.test.ts) |

导入与 AI 的首轮新增回归中，13 项在原实现上失败，既有 33 项通过。浏览器原本可以读取这个带 BOM 的 UTF-16 样本，新实现保留了该行为，并显式处理两种字节序。无法识别的旧编码会提示另存。朗读修复前聚焦测试 7 项中有 3 项失败，包括已扩充断言的音色列表测试。

## 给 Antigravity 的界面问题清单

| 优先级和组件 | 复现步骤 | 预期、实际与可验收改法 |
| --- | --- | --- |
| **P1 · 快速导入丢段落** · `src/views/LibraryView.svelte`，`handleQuickPaste`、快速输入框 | 在书架的单行快速框用 Ctrl+V 粘贴三段英文，每段之间留空行。点「导入」。 | 预期阅读页出现三个段落。两款浏览器都只有一个，展开「带标题 / 多段输入」粘贴同样内容则正常。多行粘贴时阻止单行框默认写入，打开多段输入并填入原文，或让快速框保存完整文本。回归覆盖粘贴后编辑、清空和重新粘贴。[Chrome 截图](../../scripts/.cache/polish-P1/run-Gj181M/chrome-X02-quick-paste.png) |
| **P1 · AI 请求去向的说明不一致** · `src/views/SettingsView.svelte`、`src/views/PrivacyView.svelte` | 打开设置的「语境释义 AI」，查看密钥下方说明。对照隐私页的「AI 功能」及本机无 CORS 端口的测试连接。 | 设置称请求直接发给服务商，隐私页写明部分请求会经服务器转发。浏览器已记录语境释义和选区翻译经同源 `/local-ai/`。在两处使用一致说明，写明密钥的本地保存位置、可能的同源中转，以及释义、翻译、AI 出题会将所需文本发送给已配置的服务。[设置截图](../../scripts/.cache/polish-P1/run-Gj181M/chrome-X16-settings-copy.png) · [R03 请求记录](../../scripts/.cache/polish-P1/run-yN4CQc/results.json) |
| **P2 · 本机用户找不到隐私入口** · `src/components/AccountSettingsCard.svelte` | 用新配置打开不接账号 API 的生产预览，进入「设置 → 账号与同步」。 | 预期本机模式也能查看隐私说明。两端均没有入口，直接打开 `#/privacy` 可访问。将「隐私说明」链接放在账号可用状态分支之外，验收本机、已登出和已登录三种状态。[Edge 设置截图](../../scripts/.cache/polish-P1/run-Gj181M/edge-X01-local-settings.png) |
| **P2 · 书签导入后无法点回原文** · `src/views/ReaderView.svelte`，`.article-origin` | 在本机第二端口的图片文章运行设置页生成的小书签，等待跳到阅读页，查看标题下方出处。 | 预期可从出处回到原网页。两端正文完整，IndexedDB 均保留完整 URL，阅读页只显示站点文字。对 `kind === 'web'` 且 `source` 为 HTTP/HTTPS 的文章渲染原文链接，文件出处和示例文章继续使用纯文本。[Chrome 书签阅读页](../../scripts/.cache/polish-P1/run-Gj181M/chrome-X06-bookmarklet-reader.png) |
| **P2 · 非英文导入缺少能力提示** · `src/views/ReaderView.svelte`，`.article-meta-bar` | 从带标题输入导入两段纯中文，进入阅读页查看正文和工具栏。 | 预期正文可读，读者能知道点词面向英文。两端均原样显示中文，页面没有检测提示。可在 `wordCount === 0` 时加简短说明。用纯中文、数字、混合英文缩写回归，确认含英文的文章不出现提示。[Chrome 截图](../../scripts/.cache/polish-P1/run-Gj181M/chrome-X08-non-english.png) |
| **P2 · 词本没有编辑释义入口** · `src/views/WordsView.svelte`，词条详情 | 收藏一个单词，打开词本并展开「语境」。 | 预期能修订自己用于复习的释义。两端只有发音、语境和移除。若产品确认纳入，先与协调者约定持久化和同步行为，再加编辑、保存和取消，验收刷新后释义保留且 FSRS 到期时间未被重置。当前公共词本 API 的 `saveWord` 对已存词只合并语境。[Chrome 词本截图](../../scripts/.cache/polish-P1/run-Gj181M/chrome-X09-large-wordbook.png) |

## 走查结果

| 范围 | 已验证行为 |
| --- | --- |
| 首次使用、书架与统计 | 新配置只有一篇示例，初始统计为零，刷新无重复。检查新文章倒序、取消与确认删除、空书架、跨日和跨周统计、连续阅读和目标。书架当前没有搜索或切换排序的入口。 |
| 导入 | 剪贴板单段、展开多段、文件选择、拖放、TXT、MD、HTML、真实 ResNet PDF、空输入、超 50 MB、错误扩展名、扫描版、加密和损坏 PDF。图片 HTML 保留三段正文，本机资源服务在文件导入阶段未收到嵌入资源请求。真实浏览器跨源书签弹窗可导入本机图片文章，两端也都从 MDN 实际导入了同一篇文章的 199 个正文块。[Chrome](../../scripts/.cache/polish-P1/run-Gj181M/chrome-B13-reader.png) · [Edge](../../scripts/.cache/polish-P1/run-Gj181M/edge-B13-reader.png) |
| 阅读 | 点词、跨段翻译、缓存、取消、复制、四主题八种深浅配色、字号和进度恢复、键盘导航、375 px 抽屉。原生语音 API 进入朗读状态，另用夹具核对暂停、继续、调速和离页取消。375 px 长文包含 240 段，两端都能滚到末段，无横向溢出，本次 12 帧采样的最大帧间隔均为 17 ms。 |
| 词本与复习 | 空状态、收藏和去重、搜索中文释义及原句、考试标签、来源跳转、撤销移除、四档评分和再次到期。通过核心 API 写入 121 条测试词，两端词本均列出 121 条，搜索唯一词时返回 1 条，复习计数为 121。 |
| 设置、账号与发现 | 本机假上游验证连接成功、无效密钥、429、服务端错误、超时、取消和无 CORS 转发。内存账号可登录、打开隐私页、退出并保留词本和书架。发现页验证分类、难度筛选、筛选持久化、375 px 导航与外链属性。 |
| 离线与安装 | 模拟断网刷新可挂载并查词。使用独立测试应用标识实际安装 Chrome、Edge PWA，停掉生产预览后冷启动均打开书架。缺少入口脚本的 B 构建被拒绝，完整 B 可从更新提示切换，随后停服重启仍可读。最终构建两端各 10 项通过，测试应用已卸载。[Chrome](../../scripts/.cache/fix-pwa-launch/run-bLe1fk/results.json) · [Edge](../../scripts/.cache/fix-pwa-launch/run-I3uW2N/results.json) |
| 练习 | 阅读页本轮未出现出题入口。使用同源测试模块从真实浏览器调用 D1 API，先在界面收藏三词，再验证出题、错答后改答、查询题组和最新作答、删除与级联清理。另用本机假 AI 验证单选出题、判分及 401 后无残留题组。同源测试模块独立构建，首屏体积按原始应用产物计。 |

## 工程检查与范围说明

默认加载配置时 Windows 沙箱拦截 Vite/esbuild 读取上级目录。三项命令使用同一套项目配置重新运行，`check` 临时为 CSS 预处理指定 `runner`。过程中协作新增的词汇契约一度引用尚未落盘的 `vocab.ts`，模块出现后在当前工作区重新验证。

| 命令 | 结果 |
| --- | --- |
| `npm.cmd run check -- --config scripts/.cache/svelte.config.polish-P1-runner.mjs` | 退出 0，0 错误、0 警告。临时配置已清理。 |
| `npm.cmd test -- --configLoader runner` | 退出 0，16 个文件、274 项通过 |
| `npm.cmd run build -- --configLoader runner --outDir scripts/.cache/polish-P1-candidate` | 退出 0，196 个模块。PDF.js 保留 414.89 kB 的既有懒加载分块提醒。 |
| `node scripts/e2e/full.mjs --polish` | 导入和 AI 修复后的全量走查，Chrome 与 Edge 各 86 项，首轮各 81 通过、5 失败，页面均无未捕获异常。四项为上述界面待办，一项是删除用例提前操作下一条。修正等待后两端均通过删除及空书架刷新。汇总各 82/86。[全量](../../scripts/.cache/polish-P1/run-yN4CQc/results.json) · [补测](../../scripts/.cache/polish-P1/run-Gj181M/results.json) |
| `node scripts/e2e/full.mjs --polish --only=J03,K01,P03,X03,X04,X10,X11,X12,X14,X15,X18,X20,X19` | 最终构建退出 0，两端各 13 项通过，未捕获异常均为 0。模拟无本机音色的 X21 使用同一产物单独复测，两端各 1 项通过。[最终构建](../../scripts/.cache/polish-P1/run-TGBKpq/results.json) · [无本机音色](../../scripts/.cache/polish-P1/run-E3Cm28/results.json) |

初始 Chrome 有一次关闭翻译卡后，重新圈选同句时，自动操作未能点击翻译按钮。两端补测及随后全量均通过，第二次翻译显示「已缓存」，假上游只收到一次翻译 POST。[初始 Chrome 记录](../../scripts/.cache/verify-full/run-E2zbVs/results.json) · [现场截图](../../scripts/.cache/verify-full/run-E2zbVs/chrome-F01-result.png)

走查覆盖的是两个桌面 Chromium 浏览器和 375 px 视口，未使用物理手机。原生朗读验证到浏览器发声状态，未人工试听声音和音质。模拟账号未覆盖生产账号网络、跨设备同步和服务端数据。设置当前没有学习数据导出或恢复入口。浏览器内置翻译模型下载及练习界面的题型交互未覆盖。

P1 改动落在核心导入、AI 和朗读、Vitest 以及 `scripts/e2e`。公共导出签名和类型、依赖、界面和 Service Worker 未改。期间并行 H1 提交将 HEAD 更新为 `f7a66d9`，本次 Git 操作均为只读。指定的外部目录未读取。

本次启动的浏览器和 Node 测试会话均已退出，测试浏览器配置已删除，Chrome 和 Edge 的测试 PWA 已卸载。IPv4 与 IPv6 本机的 5180、5181、5182 均确认拒绝连接。浏览器截图和机器结果保留在报告链接所指目录中。
