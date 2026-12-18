# DeepSeek 请求：语音输入预加载导出与 AI 校对选项（2026-12-18）

- **内容**：
  1. `src/lib/index.ts` 追加导出 `warmLocalSpeech(): Promise<boolean>`（实现位于 `src/lib/local-ai.ts`）。它只会在本地推理 worker 中预加载已安装的语音功能包（`asr-base` / `asr-small`），不解码、不联网、不写入数据；未安装时返回 `false`。
  2. 现有 `transcribeAudioBlob(blob, opts?)` 的 opts 增加可选 `proofread?: boolean`（默认 `false`），为真时在本地转写后用已配置的 AI 做短文本同音字校对（`src/lib/dictation-proofread.ts`）；不改动返回类型与已有调用行为。
- **原因**：用户反馈语音识别响应偏慢、识别率一般，希望同时精准且迅速。`VoiceInputButton` 需要在用户点击麦克风时提前加载模型，把 2–3.4 秒的模型初始化藏在说话期间；转写后对中文结果做一次约 0.3 秒的 AI 校对可修正 Whisper base 的同音错字；按分层规则 UI 只能从 `src/lib/index.ts` 导入核心功能。
- **兼容性**：仅新增函数与可选参数，不修改 `src/lib/types.ts` 与任何已有导出/返回签名；`src/lib/contract.test.ts`、`transcription.test.ts`、`whisper.test.ts`、`inference.worker.test.ts`、`dictation-proofread.test.ts` 全部通过。
