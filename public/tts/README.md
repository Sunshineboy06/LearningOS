# 本地朗读（Piper）资源

`src/lib/piper.ts` 通过本目录的 `piper-worker.js` 离线朗读英文，运行时不联网。

版本库只保存小文件：`piper-worker.js`（我们自己的 worker）、各语音的 `*.onnx.json`（模型配置）与
`MODEL_CARD*.txt`（模型来源与许可）。下面这些第三方大文件共约 156 MB，被 `.gitignore` 排除，
需要另外放进本目录才能本地构建 Beta：

| 文件 | 大小 | 内容 |
|---|---|---|
| `en_US-ljspeech-medium.onnx` | 63.5 MB | 标准女声（LJSpeech，medium，美音，公有领域） |
| `en_US-joe-medium.onnx` | 63.2 MB | 标准男声（Joe，medium，美音，CC0） |
| `piper_phonemize.js` / `.wasm` / `.data` | 0.1 / 0.6 / 18.1 MB | espeak-ng 音素化 |
| `ort.wasm.min.mjs`、`ort-wasm-simd-threaded.mjs` / `.wasm` | 0.05 / 0.02 / 11.2 MB | ONNX Runtime Web |

不再内置 Lessac 女声或任何“高清”语音包：Lessac 来源为 Blizzard 2013 研究许可且大模型单线程 WASM
响应慢、内存占用高，不适合交互式朗读。

## Beta 与正式版的区别

- **Beta 构建**（`vite build --mode beta`）：保留本目录里的标准女声与标准男声模型，两者均已内置，
  方便本地测试直接切换，不需要下载语音包。
- **正式版构建**（`npm run build`）：`vite.config.ts` 的 `stripBundledVoiceModels` 插件会在构建末尾删除
  `dist/tts/*.onnx`，安装包不内置任何语音包。用户在「设置 › 数据 › 本地功能包」选择标准女声或标准男声后，
  再由本地数据服务从 CNB `learningos-release` 仓库下载到 `LearningOS-Data/models/<pack>/`。
- `piper-worker.js` 会先尝试读取内置语音文件（Beta 有），读不到时再通过带令牌的本机数据服务读取已安装的
  语音包（正式版路径）；始终不访问公网。Worker 同一时间只保留一个音色的 ONNX 会话，切换音色时释放旧会话，
  未安装语音包时在加载 ORT/音素器之前快速失败，避免占用额外内存。

## 可下载语音包（CNB `learningos-release`）

| 本地功能包 | 声音 | CNB Release | 大小 | 许可 |
|---|---|---|---|---|
| `tts-std-female` | LJSpeech 标准女声 22 kHz 美音 | `tts-en-ljspeech-medium-v1` | 约 64 MB | LJ Speech 数据集公有领域（见 `MODEL_CARD-ljspeech.txt`） |
| `tts-std-male` | Joe 标准男声 22 kHz 美音 | `tts-en-joe-medium-v1` | 约 63 MB | CC0（见 `MODEL_CARD-joe.txt`） |

每个 Release 含模型 `.onnx`、`.onnx.json`、`MODEL_CARD` 与 `manifest.json`，`server/packs.json` 固定了
四个文件的字节数与 SHA-256，本地数据服务下载后逐个校验。两个包都只通过 `/api/v1/models/<pack>/...`
读取，不会暴露到页面 CSP 之外。

## 待处理的合规事项

`piper_phonemize` 内置 espeak-ng（GPLv3）。当前用于本地离线朗读；如未来闭源商业分发，需要评估
GPL 合规方案或替换为不依赖 espeak-ng 的音素化/语音引擎。
