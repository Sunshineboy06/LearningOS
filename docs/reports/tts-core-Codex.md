# 任务包 A · Codex 联调交付

## Gemini P0 返修 · 2026-12-20

此前仅确认音色和试听短句，漏检了 ONNX 输入的双元音编码。以下复测结果覆盖下文旧样片记录。

- Worker 对含 vowel_clusters 的模型从原始音素逐位最长匹配，合簇后应用可选 phoneme_map 和模型 ID 表，按模型添加起止符、垫片。LJSpeech 继续使用原 WASM ID。未更改模型或发布资产。
- scripts/pronunciation-pack.test.mjs 新增 4 项，覆盖两款真实配置的五组合簇及推理张量、英音 əʊ、缺失音素、长短重叠、跨空格隔断、重映射与旧模型。定向 npm test -- scripts/pronunciation-pack.test.mjs src/lib/piper.test.ts src/lib/tts.test.ts 通过 3 文件 26 项。
- 本机 Edge 无头浏览器运行实际 Worker、音素器、ORT WASM 和真实模型，Cori 经模拟本地已安装包接口读取，Joe 从内置文件读取。仅在内存中加探针，记录 session.run 前 inputIds。以下五列依次为各 ID 出现次数，所有实测均未出现 14、27。

| 文本 | 音色 | 161 | 162 | 163 | 164 | 165 | 秒 |
|---|---|---:|---:|---:|---:|---:|---:|
| src/lib/sample.ts 第 2 段全文 | Cori | 8 | 1 | 0 | 1 | 0 | 21.699 |
| 同上 | Joe | 8 | 1 | 0 | 1 | 2 | 20.712 |
| Gemini 复现节选 | Cori | 5 | 0 | 0 | 3 | 0 | 7.872 |
| 同上 | Joe | 5 | 0 | 0 | 3 | 2 | 7.163 |
| 指定双元音句 | Cori | 5 | 2 | 1 | 4 | 0 | 3.924 |
| 同上 | Joe | 5 | 2 | 1 | 4 | 2 | 5.236 |

复现节选为 “You are not memorising an isolated item. You already hold a question in your mind. It is no surprise that such lists fade within days.” 指定句为 “I find my time right now in the great big house, boy, make way for day and go home.”

复听上述六段，isolated、item、mind、surprise、fade、days 和指定句的双元音清楚，未再听到报告中的元音畸变。Cori 在 go home 自然输出 əʊ（59、100），配置中仅 oʊ 对应 165，未强行改音。Joe 实际命中全部五个 ID。两款配置用显式 oʊ 输入均验证命中 165。

重制 Reading makes a full person. 两条 1.0 倍速、单声道 64 kbps 样片，makes 均命中 164。gb-female 13,626 B、us-male 16,134 B，美式女声保留 13,626 B，合计 43,386 B。

### DeepSeek 收口后统一三检

- npm run check 退出码 0，0 errors / 0 warnings。
- 默认 npm test 两轮均为 146/147 文件、1,111/1,112 项通过，唯一失败为 src/lib/stats.test.ts:266 首页统计性能中位数 53.03、54.23 ms（要求 < 50 ms）。单跑该文件 10/10 项通过，中位数 12.13 ms。未修改阈值、用例、依赖或配置。
- npm test -- --maxWorkers=5 --minWorkers=1 完整复跑退出码 0，147/147 文件、1,112/1,112 项通过，耗时 53.17 秒，首页统计中位数 16.71 ms。默认并发下的性能风险仍在。
- npm run build 退出码 0，10.23 秒，仍有超过 400 kB 分块提示。主入口 438.04 kB（gzip 150.83 kB）。dist 内 0 个 ONNX，Worker 和三条 MP3 与源文件 SHA-256 一致，precache.json 无 tts/ 条目。
- 返修提交 Gemini 独立复验。本轮未上传或复核 CNB，远端发布验收另计。

## 返修前交付记录


**DeepSeek 可以联调。** 从公共入口导入 PIPER_GB_FEMALE_VOICE_ID（piper:gb-female）、playVoicePreview 与 stopSpeaking。试听不改当前偏好，返回 ended、stopped 或 error。Beta 的内置标识仅适用于两款美音。英音 tts-std-gb-female 始终按需安装。首次检查发现 LocalModelsCard.svelte 第 76、77 行先于第 85 行声明使用 packs，B 包已调整声明顺序，复查通过。

## 已完成

- 新增第七个包，固定四文件大小与 SHA-256。浏览器端显示不支持安装。已补音频 MIME、Worker 映射、公共契约、来源和许可说明。
- 三条静态 MP3 复用单词播放的互斥和停止逻辑。覆盖切换、停止、正常结束、错误、非法 ID、零 Worker、单词缓存、Worker 切换和 45 秒释放、CNB 单跳及浏览器限制。
- 用本机 Edge 和项目 Worker、WASM 运行三个真实模型。英音通过本机模拟已安装包接口读取，返回 tts-std-gb-female，配置 en-gb-x-rp，音素序列非空，person 为 /pˈɜːsən/。模型卡注明 Piper 1.5+，当前运行时已成功合成此句。试听英音清晰，未听出破音或截尾。未做完整桌面安装和长文验收。
- 原句 Reading makes a full person. 保持 1.0 倍速，22,050 Hz 单声道 64 kbps。美式女声 1.602 秒 / 13,626 字节，美式男声 1.892 秒 / 15,925 字节，英式女声 1.614 秒 / 13,626 字节。合计 43,177 字节，解码峰值均低于 −9 dB。

## 请用户代传 CNB

未使用云凭据，无可用发布工具。请将下列原文件上传到 sunshineboy06/learningos-release 的 tts-en-cori-medium-v1，保留文件名。四个下载地址首次 HEAD 均为 404，上传后须复核 200 和 Content-Length。线上安装暂不可验。

| 文件 | 字节 | SHA-256 |
|---|---:|---|
| [en_GB-cori-medium.onnx](C:/Users/21715/Downloads/tts-en-cori-medium-v1/en_GB-cori-medium.onnx) | 63221984 | 2e0a55e140de672aa19b182602b407607bd2e6c35fc6020c0b1516053c02e995 |
| [en_GB-cori-medium.onnx.json](C:/Users/21715/Downloads/tts-en-cori-medium-v1/en_GB-cori-medium.onnx.json) | 6354 | 7204f5ead17759278419129290e51ebb414f09f7ac6cd0e567532592956bbbac |
| [MODEL_CARD](C:/Users/21715/Downloads/tts-en-cori-medium-v1/MODEL_CARD) | 1171 | b1cdf93d1b0586941518677eb69c4ebd2db65573c57daeb7e45d3a658aae6cb8 |
| [manifest.json](C:/Users/21715/Downloads/tts-en-cori-medium-v1/manifest.json) | 776 | faafec6dfdd61cb37b1431635d587530e329d9c599096eb8124ecbeb9b46144e |

## 检查

- `npm test -- scripts/pronunciation-pack.test.mjs src/lib/local/pronunciation-pack.test.ts src/lib/piper.test.ts src/lib/tts.test.ts src/lib/contract.test.ts` 通过，5 文件共 271 项。契约测试输出本机 3000 端口连接失败信息，断言通过。
- 首轮 npm run check 为 4 errors / 0 warnings，均在上述 B 包文件。未改 UI、依赖或构建配置。
- 收到 [DeepSeek 联调报告](./tts-ux-DeepSeek.md) 后执行三检，最终结果见下。独立验收由 Gemini 负责。

## 补充核验

联调期间再次执行 npm run check，0 errors / 0 warnings。

Edge 无头浏览器加载内存构建的 tts.ts，快速连续播放三条返回 stopped、stopped、ended，随后单独播放三条均为 ended。监听到的语音资源仅三个 MP3，未创建 Worker。上游提交 c6f97394e50f7b497d4c739188a49a0f1b532767 的 X-Linked-Size 和 X-Linked-ETag 与本地 ONNX 字节数及 SHA-256 一致。

## 联调后最终结果

首次全量三检通过（147 文件、1,105 项）。按 DeepSeek 反馈，在独占范围 src/lib/local/packs.ts 补齐英音安装和删除后的缓存及 Worker 重置，删除成功才清理所选英音，保留其他音色偏好。未改 src/lib/local-ai.ts。新增模拟本地服务的回归测试，定向 5 文件 272 项通过。最终重跑结果如下。

- npm run check 退出码 0，0 errors / 0 warnings。
- npm test 退出码 0，147 个文件、1,106 项全部通过，36.34 秒。
- npm run build 退出码 0，10.92 秒。Vite 提示部分分块超过 400 kB，主入口 index-CkH2Hl0t.js 为 438.04 kB，gzip 150.83 kB。
- dist 全目录 0 个 .onnx。dist/tts/previews 三条 MP3 大小与源文件一致。dist/precache.json 无 tts/ 条目。dist/sw.js 第 181 行有一处既有 path.startsWith('tts/') 请求路由，未列入具体语音资源。若逐字要求无 tts/ 字符串，该项不满足，未修改服务工作线程。
- 本地待上传四文件再次核对大小和 SHA-256 均与 server/packs.json 一致。末次远程 HEAD 仍为四个 404。待代传后复核，尚未验收真实线上下载。
