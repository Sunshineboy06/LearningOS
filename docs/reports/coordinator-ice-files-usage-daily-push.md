# Ice 文件能力、用量显示与今日推送/精读修复报告（2026-12-23）

## 一、本次完成内容

### 1. 今日推送默认来源
- 默认来源改为：人民日报中文首页 `https://www.people.com.cn/`、人民日报英文国际版 `https://en.people.cn/`、科普外刊 Quanta Magazine RSS `https://www.quantamagazine.org/feed/`。
- 旧的上一版默认来源集合与更早的默认首页集合会自动迁移到新三来源，并隐藏旧默认来源的残留文章；用户自定义来源不会被覆盖。
- 首页链接候选按 URL 日期优先排序，过滤 `/index.html`、纯数字频道目录等非文章页，避免把频道首页当文章。
- 修复空状态说明里仍残留的「5 个常用来源」文案，改为三来源说明。
- 在隔离的本地数据服务上实际刷新验证：今日推送最终保存 3 篇，分别为 Quanta Magazine、en.people.cn（英文）与 politics.people.com.cn（中文），每个来源各 1 篇，中文/英文/科普外刊均有。

### 2. Ice 文件读取、生成与依赖安装
- 新增 Ice 工作区（IndexedDB metadata）与上传解析：支持 PDF、DOCX、PPTX、XLSX、CSV、HTML、文本与常见代码；自动提取正文到工作区，上传附件进入提示词并附带工作区路径与摘录。
- 新增只读工具 `files.list` / `files.read`；新增经确认卡授权的 `files.create` / `files.edit` / `files.undo`；生成文件可在主对话面板与桌面快捷对话窗的「文件工作区」下载或删除。
- 新增 `deps.install` 工具：用户确认后通过桌面本地数据服务 `POST /api/v1/ice-deps/install`，使用 `npm` 或 `pip` 安装到 Ice 独立目录 `ice-deps`。包名校验白名单、无 shell 注入、`--ignore-scripts`、超时与并发锁；浏览器版无本地服务时返回不支持。
- 更新 Ice 系统提示：优先读取完整文件、生成/修改先请求授权、需要依赖时说明用途并请用户确认，禁止绕过授权。

### 3. 上下文、Token 与速率显示
- 记录模型首字时间 `firstOutputMs` 与模型生成耗时 `generationMs`（排除等待用户授权的时间，避免速率虚高），记录 usage 与发送前上下文估算。
- 主对话面板和桌面快捷对话窗左下角新增会话统计栏：总上下文（最新估算 / 窗口 · 百分比 + 进度条）、总消耗 Token（入 / 出 / 共）、Token 速率（tok/s）；生成中实时显示已用时。
- 每条回复下方只显示首字时间与总耗时，不再重复显示上下文、Token、速率。

### 4. 精读查词与译文入口修复
- 根因：阅读空间文章按分组被标记为 `course-material`，`ReaderView` 将其一律视为课程模式，关闭了点击单词查词并隐藏了顶部「译文」、实时双语栏与相关工具。
- 修复 `ReaderView`：阅读空间文章（`readingNamespace === 'reading'` 且未显式归为课程资料）不再进入课程模式，恢复英文点词查词、顶部「译文」与实时双语栏；课程空间及显式归组的课程资料保持原行为。
- 修复后实测：今日推送 Quanta 文章进入精读，点击 `theoretical` 弹出词卡，显示音标、中文释义、考试标签与当前语境；顶部「译文」按钮可见。

## 二、验证记录

| 验证 | 结果 |
| --- | --- |
| `npm run check` | 退出码 0；1667 files，0 errors / 0 warnings。 |
| `npm run build` | 退出码 0；仅既有大分块/动态导入提示。 |
| 全量测试 `npm test -- --maxWorkers=2 --minWorkers=1` | 退出码 0；236 个测试文件、2084 项测试全部通过，141.88s。 |
| 定向测试 | ReaderView 4/4、iceUsage 10/10、Ice 文件与工作区、附件提示词、IcePanelWindow、DailyPushPanel 等本轮相关测试均通过。 |
| 本地服务 strict 抓取 | 隔离服务请求三个默认来源均 HTTP 200；人民日报中英文首页可提取 12 个候选，文章正文通过 Readability 提取成功（中英文均有正文）。 |
| 端到端今日推送 | 隔离服务（宿主 `dist`）实际刷新：保存 3 篇，来源分别为 Quanta Magazine、en.people.cn、politics.people.com.cn。 |
| 精读查词与按钮 | 隔离服务 + Playwright：精读页存在「一键开启译文」按钮；点击 `theoretical` 显示完整中文词卡与语境。 |
| 依赖安装服务端 | 401/403/400 校验与 fake spawn 成功路径通过；未实际联网安装第三方包。 |

## 三、未做与限制

- 未执行 git 提交/推送；未改动 `package.json`、契约文件或用户正式版进程与端口。
- 本轮未重新执行桌面 `tauri build` 与安装包打包；桌面真实窗口的快捷窗上传/文件工作区/左下角统计尚未在打包后的安装版中复测。相关组件已通过单元测试与浏览器模拟验证。
- 纯浏览器直接打开且没有本地数据服务时，人民日报首页不带 CORS 头，浏览器直连无法读取；桌面端、本地服务托管版会走 `/web-import` 正常工作。隔离测试中的「无法读取或提取正文」即来自此前无本地服务的浏览器预览。
- 未实际联网安装 npm/pip 包；依赖安装仅在服务端路由和参数校验层面验证。
- 隔离测试浏览器未配置 AI 密钥，因此精读「译文」入口可见但未实际调用模型生成译文；点词查词使用内置词典已实测可用。

## 四、已知问题与请求

- 人民日报文章的作者字段偶尔会取到页面编号（如 `2173`、`F_400991`），影响卡片署名观感，不影响正文与精读。
- 无契约变更请求。

## 五、Beta 打包、安装与启动（2026-12-23）

- 首次打包后启动 Beta 报「启动失败」，定位为 `scripts/prepare-tauri.mjs` 的服务端文件清单遗漏新增的 `server/deps.mjs`，导致安装版缺少 `server/deps.mjs`。已补入清单并重新打包。
- 最终安装包：`release/desktop/beta/LearningOS-Beta-319.0.7-x64-setup.exe`，185,045,338 字节，SHA-256 `D873E8A8E7D0E430B317F6265F2A4694F82864A977A3FABCAE505F645CA36E2B`；已与 `src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.7_x64-setup.exe` 同步。
- 关闭原 Beta 进程（PID 41528 / 23884，仅 `%LOCALAPPDATA%\Learning OS Beta`）后静默覆盖安装 `/S`：退出码 0；安装后的 `learning-os.exe` 为 2026-12-23 02:48:50 构建（171,708,416 字节，版本 319.0.7），`server/deps.mjs` 已存在。
- 启动安装后的 `learning-os.exe`：进程 PID 10964 响应正常；窗口 `Learning OS Beta` 可见、桌宠 `Ice` 可见、`Ice 快捷对话` 已创建并隐藏；`GET http://127.0.0.1:5191/api/v1/health` 返回 200。
- 未触碰正式版数据与进程。
