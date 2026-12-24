# 自然语音（Kokoro）与语音阵容调整实施报告（2026-12-24）

## 做了什么

- **语音阵容**：LJSpeech 美式女声成为所有构建（含正式版）的内置默认音色；Joe 美式男声在 Beta/dev 内置、正式版按需下载；
  新增自然语音包 `tts-natural`（Kokoro-82M v1.0 q8，约 90 MB，共享三个音色：美式女声 Heart `af_heart`、英式女声 Emma `bf_emma`、
  英式男声 Fable `bm_fable`）。移除英式 Cori（`tts-std-gb-female`）及其试听/模型卡/worker 条目，旧偏好 `piper:gb-female`
  读取时自动清除并回退默认女声。
- **Kokoro 本地运行时**：新增 `server/kokoro-worker.mjs`（phonemizer + onnxruntime-node 自研最小实现）与 `server/kokoro.mjs`
  （按需 spawn 子进程、串行排队、空闲 60 秒退出、120 秒超时）；本地数据服务新增 `POST /api/v1/tts/kokoro`（鉴权、Host/Origin、
  16 KB/1500 字限制、音色与语速校验、缺包 409、失败 503）。
- **模型包**：`server/packs.json` 新增 `tts-natural`（Hugging Face `onnx-community/Kokoro-82M-v1.0-ONNX` 固定 revision，
  7 个文件逐字节大小 + SHA-256）；移除 Cori 包。`scripts/prepare-tauri.mjs` 打包时复制精简运行时
  （onnxruntime-node Windows CPU binding + DLL，不含 DirectML.dll；onnxruntime-common；phonemizer）。
- **客户端**：`src/lib/kokoro.ts` 调用本机 `/api/v1/tts/kokoro`；`tts.ts` 按音色路由 Piper/Kokoro，`speakWord` 同理；
  新增 `onStart` 回调和三款 Kokoro 语音 id / 内置标志导出；`ReadAloudCallbacks.onStart` 加入契约类型。
- **构建**：正式版 `vite build` 现在只剥离非 `en_US-ljspeech-medium.onnx` 的模型文件，保留内置 LJSpeech。
- **设置页**：语音卡分为「极速语音」（LJSpeech 推荐 · 极速、Joe 极速）与「自然语音 · Kokoro」（共享一次下载，3 个音色各自试听/使用），
  文案沿用简短风格并注明 Kokoro 合成较慢；浏览器环境保持试听并提示桌面版下载。关于页更新为 Kokoro Apache 2.0 署名并移除 Cori。
- **加载动画**：在音频反馈前显示「正在合成语音，请稍候…」：
  - `ReaderView`（StateButton `loading` 态、折叠态旋转指示、提示文案，点击可取消）
  - `CoachListeningWorkbench`、`CoachShadowWorkbench`、`CoachDraftWorkbench`、`EnglishListeningPane`（TextShimmer）
  - `ExerciseCard` 听写（StateButton `loading` 态）
  - `StateButton` 新增 `loading` 模式（旋转 ring + 脉冲，遵守 reduced-motion）
- **文档与测试**：更新 `public/tts/README.md` 与受影响的设置/提示/语音/教练/服务端测试；新增 Kokoro 端点校验用例与阅读器加载态回归用例。
- **Dev 下 Kokoro 回退系统 TTS 修复**：`desktopServiceOrigin()` 在 Dev 的 `http://127.0.0.1:5373` 返回空，导致 Kokoro 请求失败并静默回退浏览器语音；
  `kokoro.ts` 与 `piper.ts` 在桌面 Dev 来源下允许同源 `/api/v1/*`（走 Vite 代理）并继续携带本地令牌。
- **加载等待预计时间**：新增 `src/components/motion/synthesisEta.ts` 与 `SynthesisWait.svelte`，按 Kokoro / Piper 估算并每秒刷新
  「正在合成语音，预计剩余约 N 秒…」，接入阅读器、听力/教练工作台与听写。
- **重复朗读与切换段落不再重新生成**：新增两级语音缓存 `src/lib/speech-cache.ts`（内存 LRU + IndexedDB `lo-tts-speech-cache`，
  键为 `音色|语速|文本`），合成请求按同一键做 in-flight 去重；尚未播放完毕的预取也会写入缓存。
  初始预缓冲保留给未缓存内容；首段命中缓存时跳过 8 秒预缓冲立即开播，解决「朗读第二段时切回第一段再切回第二段仍要等待」的问题。
- **CNB 下载（后续更新）**：已将 7 个 Kokoro 模型文件上传到 CNB `sunshineboy06/learningos-release` 的 Release `tts-kokoro-natural-v1`，
  `tts-natural` 改为 `source: "cnb"`、`baseUrl` 指向该 Release；`server/packs.json` 为嵌套本地路径增加 `remote` 字段映射到
  CNB 扁平附件名（`onnx/model_quantized.onnx` → `model_quantized.onnx`，`voices/*.bin` → `*.bin`），`modelDownloadUrl` 优先使用
  `remote`，`remove` 同步清理 `voices/` 目录。已通过本地数据服务从 CNB 实际安装验证（93,931,490 字节，SHA-256 校验通过，约 21 秒）。

## 未做 / 已知问题

- 未对携带真实 Kokoro 模型（约 90 MB）的端到端安装流程写自动化测试（仓库不提交模型文件）；此前已用临时目录验证
  三音色时长与 kokoro-js 一致，以及服务端 `POST /api/v1/tts/kokoro` 端到端返回 WAV、错误校验和热请求耗时。
- 单词点读（`speakWord`）没有独立加载动画（接口无回调/状态），在 Kokoro 音色下首次点读仍会等待模型合成。
- 表达式工作台（`EnglishView` 的 expressions 临时朗读路径）未显示独立加载动画。
- GPLv3（espeak-ng / phonemizer）合规事项与既有 Piper 相同，仍需后续评估。
- 未执行 `npm run beta:build` 的安装/升级验证（日常开发不打包）。

## 验证结果

- `npm run check`：0 errors / 0 warnings。
- `npm test`：259 个测试文件、2263 项通过；仅 `readerViewNight.test.ts` 一项并发超时的疑似抖动失败，
  单独重跑该文件 11 项全部通过。
- `node scripts/dev.mjs test scripts/data-service.test.mjs`：24 项全部通过（含新增自然语音校验用例）。
- `npm run build`：成功；`dist/tts` 保留 `en_US-ljspeech-medium.onnx`，未包含 `en_US-joe-medium.onnx`。
- 隔离 dev 实例（5174，已停止）在设置页确认新语音分组与文案正常渲染。
- 缓存/切换回归：`tts.test.ts` 19 项通过（含缓存复用、首段预缓冲、切段复用与 in-flight 去重）；
  `speech-cache.test.ts`、`kokoro.test.ts`、`SynthesisWait.test.ts`、`ReaderView.ttsPrompt.test.ts` 及三个教练工作台测试共 48 项通过。
- 本次改动文件 `npm run check` 无错误。