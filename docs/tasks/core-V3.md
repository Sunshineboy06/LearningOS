# core-V3 · 桌面壳与本地能力包（交接任务书）

2026-12-16 由协调者（Claude）写。用户已同意做 V3，也同意为此新增依赖、安装 Rust 工具链。
协调者额度不足，**实现交给 Core（Codex / DeepSeek）**，按下面四个子任务分开交付、分开验收。

## 0. 先读

- `AGENTS.md`（所有权、三条命令、网络约束、不碰 git）。
- `docs/design/vision.md` 第五节「桌面端技术形态」与 `docs/tasks/core-V2.md`（数据目录、本地服务）。
- 现状：
  - 本地数据服务在 `server/`（Node）。
  - 模型账号网关在 `launcher/*.cs`（C#，`LearningOS.exe`）。
  - 板书识别走 AI 视觉模型（`src/lib/study-ai.ts` 发 `image_url`），**不是本地 OCR**。
  - 英语写作批改、汉译英已完成（`english-store.ts` 的 `gradeWriting`）。
- 本机环境（协调者 2026-12-16 实测）：
  - **没有** `cargo` / `rustc` / `rustup`；
  - 有 WebView2；
  - 有 VS 2026 C++ 生成工具（`link.exe` 在 `C:\Program Files\Microsoft Visual Studio\18\Community\VC\Tools\MSVC\14.51.36231\`）；
  - `node_modules` 里没有 tauri、transformers、onnx 相关包。

## 依赖与所有权（本任务特批）

- 允许新增：
  - `@tauri-apps/cli@^2`、`@tauri-apps/api@^2`；
  - 需要的 Tauri 插件：`@tauri-apps/plugin-global-shortcut`、`@tauri-apps/plugin-shell`（sidecar）；
  - `@huggingface/transformers`（V3b、V3c 共用）。
- 改 `package.json` / `package-lock.json` 前在报告里列出确切版本，**不要动其他依赖**。
- Rust 工具链：`rustup`，`stable-x86_64-pc-windows-msvc`。安装命令和耗时写进报告。
- 所有权：
  - Core 负责 `src-tauri/**`、`src/lib/**`、`server/**`、`scripts/**`。
  - UI 改动（标题栏、设置页功能包卡片）写进 `docs/requests/core.md` 交给协调者。
  - 契约（`types.ts` / `index.ts` / `contract.test.ts`）的新增签名同样先写进 requests。
- 首屏预算不变：入口 JS gzip ≤ 126.42 kB。所有模型和推理代码必须 `await import()` 懒加载，并放在 Worker 里跑。

## V3a · Tauri v2 桌面壳（先做）

1. `src-tauri/` 初始化，前端直接复用 Vite 构建（`devUrl` 指 5173，`frontendDist` 指 `../dist`）。日常开发仍用 `npm run dev`。
2. **不重写后端**：用 sidecar 带上现有两个进程。
   - `server/`：便携 `node.exe` + `server/index.mjs`，数据目录仍为 `LearningOS-Data`。
   - `LearningOS.exe`（网关，`--gateway-port`）。
   - 两个进程随窗口启动、随窗口退出；端口冲突时报中文错误，不要静默换端口导致数据分家。
3. 窗口：`decorations: false`，一体化标题栏。
   - 拖拽区、最小化、最大化、关闭用 `@tauri-apps/api/window`。
   - 标题栏组件由协调者做；Core 提供 `isDesktopShell()` 和窗口控制封装，经 `index.ts` 导出。
4. 全局快捷键：`Ctrl+Shift+J` 唤起窗口并打开 AI 伴学（应用内已有 `Ctrl+J`）。
5. 原生文件拖入：拖 PDF、图片、音频进窗口，走现有导入流程。
6. 安装包：NSIS，安装目录与 `LearningOS-Data` 分离；卸载**不删数据目录**。
7. CSP：只允许本机（页面、`127.0.0.1` 本地服务和网关）以及用户自填的 AI 地址；其他外部域名一律不放行。
8. 验收：
   - `npm run tauri build` 产出安装包；装好后打开，能看到原有数据，AI 网关可用，快捷键可用；
   - 三条命令照常通过；
   - 报告写安装包大小与冷启动时间。

## V3b · 本地语义检索（按需安装的功能包）

1. 模型：多语言小模型（建议 `Xenova/multilingual-e5-small` 量化版，或同级中英模型）。
   - 用户在设置页点「安装」才下载，放到 `LearningOS-Data/models/embedding/`。
   - 下载源默认 `hf-mirror.com`，可切回官方地址。**这是新的运行时网络例外**，需同步改 `AGENTS.md` 的说明，先写进 requests。
2. 推理：在 Web Worker 里用 transformers.js（WASM 后端），不走网络。
3. 索引：
   - 对笔记、板书识别文本、转写、提问、课件分段做向量；
   - 向量存本地服务的 `vectors.db`，没有本地服务时存 IndexedDB；
   - 增量更新，后台空闲时做，**不阻塞阅读**。
4. 接入：
   - `evidence.ts` 的 `retrieveCompanionEvidence` 改成 BM25 + 向量混合排序；没装模型时行为与现在完全一致；
   - `search.ts` 增加「语义」开关。
5. 测试：用假 embedding 验证混合排序与降级路径；真实模型在报告里给出召回示例与耗时。

## V3c · 本地语音转写

1. 模型：Whisper（transformers.js，`whisper-base`，可选 `small`），按需下载，下载方式同 V3b。
2. 入口：课后素材里上传录音 → Worker 转写 → 生成带时间戳的文本 → 走现有转写导入（`lesson-media.ts` 的 `subtitles` 格式）。
3. 显示进度，可以取消；长音频分段；中文为主，夹杂英文术语。
4. 不配置模型时保留现有「导入字幕 / 转写文件」路径。

## V3d · 本地 OCR（非目标）

板书以公式为主，tesseract 一类引擎对 LaTeX 效果差。**继续用 AI 视觉识别**，本期不做。在报告里写明原因即可。

## 交付顺序与报告

- 顺序 V3a → V3b → V3c，每个子任务单独写 `docs/reports/core-V3a.md` 等报告。
- 报告格式按 `AGENTS.md`：
  - 做了什么、没做什么；
  - 三条命令的确切输出；
  - 新增依赖的版本与体积；
  - 已知问题。
- 不执行任何 git 写操作，由协调者验收后提交。
