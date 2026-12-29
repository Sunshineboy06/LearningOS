# Stage 3 接口与验收

|场景|预期|
|---|---|
|ServerSocket 与一次性句柄|配对、设备头、Range 206、分块 PUT 字节一致，清理暂存，原样透传 HTTP 错误，断连及超时返回 JSON|
|离线英语|arm64 默认内置 ljspeech，按 voiceId 切换 joe，串行复用，空闲 30 秒释放，失败回退并回传 source|
|伴侣代算|仅设备令牌 POST，16 kHz 单声道 PCM16LE，转写复用 SenseVoice，评分使用真实 Pronunciada，缺包返回 409，不生成替代分数|

## 接口

两个路由均要求伴侣已开启、配对有效且携带 Bearer 设备令牌，可带 X-LO-Device-Id 校验身份。拒绝桌面主令牌。每种任务同时处理一段，忙时返回 429。音频原始或解码后不超过 8 MiB，请求含编码不超过 12 MiB。电脑 PATH 上的 FFmpeg 只经管道解码容器音频，直接发送 PCM 不依赖 FFmpeg。

- POST /api/v1/companion/asr/transcribe 接受 multipart 的 file 和 language，或二进制 PCM 搭配 language、itn 查询参数。返回 text、lang、emotion、event。
- POST /api/v1/companion/pronunciation/score 接受 JSON 的 text、audioBase64、mimeType，或二进制 PCM 搭配 text 查询参数。返回 result，结构与桌面 PronunciationResult 一致。每次由独立 Worker 校验已安装包哈希，执行后销毁。缺包 409，缺评分组件或解码器 503。手机无需下载评分模型。
- 两个接口都使用现有错误信封 error.code 和 error.message。音频只在内存中处理，无自动安装或联网推理。

## 集成交接

根目录运行 node server/build-pronunciation.mjs 从现有桌面评分实现生成 server/pronunciation-worker.mjs。更新桌面评分逻辑后需重新生成。scripts/prepare-tauri.mjs 的 serverFiles 仍需协调方加入 pronunciation-worker.mjs，否则安装版代评返回 SCORER_MISSING。根目录测试配置未收集 server 下的测试，单独执行 npx --no-install vitest run --config server/vitest.config.mjs。真实模型测试通过 LO_TEST_MODELS 指向含两个已安装模型目录的测试根，LO_TEST_AUDIO 指向含 hello.ogg 和 hello.webm 的目录，英语样句见 server/companion-ai.test.mjs。未提供夹具时跳过两项真实推理。

MainActivity 复用进程级 EasytierManager，ProcessLifecycleOwner 的 onStop 延迟 60 秒终止子进程，500 ms 未退出则强制结束，onStart 取消延迟并按保留配置恢复。此次为源码核验，未实测手机后台、实际扬声器、音色切换或 JNI 内存曲线。

## 本轮验证

- Gradle --offline :app:testDebugUnitTest :app:assembleDebug :app:lintDebug 通过，31 项测试无跳过，Lint 无问题。通过 ServerSocket 实测 2,097,169 字节分块上传，覆盖固定长度和 chunked 错误响应。JVM 测试验证了模型配置和定时释放逻辑。
- 服务端独立 Vitest 28/28 通过，包含从配对到 Ogg 转写和 WebM 评分的真实模型测试。根目录 npm test 首轮两项失败，定向复测通过。第二轮遇到新增 MobileDictPack 测试收集异常，单独复测通过。最终 npm test -- --maxWorkers=8 --minWorkers=1 为 341 文件、3188 项全部通过。
- 已核验压缩包 CRC、APK 的 arm64 库、内置女声及 355 个词典文件。Debug APK SHA-256 为 e6f4c03ef36788695cfbd30a12e3eee5addad5f07e1d916e1058bbf31799904e。外置 build/tts-joe.zip SHA-256 为 ee315d4679d32f66b381654518efd72b1499d1bf69143abeecd28c3e3da2f902。
