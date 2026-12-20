# 任务包 B · DeepSeek 交付报告

日期：2026-12-20
任务书：`docs/tasks/tts-piper-gb-ux.md`（T1–T5 中的前端与交互收口部分）

## 已完成

### B1 设置页「阅读与语音 › 朗读语音」一站式重构

- 新建 `src/components/settings/VoiceSettingsCard.svelte`，并替换 `src/views/SettingsView.svelte` 中 `reading` 分区原 `#voice-heading` 散落代码；`SettingsView.svelte` 内不再保留「请先在设置 › 数据 › 本地功能包选择并下载……」旧引导文案和旧语音状态/事件代码。
- 3 行离线英语语音卡片（学生向标题与一句话说明，技术信息默认收起在「详情」里）：
  - 美式女声（推荐）：`tts-std-female` / `PIPER_FEMALE_VOICE_ID`，清晰流畅，适合日常朗读与背单词（约 64 MB）；详情 `LJSpeech Medium · 22 kHz · Public Domain`
  - 美式男声：`tts-std-male` / `PIPER_MALE_VOICE_ID`，沉稳自然，适合偏好男声或长文听读（约 63 MB）；详情 `Joe Medium · 22 kHz · CC0`
  - 英式女声（英音）：`tts-std-gb-female` / `PIPER_GB_FEMALE_VOICE_ID`，标准英式发音，适合四六级与雅思听力（约 63 MB）；详情 `Cori Medium · 22 kHz · CC BY 4.0（NVIDIA Hi-Fi TTS）`
- 交互状态：
  - 任意状态都提供「试听」，调用 `playVoicePreview(voiceId)`；播放中显示「停止」，再次点击或点击其他行会 `stopSpeaking()`/自动切停上一条；预览前后不会调用 `installLocalModel` 或启动 Piper Worker。
  - 正式版桌面端未安装时显示「下载」→ 进度条与 `已下 / 总大小 · 百分比` + 「取消」（`AbortController`）；完成后自动刷新状态。若当前没有已选语音或正在指向已不可用的离线语音，会自动采用已安装的离线语音；如果用户显式选择了系统语音则保留其选择，不强行覆盖。
  - 已安装及 Beta 内置的美式女声/男声显示柔和「使用中」标识；未选中项显示「使用」；非内置已安装包提供二次确认「删除 / 确认删除 / 不删了」。删除当前语音后优先切换到另一个可用离线语音，均不可用时通过 `setVoiceId(null)` 清空离线偏好、回退系统语音。
  - 非桌面浏览器环境保留「试听」，下载位显示温和提示：`下载离线语音包请使用桌面版；当前可直接使用下方系统语音`。
- 系统本机语音收进 3 个离线语音下方的折叠区「系统本机语音（备选）」，保留系统语音 `<select>` 与「试听」（调用 `speakWord('Reading makes a full person.')`）。

### B2 收拢「设置 › 数据 › 本地功能包」

- `src/components/settings/LocalModelsCard.svelte` 的 `INFO` 补全 `'tts-std-gb-female'`（Cori 标准英音女声、约 63 MB、CNB Release 来源与 CC BY 4.0 说明）。
- 上半区保留 4 个核心本地 AI 功能包（`embedding`、`asr-base`、`asr-small`、`pronunciation-en`）。
- 下半区新增紧凑分组「英语离线语音包」：展示汇总状态 `已安装 N / 3 · 共约 X MB`、提供 `#/settings?tab=reading` 的「前往阅读与语音试听或切换」链接；`<details>` 默认折叠，展开后保留 3 个语音包逐个安装 / 取消下载 / 删除与 Beta 内置说明。

### B3 未装本地语音包温和一次性轻引导

- 新建 `src/components/ttsPrompt.ts`：
  - 持久化键 `lo.tts.packPromptDismissed`（关闭写 `'1'`）；
  - 导出纯状态检测 `shouldShowTtsPackPrompt(state)`、读写辅助 `isTtsPackPromptDismissed()` / `dismissTtsPackPrompt()` / `resetTtsPackPromptDismissal()`、离线语音判断 `isOfflineVoiceId()`，以及读取实时状态的 `shouldShowTtsPackPromptNow()`；
  - 仅在桌面端、非 `BUNDLED_PIPER_VOICE_AVAILABLE`、3 个 `tts-std-*` 均未安装、未显式选择系统语音、用户未关闭过提示时才返回 `true`。
- 接入 `src/views/ReaderView.svelte`、`src/components/english/coach/CoachListeningWorkbench.svelte`、`src/components/english/coach/CoachShadowWorkbench.svelte`：点击朗读后照常立刻走 `readAloud`（系统语音兜底不阻断、不弹窗），按需在控制区附近显示：「当前使用系统语音，下载离线英语语音包后发音更清晰 · 选择语音 ×」；「选择语音」链接到 `#/settings?tab=reading`，× 关闭并持久化；不改变朗读流程。

### B4 关于页第三方语音模型与开源署名

- `src/components/settings/AboutCard.svelte` 底部新增默认收起的 `<details>`「第三方语音模型与开源署名」：
  - 英式女声 `en_GB-cori-medium`：来源 Rhasspy Piper Voices / NVIDIA Hi-Fi TTS，许可 **CC BY 4.0**（NVIDIA Hi-Fi TTS）；
  - 美式女声 `en_US-ljspeech-medium`：LJ Speech 数据集，Public Domain；
  - 美式男声 `en_US-joe-medium`：Rhasspy Piper Voices，CC0；
  - 基础组件摘要：ECDICT、PDF.js、ONNX Runtime、eSpeak NG（GPLv3，仅用于本地离线音素化，随源码仓库提供对应说明）、字体（OFL-1.1）。

### B5 前端组件测试与截图

新增/更新测试：

- `src/components/settings/VoiceSettingsCard.test.ts`（7 项）：3 语音渲染与主区域去黑话/详情默认收起、试听调用 `playVoicePreview` 且不安装/不触碰 Piper、切换行停止旧试听、下载进度与取消、安装后刷新/自动切换/手动切换、删除回退与清空偏好、非桌面降级说明、系统语音 `<select>` 与 `speakWord` 试听。
- `src/components/settings/LocalModelsCard.test.ts`：更新为 7 包，校验 4 核心包与 3 语音包分组、汇总状态、设置直达链接、折叠详情、英音包文案与安装调用、Beta 内置状态。
- `src/components/settings/AboutCard.test.ts`：断言署名折叠区包含 `en_GB-cori-medium`、`CC BY 4.0`、`NVIDIA Hi-Fi TTS`、`CC0`、`Public Domain` 与基础组件摘要。
- `src/components/ttsPrompt.test.ts`（5 项）：纯状态条件、持久化读写、离线 ID 判断、实时状态与安装/关闭/失败分支。
- `src/components/english/coach/CoachListeningWorkbench.test.ts`（3 项）与 `CoachShadowWorkbench.test.ts`（新增 2 项）：轻引导展示、跳转设置链接、关闭持久化跨重挂载、不阻断 `readAloud`、已装包/显式系统语音不展示。
- `src/views/ReaderView.ttsPrompt.test.ts`：阅读器点击朗读不阻断、轻引导展示、关闭持久化并跨重挂载不再出现。

改后截图（`docs/reports/tts-ux-DeepSeek/`，1440×1100 明亮主题，基于正式构建预览）：

- [设置 · 阅读与语音](tts-ux-DeepSeek/settings-reading-voice.png)
- [设置 · 本地功能包（收拢态）](tts-ux-DeepSeek/settings-local-models-collapsed.png)
- [设置 · 关于（署名展开态）](tts-ux-DeepSeek/settings-about-credits-open.png)
- [阅读器 · 轻引导](tts-ux-DeepSeek/reader-tts-pack-prompt.png)

截图说明：在 5195 的 `vite preview` 正式构建中注入桌面壳标识、模拟空 `/api/v1/models` 响应（模拟正式版桌面端未安装任何离线语音包），并用假 `speechSynthesis` 让阅读器展示轻引导；不是桌面安装包或真实 CNB 下载场景。

## 未做及原因

- 未修改任何非独占文件：`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/tts.ts`、`src/lib/local-ai.ts`、`server/**`、`package.json`、`vite.config.ts`、构建产物、`website/**`、`src/lib/english-coach.ts` / `src/views/EnglishView.svelte`（后两项在本任务开始前已是未提交改动，本轮未触碰）。
- 未运行任何会修改 Git 状态的命令；未提交代码。
- 未代传 CNB Release 文件（Codex 报告中 `tts-en-cori-medium-v1` 的 4 个文件仍待用户上传；本窗口不接触云凭据）。因此没有在真实桌面安装包中实测「下载英音包」的线上 CNB 链路，交付以联调契约 + 模拟状态 + Codex 底层单测/报告为准。
- 未做 Host A（Kokoro 原生侧车）、多线程 WASM/WebGPU、未新增/升级/删除 npm 依赖。

## 三检结果（最终状态）

- `npm run check`：**0 errors / 0 warnings**（`svelte-check --tsconfig ./tsconfig.json --fail-on-warnings`）。
- `npm test`：**147 个测试文件全部通过，1105 项测试通过**。
  - 说明：期间一次在预览服务/浏览器仍运行时，既有性能计时用例 `src/lib/stats.test.ts`「returns home stats within 50 ms…」中位数 51.36 ms 超 50 ms 偶发失败；关掉预览与标签页后重跑全量通过（147/1105），与本轮改动无关，记录供验收参考。
- `npm run build`：**成功**（`vite build` 用时约 9.0 s；仅有既有的大 chunk 提示）。
  - 产物核对：`dist/tts/previews/` 3 个 MP3，`gb-female.mp3` 13,626 B、`us-female.mp3` 13,626 B、`us-male.mp3` 15,925 B，合计 43,177 B（单条 ≤ 30 KB、合计 ≤ 90 KB）；`dist/tts/` 下 0 个 `.onnx` 文件。

## 联调记录

- 已按第四节预批准契约完成联调：Codex 交付后 `types.ts`、`index.ts`、`tts.ts` 可正常导入 `PIPER_GB_FEMALE_VOICE_ID`、`playVoicePreview` 与 `tts-std-gb-female`，`svelte-check` 无新增错误；`public/tts/previews/` 三个 MP3 已进入构建产物。
- 前端预览试听仅使用 `playVoicePreview`；单测用 mock 断言不触发安装/Piper；Codex 报告已在其侧验证真实浏览器中连续试听与零 Worker。

## 已知问题 / 请求（给 Coordinator / Codex）

1. **`src/lib/local-ai.ts` 的语音包集合仍是旧两款（不在本包独占范围，未修改）**：`VOICE_PACKS` 和 `resetVoiceRuntime()` 只含 `tts-std-female`、`tts-std-male`。建议补入 `tts-std-gb-female`（以及对应的 `PIPER_GB_FEMALE_VOICE_ID` 清理分支），否则从「设置 › 数据 › 本地功能包」直接删除/安装英音包时不会自动重置 Piper 运行时与清理 `lo.voice` 中的 `piper:gb-female`。在「阅读与语音」卡片内删除时本组件会自行刷新并回退，路径正常；数据页路径建议由 Core 补齐。
2. **CNB 英音包仍待上传**：Codex 报告列出 4 个文件与 SHA-256，用户上传到 `tts-en-cori-medium-v1` 并复核 HTTP 200 后，建议 Gemini 验收时补做真实下载安装与英音听感核验。
3. 截图使用模拟桌面状态而非真实 Tauri 窗口；若验收需要 Beta/正式安装包实拍，可按相同脚本在真实桌面实例复拍。

## 验收后前端 UX 收口（2026-12-20 追加）

依据 `docs/reports/tts-round-acceptance-Gemini.md` 第五节前 2 条非阻塞建议，在任务包 B 独占文件范围内完成：

1. **`src/components/settings/LocalModelsCard.svelte` 语音包汇总体积口径**
   - 将原来的 `voiceTotalBytes` 拆为 `voiceFullBytes`（3 个语音包全套大小，约 190 MB）与 `voiceInstalledBytes`（仅已安装/Beta 内置语音包的实际字节数，优先 `installedBytes`）。
   - 未安装任何语音包时显示：`已安装 0 / 3 · 全套约 190 MB`；
   - 已安装时显示：`已安装 N / 3 · 已占 X MB（全套约 190 MB）`；
   - `LocalModelsCard.test.ts` 同步更新：0/3 断言、新增 1/3 显示 `已安装 1 / 3 · 已占 63 MB（全套约 190 MB）` 用例、Beta 2/3 显示 `已安装 2 / 3 · 已占 127 MB（全套约 190 MB）`。
2. **`src/components/settings/VoiceSettingsCard.svelte` 系统本机语音「试听」防误唤醒 Piper**
   - 新增 `usingOfflineVoice` / `systemPreviewBlockedByOffline` 状态：当前已选中可用离线语音且系统语音下拉框未选具体项（`!systemVoiceValue`）时，禁用「系统本机语音（备选）」里的「试听」按钮，`previewSystemVoice()` 同步加守卫不调用 `speakWord`，并给出温和提示「当前正在使用离线语音；想试听系统语音，请先在上方选择一个具体系统语音。」（按钮 `title` 同步提示）。
   - 未选离线语音（如空包/默认系统语音）或已选定具体系统语音时，该试听按钮保持可用，仍通过 `speakWord('Reading makes a full person.')` 试听系统语音。
   - `VoiceSettingsCard.test.ts` 同步更新：新增「离线语音使用中且系统语音 placeholder 空值时按钮禁用、点击不触发 `speakWord`、选择具体系统语音后恢复启用并可试听」用例（该文件共 8 项）。
3. **本轮验证（仅前端相关单测与 check，未动非独占文件与 Git 状态）**
   - `npx vitest run src/components/settings/LocalModelsCard.test.ts src/components/settings/VoiceSettingsCard.test.ts`：**2 个测试文件、19 项测试全部通过**（LocalModelsCard 11 项、VoiceSettingsCard 8 项）。
   - `npm run check`：**0 errors / 0 warnings**。
   - 全量 `npm test` / `npm run build` 按要求待 Codex 完成 P0 修复后统一执行；本轮未触碰 `ListeningPane.svelte`、`local-ai.ts` 等非独占文件，也未执行任何 Git 写操作。
