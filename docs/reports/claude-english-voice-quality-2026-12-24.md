# 英语朗读质量与语音包收口（2026-12-24，Claude）

## 做了什么

继续此前搁置的英语朗读质量优化，补齐英语语音包遗留项，共两项：

### 1. 更自然的连续朗读与长句断句（`src/lib/tts.ts`）

- **连续句合并合成**：`speechChunks` 不再把超过单块上限的段落按句逐句拆开单独送入 Piper，而是把相邻短句合入同一合成块（上限保持 `120–280` 字符，随语速变化）；只有单句本身超长时才拆分。Piper 对整块只生成一条语调曲线，因此跨句连读更自然，句间不再人为多出整段静音。
- **长句优先在自然停顿处断开**：`splitLongSentence` 在长句后半段优先选择换行、分号、逗号、冒号、破折号等停顿处切分；找不到标点再退回空白处，并保持 UTF-16 代理对完整。
- **朗读文本排版规范化**：Piper 合成前通过 `speechText` 去掉零宽字符、把弯引号/撇号转直、把 `–`/`—` 转为逗号停顿、把 `…` 转为 `...`、合并重复空白并修正标点前空格；只影响送去合成的文本，不改页面显示文本与高亮偏移。系统语音路径保持原文不变，避免破坏 `charIndex` 词边界。
- 词级高亮仍基于原文块相对位置与播放进度，行为不变；缓存、取消、回退和双缓冲流程不变。

### 2. 英式女声纳入统一语音包运行时清理（`src/lib/local-ai.ts`、`src/lib/local/packs.ts`）

- `local-ai.ts` 的 `VOICE_PACKS` 补入 `tts-std-gb-female`，`resetVoiceRuntime` 增加 `PIPER_GB_FEMALE_VOICE_ID`（`piper:gb-female`）清理分支：安装或删除英式女声包后自动重置 Piper Worker、清空单词音频缓存，并在删除的正是当前所选英音时清除 `lo.voice`。
- 移除 `packs.ts` 中临时的 `resetCori` 重复实现，三个语音包的运行时清理统一走 `local-ai.ts`（此前在阅读与语音页删除英音依赖组件自身刷新，现底层行为一致且不重复重置）。

### 3. 本机正式版语音包安装（仅本机数据，不在仓库内）

- 校验 `Downloads/tts-en-cori-medium-v1` 四个文件的大小与 SHA-256 全部与 `server/packs.json` 一致后，复制到 `Documents/LearningOS-Data/models/tts-std-gb-female/` 并写入 `installed.json`（revision `tts-en-cori-medium-v1`）。正式版设置 → 阅读与语音现在可直接选择已安装的英式女声，无需重新下载。

## 改动文件

- `src/lib/tts.ts`
- `src/lib/tts.test.ts`（新增 3 项回归：连续句合并、长句从句边界切分、Piper 排版规范化）
- `src/lib/local-ai.ts`
- `src/lib/local/packs.ts`

## 验证结果

- `node scripts/dev.mjs test src/lib/tts.test.ts src/lib/piper.test.ts src/lib/local/pronunciation-pack.test.ts`：**3 文件、21 项全部通过**。
- `node scripts/dev.mjs test src/components/settings/VoiceSettingsCard.test.ts src/components/settings/LocalModelsCard.test.ts src/components/ttsPrompt.test.ts src/views/ReaderView.ttsPrompt.test.ts src/components/english/coach/CoachListeningWorkbench.test.ts src/components/english/coach/CoachShadowWorkbench.test.ts`：**6 文件、41 项全部通过**（`ReaderView.ttsPrompt.test.ts` 仍有无数据服务时的 127.0.0.1:3000 连接日志，不影响通过）。
- `node scripts/dev.mjs test scripts/pronunciation-pack.test.mjs`：**10 项全部通过**。
- `npm run check`：**1699 files，0 errors，0 warnings**。
- `npm test -- --maxWorkers=5 --minWorkers=1`：**252 文件、2226 项全部通过**（77.65 s）。
- `npm run build`：**成功**（9.30 s；仍有既有 pronunciada wasm 提示、动态导入提示与 >400 kB 分块提示）。
- 真实浏览器验证（独立 `dev-isolated`，端口 5174，验证后已停止）：
  - 真实 `piper-worker.js` + 内置标准美式女声/男声合成同一段 3 句文字：女声 `11.82 s / 521,260 B`（3.18 s 返回），男声 `10.38 s / 457,772 B`（2.78 s 返回），均成功。
  - 在页面内用真实 `readAloud` 驱动真实 Worker 朗读 6 句段落：只发出 **2 次**合成请求（第 1–5 句同一块，第 6 句一块；旧逻辑为 6 次），4.36 s 正常 `onEnd`。
  - 控制台中的 500/502 来自隔离环境关闭的本地数据/网关端口（`LO_DATA_PORT=9`）及残留预览 AI 端点，与 TTS 无关。

## 未做及原因

- 未在物理扬声器上人工试听音色与语调变化（无头环境）；真实合成字节、时长和分段请求已验证，听感需在桌面版实际播放确认。
- 未修改 Piper 模型、CNB 资产、试听 MP3 或任何依赖；`tts-std-gb-female` 已在本机正式版数据目录安装，云端清单未变。
- 英语 Coach 听力工作台仍按“每句一个朗读块”传入 `readAloud`（用于逐句高亮与重听），本次分段合并主要改善阅读器/笔记等多句整块朗读；未改该工作台结构以避免影响五阶梯交互。
- 未触碰工作区中其它并行改动（`src/lib/ice/runtime.test.ts`、`src/lib/ice/turn.ts`），未运行任何 Git 写操作，未提交。

## 已知问题 / 请求

- 无新增阻塞项。此前报告提到的 `local-ai.ts` 缺少 `tts-std-gb-female` 的遗留已关闭。
