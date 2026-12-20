# 任务书：英语离线语音（Piper）英音补齐与交互体验收口

日期：2026-12-20  
产品依据：[产品愿景](../design/vision.md) · [产品体检与优化方案](../design/product-review-2026-12.md) · [项目协作规范](../../AGENTS.md)

---

## 一、背景与已拍板的产品决策

经对本地语音方案（Piper WASM vs Kokoro 原生 / 多线程 WASM / WebGPU）进行实测评估，现已确认如下产品与技术路线：

1. **继续保留 Piper 作为英语离线朗读的极速主力引擎**：热态 RTF 0.23–0.32、双缓冲句间零停顿、单 Worker 互斥 + 45 秒空闲自动释放（`src/lib/piper.ts`），符合学生日常查词、背词与长文朗读的“秒出、安静、低占用”要求。
2. **明确否决路线 B（浏览器多线程 WASM / WebGPU）**：内存峰值高、冷启动慢且需放开 COOP/COEP。
3. **现阶段不做 Host A（Node 原生侧车 + `onnxruntime-node` + Kokoro）**：单为 TTS 引入原生侧车，收益窄而全员包体税、内存与 GPLv3 合规代价高；待未来统一立项「桌面统一原生推理底座（主攻课堂长录音 ASR 5–10× 提速与本地 OCR）」时，再将自然多音色模型作为可选模块挂接。
4. **本轮聚焦高 ROI 收口**：补齐四六级/雅思刚需的**标准英音女声**，把设置页**下载与切换合一并去黑话**，加上**下载前 2 秒真声试听**、**阅读/精听/跟读轻引导**，并补齐 **CC BY 4.0** 许可署名。

---

## 二、本轮范围与不做清单

### 纳入本轮（全部必做）

| 编号 | 事项 | 核心目标 |
|---|---|---|
| **T1** | 标准英音女声包 | 上架并接入 `en_GB-cori-medium`（Pack ID：`tts-std-gb-female`），按需从 CNB 下载 |
| **T2** | 下载前 2 秒真声试听 | 为 3 个离线声音各提供 1 条极小静态 MP3 试听样片（不唤醒 Worker/WASM/ONNX，0 内存开销） |
| **T3** | 设置页下载切换合一 + 去黑话 | 将语音试听、下载、取消、切换、删除收口到「设置 › 阅读与语音」，并在「数据 › 本地功能包」收拢语音卡片 |
| **T4** | 未装包温和一次性轻引导 | 正式版未装任何离线语音包时，阅读器与英语 Coach 精听/跟读保持系统语音兜底不阻断，并给可关闭的轻提示 |
| **T5** | 第三方许可与模型署名 | 在「设置 › 关于」补充可折叠署名区，明确落实 `en_GB-cori-medium` 的 **CC BY 4.0（NVIDIA Hi-Fi TTS）** 署名 |

### 明确不做（防范围蔓延）

- 不做 Host A（Node 原生 Kokoro 侧车）、不做路线 B（多线程 WASM / WebGPU）。
- 不新增、升级或删除 `package.json` 中的任何 npm 依赖。
- 正式版构建（`npm run build`）绝不在安装包中内置任何 `.onnx` 模型文件（保持 [vite.config.ts](../../vite.config.ts) 剥离规则）。
- 不运行任何修改 Git 状态的命令（`git add` / `git commit` / `git reset` / `git checkout` / `git stash` 等）。

---

## 三、三方角色分工与独占文件归属

> **核心纪律**：**严禁两名角色同时修改同一文件；谁写的不由谁验收。**

| 角色 | 职责定位 | 独占可改文件范围 |
|---|---|---|
| **Codex** | 底层引擎、CNB 资产清单、试听 MP3、契约增量、底层单测、最终全量三检 | [server/packs.json](../../server/packs.json)、[server/index.mjs](../../server/index.mjs)（仅补音频 MIME）、[src/lib/types.ts](../../src/lib/types.ts)、[src/lib/index.ts](../../src/lib/index.ts)、[src/lib/contract.test.ts](../../src/lib/contract.test.ts)、[src/lib/piper.ts](../../src/lib/piper.ts)、[src/lib/piper.test.ts](../../src/lib/piper.test.ts)、[src/lib/tts.ts](../../src/lib/tts.ts)、[src/lib/tts.test.ts](../../src/lib/tts.test.ts)、[src/lib/local/packs.ts](../../src/lib/local/packs.ts)、[src/lib/local/pronunciation-pack.test.ts](../../src/lib/local/pronunciation-pack.test.ts)、[scripts/pronunciation-pack.test.mjs](../../scripts/pronunciation-pack.test.mjs)、[public/tts/piper-worker.js](../../public/tts/piper-worker.js)、`public/tts/en_GB-cori-medium.onnx.json`、`public/tts/MODEL_CARD-cori.txt`、[public/tts/README.md](../../public/tts/README.md)、`public/tts/previews/*.mp3` |
| **DeepSeek** | 设置页一站式语音 UI、本地功能包卡片收拢、阅读/精听/跟读轻引导、关于页署名区、前端组件单测与截图 | `src/components/settings/VoiceSettingsCard.svelte`（新建）、[src/views/SettingsView.svelte](../../src/views/SettingsView.svelte)、[src/components/settings/LocalModelsCard.svelte](../../src/components/settings/LocalModelsCard.svelte)、[src/components/settings/AboutCard.svelte](../../src/components/settings/AboutCard.svelte)、`src/components/ttsPrompt.ts`（新建）、[src/views/ReaderView.svelte](../../src/views/ReaderView.svelte)、[src/components/english/coach/CoachListeningWorkbench.svelte](../../src/components/english/coach/CoachListeningWorkbench.svelte)、[src/components/english/coach/CoachShadowWorkbench.svelte](../../src/components/english/coach/CoachShadowWorkbench.svelte) 及对应前端 `*.test.ts` |
| **Gemini（另一窗口）** | 独立 QA / 产品验收 / 真实听感与构建产物核查 / 问题裁决 | **不修改业务代码**；仅负责验收并输出 `docs/reports/tts-round-acceptance-Gemini.md` |

### 全局约束（适用于全部角色）

- **导入边界**：UI 组件只能从 `src/lib/index.ts` 导入（`import { ... } from '../lib'` 或 `'../../lib'`），严禁深层导入 `src/lib/tts`、`src/lib/piper` 等内部模块。
- **契约只增不改**：不得删除、重命名或破坏既有导出签名。
- **安全渲染**：任何文本不得注入 `{@html}` 或 `innerHTML`。
- **语言与终端**：用户界面文案与汇报统一使用简体中文；Windows 终端命令统一使用 `pwsh -NoProfile -Command ...`，严禁调用旧版 `powershell.exe`。

---

## 四、预先批准的公共契约（只增不改）

本节增量已预批准，由 **Codex** 按下方精确签名落入契约文件，**DeepSeek** 可先据此编写前端与类型对接代码：

```ts
// 1. src/lib/types.ts —— LocalModelPack 联合类型追加 1 项
export type LocalModelPack =
  | 'embedding'
  | 'asr-base'
  | 'asr-small'
  | 'pronunciation-en'
  | 'tts-std-female'
  | 'tts-std-male'
  | 'tts-std-gb-female';

// 2. src/lib/tts.ts 与 src/lib/index.ts —— 新增 2 个导出
export const PIPER_GB_FEMALE_VOICE_ID = 'piper:gb-female';

/**
 * 播放指定离线语音的静态 2 秒试听小样（不启动 Piper Worker、不加载 ONNX）。
 * 复用 tts.ts 内部 playbackVersion 与 stopCurrentAudio：
 * - 连续点击多个试听会自动打断上一条，绝不重音；
 * - 调用 stopSpeaking() / speakWord() / readAloud() 也会立即打断试听。
 * 正常播完返回 'ended'，被打断/停止返回 'stopped'，失败或未知 ID 返回 'error'。
 */
export function playVoicePreview(voiceId: string): Promise<'ended' | 'stopped' | 'error'>;
```

### 静态试听文件路径约定

- `public/tts/previews/us-female.mp3` → `PIPER_FEMALE_VOICE_ID`（`'piper:female'`）
- `public/tts/previews/us-male.mp3` → `PIPER_MALE_VOICE_ID`（`'piper:male'`）
- `public/tts/previews/gb-female.mp3` → `PIPER_GB_FEMALE_VOICE_ID`（`'piper:gb-female'`）

> 注：[vite.config.ts](../../vite.config.ts) 的 `precacheManifest()` 已过滤 `!f.startsWith('tts/')`，`stripBundledVoiceModels()` 仅删除 `dist/tts/*.onnx`，因此 `public/tts/previews/*.mp3` 会自动进入 `dist/tts/previews/`，既不污染 PWA 预缓存清单，也不会被构建清理脚本误删。

---

## 五、分角色详细执行清单

### 任务包 A：Codex（底层引擎、CNB 资产与试听小样）

#### A1. 英音模型资产准备与 CNB 发布
1. 获取 `rhasspy/piper-voices` 官方 `en/en_GB/cori/medium/` 资源：
   - `en_GB-cori-medium.onnx`
   - `en_GB-cori-medium.onnx.json`
   - `MODEL_CARD`（核验模型卡确认 **CC BY 4.0 · NVIDIA Hi-Fi TTS**）
2. 生成 `manifest.json`，计算全部 4 个文件的精确字节数与 SHA-256。
3. 发布到 CNB `learningos-release` 仓库 Release Tag `tts-en-cori-medium-v1`（若当前环境无 CNB 发布权限，则将 4 文件与 SHA-256 清单交给用户在后台上传，上传后执行 HEAD 请求验证 HTTP 200 及 `Content-Length` 一致）。
4. 将小文件入库：
   - `public/tts/en_GB-cori-medium.onnx.json`
   - `public/tts/MODEL_CARD-cori.txt`
   - 更新 [public/tts/README.md](../../public/tts/README.md)：补充 `tts-std-gb-female` 说明与 **CC BY 4.0** 许可条款。

#### A2. 生成 3 条下载前 2 秒真声试听小样
1. 使用 3 个真实的 Piper 模型（`en_US-ljspeech-medium`、`en_US-joe-medium`、`en_GB-cori-medium`）以语速 `1.0` 合成同一句短句：`"Reading makes a full person."`。
2. 编码为单声道 MP3（48–64 kbps），存入 `public/tts/previews/{us-female,us-male,gb-female}.mp3`：
   - **体积约束**：单条 **≤ 30 KB**，3 条合计 **≤ 90 KB**；
   - **听感约束**：确认 `gb-female.mp3` 使用 `en-gb` 音素合成，听感为标准英音，无破音或截尾。
3. 在 [server/index.mjs](../../server/index.mjs) 的 `mime` 映射补上 `'.mp3': 'audio/mpeg'` 与 `'.wav': 'audio/wav'`，确保本地数据服务静态分发响应头准确。

#### A3. 清单、Worker 与核心接口接入
1. [server/packs.json](../../server/packs.json)：新增 `tts-std-gb-female`：
   - `modelId`: `"learningos-release/tts-en-cori-medium-v1"`
   - `revision`: `"tts-en-cori-medium-v1"`
   - `source`: `"cnb"`
   - `baseUrl`: `"https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/tts-en-cori-medium-v1/"`
   - `files`: 4 个文件的精确 `name`、`size`、`hash`（64 位小写 SHA-256）。
   - 说明：[server/models.mjs](../../server/models.mjs) 中的 `CNB_PREFIXES` 会自动从 `packs.json` 派生，无需硬编码白名单。
2. [public/tts/piper-worker.js](../../public/tts/piper-worker.js)：
   - `VOICES` 新增 `'tts-std-gb-female'`：`{ pack: 'tts-std-gb-female', model: 'en_GB-cori-medium.onnx', config: 'en_GB-cori-medium.onnx.json', bundled: false }`（Beta 与正式版统一按需下载，不给 Beta 包额外增加 63 MB 体积）。
   - 实测验证 `phonemize` 在 `en_GB-cori-medium.onnx.json` 的 `espeak.voice` 下可正常输出 `phoneme_ids`。
3. [src/lib/piper.ts](../../src/lib/piper.ts)：`PiperVoice` 扩展 `'tts-std-gb-female'`；保持单 Worker 互斥与 `IDLE_RELEASE_MS = 45_000`。
4. [src/lib/tts.ts](../../src/lib/tts.ts)：
   - 新增 `export const PIPER_GB_FEMALE_VOICE_ID = 'piper:gb-female';` 并加入 `PIPER_VOICE_BY_ID`；
   - 实现并导出 `playVoicePreview(voiceId: string)`：使用 `new URL('tts/previews/...', document.baseURI).href` 构造音频地址，复用 `nextPlaybackVersion()` 与 `stopCurrentAudio` 互斥机制播放，**绝不调用 `synthesizePiper` 或 `prewarmPiper`**。
5. [src/lib/local/packs.ts](../../src/lib/local/packs.ts)：`BROWSER_PACK_ERRORS` 增加 `'tts-std-gb-female': '请在桌面版安装标准英音女声语音包'`。
6. [src/lib/types.ts](../../src/lib/types.ts)、[src/lib/index.ts](../../src/lib/index.ts)、[src/lib/contract.test.ts](../../src/lib/contract.test.ts)：只增不改地导出新类型、常量与 `playVoicePreview`，并在 `contract.test.ts` 的 `FUNCTIONS` 数组追加 `'playVoicePreview'`。

#### A4. 底层测试补齐
- 更新 [scripts/pronunciation-pack.test.mjs](../../scripts/pronunciation-pack.test.mjs) 与 [src/lib/local/pronunciation-pack.test.ts](../../src/lib/local/pronunciation-pack.test.ts)：将 `tts-std-gb-female` 纳入 7 包清单、SHA-256、CNB 跳转校验以及浏览器端 `unsupported` 校验。
- 更新 [src/lib/piper.test.ts](../../src/lib/piper.test.ts)：覆盖切换到 `tts-std-gb-female` 时终止旧 Worker 与 45 秒空闲释放。
- 更新 [src/lib/tts.test.ts](../../src/lib/tts.test.ts)：覆盖 `PIPER_GB_FEMALE_VOICE_ID` 切换清空 `wordAudioCache`、`playVoicePreview` 连续点击互斥、被 `stopSpeaking()` 打断、未知 ID 返回 `'error'`、且全程不创建 Piper Worker。

---

### 任务包 B：DeepSeek（前端界面、交互收口与许可署名）

> **设计纪律**：延续 Learning OS 安静克制的私人书房视觉语言与既有 CSS 变量，不堆砌彩虹标签和技术黑话；文字全部为纯文本渲染。

#### B1. 设置页「阅读与语音 › 朗读语音」一站式重构
新建 `src/components/settings/VoiceSettingsCard.svelte`，并在 [src/views/SettingsView.svelte](../../src/views/SettingsView.svelte) 的 `reading` 分区中替换原 `#voice-heading` 散落代码：

1. **展示 3 行离线英语语音卡片（学生向自然语言，去技术黑话）**：

| Pack ID | Voice ID | 学生向主标题 | 角标 | 学生向一句话说明 | 折叠详情（默认收起） |
|---|---|---|---|---|---|
| `tts-std-female` | `PIPER_FEMALE_VOICE_ID` | **美式女声** | `推荐` | 清晰流畅，适合日常朗读与背单词（约 64 MB） | LJSpeech Medium · 22 kHz · Public Domain |
| `tts-std-male` | `PIPER_MALE_VOICE_ID` | **美式男声** | — | 沉稳自然，适合偏好男声或长文听读（约 63 MB） | Joe Medium · 22 kHz · CC0 |
| `tts-std-gb-female` | `PIPER_GB_FEMALE_VOICE_ID` | **英式女声** | `英音` | 标准英式发音，适合四六级与雅思听力（约 63 MB） | Cori Medium · 22 kHz · CC BY 4.0（NVIDIA Hi-Fi TTS） |

2. **每行交互状态**：
   - **任意状态（含未安装、非桌面端）**：提供 **「试听」** 按钮，调用 `playVoicePreview(voiceId)`；播放中按钮变为 **「停止」**（调用 `stopSpeaking()`）；点击另一行试听自动切停上一行。
   - **未安装（正式版桌面端）**：提供 **「下载」** 按钮（调用 `installLocalModel(pack, ...)`）→ 下载中显示进度条（`已下 / 总大小 · 百分比`）与 **「取消」** → 下载完成后自动刷新；若当前尚未选定任何离线语音，可自动设为当前语音。
   - **已安装（以及 Beta 内置的美音女/男两款）**：
     - 当前选中项显示柔和的 **「使用中」** 状态标识；
     - 未选中项提供 **「使用」** 按钮（调用 `setVoiceId(voiceId)`）；
     - 非内置的已安装包提供 **「删除」**（二次确认「确认删除 / 不删了」）；若删除的正是当前使用的声音，自动切换到另一个已安装的离线语音；若均未安装，则清空离线偏好并回退系统语音。
   - **非桌面浏览器环境**：保留「试听」按钮，下载位给出温和提示「下载离线语音包请使用桌面版；当前可直接使用下方系统语音」。
3. **系统本机语音（备选）**：
   - 收放在 3 个离线语音下方的次级/折叠区，保留 `<select>` 下拉框与 **「试听」** 按钮（走 `speakWord('Reading makes a full person.')`），允许用户在系统自带语音间自由切换。
4. **清除旧绕路文案**：移除 `SettingsView.svelte` 中“请先在「设置 › 数据 › 本地功能包」选择并下载…”等旧引导，只留 `VoiceSettingsCard.svelte` 一处家。

#### B2. 收拢「设置 › 数据 › 本地功能包」（[LocalModelsCard.svelte](../../src/components/settings/LocalModelsCard.svelte)）
- 在 `INFO` 映射中补全 `'tts-std-gb-female'`（确保 TypeScript `Record<LocalModelPack, ...>` 完整无报错）。
- 优化展示结构，避免 7 个包平铺造成“后台配置墙”：
  - 上半区保持展示核心本地 AI 功能包：`embedding`、`asr-base`、`asr-small`、`pronunciation-en`；
  - 下半区将 3 个语音包收拢进一个紧凑分组 **「英语离线语音包」**（展示汇总状态，如「已安装 N / 3 · 共约 X MB」，提供直达「前往阅读与语音试听或切换」的链接 `#/settings?tab=reading`，同时支持展开后逐个下载/取消/删除以保留数据页的存储管理能力）。

#### B3. 阅读器与英语 Coach「未装本地语音包」温和一次性轻引导
1. 新建 `src/components/ttsPrompt.ts`：
   - 持久化键：`lo.tts.packPromptDismissed`（关闭后写入 `'1'`）；
   - 提供纯状态检测与读写辅助函数：仅当处于桌面端、非 `BUNDLED_PIPER_VOICE_AVAILABLE`、未配置任何离线 `tts-std-*` 包（3 个均未安装）、未显式选择系统语音、且用户未关闭过该提示时，才显示轻引导。
2. 接入以下 3 处（绝不弹窗、绝不阻断点击朗读出声）：
   - [src/views/ReaderView.svelte](../../src/views/ReaderView.svelte)：在用户点击朗读时静默走系统语音出声，并在朗读控制区附近显示温和轻提示：「当前使用系统语音，下载离线英语语音包后发音更清晰 · [选择语音] [×]」，点「选择语音」跳转 `#/settings?tab=reading`。
   - [src/components/english/coach/CoachListeningWorkbench.svelte](../../src/components/english/coach/CoachListeningWorkbench.svelte)：点击播放材料时同理按需展示同一轻提示，跳转设置页阅读与语音分区。
   - [src/components/english/coach/CoachShadowWorkbench.svelte](../../src/components/english/coach/CoachShadowWorkbench.svelte)：点击播放范读原音时同理按需展示同一轻提示。

#### B4. 关于页补齐第三方组件与语音模型署名（[AboutCard.svelte](../../src/components/settings/AboutCard.svelte)）
- 在卡片底部新增默认收起的 `<details>` 折叠面板 **「第三方语音模型与开源署名」**：
  - **英语离线语音模型**：
    - 英式女声（`en_GB-cori-medium`）：来源 Rhasspy Piper Voices / NVIDIA Hi-Fi TTS，许可 **CC BY 4.0**（显式满足署名要求）；
    - 美式女声（`en_US-ljspeech-medium`）：来源 LJ Speech 数据集，**Public Domain**；
    - 美式男声（`en_US-joe-medium`）：来源 Rhasspy Piper Voices，**CC0**；
  - **基础组件摘要**：简明列出 ECDICT、PDF.js、ONNX Runtime、eSpeak NG（GPLv3，仅用于本地离线音素化，随源码仓库提供对应说明）与字体（OFL-1.1）。

#### B5. 前端组件测试与状态截图
- 新增 `src/components/settings/VoiceSettingsCard.test.ts`：覆盖 3 个离线语音渲染（主区域不堆叠技术黑话）、未安装态点「试听」调用 `playVoicePreview`（不触发 Piper）、下载进度与取消、安装完成后自动刷新与切换、删除当前语音后自动回退、非桌面端降级说明。
- 更新/新增 `LocalModelsCard`、`AboutCard`（断言包含 `CC BY 4.0` 与 `NVIDIA Hi-Fi TTS`）、`ReaderView` / `CoachListeningWorkbench`（断言轻引导展示、可关闭持久化、不阻断朗读）测试。
- 提供设置页「阅读与语音」、设置页「本地功能包（收拢态）」、设置页「关于（署名展开态）」及阅读器轻引导的改后界面截图。

---

### 任务包 C：Gemini（另一窗口 · 独立 QA 与产品验收）

**验收铁律**：不修改任何功能代码，全部交付完成后执行以下 **10 项硬验收**，写出实证报告 `docs/reports/tts-round-acceptance-Gemini.md`：

1. **三检归零**：独立运行 `npm run check`（0 errors / 0 warnings）、`npm test`（全量通过）、`npm run build`（成功，首屏 JS 分块大小无异常上涨）。
2. **正式构建包体红线**：检查 `dist/tts/` 下 **0 个 `.onnx` 文件**；检查 `dist/tts/previews/` 存在 3 个 `.mp3` 文件且总大小 **≤ 90 KB**；检查 `dist/sw.js` 与 `dist/precache.json` 未包含 `tts/` 资源。
3. **CNB 资产与哈希核对**：核对 `server/packs.json` 中 `tts-std-gb-female` 的 4 个文件与 CNB Release 实际 URL、字节数、SHA-256 完全一致。
4. **真实音色与英音音素核验**：试听 `gb-female.mp3` 及安装后 `tts-std-gb-female` 的实际合成朗读，确认是纯正英音（未回退美音或报错），长文双缓冲句间无接缝停顿。
5. **下载前试听 0 内存验证**：未安装任何语音包时，连续快速点击 3 个语音的「试听」，核实：① 立刻出声且自动打断前一条、绝不重音；② Network / Worker 面板确认**未加载 `piper-worker.js`、`.wasm` 或 `.onnx`**。
6. **一站式设置闭环实测**：在「设置 › 阅读与语音」完成「试听 → 下载英音 → 设为当前 → 切美男 → 删除英音自动回退」全链路，且「设置 › 数据 › 本地功能包」3 语音包收拢清晰、无两头跑旧文案残留。
7. **词缓存与内存回收验证**：美音切英音后点同一单词，确认立刻变成英音（旧 `wordAudioCache` 已清空）；停止朗读等待 45 秒，确认 Worker 释放且内存回落。
8. **轻引导克制验证**：正式版空包下在阅读器与英语精听点朗读，确认立刻出声（系统语音兜底）、展示轻提示、点跳转直达阅读与语音设置、点关闭刷新后不复现；安装任意语音包后提示自动消失。
9. **去黑话与合规署名复核**：确认「阅读与语音」主卡片无 `LJSpeech / Joe / Cori / 22 kHz / CC0` 堆砌；确认「关于」页折叠区完整包含 `en_GB-cori-medium` 的 **CC BY 4.0（NVIDIA Hi-Fi TTS）** 署名。
10. **无跨界与安全检查**：确认 `package.json` 无改动、无新增外部联网地址、无 `{@html}` 注入、无遗留临时文件或 Git 修改操作。

---

## 六、执行顺序与交付物

```mermaid
flowchart LR
    S1A["阶段 1（并行）<br/>Codex：CNB英音包 + 3条试听MP3<br/>+ 契约与底层单测"] --> S2["阶段 2（联调）<br/>DeepSeek：对接真实契约<br/>补齐前端单测与截图"]
    S1B["阶段 1（并行）<br/>DeepSeek：VoiceSettingsCard<br/>+ AboutCard署名 + 轻引导骨架"] --> S2
    S2 --> S3["阶段 3（全量检查）<br/>Codex：全量三检 + 构建产物核查"]
    S3 --> S4["阶段 4（独立验收）<br/>Gemini 另一窗口：10项实测验收<br/>打回返修或签字放行"]
    S4 --> S5["阶段 5<br/>汇总汇报用户，由用户决定提交发版"]
```

- **Codex 交付报告**：`docs/reports/tts-core-Codex.md`
- **DeepSeek 交付报告**：`docs/reports/tts-ux-DeepSeek.md`
- **Gemini 验收报告**：`docs/reports/tts-round-acceptance-Gemini.md`

---

## 附：三窗口开窗启动口令（直接复制发送即可）

### 发给 Codex 窗口
> 请阅读 `AGENTS.md` 与 `docs/tasks/tts-piper-gb-ux.md`，认领 **任务包 A（Codex）**。严格只修改你的独占文件范围，按第四节预批准契约实现 `tts-std-gb-female`、`playVoicePreview`、3 条 MP3 试听样片（单条 ≤ 30 KB）及底层单测；如有 CNB Release 需我代传请列出 4 文件路径与 SHA-256。完成后运行对应单测与检查，先输出 `docs/reports/tts-core-Codex.md` 告知 DeepSeek 联调，待 DeepSeek 完成后统一跑全量三检。

### 发给 DeepSeek 窗口
> 请阅读 `AGENTS.md` 与 `docs/tasks/tts-piper-gb-ux.md`，认领 **任务包 B（DeepSeek）**。严格只修改你的独占文件范围；先按第四节预批准契约并行搭建 `VoiceSettingsCard.svelte`、`LocalModelsCard.svelte` 收拢、`ttsPrompt.ts` 轻引导与 `AboutCard.svelte` CC BY 4.0 署名，待 Codex 交付底层后完成联调、前端单测与改后截图，输出报告 `docs/reports/tts-ux-DeepSeek.md`。

### 发给另一窗口 Gemini（验收窗口）
> 请阅读 `AGENTS.md` 与 `docs/tasks/tts-piper-gb-ux.md`，认领 **任务包 C（Gemini 独立验收）**。不要修改任何业务代码。待 `docs/reports/tts-core-Codex.md` 与 `docs/reports/tts-ux-DeepSeek.md` 都完成后，逐项实测任务书第五节 C 区的全部 10 条硬验收项（含真实构建产物、试听 0 Worker 验证与浏览器/桌面端实测），输出 `docs/reports/tts-round-acceptance-Gemini.md` 给出 PASS 或打回清单。
