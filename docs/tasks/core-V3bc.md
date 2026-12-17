# core-V3bc · 本地语义检索与本地语音转写（交给 Codex）

2026-12-17 由协调者（Claude）写。V3 整体已获用户同意（见 `core-V3.md`），本单细化其中的 V3b、V3c，
与 `core-V3.md` 不一致处以本单为准。V3a 桌面壳已完成，本单不涉及。

**并行方式**：协调者已先定好契约并写了占位实现，**界面由协调者同时开发**。你只做底层，签名不改；
确需改动，写进 `docs/requests/core.md`，在报告里说明。

## 0. 先读

- `AGENTS.md`：所有权、三条命令、不碰 git；「本地功能包」是新加的联网例外，看清楚边界。
- 契约（协调者 2026-12-17 已加，**不要改**）：
  - `src/lib/types.ts` 末尾的 `LocalModelPack` 至 `TranscribeOptions`；
  - `LessonAsset.sourceAssetId`、`SearchResult.semanticEngine` 两个新增可选字段；
  - `src/lib/index.ts` 中从 `./local-ai` 导出的 10 个函数，`contract.test.ts` 已登记。
- 占位实现 `src/lib/local-ai.ts`：协调者写的，**从现在起归你**。保留文件名和全部导出签名，替换函数体。
  它会进入首屏包，必须保持为很薄的门面，重的代码全部 `await import()`。
- 现有代码：
  - 检索证据 `src/lib/evidence.ts`（`retrieveCompanionEvidence`，双语 BM25）；
  - 全局搜索 `src/lib/search.ts`（`SearchMode` 已有 `'semantic'`，目前是 TF-IDF 近似）；
  - 课堂素材 `src/lib/lessons-store.ts`、`src/lib/lesson-media.ts`（`subtitles()` 输出 `[mm:ss] 文本` 行格式）；
  - 本地数据服务 `server/`（数据目录 `LearningOS-Data`，路由前缀 `/api/v1/`）。

## 依赖与所有权

- 新增依赖：`@huggingface/transformers`（`core-V3.md` 已预先批准）。报告里写确切版本、`node_modules` 体积，
  以及构建产物里新增文件的大小。不要动其他依赖。
- 所有权：照常是 `src/lib/**`（不含三个契约文件）、`server/**`、`scripts/**`、`src-tauri/**`。
- **特批**：你可以改 `vite.config.ts`，**只限**做两件事：
  1. 把 ONNX Runtime 的 `.wasm` / `.mjs` 文件随构建放到 `dist/ort/`，开发时按需提供（照 `pdfjsStaticAssets()` 的写法）；
  2. 在 `precacheManifest()` 里把 `ort/` 排除出离线预缓存。
  其他配置不动。
- 首屏预算不变：入口 JS gzip ≤ 126.42 kB（当前 120.61 kB）。transformers.js、onnxruntime、Worker 都必须懒加载。

## 硬约束（验收时逐条检查）

1. **只在用户点击「安装」时下载**，来源只有 `hf-mirror.com`（默认）或 `huggingface.co`
   （`getModelDownloadSource()` 为 `'official'` 时）。不做后台下载、自动更新、预取。
2. **WASM 运行时随应用发布**，不从 CDN 加载。transformers.js 默认会去 jsdelivr 取 wasm，必须改成
   `env.backends.onnx.wasm.wasmPaths` 指向本地 `ort/`。推理过程不得发起任何网络请求，并写测试断言这一点。
3. **桌面版经本地数据服务下载**：页面 CSP 的 `connect-src` 只放行本机 5180/5181，不许加外部域名。
   - 由 `server/` 新增模型路由，例如 `POST /api/v1/models/<pack>/install`，以及进度查询或 SSE、`DELETE`、文件读取。
   - 服务端从白名单主机下载，写入 `LearningOS-Data/models/<pack>/`，写完校验大小，能拿到哈希时也校验哈希。
   - 下载用临时文件，完成后再改名。中途失败或取消，不留下半个模型。
   - 白名单写死为上面两个主机，**不接受**请求里传来的任意 URL；路由沿用现有 token 和 Origin 校验。
   - Worker 从本地服务读取模型文件。
4. **纯浏览器版**（没有本地服务）：页面直接从白名单主机下载，存进 Cache Storage 或 IndexedDB，
   `location` 记为 `'browser'`。下载失败（跨域、断网）时给出中文原因，不要卡在「下载中」。
5. 推理一律在 **Web Worker** 里跑，不阻塞阅读和输入；同一时间只加载一个模型。
6. 用户数据不出本机：向量、转写结果只存本地。

## V3b · 本地语义检索

- 模型：`Xenova/multilingual-e5-small` 的量化版（注意 e5 要加 `query: ` / `passage: ` 前缀）。
  如果改用别的同级中英模型，在报告里说明理由。
- 索引对象：确认过的课堂笔记、板书识别文本、转写、提问（Inquiry）、资料分段（`loadRetrievalChunks` 的分段）、
  知识笔记。英文文章正文是否入索引，由你按体积和耗时判断，并在报告里写明。
- 存储：
  - 有本地服务时存服务端（如 `LearningOS-Data/database/vectors.db`）；
  - 没有本地服务时存 IndexedDB。新表要升 Dexie 版本，**备份格式不导出向量**，可以重建。
- 增量：内容新增或修改后排队，在 `requestIdleCallback` 或空闲时分批计算。删除时同步删向量。
  `getSemanticIndexStatus()` / `onSemanticIndexChanged()` 反映 `indexed`、`pending`、`running`。
- 接入：
  - `retrieveCompanionEvidence` 改为 BM25 与向量混合排序（例如 RRF）；
  - `globalSearch` 在 `mode` 为 `'semantic'` 或 `'all'` 时使用向量，并设置 `semanticEngine: 'embedding'`。
  - **没装模型、模型加载失败、索引为空时，行为与现在完全一致**（`semanticEngine` 为 `'tfidf'` 或不设），
    这一点要有测试。
- 测试：用假 embedding（确定性的小向量）验证混合排序、增量入队、删除、降级路径。
  报告里给出真实模型的 3 个召回示例（中文问英文资料、同义改写各至少 1 个）和耗时：单条查询、每 100 段建索引。

## V3c · 本地语音转写

- 模型：`Xenova/whisper-base`（`asr-base`），可选 `Xenova/whisper-small`（`asr-small`），量化版。
- `transcribeLessonAudio(assetId, opts)`：
  - 只接受 `kind === 'audio'` 的课堂素材；
  - 在 Worker 里用 `AudioContext` / `OfflineAudioContext` 解码并重采样到 16 kHz，按约 30 秒分段，段间少量重叠，
    再合并去重；
  - 语言默认 `'zh'`，允许夹杂英文术语；
  - 进度：`onProgress` 依次报告 `loading-model` → `decoding` → `transcribing`（按已处理秒数）→ `saving`；
  - 取消：`signal` 中止后，立即停止 Worker 里的工作，不写入任何结果，抛出 `AbortError`；
  - 结果：在同一讲新建一份 `kind: 'transcript'` 素材，名字为「<原录音名> · 本地转写」，
    文本采用 `[mm:ss] 文本` 行格式（与 `subtitles()` 一致），`sourceAssetId` 指向录音，`processState: 'done'`，
    `verified: false`。之后它和用户导入的转写一样，参与课堂整理和证据检索（V3b 装了的话也入向量索引）；
  - 同一段录音已有本地转写时，没有 `replace: true` 就拒绝（中文提示）；有 `replace` 时替换旧的那份，
    旧的进回收站；
  - 转写期间录音素材的 `processState` 为 `processing`，失败为 `failed` 并写 `processError`。
- 长音频：报告里写 10 分钟、45 分钟录音在 base 模型下的耗时和内存峰值。超过 2 小时的录音直接给出中文提示，不处理。
- 没装模型时，现有「导入字幕 / 转写文件」的路径不变。

## 不做

- 本地 OCR（V3d）：板书以公式为主，继续用 AI 视觉识别。
- 界面：设置页功能包卡片、搜索页的语义标识、课堂页的「本地转写」按钮，都由协调者做。
  如果你发现界面需要额外的数据，写进 requests，不要改 `.svelte` 文件。
- 不重新打包安装包，不执行任何 git 写操作。

## 交付

- 分两次报告：先 V3b 写 `docs/reports/core-V3b.md`，再 V3c 写 `docs/reports/core-V3c.md`。可以连续做完再一起交。
- 每份报告按 `AGENTS.md` 格式：做了什么、没做什么、三条命令的确切结果、入口 gzip 大小、新增依赖版本和体积、已知问题。
- 浏览器测试用空的测试地址（例如 `http://v3-test.localhost:5173`），测完清理；**不要碰 `/gw`**，
  开发服务器的 `/gw` 会转到用户真实的桌面网关。
- 真实模型的下载只在你自己的测试目录或测试地址里做，不写进用户的 `Documents\LearningOS-Data`。
