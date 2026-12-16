# 本地朗读（Piper）资源

`src/lib/piper.ts` 通过本目录的 `piper-worker.js` 离线朗读英文，运行时不联网。

版本库里只保存小文件：`piper-worker.js`（我们自己的 worker）、`MODEL_CARD.txt`（模型来源与许可）、
`en_US-lessac-medium.onnx.json`（模型配置）。下面这些第三方大文件共约 89 MB，被 `.gitignore` 排除，
需要另外放进本目录：

| 文件 | 大小 | 内容 |
|---|---|---|
| `en_US-lessac-medium.onnx` | 63.2 MB | Piper 英文语音模型（lessac，medium） |
| `piper_phonemize.js` / `.wasm` / `.data` | 0.1 / 0.6 / 18.1 MB | espeak-ng 音素化 |
| `ort.wasm.min.mjs`、`ort-wasm-simd-threaded.mjs` / `.wasm` | 0.05 / 0.02 / 11.2 MB | ONNX Runtime Web |

一份完整拷贝在 Windows 安装包 `release/LearningOS-Windows/app/tts/` 里（由 `scripts/package-windows.ps1`
从 `dist/` 打包，同样不入库）。缺少这些文件时，朗读会退回浏览器自带的英文音色。

按 `docs/tasks/core-V2.md`，模型以后会移到数据目录 `LearningOS-Data/models/tts/`，作为可选功能包。
