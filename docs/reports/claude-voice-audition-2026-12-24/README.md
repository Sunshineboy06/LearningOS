# 英语朗读自然度盲听对比（2026-12-24，Claude）

按既定 Stage-Gate 的第一道门控（主观听感）准备：同一段英文由当前 Piper 三款音色、Piper 新配方候选 `en_US-sam-medium`、以及 Kokoro-82M v1.0 q8 四款音色合成。

## 测试文本

> The quiet library hummed with possibility. Students who take time to hear a language often find that its rhythm becomes easier to remember. Reading aloud, a little every day, trains both the ear and the tongue, until unfamiliar sounds begin to feel like home.

## 盲听文件与对照表

先听 `blind-1.mp3` 到 `blind-8.mp3`，再展开下面的对照。

| 盲听文件 | 实际文件 | 引擎 / 模型 | 音色 | 时长 | 合成 RTF |
|---|---|---|---|---|---|
| blind-1 | `kokoro-bf_emma.mp3` | Kokoro-82M v1.0 q8（24 kHz） | 英式女声 | 15.35 s | 0.812 |
| blind-2 | `piper-gb-female.mp3` | Piper `en_GB-cori-medium`（22.05 kHz） | 英式女声 | 14.63 s | 0.191 |
| blind-3 | `piper-us-female.mp3` | Piper `en_US-ljspeech-medium`（22.05 kHz） | 美式女声 | 15.56 s | 0.239 |
| blind-4 | `kokoro-af_heart.mp3` | Kokoro-82M v1.0 q8（24 kHz） | 美式女声 | 16.98 s | 0.857 |
| blind-5 | `piper-sam-us.mp3` | Piper `en_US-sam-medium`（22.05 kHz，Piper 1.5 新配方） | 美式中性 | 15.92 s | 0.167 |
| blind-6 | `kokoro-am_puck.mp3` | Kokoro-82M v1.0 q8（24 kHz） | 美式男声 | 16.03 s | 0.716 |
| blind-7 | `piper-us-male.mp3` | Piper `en_US-joe-medium`（22.05 kHz） | 美式男声 | 14.16 s | 0.172 |
| blind-8 | `kokoro-bm_fable.mp3` | Kokoro-82M v1.0 q8（24 kHz） | 英式男声 | 14.35 s | 0.845 |

## 盲听反馈（2026-12-24，用户）

用户听完后选出较好的是 **1、3、4、8**，并明确表示 **5 拉完了**：

- 1 = `kokoro-bf_emma`（Kokoro 英式女声）
- 3 = `piper-us-female`（现有 Piper LJSpeech 美式女声）
- 4 = `kokoro-af_heart`（Kokoro 美式女声）
- 8 = `kokoro-bm_fable`（Kokoro 英式男声）
- 5 = `piper-sam-us`（Piper 新配方候选 sam）→ **淘汰，不再作为“更自然”方案推进**

未入选：2 `piper-gb-female`、6 `kokoro-am_puck`、7 `piper-us-male`。

## 主观听感门控（Gate 1）结论

- **通过（针对 Kokoro）**：Kokoro 的 `bf_emma`、`af_heart`、`bm_fable` 三款音色明显进入可用区，且在英音和男声上优于现有 Piper 对应音色。
- **保留（Piper 现有美式女声）**：`en_US-ljspeech-medium` 仍与 Kokoro 同列；可作为默认极速语音继续保留。
- **淘汰**：`en_US-sam-medium` 不用再试，也不用为它做语音包。

## 性能与内存门控实测（Gate 2 / Gate 3，2026-12-24）

测试条件：同一段 224 字符英文长句，`kokoro-js` + `onnx-community/Kokoro-82M-v1.0-ONNX`（`dtype: q8`，Node CPU，`executionMode: sequential`），通过 `session_options.intraOpNumThreads` 限制线程；本机为 32 核台式机，**不是学生轻薄本**。

| 线程数 | 热态 RTF（中位数） | 峰值 RSS |
|---|---|---|
| 8 | 0.614（0.608–0.614） | 665.5 MB |
| 4 | 0.757（0.730–0.772） | 665.8 MB |
| 2 | 约 0.84（0.707 / 0.836） | 672.8 MB |

- **Gate 2**：8 线程热态 RTF 0.61、4 线程 0.76，在本机均 ≤ 0.85；但这是 32 核台式机上的线程限制结果，低速轻薄本的绝对速度仍需实机复测，且首个长句需等约 8.7 秒才开始出声（14.25 秒音频），首句延迟明显高于 Piper。
- **Gate 3**：模型加载后 RSS 约 306 MB，合成后升至约 665 MB 且不会自行归还；要过门控必须由数据服务按需 `spawn` 独立子进程，空闲 60 秒直接退出，由操作系统回收。不能塞进 `server/index.mjs` 主进程。
- **Gate 4（体积）**：Kokoro q8 模型约 92.4 MB；`onnxruntime-node` Windows x64 核心（`onnxruntime.dll` 15.3 MB + 绑定 0.3 MB，DirectML 17.7 MB 不需要）约 15.6 MB；`phonemizer` 约 2.5 MB；语音 0.5 MB/个。可作为约 110 MB 的可选包按需下载，主安装包只增加很小的启动器代码，满足“主包增量 ≤10–15 MB 或运行时随可选包下载”的要求。
- **合规**：`phonemizer` 1.2.1 内置 espeak-ng WASM/GPLv3，与现有 Piper 同属一类合规债，需要沿用既有 GPL 评估或后续换纯英文 G2P。

## 最终产品方向（2026-12-24，用户拍板）

- **默认主力 / 内置**：Piper `en_US-ljspeech-medium`（美式女声）随正式版内置，安装即可朗读，作为极速主力。
- **极速可选**：Piper `en_US-joe-medium`（美式男声），定位「极速」，与 LJSpeech 一起在设置页归为极速语音。
- **移除**：英式女声 Cori（`tts-std-gb-female`）从语音列表、下载包与展示文案中去除，并处理已选英音的迁移与已下载文件清理。
- **新增自然语音（可选包）**：Kokoro 三款试听胜出音色——英式女声 `bf_emma`、美式女声 `af_heart`、英式男声 `bm_fable`；共用约 90 MB 模型，每音色仅约 0.5 MB。设置页需明确说明 LJSpeech / Joe 属于**极速**，Kokoro 模型**较慢**，并作为独立的「自然语音」组展示。
- **加载处理动画**：Kokoro（以及离线语音冷启动/合成期间）在音频真正播放前显示加载/处理动画，第一段音频开始播放后切换为播放态；设置页试听、阅读器朗读、英语精听/跟读等播放入口统一处理。

## 指标口径（不要直接横比耗时）

- Piper 4 条是在本机 Edge 无头浏览器里用项目真实的 `piper-worker.js`（ONNX Runtime Web WASM 单线程）合成，热态后再测目标段耗时。
- Kokoro 4 条是用 `kokoro-js`（`onnx-community/Kokoro-82M-v1.0-ONNX`，`dtype: q8`，`device: cpu`，Node，32 核机器）冷的加载后测目标段；RTF 仍为 0.72–0.86，说明其耗时显著高于 Piper。这还没有做 Gate 2 的 8 线程限制测试，因此**性能门控尚未通过**。
- 自然度门控只看听感：是否比现有 Piper 有“一耳朵”的质变。

## 许可

- Kokoro-82M 模型权重为 Apache 2.0（ONNX 社区转换版同样标注 Apache 2.0）；`kokoro-js` 的 G2P 分支自带 espeak-ng WASM，与现有 Piper 一样存在 GPLv3 合规讨论，接入前仍需按 Gate 约束处理。
- `en_US-sam-medium` 为 Apache 2.0，模型卡见 <https://huggingface.co/rhasspy/piper-voices/raw/main/en/en_US/sam/medium/MODEL_CARD>。
