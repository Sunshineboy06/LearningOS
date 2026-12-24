# 本地朗读（Piper）资源

`src/lib/piper.ts` 通过本目录的 `piper-worker.js` 离线朗读英文，运行时不联网。以下说明对应当前正式版 V319.1.1 / Beta 319.1.1 的语音方案（2026-12-25）。

版本库只保存小文件，包括静态 MP3 试听样片、`piper-worker.js`（我们自己的 worker）、各语音的 `*.onnx.json`（模型配置）与
`MODEL_CARD*.txt`（模型来源与许可）。下面这些第三方大文件共约 156 MB，被 `.gitignore` 排除，
需要另外放进本目录才能本地构建：

| 文件 | 大小 | 内容 |
|---|---|---|
| `en_US-ljspeech-medium.onnx` | 63.5 MB | 标准女声（LJSpeech，medium，美音，公有领域） |
| `en_US-joe-medium.onnx` | 63.2 MB | 标准男声（Joe，medium，美音，CC0） |
| `piper_phonemize.js` / `.wasm` / `.data` | 0.1 / 0.6 / 18.1 MB | espeak-ng 音素化 |
| `ort.wasm.min.mjs`、`ort-wasm-simd-threaded.mjs` / `.wasm` | 0.05 / 0.02 / 11.2 MB | ONNX Runtime Web |

不再内置 Lessac 女声或任何“高清”语音包：Lessac 来源为 Blizzard 2013 研究许可且大模型单线程 WASM
响应慢、内存占用高，不适合交互式朗读。英式 Cori 已移除（旧设置中的 `piper:gb-female` 会自动回退到默认女声）。

## 语音阵容

- **极速语音（Piper）**：
  - 美式女声 LJSpeech：主力默认音色，**正式版与 Beta 均内置**在安装包中，开箱即用。
  - 美式男声 Joe：正式版按需下载，Beta 内置，约 63 MB。
- **自然语音（Kokoro-82M）**：美式女声 Heart、英式女声 Emma、英式男声 Fable，共用一个约 90 MB 的
  模型包 `tts-natural`（`onnx-community/Kokoro-82M-v1.0-ONNX`，q8，24 kHz，Apache 2.0）。
  合成比 Piper 慢，首次点击朗读后需要等待数秒，界面会先显示「正在合成语音」的加载动画。
  该包只支持桌面版，由本地数据服务按需启动子进程合成，空闲 60 秒自动退出。

## Beta 与正式版的区别

- **Beta 构建**（`vite build --mode beta`）：保留本目录里的标准女声与标准男声模型，两者均已内置，
  方便本地测试直接切换。
- **正式版构建**（`npm run build`）：`vite.config.ts` 的 `stripBundledVoiceModels` 插件只保留
  `en_US-ljspeech-medium.onnx`，删除其他 `.onnx`。安装包内置默认女声，不内置 Joe 与 Kokoro 自然语音包。
- 对于两款美音，`piper-worker.js` 会先尝试读取内置语音文件，读不到时再通过带令牌的本机数据服务读取已安装的
  语音包；始终不访问公网。Worker 同一时间只保留一个音色的 ONNX 会话，切换音色时释放旧会话，
  未安装语音包时在加载 ORT/音素器之前快速失败，避免占用额外内存。

## 可下载语音包

| 本地功能包 | 声音 | 来源 | 大小 | 许可 |
|---|---|---|---|---|
| `tts-std-female` | LJSpeech 标准女声 22 kHz 美音 | 安装包内置 | 约 64 MB | LJ Speech 数据集公有领域（见 `MODEL_CARD-ljspeech.txt`） |
| `tts-std-male` | Joe 标准男声 22 kHz 美音 | CNB `learningos-release` `tts-en-joe-medium-v1`（Beta 内置） | 约 63 MB | CC0（见 `MODEL_CARD-joe.txt`） |
| `tts-natural` | Kokoro-82M Heart / Emma / Fable，24 kHz | CNB `learningos-release` `tts-kokoro-natural-v1`（上游 `onnx-community/Kokoro-82M-v1.0-ONNX` 固定 revision） | 约 90 MB | Apache 2.0（见「关于」） |

`server/packs.json` 固定了各文件的字节数与 SHA-256，本地数据服务下载后逐个校验。语音包都只通过
本机数据服务的 `/api/v1/models/<pack>/...` 与 `/api/v1/tts/kokoro` 访问，不会暴露到页面 CSP 之外。

## 试听

`previews/` 中的 `us-female`、`us-male` 分别由 LJSpeech、Joe 合成，
`kokoro-us-female`、`kokoro-gb-female`、`kokoro-gb-male` 由 Kokoro 对应音色合成
“Reading makes a full person.”，全句转码为单声道 MP3。试听直接播放静态文件，无须安装模型。

## 待处理的合规事项

`piper_phonemize` 与 Kokoro 自然语音使用的 `phonemizer`（npm）均内置 espeak-ng（GPLv3）。当前用于本地离线朗读；
如未来闭源商业分发，需要评估 GPL 合规方案或替换为不依赖 espeak-ng 的音素化/语音引擎。
