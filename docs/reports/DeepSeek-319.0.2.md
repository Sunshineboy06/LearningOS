# Learning OS 319.0.2 更新（2026-12-18，DeepSeek）

按用户列出的 15 条反馈完成 v319.0.2 更新，版本号已统一升到 `319.0.2`（package.json、package-lock.json、src-tauri/tauri.conf.json、Cargo.toml、Cargo.lock、应用内 `APP_VERSION`、官网更新日志）。

## 15 条反馈对应改动

| # | 用户反馈 | 处理 |
|---|---|---|
| 1 | 新功能介绍动画未加载 | 今日页开场动画恢复自动播放（每个应用会话首次进入播放一次，支持减少动态效果跳过与天空栏重播）；首页开场动画结束后才显示首次引导，不再互相遮挡。新增 `src/components/airIntro.ts` 与测试。 |
| 2 | 屏幕缩放不同软件未适配调节 | 桌面启动时按可用工作区自动缩小并居中窗口（例如 1920×1080 在 150% 缩放下 1280×840 逻辑窗口会超出高度）；监听显示缩放变化重新适配；最低窗口尺寸降到 800×500。设置 › 外观新增「窗口与界面缩放」（90%/100%/110%/125% + 适配当前屏幕），桌面版通过 WebView zoom 生效并持久保存。 |
| 3 | 词库跳转页数没有输入一键跳转，词库单词按默认顺序展示 | 词库分页新增页码输入框 + 「跳转」按钮（回车可用，自动限制在有效页数）。词库改为形近词组团展示：按拼写骨架与长度分桶聚类，大簇按编辑距离再拆组；页面内同组词放在带「形近词 · N」标签的卡片里；仍保留按页码跳转和收藏详情。核心接口 `listDictionaryWords({ grouped: true })` 为新增可选项，默认调用行为保持不变。 |
| 4 | 初始化引导到备考添加考试科目流程卡住，不知道怎么导入资料/划定范围/开始复习 | 备考计划页在「无范围、无课堂/资料/笔记/错题」时显示「开始准备这场考试」三步卡片：① 去课程导入资料 ② 填写考试范围 ③ 开始诊断测试；顶部显示「还没填写考试范围 · 不填默认整门课」；考点梳理空状态也补上导入资料、填写范围、开始诊断三个按钮；首次引导备考步骤的提示文案同步说明后续操作。 |
| 5 | 加入更新说明介绍，以及内置用户反馈邮箱联系方式 | 新增 `releaseNotes.ts`、`AboutCard.svelte`、`UpdateNotes.svelte`。升级后首次进入显示一次更新说明（按版本号记录已读，不再重复弹出）；设置新增「关于」分区，包含版本号、更新说明、反馈邮箱 `tianhu060830@gmail.com`（mailto + 一键复制）和 GitHub Issues 入口。 |
| 6 | 英语顶部读词练选择比较小，书架/发现切换不突出 | 英语空间顶部导航加高加大：「读 / 词 / 练」改为 44px 高的胶囊分段，选中项实心填充；右侧「书架 / 发现」和「词本 / 背单词」改为同尺寸分段切换，带图标与选中描边，更醒目。 |
| 7 | 服务商、模型、边读边问回复模式选择列表原始 | 新增通用 `GlassSelect.svelte` 圆角玻璃弹出菜单（键盘上下/Home/End/Enter/Esc、点击外部关闭、禁用态、说明副标题、选中勾）。已替换：边读边问的服务商/思考方式、伴学问答的思考方式、双语栏服务商、对齐译文服务商、模型分工（服务商/模型）、网关账号对话模型。 |
| 8 | 回收站是不是删除了 | 回收站功能仍在；设置顶部导航新增独立「回收站」分区（`#/settings?tab=trash`），不再埋在「数据」最底部；命令面板原有「前往回收站」入口保留。 |
| 9 | 网页导入功能桌面安装包版怎么用，旧版浏览器版怎么解决 | 桌面版：设置 › 阅读与语音 / 书架 › 网页导入 说明改为桌面版直接粘贴网页链接，由本地数据服务新增的 `POST /api/v1/web-import` 读取正文（仅 http/https、阻止本机/内网地址、最多 5 次跳转、8 MB 上限、20 秒超时），再由阅读解析入库；遇到登录/付费网页可复制正文粘贴导入。旧版浏览器版继续使用书签导入，UI 中保留了书签按钮并补充「书签无反应时复制正文粘贴」说明。 |
| 10 | 阅读界面左边悬浮栏展开收起会影响页面缩放造成卡顿 | 阅读器左侧轨道宽度固定（正文 64px / PDF 60px 常驻），收起/展开悬浮栏不再改变正文栏宽度；PDF 视图不再触发 ResizeObserver 重新按新宽度重绘页面。实测收起前后正文栏 x/宽度保持不变。 |
| 11 | PDF 阅读区域滑动栏变为滑块，大小合适、滑动流畅 | PDF 视图隐藏原生滚动条，右侧/底部改用液态玻璃滑块（高度 44–132px 随视口比例、支持拖动、滚动或鼠标靠近时出现、1.3 秒后淡出）；拖动直接更新滚动位置并实时更新滑块。 |
| 12 | 右侧滑动栏不是没有了吗，阅读右边还有一列空缺 | 阅读页（非专注与专注）统一取消 `scrollbar-gutter` 预留；PDF 视口取消 `scrollbar-gutter: stable` 并隐藏原生滚动条改滑块；正文阅读挂载液态玻璃滚动滑块（右侧问答栏打开时自动贴合正文栏右边缘）。另查明 PDF 视图下仍会渲染下方的「文章练习」把页面撑高并触发外层原生滚动条；PDF 视图现在隐藏练习区与「出题」按钮（需要练习时切回精读文本），实测页面宽高与窗口完全一致、无右侧空列。 |
| 13 | 阅读时悬浮栏显得杂，PDF 空间没有适配左部 | 左侧悬浮栏压缩到 46px 宽按钮、44px Aa 球，闲置时不再显示语速按钮（语速移入 Aa 面板的 0.8×/1×/1.2× 选项）；PDF 视图去掉多余左边距与内边距（左轨道 60px + 4px，右侧 8px），PDF 区域更充分利用左部空间；阅读页顶部间距收紧。 |
| 14 | 材料底部阅读文字提示每次都驻留，改成进入阅读时消息式提醒 | PDF 底部常驻提示移除，改为进入阅读后底部居中的短暂消息胶囊（约 6.5 秒自动消失，点击可立即关闭），不占用正文高度。 |
| 15 | 边读边问以及其他输入框加入语音转文字 | 新增 `VoiceInputButton.svelte`（麦克风录音 → 16 kHz WAV → 本机 Whisper 转写 → 插入光标位置，录音超时 60 秒，可取消；未安装功能包时提示并可跳转设置安装）。新增本地接口 `transcribeAudioBlob(blob, opts)`，不保存课堂素材、不联网。已接入：边读边问输入框、伴学问答（课堂/备考）、英语写作/汉译英（题目、原文、作文/译文）、口语复盘、知识笔记正文编辑。桌面 Tauri 增加麦克风权限回调。 |

## Beta 验收便利项（2026-12-18 追加）

- **Beta 默认 DeepSeek 服务商**：新增 `src/lib/beta-env.ts`，仅在 Vite `beta` 模式（`tauri.beta.conf.json` 的 `beforeDevCommand` / `beforeBuildCommand` 传入 `--mode beta`）从已被 `.gitignore` 忽略的本地 `.env.beta.local` 读取 `VITE_LO_BETA=1` 与 `VITE_LO_BETA_DEEPSEEK_API_KEY`。`ensureBetaDefaultProvider()` 在 Beta 启动时（`src/main.ts`）若本地尚无任何手动/遗留 AI 配置则写入一次 `DeepSeek（Beta 默认）`（id `beta-deepseek-default`，`https://api.deepseek.com/v1`，模型 `deepseek-chat`），标记 `lo.betaDefaultProvider` 防止删后重复生成；正式构建不注入密钥，且已核对正式构建产物中无密钥。`hasUserConfiguredAi()` 让首次引导的 `existingData` 不把 Beta 默认服务商当作“用户已有 AI”，保证全新 Beta 仍正常弹出首次引导。已实测密钥直连 DeepSeek `/v1/models` 与 `deepseek-chat` 对话均返回 200。
- **Beta 自带示例 PDF**：新增原创 3 页示例 PDF `public/samples/learning-os-sample.pdf`（标题 *Small Habits, Strong Memory*，约 394 词，标准字体、可选中英文文字、可点击查词；源内容见 `src/lib/sample-pdf.json`）。`ensureSampleArticle()` 在 Beta 构建下调用 `ensureSamplePdfArticle()`：从本地资源读取原件并按真实 PDF 资产写入（`kind:'pdf'`、`siteName:'示例 PDF'`、`pageCount:3`、`hasBlob:true`、`builtIn:true`、blob 与 3 页文字），标记 `sample-pdf-seeded` 确保幂等；`existingData` 统计用户材料时排除 `builtIn`，不影响首次引导判定。预览实测全新环境下首次引导正常出现，完成后书架显示 2 篇（示例 PDF + 示例文章），打开示例 PDF 后阅读器正常渲染第一页与文字层，页面无溢出。

## 涉及文件

- 新增：`src/components/airIntro.ts`、`src/components/GlassSelect.svelte`、`src/components/VoiceInputButton.svelte`、`src/components/dictation.ts`、`src/components/UpdateNotes.svelte`、`src/components/settings/AboutCard.svelte`、`src/components/settings/releaseNotes.ts`、`src/lib/beta-env.ts`、`src/lib/sample-pdf.json`、`public/samples/learning-os-sample.pdf`、`src/components/reader/ChatSubWindow.svelte`、测试 `src/components/airIntro.test.ts`、`src/lib/dict/catalog-grouped.test.ts`、`src/lib/beta-defaults.test.ts`、`src/lib/sample-pdf.test.ts`、`src/lib/import/web-import.test.ts`、`src/lib/chat-quote.test.ts`、`scripts/web-import.test.mjs`。
- 修改（主要）：`src/App.svelte`、`src/views/TodayView.svelte`、`src/views/ReaderView.svelte`、`src/components/reader/PdfCanvasReader.svelte`、`src/components/reader/ReaderChatPanel.svelte`、`src/components/reader/BilingualPane.svelte`、`src/components/reader/AlignedCopyModal.svelte`、`src/components/ThinkingModePicker.svelte`、`src/components/CompanionPanel.svelte`、`src/components/GatewayProviderCard.svelte`、`src/components/settings/ModelTiersCard.svelte`、`src/components/english/DictionaryBrowser.svelte`、`src/components/english/WritingPane.svelte`、`src/components/english/SpeakingPane.svelte`、`src/components/footprints/NotesPane.svelte`、`src/views/SettingsView.svelte`、`src/views/ExamPrepView.svelte`、`src/views/LibraryView.svelte`、`src/components/onboarding/Onboarding.svelte`、`src/components/glass/GlassScrollThumb.svelte`、`src/lib/dict/catalog.ts`、`src/lib/words.ts`、`src/lib/types.ts`、`src/lib/import/index.ts`、`src/lib/local-ai.ts`、`src/lib/local/transcription.ts`、`src/lib/desktop.ts`、`src/lib/desktop-api.ts`、`src/lib/index.ts`、`server/index.mjs`、`src-tauri/src/lib.rs`、`src-tauri/capabilities/default.json`、`src-tauri/tauri.conf.json`、`src-tauri/tauri.beta.conf.json`、`website/changelog/index.html` 及版本号文件。

## 检查结果

- `npm run check`：`svelte-check found 0 errors and 0 warnings`
- `npm test`：`Test Files 101 passed (101)`，`Tests 835 passed (835)`（新增 3 个测试文件并扩展已有网页导入测试；`stats.test.ts` 性能断言偶发超时单独重跑及完整重跑均通过）
- `npm run build`：成功（491 modules；正式构建产物核对不含 Beta 密钥）；`npm run build -- --mode beta` 成功（Beta 构建产物确认注入默认服务商配置，最新首屏 `index-D8E9AigS.js` 390.26 kB / gzip 131.06 kB）
- 本地预览（`vite preview` 5201，Beta 模式构建）实测：全新配置下首次引导正常出现；点击跳过进入 AI 步显示「已经配好」并可完成；书架显示 2 篇（示例 PDF 394 词、示例文章 286 词）；打开示例 PDF 后 PDF 视图正常渲染第 1 页 canvas 1169×1513 CSS 像素、文字层 11 个 span、页面宽高与窗口 1280×720 一致、底部提示短暂出现；设置页 localStorage 已写入 `beta-deepseek-default`（DeepSeek（Beta 默认），baseUrl `https://api.deepseek.com/v1`，模型 `deepseek-chat`）。此前 5199 预览的 15 条功能验证保持有效。
- 旧预览（`vite preview` 5199）实测：开场动画先播、更新说明弹窗出现并可关闭；英语顶部读/词/练与书架/发现切换可见；词库「形近词 · 2/3/4」分组与第 50 页跳转成功；备考新建考试进入计划页出现三步引导；阅读页收起/展开左侧栏前后正文栏 x=211、宽度 922 不变，文档宽度等于窗口宽度无右侧空列；导入测试 PDF 后原版 PDF 视图占满视口（文档宽高 = 窗口 1280×720、原生滚动条隐藏、底部提示短暂出现后消失、讲义式左侧栏仅保留朗读/专注/Aa），问答栏服务商菜单显示自定义 listbox 选项；手机/窄宽度样式规则保留。

## Beta 构建与安装（2026-12-18，含验收便利项重打包）

- 构建命令：`set PATH=%USERPROFILE%\.cargo\bin;%PATH% && npm run beta:build`（`tauri build --config src-tauri/tauri.beta.conf.json`），退出码 0；`beforeBuildCommand` 走 `npm run build -- --mode beta`，首屏 `index-aUohti7L.js` 390.09 kB / gzip 130.94 kB（pdf 分块 414.89 kB 原有提示）。
- 安装包：`src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.2_x64-setup.exe`
  - 大小：**119,546,651 字节**（114.01 MiB）
  - SHA-256：`AB0526120440DA598B54C91079EE7F28E74938ACD064234BC268D6FB16B77E22`
- 静默覆盖安装退出码 0，`%LOCALAPPDATA%\Learning OS Beta\learning-os.exe` 文件/产品版本均为 `319.0.2`；安装前仅关闭 Beta 进程，正式版 `E:\Learning OS`（319.0.1）及其进程全程未动。
- 安装后已重新启动 Beta；扫描其 WebView IndexedDB 日志确认已写入 `beta-deepseek-default`、`Small Habits`、`sample-pdf-seeded`，即 Beta 默认 DeepSeek 服务商与自带示例 PDF 均已生效。
- 注册表确认：`Learning OS` 正式版仍在 `E:\Learning OS`，版本 `319.0.1`；`Learning OS Beta` 已为 `319.0.2`。
- 未发布正式版安装包、未上传 R2 / GitHub Release、未更新线上官网与 `latest.json`；未运行 git 提交。

## 未做 / 注意

- **没有发布到正式版**：未上传 R2 / GitHub Release，未更新线上官网与 `latest.json`，未改动本机正式版 `E:\Learning OS`（仍为 319.0.1）；按 Beta 流程先构建/安装 Beta 供验收，验收通过后再发布正式版。
- **语音转文字需要先安装本地语音转写功能包（asr-base 或 asr-small）**；未安装时只提示安装，不会联网或自动下载。浏览器版录音需要麦克风权限；桌面版已加 Tauri 麦克风权限回调。
- **网页链接导入依赖本地数据服务**（桌面版及带本地服务的旧版浏览器版可用）；遇到登录、付费、反爬或需要 JS 渲染的页面无法读取正文，仍可复制正文粘贴或使用书签导入。未引入任何第三方代理。
- 词库形近词分组依据拼写启发式（骨架 + 长度桶 + 编辑距离拆分），并非人工词根词缀词典；个别短词/专有名词可能被分到较宽泛的组。
- 首次进入阅读时 PDF 提示为自动消失的消息胶囊，专注模式下仍按原样隐藏；PDF 滑块为自绘玻璃滑块，未新增键盘焦点滑块控件（键盘翻页/缩放快捷键保持原样）。
- Beta 默认 DeepSeek 密钥只存放在仓库根目录 **`.env.beta.local`**（已由 `.gitignore` 的 `.env*.local` 忽略，未写入任何跟踪文件/报告）；换机器或清理该文件后，重新构建 Beta 需要重新创建 `.env.beta.local`（`VITE_LO_BETA=1` 与 `VITE_LO_BETA_DEEPSEEK_API_KEY=<key>`）。正式构建不加载该密钥。
- 示例 PDF 仅在 Beta 构建首次种子时写入（`public/samples/learning-os-sample.pdf`，约 5 KB）；正式构建不额外生成。
- 未运行 git 提交、add、reset 等改变仓库状态的命令；工作树中已有的其它修改（`website/index.html`、`website/src/site.css`、`docs/*` 等）保持原样未动。

## Beta 验收修复：本地语音转写包无法安装（2026-12-18 追加）

- **现象**：测试版设置 › 本地功能包显示「当前环境不支持」和「无法读取本地模型，请检查本地服务或浏览器存储权限。」，看不到「安装」按钮。
- **原因**：Beta 通道的数据服务在 `127.0.0.1:5191`、网关在 `5190`，但 `src-tauri/tauri.beta.conf.json` 没有覆盖 `app.security.csp`，继承了正式版 `tauri.conf.json` 的 `connect-src`（只允许 `5181/5180`）；Beta 页面请求 `http://127.0.0.1:5191/api/v1/...` 被 CSP 拦截，`/api/v1/models` 读取失败被前端归类为 `unsupported`。
- **修复**：在 `src-tauri/tauri.beta.conf.json` 的 `app.security.csp` 写入与正式版同一份 CSP，仅把 `connect-src` 改为 `http://127.0.0.1:5191 http://127.0.0.1:5190 http://localhost:5191 http://localhost:5190`（正式版配置未改动）。Beta 数据服务后端本身 `/api/v1/models` 正常返回 `[]`。
- **重新构建安装**：`npm run beta:build` 退出码 0，安装包 `src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.2_x64-setup.exe`（119,556,310 字节，SHA-256 `886F0570755CC19FD2FA95E4ED35E0D5591FFB3872BF065219BDB10F3C2789D6`）；仅关闭 Beta 进程后静默覆盖安装退出码 0（正式版 `E:\Learning OS` 及进程未动），重新启动 Beta。
- **运行实测（Beta 安装版通过 WebView2 调试端口在页面内验证）**：`get_desktop_config` 返回 `dataPort: 5191, gatewayPort: 5190`；页面内 `fetch('http://127.0.0.1:5191/api/v1/models')` 返回 HTTP 200 `[]`；设置页本地功能包卡片显示三个功能包均为「未安装」并带「安装」按钮（不再出现「当前环境不支持」）。
- `npm run check` 0 errors / 0 warnings；`npm test` 100 个文件 831 项全部通过；`npm run build` 成功。

## Beta 验收修复：网页导入多样格式与阅读器悬浮窗收齐（2026-12-18 追加，当前最新）

### 1. 网页导入支持多样格式
- 服务端 `POST /api/v1/web-import` 扩展（`server/index.mjs`）：继续支持 HTML/XHTML/纯文本网页（Readability 正文解析、8 MB 上限），新增支持 URL 直接指向 **PDF、DOCX、PPTX、XLSX、CSV、TXT、Markdown**（按 `Content-Type` 与 URL 扩展名识别，最多 100 MB，仍仅允许公网 http/https、阻止本机内网、最多 5 次跳转、60 秒超时）；支持读取 `Content-Type` charset 与 `<meta charset>` 并按 GBK/GB2312/UTF-8 等编码解码网页；文件以原始字节返回并带 `X-LO-Web-URL`、`X-LO-File-Name`、`X-LO-Source-Type` 响应头（Tauri CORS 已暴露这些头），文件名支持 `Content-Disposition`（含 `filename*`）与 URL 路径推导并自动补扩展名；不支持的链接类型给出明确中文提示。
- 前端 `importFromUrl`（`src/lib/import/index.ts`）改用 `request` 读取响应：JSON 响应走原 Readability 网页解析；二进制文件响应交给现有 `parseFile`/`createArticle` 流程（PDF 保留原件与分页、Office/CSV/TXT/MD 走既有解析器），并把 `source` 设为最终 URL（PDF 同时带站点主机名），记录导入时间线。
- 界面文案更新：`LibraryView.svelte` 网页导入输入框改为「网页 / 文件链接导入」并列出支持格式与大小上限；`SettingsView.svelte` 书签说明与 `releaseNotes.ts` 同步说明。
- 测试：`scripts/web-import.test.mjs` 新增 PDF/Markdown/CSV/不支持类型用例（含 `filename*` 中文名、原始字节、响应头）；新增 `src/lib/import/web-import.test.ts` 验证 Markdown 链接经文件解析入库、HTML 网页路径与错误透传。

### 2. 阅读器悬浮窗：进入展开、滑动统一收齐、两侧同步、缩放按钮完全收起
- `ReaderView.svelte`：`dockFolded`/`topFolded` 合并为共享 `floatingFolded`，不再从 localStorage 恢复折叠状态；每次进入/切换阅读材料重置为全部展开（顶部返回栏与工具胶囊、左侧阅读工具栏、PDF 缩放胶囊均展开）。
- 首次有效阅读滑动（正文文档滚动或 PDF `.pdf-viewport` 滚动超过 24px，且位于进度恢复完成之后）自动调用 `setFloatingFolded(true)`：顶部折叠为左上返回球 + 右上「•••」球、左侧折叠为「•••」球、PDF 缩放控件完全隐藏（不再保留 `269%` 胶囊按钮，回应用户「缩放这个按钮没有收起」）。进度恢复产生的滚动不会误触发。
- 左侧「•••」与右上「•••」镜像同一状态：点击任一处展开会同时展开顶部工具栏、左侧工具栏与 PDF 缩放胶囊；顶部/左侧收起按钮也会同时收起两侧；移除原顶部工具随下滑单独渐隐（`topHidden`）逻辑，避免右侧标记单独消失。
- `PdfCanvasReader.svelte`：新增受控 `collapsed` / `onToggleCollapsed` / `hideWhenCollapsed` 属性；阅读器传入共享折叠状态，折叠时完全不渲染缩放胶囊；独立使用的课堂资料面板保留默认本地折叠行为。
- 预览实测（`vite preview` 5202，Beta 模式构建）：打开示例 PDF 初始顶部胶囊与左侧栏、缩放栏均展开；滚动后状态为左上「返回书架」球、右上「•••」球、左侧「•••」球、缩放控件 DOM 完全移除；点击左侧「•••」三者同步恢复展开；点击右上收起同样同步折叠；重新进入材料恢复展开；文字文章滚动同样统一收齐。
- 测试与构建：`npm run check` 0 errors / 0 warnings；`npm test` **101 个文件 / 835 项全部通过**；`npm run build` 成功且正式产物不含 Beta 密钥；`npm run beta:build` 退出码 0（首屏 `index-D8E9AigS.js` 390.26 kB / gzip 131.06 kB，pdf 分块 414.89 kB 原有提示）。
- 当前最新 Beta 安装包：`src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.2_x64-setup.exe`，**119,549,739 字节**（114.01 MiB），SHA-256 `99C3BBD6A7D896165A12E56DD3B1AFBB3C4354959DBC7090E303CE86EA29B7EB`（保留前述 CSP 修复后的 Beta 配置）。关闭 Beta 后首次静默安装返回 2（旧进程退出竞态，未改动已安装文件），确认无 Beta 进程后立即重试退出码 0，已安装 `learning-os.exe` 更新（版本 `319.0.2`）；已重新启动 Beta，正式版 `E:\Learning OS`（319.0.1）及进程未动。此前各节列出的安装包大小/SHA-256 为历史构建记录，以本节为准。

## Beta 验收新增：问答引用、深究子窗口与三分屏（2026-12-18 追加）

- **引用输出继续追问**：`ReaderChatPanel.svelte` 支持在 AI 回答上划选文字（或在每条回答操作行点「引用」使用整条回答），引用内容会以「引用回答」卡片出现在输入框上方；发送后引用随用户消息持久化显示（`.user-quote`），并作为 `ChatMessage.quote` 存入 IndexedDB；`sendChatMessageStream` 把引用文本以 `[用户引用了上一轮回答]` 上下文送入 AI，历史消息同样带上引用，支持继续追问。每条回答还提供「引用所选 / 引用」与「深究所选 / 新开子窗口深究」快捷按钮。
- **新开深究子窗口**：选中回答文字后点「新开子窗口深究」（或整条回答快捷入口），核心层 `createChatSubSession` 创建关联子会话（`ChatSession.parentSessionId/parentMessageId/quote/quoteStart/quoteEnd`），并在父回答 `ChatMessage.explorations` 记录选中文字、偏移与子会话 id；子会话继承父会话的文章/课程/模式上下文，AI 系统提示会附加选中片段作为聚焦范围。子窗口自动发出首条深入讲解请求（`recordInquiry:false`，不污染足迹问答），之后可在子窗口内继续追问，历史消息随 `chatMessages` 持久化。
- **返回主窗口与标记/重开**：子窗口顶部提供「返回主问答」按钮（及关闭按钮）；返回后父回答中选中的文字以 `<mark class="explored-mark">` 高亮（带虚线强调，点击可打开对应子窗口），回答下方显示「已深究子窗口 N」列表及每个已用子窗口的片段条目；刷新页面后标记、列表和子窗口历史仍在，点击标记或条目直接重新打开已用子窗口（`getChatSession` + `listChatMessages`）。删除父会话会级联删除其子会话与消息；主会话查找与默认 `listChatSessions` 排除子会话，避免子窗口抢占边读边问会话。
- **三分屏布局**：`ReaderChatPanel` 在子窗口打开时切换为 `is-split` 两列（主问答 + 1px 分界线 + 子窗口），并通过 `onSplitChange` 通知 `ReaderView` 自动加宽右侧面板（目标至少 760px，并保留至少 320px 阅读宽度），阅读区域随之缩小形成「左阅读 / 中主窗口 / 右子窗口」三分屏；关闭子窗口或关闭问答栏时恢复原右侧宽度与阅读区域。窄屏（<720px）下主/子问答改为上下堆叠。
- **预览实测（`vite preview` 5204，Beta 模式构建 + 真实 DeepSeek 默认服务商）**：选中回答文字出现选区操作条；引用后输入框出现引用卡片，发送后用户气泡显示「引用回答」；新开子窗口后右侧面板宽度 `380px → 760px`、阅读区 `891px → 511px`，主问答 `379px`、子窗口 `379px`、分界线可见（1px 高贯穿）；子窗口自动请求并返回深入讲解；返回后右侧恢复 `380px`、阅读区恢复 `891px`，选中文字出现 `mark.explored-mark` 高亮与「已深究子窗口 1」条目；点击标记重开子窗口显示之前的问答；刷新页面后标记、条目与子窗口历史保持。
- **组件/核心测试**：新增 `src/lib/chat-quote.test.ts`（子会话标记/主会话隔离/级联删除/引用上下文与子窗口提示词）与 `ReaderChatPanel.test.ts` 扩展（选区引用发送、深究子窗口、分界线回调、标记与重开）；新增测试及原有聊天/问答栏测试全部通过。
- **最终检查/构建**：`npm run check` 0 errors / 0 warnings；`npm test` **104 个文件 / 854 项全部通过**（含并行新增的图示/回忆测试）；`npm run build` 成功且正式构建产物核对不含 Beta 密钥；`npm run beta:build` 退出码 0。
- **最新 Beta 安装包**：`src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.2_x64-setup.exe`，**119,583,816 字节**（114.04 MiB），SHA-256 `2BD2E2F941A8BCD62A0A72024C831E3B2096DC3026AF4282FEFCD5ED30460540`；仅关闭 Beta 进程后静默覆盖安装退出码 0，安装目录 `learning-os.exe` 已更新（大小 106,444,288 字节，版本 319.0.2），已重新启动 Beta；正式版 `E:\Learning OS`（319.0.1）及进程全程未动。此前各节列出的安装包大小/SHA-256 为历史构建记录，以本节为准。

## Beta 验收修复：语音转写功能包下载中断（断点续传，2026-12-18 追加）

- **现象**：Beta 设置 › 阅读与语音 ›「本地功能包」点「安装」约 2 分钟后失败，提示「模型下载或保存失败，请检查网络和磁盘空间」；`Documents\LearningOS-Beta-Data\models` 无有效安装结果，无法使用语音转写。
- **定位（已实测复现）**：
  - Beta 的 CSP 与端口本身正常：数据服务 `127.0.0.1:5191` 的 `GET /api/v1/models` 返回 200 `[]`，CORS 预检通过；`POST /api/v1/models/asr-base/install`（来源 mirror）返回 200 NDJSON 流并开始下载。
  - 下载到 `onnx/decoder_model_merged_quantized.onnx` 约 13.3 MB 时上游连接中断；`server/models.mjs` 原实现每个文件只下载一次、无重试/断点续传，异常统一显示为上述网络/磁盘提示，并清理 `.partial-` 临时目录导致整个安装失败。
  - 另实测 `hf-mirror.com` 目前对 `/resolve/...` 请求返回 `308 Permanent Redirect` 到 `huggingface.co`（所谓国内镜像已直接跳转），文件实际经 Hugging Face CDN 下载；本机网络下约 50–200 KB/s 且偶尔中途断开。Hugging Face CDN 支持 Range（实测 `Range: bytes=0-1023` 经 302 跳转后返回 `206 Partial Content`，`Content-Range: bytes 0-1023/53707539`）。
- **修复（`server/models.mjs`）**：
  - `download(url, signal, lfs, session, start=0)` 支持起始偏移：`start > 0` 时每跳请求带 `Range: bytes=<start>-`，对 `206` 校验 `Content-Range` 起始位置；若下载源忽略 Range 返回 `200` 全量内容，则用 `skipFirstBytes` 丢弃已保存前缀后继续，避免重复写入。
  - 安装循环按文件断点续传：连接中断/流提前结束时保留已写入的 `.partial` 文件并关闭句柄，下一次尝试按磁盘上实际字节数重新计算摘要（SHA-256 或 git blob SHA-1），从该字节数续传；进度 `loadedBytes` 为累计值并保持单调。单文件最多连续重试 16 次（等待 600ms 起、上限 5s 退避，每次尝试 30 分钟超时），重试耗尽给出明确中文提示「下载多次中断，请检查网络连接后重试，或切换下载来源」。
  - `https.get` 回退路径补充 `Range`/响应头透传及 60 秒空闲超时；客户端取消（关闭连接）仍立即中止上游并清理临时目录；原有主机白名单、单次签名 CDN 跳转、大小/哈希校验、原子重命名与失败清理逻辑保持不变。
- **测试**：
  - `server/service.test.mjs` 新增 2 项测试：「resumes with a Range request and tolerates servers that ignore it」（覆盖 206 续传、200 忽略 Range 跳过前缀、续传位置不匹配报错）与「retries a dropped model file from the saved byte offset」（模拟首轮写入 100 字节后断流，确认第二轮携带 `Range: bytes=100-` 继续写入）。
  - 用临时数据目录 + 端口 5199 启动修复后的数据服务做真机端到端安装：`asr-base`（`Xenova/whisper-base`，来源 mirror）8 个文件全部下载并通过哈希校验，最终 `installedBytes = 79,677,901`，`GET /api/v1/models` 返回 `asr-base` 已安装；耗时约 10 分钟（2026-12-18 21:17:53–21:27:48，含网络较慢时首个 2 KB 配置文件的约 18 秒等待）。
  - 服务端测试通过临时 vitest 配置运行（含 `server/fts.test.mjs` 与 `server/service.test.mjs`）：**2 个文件 / 17 项全部通过**。默认 `npm test` 的 include 仅包含 `src/**/*.test.ts` 与 `scripts/**/*.test.mjs`，不含 `server/**/*.test.mjs`；本次仅改动 `server/models.mjs` 与 `server/service.test.mjs`，未单独重跑 `npm run check` / `npm run build`。
- **Beta 当前状态**：
  - 本轮修复已被随后并发的 Beta 重建/安装一并打包：已安装 Beta 的 `%LOCALAPPDATA%\Learning OS Beta\server\models.mjs` 与仓库当前文件 SHA-256 一致（`5C0FA1502884F673FBE804A521DC4AE7752922FEFAF9F9E75682B395D3163F22`），`src-tauri/resources/server/models.mjs` 同步一致；Beta 数据服务已重启并运行于 5190/5191。
  - 已将通过哈希校验的 `asr-base` 功能包（`Xenova/whisper-base`，79,677,901 字节）复制安装到 Beta 数据目录 `C:\Users\21715\Documents\LearningOS-Beta-Data\models\asr-base`；`GET http://127.0.0.1:5191/api/v1/models` 现返回 `[{"pack":"asr-base","installedAt":1797600468368,"installedBytes":79677901}]`。打开 Beta 设置 › 阅读与语音即可看到「已安装」（若该分页已打开，切走再切回或重启 Beta 刷新）。
  - 正式版 `E:\Learning OS`（319.0.1）及其数据、进程未动；临时测试数据目录与端口 5199 已清理；未运行 git 提交类命令。

## Beta 验收增强：语音输入预加载与采集质量（2026-12-18 追加）

- **反馈**：语音识别响应偏慢，转写文字识别率一般。
- **实测定位**（本机 Vite 开发服务器 + 临时数据服务 5197 + asr-base 功能包 + Windows SAPI 合成 16 kHz 语音样本，无界面 Chrome 实测）：
  - 首次转写总耗时约 **8.7 s**：模型加载约 **2–3.4 s**、4–8 秒语音推理约 **3–5 s**；模型已在 worker 中常驻时转写约 **2.7–4.3 s**（4 秒中文约 3.3–3.7 s，4 秒英文约 2.7–3.1 s，8 秒中文约 4.3 s）。
  - 识别率实验：对 12 条合成中英文样本比较原「课堂录音」提示词、无提示词、学习词汇提示词三种方案，同音错字数量基本相近（「函数→寒树/韩数」「导数→道术/倒数」属 Whisper base q8 的能力上限），提示词主要影响标点；因此未保留会改变既有课堂转写行为的提示词实验，原有中文提示与繁转简流程保持不变。
  - 采集/后处理侧修复：① 麦克风 48 kHz→16 kHz 原为线性抽点（ratio=3 时等价于每 3 点取 1 点，无抗混叠），改为按比例窗口平滑降采样后再送入 Whisper；② 录音缓冲由 4096 改为 2048 samples，减少停止录音时末尾约 85 ms 音频被截断；③ `zh-pairs.txt` 补充 `於→于`（模型偶尔输出繁体「等於」此前不会转换成「等于」）。
- **速度修复**：
  - `src/lib/local/runner.ts` 新增 `warm(pack)`；`inference.worker.ts` 新增 `{ warm: true }` 消息，只加载已安装的 ASR pipeline 而不解码，worker 与模型保持常驻；`local-ai.ts` 新增 `warmLocalSpeech()` 并通过 `src/lib/index.ts` 追加导出（additive export，`contract.test.ts` 全部通过；同时写入 `docs/requests/deepseek-voice-319.0.2.md`）。
  - `VoiceInputButton.svelte`：点击麦克风（确认功能包已安装、媒体权限可用后）立即触发 `warmLocalSpeech()`，把模型加载藏在开麦与说话期间；成功转写后写入 `localStorage['lo.voice.used']='1'`，之后任意语音按钮挂载时后台预热（worker 常驻，重复预热为毫秒级空操作）。
  - 实测：`warmLocalSpeech()` 首次（加载模型）约 **2095 ms**，第二次 **8 ms**；预热后 `transcribeAudioBlob` 的模型加载阶段 `loadMs` 仅 **8–31 ms**，停止录音后等待约 **3.1–3.7 s**（此前首次还需叠加约 2–3.4 s 模型加载）。录音期间模型加载与说话并行，首次使用接近热启动。
  - 未引入多线程 WASM 或 WebGPU（页面未做跨源隔离，改动面与风险过大）；原有录音权限请求、中英文语言选择与快捷键未改。
- **验证与构建**：
  - `npm run check`：**0 errors / 0 warnings**。
  - `npx vitest run src/lib/local/whisper.test.ts src/lib/local/transcription.test.ts src/lib/local/inference.worker.test.ts src/lib/contract.test.ts`：**4 个文件 / 229 项全部通过**（`inference.worker.test.ts` 增加 warm 消息断言）。
  - 改动文件：`src/lib/local/runner.ts`、`src/lib/local/inference.worker.ts`、`src/lib/local-ai.ts`、`src/lib/index.ts`、`src/components/VoiceInputButton.svelte`、`src/lib/local/zh-pairs.txt`、`src/lib/local/inference.worker.test.ts`。
  - 并发进行的 Beta 构建（dist 21:49:12、`learning-os.exe` 21:50:40、安装包 21:51:57）已打包上述语音改动（核对 dist bundle 含 `warmSpeech`、`lo.voice.used`、平滑降采样与 `createScriptProcessor(2048)`）；已重新启动 Beta（PID 49132），5190/5191 正常，`GET /api/v1/models` 返回 `asr-base` 已安装；正式版 `E:\Learning OS`（319.0.1）未动。
  - 未运行 git 提交类命令；未改动模型清单、下载源或应用版本号。
- **说明与后续**：识别率的根本提升需要更高精度模型（设置里另装 `asr-small` 高精度包会自动优先使用，但速度约慢 2–3 倍），当前保持标准包优先速度；若希望把识别出的文字再交给已配置的 AI 做同音字校对（会增加一次网络耗时、文字会发给 AI），可作为后续可选项再做。

## Beta 验收新增：子窗口只引用、每日自动签到、ZCode 深色配色、无级缩放、Ctrl+V 语音（2026-12-18 追加，当前最新）

1. **深究子窗口不再自动发送内置提示词**：`ChatSubWindow.svelte` 移除 `AUTO_PROMPT` 与自动发送首条消息逻辑；打开子窗口只显示引用卡片和父会话上下文，聚焦输入框等待用户自行提问；发送、继续追问、历史记录与「返回主问答」保持不变。`ReaderChatPanel.test.ts` 改为断言打开子窗口时不调用发送、手动输入后才以子会话 id 发送。
2. **登录账号每日自动签到领积分**：`gateway.ts` 新增 `autoClaimGatewayCheckins(now = new Date())`，读取已登录且非企业的账号，针对支持签到的 `workbuddy`、`trae`、`codearts` 调用既有 `claimGatewayCheckin`；按本地日期在 localStorage `lo.gateway.dailyCheckin` 记录已签到的 provider，每天仅自动执行一次，失败不写标记以便下次重试；`workbuddy-intl` 无签到不调用；有成功结果时派发 `lo:gateway-checkin` 事件。`main.ts` 启动时在 `restoreGateways()` 完成后自动调用；`App.svelte` 收到事件弹出「每日自动签到：… 已领取 N 积分」提示（6 秒）；`GatewayProviderCard.svelte` 登录成功 `poll` 后立即补签当日积分并监听该事件刷新积分与提示。`gateway.test.ts` 新增用例验证按本地日只签到一次、仅调用三个签到 provider；预览中未额外对真实账号手动发起签到测试，逻辑由 mock 单元测试覆盖。
3. **深色模式参考 ZCode 配色**：拉取 GitHub `zai-org/ZCode` 的深色主题色板（背景 `#0f1419`、面板 `#161b22`、元素 `#1f2937`、主文字 `#e5e7eb`、次文字 `#94a3b8`、边框 `#26313d/#3b4450`、天青强调 `#7dd3fc`、紫 `#c4b5fd`、绿 `#86efac`、红 `#fca5a5`、黄 `#fbbf24`），替换 `tokens.css` 两处深色块（系统偏好与 `[data-theme='dark']`）、`material.css` 深色玻璃渐变、`SolarJourneyBackdrop` 深色底色与暗化参数，并更新 `theme.ts` 描述与色块。用本地 Beta 预览截图检查了今天、书架、设置（关于/外观）与阅读器+问答深色页面：背景为近黑色而非纯黑，面板、文字、天青按钮与引用高亮对比清晰；其余页面共用同一套全局 token。
4. **Ctrl + 鼠标滚轮无级缩放（80%–150%）**：`desktop.ts` 导出 `UI_ZOOM_MIN=0.8`、`UI_ZOOM_MAX=1.5`、`normalizeUiZoom`（保留 3 位小数）、`zoomDeltaFromWheel`（按 deltaY 与 deltaMode 计算连续增量，无档位）与 `nextDesktopUiZoom`；桌面外壳初始化时监听捕获阶段 `wheel`，按住 Ctrl 时阻止默认并按滚轮量连续更新 `lo.uiZoom`、派发 `lo:ui-zoom`、节流 16ms 调用 `setDesktopUiZoom`（Tauri WebView zoom）。设置 › 外观的界面缩放改为连续滑块（0.8–1.5，步进 0.01）+ 百分比读数 + 80%/100%/150% 刻度 + 「恢复 100%」「适配当前屏幕」，不再有固定档位按钮；滑块与 Ctrl+滚轮共用存储并实时同步。`desktop.test.ts` 验证范围限制、连续非档位取值与边界钳制。
5. **Ctrl+V 开启/结束语音转文字**：新增 `voiceShortcut.ts` 的 `triggerVoiceShortcut(event, input)`，在最近的 `[data-voice-scope]` 内找到 `button[data-voice-mic]` 并触发点击（录制中再按即停止），通过 `preventDefault` 避免误粘贴；忽略 Ctrl+Shift+V（保留普通粘贴）、Alt/Meta 组合与输入法组合态。`VoiceInputButton.svelte` 增加 `data-voice-mic`、`aria-keyshortcuts="Control+V"` 与标题提示「· Ctrl+V」。已接入边读边问、深究子窗口、伴学问答、英语写作（题目/原文/作文）、口语复盘、知识笔记、回忆练习全部带语音输入的输入框。`voiceShortcut.test.ts` 验证触发、阻止粘贴、保留 Ctrl+Shift+V 与普通 V、禁用按钮忽略；本地预览在边读边问输入框按 Ctrl+V 确认触发语音按钮提示（未装功能包时提示先安装），输入框文本未被粘贴覆盖。
- **检查与构建**：`npm run check` 0 errors / 0 warnings；`npm test` **109 个文件 / 874 项全部通过**；`npm run build` 成功且正式构建产物不含 Beta 密钥；`npm run beta:build` 退出码 0。`releaseNotes.ts` 已同步补入以上条目。
- **最新 Beta 安装包**：`src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.2_x64-setup.exe`，**119,608,587 字节**（114.07 MiB），SHA-256 `43BA8E3858342F94AE9D7EF954319EA9878A6731FFB33F1002E84919B4392D04`；仅关闭 Beta 进程后静默覆盖安装一次退出码 0，已安装 `learning-os.exe` 更新（106,460,672 字节，文件/产品版本 `319.0.2`，修改时间 2026-12-18 21:50:40）并重新启动 Beta；正式版 `E:\Learning OS`（`319.0.1`）注册信息与运行中进程（PID 85384）全程未动。此前各节安装包大小/SHA-256 为历史构建记录，以本节为准；未发布 R2 / GitHub Release / 官网，未运行 git 提交类命令。

## Beta 验收增强：语音输入「本机转写 + AI 校对」（用户要求精准且迅速，2026-12-18 追加）

- **方案**：标准语音包保持快速本机转写，转写完的中文（含汉字）结果自动交给用户已配置的 AI 做一次极短的同音字/标点校对（文字发送给 AI，不发送音频）；AI 未配置、超时（2 秒）、失败或返回大改时静默回退本机原文，并在失败后冷却 60 秒避免反复等待。点麦克风时的模型预加载（`warmLocalSpeech`）保留，首次等待仍明显低于原来。
- **新增/修改代码**：
  - 新增 `src/lib/dictation-proofread.ts`：`proofreadDictation(text, { language?, signal?, timeoutMs? })` → `{ text, corrected }`。仅对含汉字文本调用 `getAiSettings()` + `complete(..., { feature: 'other', temperature: 0 })`，系统提示要求只改同音/近音错别字、补正标点，不改写不回答问句；输出校验长度 0.6–1.4 倍且编辑距离 ≤35%，否则保留原文；用户取消时抛 `AbortError`。
  - `src/lib/local/transcription.ts`、`local-ai.ts`、`index.ts`：`transcribeAudioBlob(blob, opts?)` 增加可选 `proofread?: boolean`（默认 false，不影响现有调用与测试）；`proofread` 为真时在返回前调用 `proofreadDictation`。已同步登记在 `docs/requests/deepseek-voice-319.0.2.md`。
  - `src/components/dictation.ts`：`voiceProofreadEnabled()` / `setVoiceProofreadEnabled()`，键 `lo.voice.aiProofread`，默认开启（`'0'` 才关闭）。
  - `src/components/VoiceInputButton.svelte`：转写前按 `voiceProofreadEnabled() && aiConfigured()` 决定是否启用校对，提示文案区分「正在本机转写并 AI 校对…」「已转写并校对：…」。
  - `src/components/settings/LocalModelsCard.svelte`：本地功能包卡片新增复选框「语音输入后用 AI 校对」，说明会发送识别文字给当前 AI 服务、未配置 AI 时自动跳过、关闭后只在本机转写。
  - 新增 `src/lib/dictation-proofread.test.ts`（4 项）：只校对含汉字文本、错误校正与拒绝改写/代码围栏、取消传播、AI 失败回退原文并冷却。
- **真机端到端实测**（临时数据服务 5197 + Vite 无界面 Chrome + Beta 默认 DeepSeek 密钥 + asr-base 包 + 16 kHz 合成语音，不打印密钥）：
  - 原文识别：`寒树/道术/32业` → 校对后：`同学们好，今天我们来讲函数的导数。请大家翻到课本第32页。`（原始识别 5967 ms，开启校对同句 5314 ms / 5042 ms，含网络波动）。
  - `这道题的关键是先把方程化简，再求极值。`（原始识别 画简/几指 → 全部修正）；`请帮我解释一下这道题为什么选B。`（原始识别“选丽”改为“选B”，SAPI 读字母 C 时模型本身听错，AI 只能按发音相近词修正）；`这段录音的识别准确率还可以再提高一点吗？` 保持原样（问句没有被回答）。
  - DeepSeek `deepseek-chat` 校对请求延迟实测 241–392 ms（经系统代理 127.0.0.1:7897；直连 Node 时曾连接超时，应用内 WebView2 走系统代理，若失败会自动回退本机文本，不阻塞转写）。
- **检查与构建**：
  - `npm run check`：**0 errors / 0 warnings**。
  - `npx vitest run src/lib/dictation-proofread.test.ts src/lib/local/transcription.test.ts src/lib/local/whisper.test.ts src/lib/local/inference.worker.test.ts src/lib/contract.test.ts src/components/settings/LocalModelsCard.test.ts`：**6 个文件 / 238 项全部通过**。
  - 自行执行 `npm run beta:build` 成功（`dist` 22:02:41，安装包 `Learning OS Beta_319.0.2_x64-setup.exe` **119,606,764 字节** 22:03:15；确认打包产物含 `dictation-BL2dbyzd.js`、`dictation-proofread-CU7deyYM.js`、`transcription-CpRJ4F6j.js` 及 `lo.voice.aiProofread`）；关闭 Beta 后首次静默安装返回 2（旧进程退出竞态），重试退出码 0；已启动 Beta（PID 72284，5190/5191 正常，`GET /api/v1/models` 仍返回 `asr-base` 已安装）。并发进行中的其他 Beta 构建/安装若随后覆盖，也会包含这些源码改动。
  - 正式版 `E:\Learning OS`（319.0.1）及其进程未动；未运行 git 提交类命令。
- **使用与回退**：Beta 默认已配置 DeepSeek，直接把语音输入用起来即可；若想完全本机转写，到设置 › 阅读与语音 ›「本地功能包」取消勾选「语音输入后用 AI 校对」。英文语音输入不做校对（英文识别本身准确，避免多余延迟）。

## Beta 验收修复：整条回答高亮、缩放百分比提示、移除 ZCode 文案（2026-12-18 追加，当前最新）

- **整条回答出现蓝色标记（截图现象）**：截图里回答正文整体蓝底虚线并非文字被选中，而是 `.explored-mark` 深究标记。未选中文字直接点「新开子窗口深究」会以整条回答作为片段创建子会话，`applyExplorationMarks` 把整段文本都包成 `mark.explored-mark`（`--brass` 浅蓝 30% + 虚线），看起来像全选。修复：`ReaderChatPanel.svelte` 的 `applyExplorationMarks` 跳过与整条回答文本相同的整条深究记录，整条回答只在下方「已深究子窗口」列表保留入口，不再整段高亮；只选中部分文字深究仍正常高亮该片段。新增 `ReaderChatPanel.test.ts` 用例验证整条深究无 `mark.explored-mark` 且列表仍显示「已深究子窗口 1」。
- **Ctrl+滚轮缩放时显示百分比**：`App.svelte` 监听 `lo:ui-zoom` 事件，在页面顶部居中显示玻璃胶囊百分比（如「84%」），1.1 秒后自动淡出，无鼠标事件拦截（`pointer-events: none`）；设置里的连续滑块仍有实时百分比读数。
- **删除深色模式里的 ZCode 文字说明**：`theme.ts` 深色描述改为「近黑夜色 · 浅色正文 · 天青强调」；`releaseNotes.ts` 对应更新说明改为「深色模式改为近黑夜色（#0f1419）背景、深灰面板与天青强调色（#7dd3fc），并优化深色模式下的页面显示」。构建产物核对已无 `ZCode/zcode` 字样。
- **检查与构建**：`npm run check` 0 errors / 0 warnings；`npm test` **110 个文件 / 879 项全部通过**（含并发新增的语音校对测试）；`npm run build` 成功；`npm run beta:build` 退出码 0，构建产物含 `zoom-hud` 与更新后的文案。
- **最新 Beta 安装包**：`src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.2_x64-setup.exe`，**119,599,525 字节**（114.06 MiB），SHA-256 `A50D223AA37B0D4DB809011D00149976A3034CF9BD3D78A4064E6F56E1C1822C`；仅关闭 Beta 进程后静默覆盖安装一次退出码 0，已安装 `learning-os.exe` 更新（106,464,768 字节，版本 `319.0.2`，修改时间 2026-12-18 22:03:46）并重新启动 Beta；正式版 `E:\Learning OS`（`319.0.1`）及进程未动。此前各节安装包大小/SHA-256 为历史构建记录，以本节为准；未发布 R2 / GitHub Release / 官网，未运行 git 提交类命令。

## 记忆系统改良交付（M1–M4 / G1–G4 / R1–R5，2026-12-18 追加，当前最新）

按 `docs/requests/deepseek-memory-319.0.2.md` 在 319.0.2 工作区上追加，不升版本号、不回退既有修复与并行改动（引用/深究子窗口、语音校对、每日签到、深色配色等均保留）。

### 已交付实现

| 编号 | 交付 |
|---|---|
| M1 | 新增 `companionPref.ts`：伴学默认开启（无显式偏好时），阅读/课堂/备考共用；设置 › 阅读与语音新增「伴学与回忆」开关并记住选择；用户手动收起的侧栏（ReaderView 沿用 `courseChat`/`englishChat` 键，Lesson/Exam 新增显式键）优先保留；关闭开关只关闭默认展开与主动提示，普通问答、已有图形与手动回忆仍可用。 |
| M2/M3 | `companion.ts` 新增共享 `TEACHING_POLICY` 与 `teachingGuidance`，两个问答面板共用：先答当前问题、简洁直奔主题、问单步只解释该步、不每次附口诀/追问/练习；问“为什么”补依据；仅在“还是看不懂/太抽象/打比方”等追问时展开类比并逐项对应回原理，再次卡住退到前置概念/换图/例子，下一题恢复简洁；保留 direct/socratic/critique 等五种思考方式语义。 |
| M4 | 两个面板加入本地主动提示与自然重现：回答完成后给一条可关闭的「试着回忆 / 考考我」提示；选区稳定约 900ms 后给一条可关闭提示；换页/切课/输入中/侧栏关闭时不展示、不抢焦点；过时定时器与异步结果按序号/上下文丢弃；提示不发起任何模型请求；已关闭提示持久记忆。 |
| G1/G2 | `src/lib/diagram.ts` 定义版本化 `lo-diagram` JSON 与共享格式示例/提示词；`DiagramBlock.svelte` 本地生成 SVG：plot/graph、点线曲线、区域（竖/横/多边形）、扇形/弧、动态 `{表达式}` 标签、`seq` 数组、参数滑块、步骤前后/播放暂停、隐藏/揭晓标注、放大浮层/复位；支持键盘（←/→/空格/Esc）与 prefers-reduced-motion；SVG 通过本地命令式渲染（SVG DOM action）保证动态步骤/标签更新可靠。 |
| G3/G4 | `markdown.ts` 标记未闭合围栏；`SafeMarkdown.svelte` 仅在 `diagrams` 教学内容启用：流式未闭合显示占位，截断/非法/未知版本/超限/未知属性回退说明+可展开源码，保留其余正文/公式；校验只允许白名单图元、属性、颜色、数值范围、元素/步骤/表达式深度与长度、字符串长度（14000 字符/70 图元/40 步骤等）；无 eval/Function/HTML/原始 SVG/外部资源，文字以文本节点渲染。 |
| R1/R2 | `recall.ts` + `RecallPanel.svelte`：从教材选段（阅读器划词工具条「试着回忆」、课堂伴学「回忆选中」）或 AI 回答进入右侧练习副本；线索支持「换个记法」；遮词（公式按完整片段遮挡并保留数学排版）→ 提纲 → 独立复述；点击空白单独揭晓/揭晓下一个/全部/看线索/对照原文/跳过；图上标注可隐藏再揭晓；无 AI 亦可使用并回看来源；不修改原文或消息。 |
| R3 | 「考考我」收起本轮答案（练习面板替换会话视图），一次一题；支持打字、语音输入（复用 VoiceInputButton）与默想自评；答错用本地关键点/限定词检查指出具体缺口并给最少提示；答对给迁移条件问题；「直接看答案」立即展开；看过答案/提示/揭晓/跳过时明确不计独立掌握。 |
| R4 | 本地 `findRecallSuggestion` 仅在同资料同页/同块或同课堂+主题词重叠≥2 时引用已保存线索，记忆开关关闭/来源删除/线索移除即安静；侧栏显示「上次你在这里记过…」可「再看一眼」或「回看来源」；面板头部提供「三分钟回忆」，从当前会话实际回答中取 1–3 题（不凑数、可随时关闭/跳过），小结只把用户勾选的「仍然困难」题保存为线索。 |
| R5 | 线索存于现有 `metadata` 记录 `recall-items-v1`（不新增表、不改旧表结构；备份/同步沿用 metadata）；支持查看/修正/移除线索；用户显式点击「加入复习」才创建 FSRS 卡，正面为问题、背面为关键解释（含可重绘 `lo-diagram`）+ 来源；并发/重复点击与移除线索后重建均按来源/内容去重只保留一张；跳过不写 FSRS、不改复习排期；不修改 Inquiry 状态，不从单次提问推断薄弱点。 |

### 实测证据（按验收编号）

- **已通过（无头 Chrome + 本地脚本化 AI，按 `lo-diagram` 格式返回；同一套构建产物）**：
  - T1 追问策略与交互图：向脚本化 AI 问极坐标问题后追问「还是很难理解」，返回类比+图；图显示 27 个图元、12 个标签，拖动半径 r 从 1.5→3 时标签由 `半径 r = 1.5` 变为 `半径 r = 3`；下一步切换步骤、隐藏标注出现 `？`、放大/关闭浮层后页面 `overflowX=0`、`scrollY` 不变。提示词单测确认追问才展开类比并保留五种思考方式。
  - T2 换序区域：渲染阴影区域、竖切/横切步骤与隐藏标注；切到第 2 步后步骤文案、横切线、`0 ≤ y ≤ 1，y ≤ x ≤ √y` 标签均正确更新（改用命令式 SVG DOM 渲染修复了内联 SVG 动态标签更新丢失问题）；窄栏无横向溢出。
  - T4 二分查找：`seq` 数组图 6 格，步骤 1→2 文案与高亮中点从 2 变 4；单步策略由提示词测试覆盖。
  - T6 取消/坏图/截断：非法 `href`/外链、超大数据、未知版本、未闭合围栏均回退为说明+折叠源码；其他正文与公式仍显示；未创建 `img`/`script`；流式未闭合显示「正在绘制图形…」占位；重载历史后本地重绘正常。
  - T3 选区与回忆：划词工具条出现「翻译/朗读/试着回忆/复制/摘录入库」，点击「试着回忆」打开面板并带选区来源；回忆线索→遮词→独立复述→检查可完成；答错本地检查指出缺失限定词（如「全区间/统一」）；考核流程可看提示、看答案、跳过。
  - T7 线索与卡片：保存线索、修改线索、加入复习后按钮变「已在复习中」，复习页卡片正面为问题、翻背面可重绘图形且无原始代码块，来源行存在；移除线索后自然重现提示消失，卡片保留；单元测试覆盖并发重复制卡只一张、跳过不排期、评分后 FSRS reps 增加。
  - M1/M4：阅读器在无显式偏好时默认打开问答栏；回答后出现可关闭提示条；关闭伴学开关后不再出现提示；设置页开关显示且可读写；提示不触发 `sendChatMessageStream`（面板测试断言只调用原 1 次）。
- **未实测 / 待 Beta 人工验收**：
  - 未使用真实付费/账号模型逐题验证 T1–T4 的实际回答内容（以免消耗用户账号额度；仅以相同格式的脚本化响应验证渲染、交互与解析）。提示词已加强为几何/极坐标/积分区域/函数图像/算法步骤优先配图，并在追问「还是很难理解」时明确要求配图，但真实模型是否稳定按格式输出仍需用户在 Beta 实测。
  - T5 真实多课程切换、PDF 缩放/滚动与语音转写联调未逐项手测；自动化测试覆盖了模式持久化、无额外模型请求、无 AI 手动回忆与离线重绘。
  - T8 未构造隔离的 319.0.1 数据快照逐项回归；本次未改 IndexedDB 表结构（仅新增 metadata 键与 localStorage 偏好），覆盖安装本机 Beta 后既有数据/设置（设置页、会话、示例资料）仍可读取。原 15 条修复与追加修复由既有自动化测试（110 文件 / 879 项）回归通过，未逐条再做人工 Beta 复验。
- **已知限制**：
  - 本地复述检查是关键词/限定词/二元组启发式，不联网判分；允许用户自评、对照原文或跳过，存在少量误判可能。
  - 「三分钟回忆」按内容取最多 3 题并允许跳过/关闭，不是强制倒计时。
  - 线索移除为 `recall-items-v1` 内软删除，不进入回收站；已确认的 FSRS 卡保留在复习队列。
  - 图表校验严格（未知属性/图元直接回退），图元上限 70、标签上限 96、代码 14000 字符；不合法图只影响该图，其余回答正常显示。
  - 自然重现仅在强证据（同资料同页/同块，或同课堂且主题词重叠≥2）时出现；不满足时保持安静。

### 变更文件（本轮新增/修改）

- 新增：`src/lib/diagram.ts`、`src/lib/recall.ts`、`src/components/DiagramBlock.svelte`、`src/components/RecallPanel.svelte`、`src/components/companionPref.ts`；测试 `src/lib/diagram.test.ts`、`src/lib/recall.test.ts`、`src/lib/companion-policy.test.ts`、`src/components/SafeMarkdown.diagram.test.ts`、`src/components/RecallPanel.test.ts`、`src/components/companionPref.test.ts`。
- 修改：`src/lib/index.ts`（追加导出绘图与回忆 API/类型，既有导出未变）、`src/lib/chat-store.ts`（调用共享策略并传入最新问题/追问轮数）、`src/lib/companion.ts`（共享教学策略/追问指导/图表格式提示）、`src/lib/markdown.ts`（未闭合围栏标记）、`src/components/SafeMarkdown.svelte`、`src/components/AnswerActions.svelte`、`src/components/SelectionToolbar.svelte`、`src/components/reader/ReaderChatPanel.svelte`、`src/components/CompanionPanel.svelte`、`src/components/reader/ChatSubWindow.svelte`、`src/components/footprints/InquiryPane.svelte`、`src/components/footprints/NotesPane.svelte`、`src/views/ReaderView.svelte`、`src/views/LessonView.svelte`、`src/views/ExamPrepView.svelte`、`src/views/SettingsView.svelte`、`src/views/ReviewView.svelte`、测试 `ReaderChatPanel.test.ts` / `CompanionPanel.test.ts`。
- 接口/契约：`types.ts` 未改；`index.ts` 仅追加 `parseDiagramSpec`/`DIAGRAM_*`/表达式工具、`onRecallChanged`/`recallClueOptions`/`recallSourceFromItem` 等回忆函数与类型导出（已记录于 `docs/requests/deepseek.md`）。

### 检查与 Beta

- `npm run check`：`svelte-check found 0 errors and 0 warnings`。
- `npm test`：`Test Files 110 passed (110)`，`Tests 879 passed (879)`（新增 6 个测试文件 25 项；面板测试追加 4 项；其余为本轮并行导入的既有测试）。`stats.test.ts` 性能断言曾出现一次并发波动，单独重跑及最终完整重跑均通过。
- `npm run build`：成功（502 modules；首屏 JS 429.97 kB / gzip 145.68 kB）。
- `npm run beta:build`：成功（502 modules，NSIS 114.06 MiB）；当前安装包 `src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.2_x64-setup.exe`，**119,595,664 字节**，SHA-256 `CAAB2C86B830A867CE266C2FE8A156D8BF41EEB25171D4BC3FAEC594F4347EC7`。清理并发构建残留后静默覆盖安装退出码 0；本机已安装 `%LOCALAPPDATA%\Learning OS Beta\learning-os.exe` 版本 319.0.2（SHA-256 `A4E5B575AD37DDDA7A26FBB6FFC052B2A049C6C51C8EB0D1ACDC188BD1F9A9E9`，22:13:56 构建），在已安装 Beta 页面内核对加载脚本包含本轮 `优先配一幅图` 提示词、`recall-items-v1` 数据键，`get_desktop_config` 返回 5191/5190，`GET /api/v1/models` 返回 200（`asr-base` 已安装）。卸载注册表 InstallLocation 已修正回 `C:\Users\21715\AppData\Local\Learning OS Beta`；Beta 已干净重启并在 5190/5191 运行；正式版 `E:\Learning OS` 仍为 319.0.1 且进程/文件未动；未发布正式版、未运行 git 提交类命令。

## Beta 验收修复：足迹问题区分有效疑惑并展示原文片段（2026-12-18 追加）

- **反馈**：足迹「我的所有问题」直接照搬原始提问，出现「画个图」「这段在说什么」等无效问题；应展示疑惑对应的内容，而不是复制提问。
- **改动**：
  - `src/lib/types.ts`：`Inquiry` 增加可选 `excerpt?: string`（资料原文摘录/选中文本，240 字符内）；`inquiries.ts`：`CreateInquiryInput` 增加 `excerpt?`；`src/lib/index.ts` 追加导出 `isUtilityPrompt`（已登记至 `docs/requests/deepseek-inquiry-display.md`）。
  - `src/lib/inquiries-store.ts`：新增 `inquiryExcerpt({ selection?, articleId?, page? })`（优先选区，其次当前资料页文本/文章块）并在 `createInquiry` 保存 excerpt；`listInquiries` 对 `kindSource==='rule'` 或缺少 `kind` 的旧记录按新规则重新分类，并为缺少 excerpt 的文章类提问从其资料页/文章回填（一次性写回，不改 `kindSource` 为 `user`/`ai` 或仅有 `kind` 无来源的记录）。
  - `src/lib/chat-store.ts`：创建提问前计算 excerpt 并写入 `createInquiry`；`src/components/reader/ReaderChatPanel.svelte` 发送时把读者选区 `selection` 放入 `context`（此前遗漏，导致阅读器提问丢失选区）。
  - `src/lib/inquiry-kind.ts`：新增 `isUtilityPrompt()`：识别快捷起手式（「这段在说什么」「挑几个生词讲讲」「带我做第一题」「这页考什么」「先讲讲考点」「这页讲了什么」「帮我出两道题」「随便问问」及同类「这段/这页…说什么/讲什么」）与画图/格式类操作指令（画个图、帮我画一张示意图等），归类为 `general`（一般提问），不再算待验证知识卡点。
  - `src/components/footprints/InquiryPane.svelte`：默认筛选改为「知识卡点」；快捷/操作类提问从问题列表隐藏（除非用户把回答标为「没懂」或手动改类）；列表优先以 excerpt 作为标题（最多 96 字），下方小字「问：<原提问>」；元信息补充文章标题与页码；展开详情顶部显示「你问的是这部分」摘录 + 提问，再显示当时回答；搜索同时匹配 excerpt；计数按当前筛选显示。`src/views/FootprintsView.svelte` 同步说明文案。
- **实测（已安装 Beta 真实数据 + WebView2 调试端口核对页面文本）**：
  - 原有 4 条 `画个图`×2、`这段在说什么`×2（均为 `kind=knowledge, kindSource=rule`）被重分类为 general 并回填《Small Habits, Strong Memory》第 2 页原文摘录；
  - 修复前默认「全部」显示 4 条原始提问且「4 个卡点还没验证」；修复后默认「知识卡点」显示「共 1 个知识卡点，1 个还没验证」且该条（`讲讲抛体运动`）以原文摘录为标题、下附「问：讲讲抛体运动」及文章/页码；切到「一般提问」时旧条目以「原文摘录标题 + 问：画个图/这段在说什么 + 文章名·第 2 页 + 一般提问」呈现，展开显示「你问的是这部分」完整摘录与回答；最终版把快捷/画图条从问题列表隐藏，默认视图干净无「画个图/这段在说什么」条目。
- **检查与构建**：
  - `npm run check`：**0 errors / 0 warnings**。
  - `npx vitest run src/lib/inquiry-kind.test.ts src/lib/chat-v1.test.ts src/lib/answer-actions.test.ts src/lib/contract.test.ts src/components/reader/ReaderChatPanel.test.ts`：**5 个文件 / 238 项全部通过**（新增：快捷/画图归一般提问、旧记录重分类与 excerpt 回填、选中文本写入 excerpt）。
  - 最终 `npm run beta:build` 成功：安装包 `Learning OS Beta_319.0.2_x64-setup.exe` **119,593,488 字节**（22:32:30，SHA-256 `5F7E23452BAC9AF6B1A9B8A3DD751AF40C56893D07BFD96D88A6024923B9ACC1`）；静默安装首次返回 2（旧进程退出竞态），重试退出码 0；已安装 `learning-os.exe`（106,464,768 字节，22:31:20 构建，SHA-256 `18760EEF90C397A2EB311BB8074114FFFD1A8D7B9CCE1CD20C36B472BAE55FFA`）并正常重启（PID 65816，5190/5191 正常，`GET /api/v1/models` 返回 `asr-base` 已安装）。
  - 正式版 `E:\Learning OS`（319.0.1）及进程未动；未运行 git 提交类命令。

## Beta 验收新增：请求失败重发与撤回修改（2026-12-18 追加，当前最新）

- **反馈**：AI 请求失败后，已发出的提问下面没有操作入口；希望有「重新发送」按钮，也可以撤回已发送信息修改，旧回复立即删除、重新展示新回答（截图场景为「讲讲抛体运动」超时后；上方旧图报 `elements[0].shape 无效` 是旧回答里的坏绘图源码回退，撤回修改重发后旧回答一并移除）。
- **改动**：
  - `src/lib/chat-store.ts` / `chat.ts` / `index.ts`：追加 `withdrawChatMessage(messageId)`（已登记 `docs/requests/deepseek.md`，既有契约与 `types.ts` 未改）。只允许撤回用户自己的消息；删除该消息及同一会话之后的所有消息；递归删除挂在被删回答上的深究子窗口及其消息；软删除关联 `inquiries`（撤回后重新发送不会在足迹留下重复问题）；移除被删回答对应的 `chat_asked` 时间线；找不到/撤回回答时抛中文错误；触发 `onChatChanged` 及必要的 `onInquiriesChanged`/`onTimelineChanged`。
  - `src/components/reader/ReaderChatPanel.svelte`：每条用户提问下都有「撤回修改」；最后一条未收到回复的提问（失败、超时、手动停止或刷新后遗留）额外显示「未收到回复」+「重新发送」。重新发送会先撤回旧失败提问再以新提问重发，不产生两条同文提问；修改会立即删除该提问旧回复及其后续轮次，把原问题和原引用填回输入框并聚焦，可按原思考方式/来源模式重新发送。若旧回答挂着当前打开的深究子窗口，会同步关闭；若全部清空则恢复欢迎开场。请求在写入用户消息前失败时，用临时失败气泡保留原文与引用，同样可重发或改后发送。
  - `src/components/CompanionPanel.svelte`：同样接入「重新发送 / 撤回修改」；编辑或重发时保留图片附件（已保存的 `assetId` 与尚未落库的临时 `dataUrl` 失败上下文都会随撤回恢复，避免改问丢图）。
  - `src/components/reader/ChatSubWindow.svelte`：深究子窗口同样支持失败重发与撤回修改，重发保持 `recordInquiry: false`。
  - 三个面板的按钮均带禁用态，生成中不误触；所有撤回都直接更新本地消息列表，旧回答不保留在界面。
- **测试（新增 9 条）**：
  - `src/lib/chat-withdraw.test.ts`（2）：截断删除与深究子窗口级联、关联问题软删、时间线清理、拒绝撤回助手消息/不存在消息。
  - `src/components/reader/ReaderChatPanel.test.ts`（+3）：失败后重发、撤回修改删除旧回答并展示新回答、写入前失败保留临时失败气泡并可重发。
  - `src/components/CompanionPanel.test.ts`（+2）：失败重发、撤回修改替换旧回答。
  - `src/components/reader/ChatSubWindow.test.ts`（2）：子窗口失败重发（不改 inquiry 记录）、撤回修改替换。
  - `npm run check`：**0 errors / 0 warnings**。
  - `npm test`：**112 个测试文件 / 889 项全部通过**。
  - `npm run build`：成功（502 modules，入口 JS 430.82 kB / gzip 146.20 kB）。
- **Beta 构建与安装**：
  - `npm run beta:build` 成功：安装包 `Learning OS Beta_319.0.2_x64-setup.exe` **119,602,720 字节**（22:41:25，SHA-256 `C018BAA5276CA19306E559B8FF1AA3B2E31184B52927DD01DCBD9843045F4191`）；静默安装退出码 0。
  - 已安装 `%LOCALAPPDATA%\Learning OS Beta\learning-os.exe` **106,468,864 字节**（22:40:10，SHA-256 `E17373B00DED5226BED2B4A46CE8B3CDA1F0FC036E1B63379B7169327E2E7EC0`）；Beta 进程 PID 46364 已重启，5190/5191 监听正常。
  - 正式版 `E:\Learning OS`（319.0.1）未安装/未改动；未运行 git 提交类命令。

## Beta 验收修复：AI 测试连接超时（本地转发走系统代理，2026-12-18 追加）

- **现象**：设置 › 多服务商优先级里「DeepSeek（Beta 默认）」点「测试连接」报「AI 服务暂时不可用，请稍后再试（AI 服务响应超时，请稍后再试）」。
- **原因**：桌面版 AI 请求经本地数据服务 `/api/v1/ai-forward` 用 Node `https.request` 直连上游；Node 侧车不继承 Windows 系统代理。本机系统代理为 `127.0.0.1:7897`，`api.deepseek.com` 直连间歇性连接超时（实测 5 次直连 1 次 10.6 秒 `UND_ERR_CONNECT_TIMEOUT`，其余 75–162 ms；经系统代理 5/5 成功 236–454 ms）；直连挂起直到 60 秒 socket 超时返回 `AI_TIMEOUT` 即该提示。
- **修复**：
  - 新增 `server/proxy.mjs`：读取 HKCU Internet Settings 的 `ProxyEnable`/`ProxyServer`，只接受已启用的本机回环 HTTP 代理（`127.0.0.1/localhost:port`，优先 `https=` 项，支持裸 `127.0.0.1:port`，5 秒缓存）；不接受请求传入代理、不关闭 TLS 校验。
  - `server/index.mjs` `forwardAi` 改为 async：对非 `127.0.0.1/localhost/[::1]` 上游使用 `http(s).Agent({keepAlive:false, proxyEnv})`（Node 24 原生 CONNECT 隧道），本地上游仍直连；响应结束/失败/取消时销毁 agent。
  - `scripts/prepare-tauri.mjs` 的 `serverFiles` 增加 `proxy.mjs`，确保打包进安装资源目录。
- **实测**：
  - 临时数据服务 5198 + Beta 默认密钥：经新转发器 5/5 成功，耗时 236–454 ms；
  - 安装新 Beta 后经 5191 `/api/v1/ai-forward` 连测 4 次全部 200，耗时 293–1160 ms；
  - `server/service.test.mjs` / `server/fts.test.mjs`：**2 个文件 / 17 项全部通过**（本地上游 ai-forward 测试不受系统代理影响）。
  - 最终 `npm run beta:build` 成功：安装包 `Learning OS Beta_319.0.2_x64-setup.exe` **119,609,602 字节**（22:43:17，SHA-256 `9F58700C317A51DB57515D7C2883B34F0BA1A4F60236949E02981118009FC097`）；已安装 `learning-os.exe` 106,468,864 字节（22:41:56，SHA-256 `5CB65C43E253803C2467E28AF4C57BBEF9783E0227DA5A82D62BF3EB972DBE9A`），安装目录 `server/` 已含 `proxy.mjs`、`index.mjs` 含 `systemProxyEnv`；Beta 已重启运行（PID 75236，5190/5191 正常，`asr-base` 已安装）。正式版 `E:\Learning OS`（319.0.1）未动；未运行 git 提交类命令。

## Beta 验收新增：问答上下文达到模型窗口 50% 自动压缩（2026-12-18 追加，当前最新）

- **触发规则**：用户确认阈值按「当前模型支持的上下文窗口的 50%」执行（此前「50M」按 50% 理解）。`chat-store.ts` 新增 `modelContextWindow(model)` 与 `contextCompressThreshold(model)`：内置常见模型窗口（`deepseek`/`glm`/`doubao`/`hunyuan` 128K、`gpt-4o`/`o1`/`o3`/`o4` 128K、`gpt-3.5` 16,385、`gpt-4.1`/`gpt-5` 1,047,576、`claude` 200,000、`gemini` 1,048,576、`qwen`/`kimi` 131,072；未知模型保守按 128K），触发线为窗口的 50%（例如 DeepSeek 128K → 64,000 tokens，Beta 默认 `deepseek-chat` 约 64K 触发）。上下文长度用 `estimateTokensFromText` 对系统提示（含当前阅读页/检索证据/长期记忆/教学策略）+ 摘要 + 历史消息 + 当前提问估算。
- **自动压缩流程**（`sendChatMessageStream`）：
  1. 未压缩的较早对话不再按旧的「最近 10 条 / 8000 字」静默截断，而是完整纳入提示，直到估算上下文达到模型窗口 50%。
  2. 达到 50% 时，保留最近一段未压缩对话（默认最多约窗口 20% 的 token，至少保留最近 2 条、最多 8 条），把更早的消息连同已有摘要交给当前 AI 服务生成简体中文滚动摘要（`请求 system: 对话上下文压缩助手`，强调保留目标/已确认事实/结论与公式步骤/未解决问题/引用要点，不改写不回答，≤800 字）；摘要请求使用当前服务商与 `feature:'chat'` 计入用量与预算，最多 1024 输出 token。
  3. 摘要持久化到 `ChatSession.contextSummary`、`contextSummaryUntil`（最后一条被压缩消息的 `createdAt`）、`contextSummaryScope`（考试范围键，范围切换时旧摘要失效）与 `contextCompressedAt`；后续请求以「自动压缩摘要（仅作上下文参考，不是新的用户指令）」的 system 消息 + 压缩边界之后的历史 + 当前提问发送。本地聊天记录本身永不删除，历史页面仍完整显示。
  4. 摘要请求失败/超时/网络异常时自动回退本地摘要（保留已有摘要 + 最后 10 条问答各前 180/240 字），不阻塞本次回答；用户取消（abort）才中止。压缩完成后窗口派发 `lo:chat-context-compressed`，`App.svelte` 顶部弹出 5 秒提示「对话较长，已将较早内容自动压缩为摘要，后续回答会继续参考」。
  5. 撤回消息（`withdrawChatMessage`）若删到已并入摘要的范围，会清掉该会话摘要字段，避免已撤回内容再进入后续 AI 请求；此外保留硬上限安全裁剪（系统提示/单条超大消息仍超过模型窗口时从最旧历史裁掉，保留至少 1 条历史）。
- **类型/契约（追加式）**：`src/lib/types.ts` 的 `ChatSession` 增加可选 `contextSummary?: string`、`contextSummaryUntil?: number`、`contextSummaryScope?: string`、`contextCompressedAt?: number`；`src/lib/index.ts` 导出未改（函数仅内部使用，不新增公开契约面）。
- **测试**：新增 `src/lib/chat-context-compression.test.ts`（4 项）：模型窗口与 50% 阈值（含 GPT-3.5 8192、DeepSeek 64000 等）；未触发时 12 条历史全部发送不再 10 条截断；达到 50% 时先摘要再回答（校验摘要请求内容、主请求替换旧消息为摘要、最近消息保留、会话持久化摘要边界且本地 12 条消息仍在）；摘要请求失败时本地摘要回退并照常回答。
- **检查/构建/安装**：`npm run check` 0 errors / 0 warnings；`npm test` **113 个文件 / 893 项全部通过**；`npm run build` 成功（502 modules）；`npm run beta:build` 退出码 0，构建产物含 `对话上下文压缩助手` / `lo:chat-context-compressed` 且无 ZCode 字样。最新 Beta 安装包 `Learning OS Beta_319.0.2_x64-setup.exe` **119,618,834 字节**（22:47:22，SHA-256 `C7D2289FAF207403151B0818A45229AE740A2999C9DA2274262F2E298EAFC18C`）；仅关闭 Beta 后静默覆盖安装退出码 0，已安装 `learning-os.exe` 106,468,864 字节（22:46:06，SHA-256 `1B411FB9381C1E31B15A2BE48B84E0F8A297E2947CFD1B51FE14FD3FAAF3EC16`；版本 319.0.2）并重启 Beta。正式版 `E:\Learning OS`（319.0.1）及进程未动；未发布 R2 / GitHub Release / 官网，未运行 git 提交类命令。注：仓库同时有其它并发构建/安装写入报告，以上为本次安装后核对值。

## Beta 验收修复：考点梳理自由首版、刷新换版式、跨科目沿用与自动落地课程材料（2026-12-19 追加，当前最新）

- **反馈**：考点梳理输出长度不够，输出一半就中断；每次生成的格式都不同；梳理出的考点自动落地课程材料。用户进一步明确规则：
  1. 采用旧版方式，**第一次生成让模型自由发挥**；
  2. 每次点刷新，就对模型说**换一种输出版式**；
  3. 如果没有刷新，下次别的科目或材料生成时**参照已经生成的考点梳理版式**；
  4. 如果只有阅读材料、没有试卷，不应凭空生成“题型与分值分布/常见题型/重要程度”。
  5. 后续反馈：现在考点梳理的格式排版与数学输出不如之前好；并要求考点梳理进度不要显示生成字数，改为百分比呈现。
- **根因**：
  - 考点梳理此前复用 `ask()` 的 `maxTokens: 4096`；当模型（尤其思考模型）耗尽 token 触发 `finish_reason=length` 时，`streamComplete` 只要已有部分正文就静默返回半截，既不报错也不续写。
  - 旧提示词只有“按章节梳理考点和题型，输出中文 Markdown 和 LaTeX”，没有版式约束，模型每次自由发挥；`generateExamSheet` 只写 `examSheets`，没有写回课程资料。
  - `collectExamScope` 原先只收集 `referenceArticleIds` 与课堂 `articleIds` 的资料；用户只在课程上传阅读材料、未建课堂/未手动关联时不会进入范围。
  - 中途误做成“固定六部分模板（含题型/分值/重要程度）”，其中部分字段无试卷依据；现按用户澄清改为“首次自由版式 + 刷新换版式 + 跨科目沿用”。
- **最终实现**：
  - `src/lib/ai.ts`：拆出内部 `streamCompleteWithFinish` 返回 `{ text, finishReason }`，`streamComplete` 保持原签名和返回值；不改对外契约。
  - `src/lib/study-ai.ts`：新增 `askLong`：考点梳理专用 `maxTokens: 8192`（此前 4096），检测 `length` / `max_tokens` / `max_output_tokens` / `max_length` 后最多续写 4 轮（把已生成内容作为 assistant 上下文，要求从截断处继续、不重复），拼接时保持 Markdown 块边界；流式进度同步累计全文。
  - `src/lib/exam-plans-store.ts`：
    - `collectExamScope` 收集计划关联课程下全部有效课程资料（排除自动生成的「备考 · 考点梳理」资料本身，避免下一轮自我引用）；资料无 `blocks` 时从 `materialPages` 提取正文（PDF 等）。
    - **AI 输入只放资料汇编**（考试信息、资料清单、已有学习记录、**课堂笔记/知识笔记优先**（保留 Markdown/LaTeX），再放资料原文（保留标题与公式），上限约 18000 字；不把本地兜底模板塞进模型输入），兼顾首次自由排版与笔记中的公式/格式质量。
    - 提示词增加**排版与公式要求**：结构清晰、层次分明，使用 Markdown 多级标题/加粗/列表或表格；数学公式必须用规范 LaTeX（行内 `$...$`、独立 `$$...$$` 或 `\[...\]`），保留上下标、分式、根号、极限、积分、矩阵等，不得改写成纯文本、残缺或省略公式；定义/定理条件/推导步骤/结论写完整。
    - 版式参考元数据改为 `exam-outline-style-v2`，只保存 AI 成功输出的版式，**不让本地兜底或旧固定模板污染后续参考**，也不再回退读取旧 outline；首次新科目若没有 v2 参考则自由排版。
    - 修复截图中的“局部乱码”：根因是模型在 Markdown 表格里写了行列式/绝对值 `$|A| \neq 0$`，表格按 `|` 拆列把 `|A|` 的竖线当成分列符，导致 `$`、`A`、`\neq 0$` 散落到不同单元格。`src/lib/markdown.ts` 的 `splitTableRow` 现在会先识别并整段保留 `$...$`、`$$...$$`、`\(...\)`、`\[...\]` 数学片段（`$|A| \neq 0$`、`$\left|A\right|$` 等），不再拆列；`src/lib/markdown.test.ts` 新增回归测试。
    - **首次（该计划没有历史 outline）**：若本地元数据 `exam-outline-style-v1` 已有上一次生成的考点梳理（旧数据回退取最近一份有效 outline sheet），把它的 Markdown 作为【版式参考】放入 system prompt，要求保持相同版式风格但只参考版式、不照抄内容、不复制具体知识点；若没有历史参考则提示“首次生成，自由选择一种清晰、稳定的 Markdown 版式，不套固定模板”。
    - **刷新（该计划已有 outline）**：把上一版 Markdown 作为【上一版】放入 prompt，明确要求“刷新一版：换一种输出版式，标题命名、层级、表格/清单/分块等组织方式必须与上一版明显不同，不要照抄上一版版式”。
    - **每次生成（含刷新）后**用本次结果更新 `exam-outline-style-v2`（仅 AI 输出）与 `exam-outline-materials-v1`：复制/清理模型原始输出（只去外层代码围栏，不再强制六段/固定标题/固定表格），不把 AI 输出归一成固定模板；刷新得到的新版式成为下一次新科目/新材料首次生成的版式参考。
    - 保留无试卷不推断题型/分值规则：system prompt 明确“资料可能只有教材/讲义/阅读材料而没有试卷；没有试卷或明确依据时不要推断题型、分值、高频或考试重点……资料没写的写‘资料未提供’”，模型可自由决定版式但不能编造依据外内容。
    - 自动写入/更新课程资料：`kind: 'markdown'`、`sourceType: 'notes'`、`source: '备考 · 考点梳理'`、标题 `考试名 · 考点梳理`、`rawMarkdown` 与纯文本块，归属第一门关联课程；重复刷新只更新同一份资料不重复创建；新增导出 `getExamOutlineMaterial(planId)`（已登记 `docs/requests/deepseek.md`）。无 AI 时保留按资料原文/笔记提取的六部分本地整理版作为兜底（不含题型/分值等无依据字段）。
  - `src/lib/exam-outline.ts`：移除固定六段输出规范化；保留资料驱动的本地兜底模板（`一、范围与资料`…`六、自测清单`，仅从阅读材料标题/正文、公式、笔记与已有记录提取，无试卷字段）；新增 `buildOutlinePrompt({ previous?, styleReference? })`（三种提示：首次自由、沿用参考版式、刷新换版式）和 `cleanOutlineOutput`（只清理外层代码围栏）；`OUTLINE_MATERIAL_SOURCE` 供范围收集排除自生成资料。
  - `src/views/ExamPrepView.svelte`：首次按钮「梳理考点」，首次提示“首次自由排版，之后沿用”；已有梳理后「查看考点梳理」+「刷新一版」（title“换一种输出版式重新梳理”）；生成中不再显示生成字数，改为**百分比 + 进度条**（`outlineProgress` 0–100%，按流式内容估算平滑增长、95% 封顶，完成/写入资料后 100%）；打开结果标“版式可刷新”，显示自动保存的课程资料与打开入口。
- **测试**：
  - `src/lib/exam-outline.test.ts`（5 项）：本地兜底模板 + 自动创建/更新唯一课程资料（不重复创建）；**仅上传阅读材料、无试卷无课堂**时输出真实材料章节/原文且不含题型/分值字段；AI 首次原始输出按自由版式原样保存、下一科目 prompt 带【版式参考】沿用其版式、同一计划再次生成带【上一版】与“换一种输出版式”、刷新后的版式成为下一新科目的参考（同时校验输入为课堂笔记优先的资料汇编、不含本地模板，并含规范 LaTeX 排版要求）；本地兜底不会作为 AI 版式参考；SSE `finish_reason=length` 触发第 2 次续写并保留自由输出。
  - `src/views/ExamPrepView.test.ts` 更新 1 项：界面显示「梳理考点」、刷新一版换版式、仅据资料提示、自动落地课程资料并打开。
  - `npm run check`：**0 errors / 0 warnings**。
  - `npm test`：**124 个测试文件 / 937 项全部通过**（含表格内数学竖线回归测试）。
  - `npm run build`：成功（519 modules）。
- **Beta 构建与安装**：
  - `npm run beta:build` 成功：安装包 `Learning OS Beta_319.0.2_x64-setup.exe` **120,510,102 字节**（15:34:29，SHA-256 `140F2EB5F35367305B9FF83D7BE8E0DDA3AB2592DDF03A1E4BC8E7A2234815FD`）；静默安装退出码 0。
  - 已安装 `%LOCALAPPDATA%\Learning OS Beta\learning-os.exe` **107,361,792 字节**（15:33:20，SHA-256 `7AC9D993FE5DE87888B560090FA6BD9AD4F385735B86B83BDBE8CB8072917466`）；Beta 已重启（PID 73012），5190/5191 监听正常。
  - 正式版 `E:\Learning OS`（319.0.2）未安装/未改动。
  - 说明：历史已生成的考点梳理不会自动重写，点「刷新一版」后会换版式并写入/更新课程资料；计划关联多门课程时写入第一门课程的「资料」；自动生成的考点梳理不会被当作下一轮的范围资料。

## Beta 验收新增：只重置新人引导使用状态，重复体验三条路径（2026-12-19 追加，当前最新）

- **反馈**：增加使用状态重置按钮，便于重复测试新人引导三条路径；明确「只是重新体验新人引导，不改变数据」。
- **实现**：
  - `src/components/onboarding/onboarding.ts`：新增 `resetOnboardingForReplay()`，只删除 `lo.onboarding` 并写入 `lo.onboarding.replay = '1'`；不触碰任何课程、资料、笔记、词本、学习进度、AI 配置、账号或其他偏好。`shouldOfferOnboarding()` 在重放标记存在时直接返回 `true`（跳过“已有课程/资料/AI 即视为老用户”的静默完成），因此 Beta 里已有演示数据也能重新显示引导；`finishOnboarding()` 完成或跳过后清除重放标记并写回正常完成状态。
  - `src/views/SettingsView.svelte`：在「设置 › 关于」`AboutCard` 下方新增「重新体验新人引导」卡片，明确说明“仅重置首次引导的使用状态，不改变任何课程、资料、笔记、词本、学习进度、AI 配置与账号数据”。点击后回到 `#/`（今天）并刷新，App 启动时自动重新展示「读英文材料 / 跟一门课 / 快考试了」三条路径引导；本地存储不可用时显示错误提示。
- **测试**：
  - `src/components/onboarding/onboarding.test.ts` 新增 1 项：已有昵称与 AI 配置时，重置只清掉 `lo.onboarding`、保留昵称/AI 配置、即使已有课程/资料/AI 也重新提供引导；完成或跳过后清除重放标记并恢复正常隐藏。该文件共 9 项。
  - 定向测试：`onboarding.test.ts`（9）+ `OnboardingFlow.test.ts`（5）+ `today-first-run.test.ts`（5）= **3 个文件 / 19 项全部通过**。
  - `npm run check`：**0 errors / 0 warnings**。
  - `npm test`：**124 个测试文件 / 938 项全部通过**（15.05s）。
  - `npm run build`：成功（519 modules，7.35s；仅既有 >400 kB 分包提示）。
- **隔离浏览器实测（Vite 5299 + 全新无头 Chromium 上下文，阻断外部请求）**：
  - 先通过引导「跟一门课」创建「重测课程」，再把昵称设为「小田」、偏好 `lo.settings.currency=USD`；
  - 进入「设置 › 关于」，看到「重新体验新人引导」按钮与“不改变任何课程、资料、笔记、词本、学习进度、AI 配置与账号数据”说明；
  - 点击按钮后自动回到今天并重新显示「读英文材料 / 跟一门课 / 快考试了」三条路径：`lo.onboarding` 为 null、`lo.onboarding.replay` 为 `1`，昵称、偏好与本地数据库 `spaces` 中的「重测课程」全部保持不变；
  - 点「跳过」后恢复 `done: true`、重放标记清除、不弹更新说明，进入课程页仍能看到「重测课程」；再次进入设置点击按钮仍能重复触发引导；全程无页面错误、无外部请求。
  - 结果：**ALL PASS**。
- **Beta 构建与安装**：
  - `npm run beta:build` 成功：安装包 `src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.2_x64-setup.exe` **120,514,536 字节**（2026-12-19 15:56:34，SHA-256 `EE48A8FC6E88E735072D2A4BF0C1982C99BF450A219E045FE7683B2A314AF7A5`）；静默覆盖安装退出码 0。
  - 已安装 `%LOCALAPPDATA%\Learning OS Beta\learning-os.exe` **107,361,792 字节**（2026-12-19 15:55:18，SHA-256 `D98A8FDD5C7522ED6B4305030C535F1A190E22FE3B120481ED1EF6604D0E5524`）；Beta 已正常重启（5190/5191 监听正常，`/gw/health` 返回 OK）。
  - 通过临时 WebView2 调试端口 9360 核对安装版 Beta：导航到「设置 › 关于」后页面包含「重新体验新人引导」标题、不改变数据说明与可见按钮（`hasText` / `hasCopy` / `btnFound` / `btnVisible` 均为 true）；核对后已关闭调试端口并正常重启 Beta。
  - 正式版 `E:\Learning OS`（319.0.2）未安装/未改动；未执行 git 提交类命令。
