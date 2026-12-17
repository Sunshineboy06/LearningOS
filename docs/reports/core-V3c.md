# V3c 本地语音转写验收记录

2026-12-17，承接同目录 core-V3b.md。基于 5f8ed41 的共享工作区，界面有并行修改。本轮没有修改 Svelte、契约、CSP，没有执行 Git 写操作或安装包构建。

## 实现与兼容性

- 接入 Xenova/whisper-base 和 Xenova/whisper-small 的 q8 编码器、合并解码器及配套配置。固定版本及校验值见 server/packs.json。标准包 79,677,901 B，高精度包 251,875,316 B。仅设置页主动安装才下载。沿用 V3b 的严格主机检查以及用户明确允许的官网签名文件跳转。纯浏览器运行时无法验证跨域跳转，仍阻止跳转并提示切换来源。
- 仅对课堂 audio 生效，优先 small，可显式选 base，默认 zh，可选 en 或 auto。逐条报告加载、解码、转写秒数、保存。30 秒窗口、2 秒重叠，比较相邻段尾和段首，忽略标点、空白和大小写。输出 [mm:ss] 文本。转写全程独占推理 Worker，切换包先释放上一包。中止时终止 Worker，保存事务也可回滚。录音处理期间标记 processing，失败记录 failed 与中文原因，取消恢复原状态。
- 新素材名称为「原录音名 · 本地转写」，同一讲，sourceAssetId 指向录音，done 且 verified=false。生成文本原件和引用计数随事务保存。沿用课堂整理、证据和语义索引。已有结果必须显式 replace。契约 TrashEntityType 没有单独的素材枚举，因此旧版以课堂分类和独立 transcript: 键进入回收站，保留原件。恢复时若已有新版，则保留新版关联，旧版作为独立转写恢复，避免替换当前结果。无须修改公共接口。
- **与任务单的解码方式有一处差异**。隔离 Chrome 实测 Dedicated Worker 的 AudioContext 和 OfflineAudioContext 均为 undefined。常用 16 位 PCM 和 32 位浮点 WAV 直接在 Worker 按窗口读取、混合声道并转到 16 kHz。其他格式在支持的 Worker 中优先用 OfflineAudioContext，否则由窗口侧原生异步解码，再通过 MessageChannel 转交音频缓冲区。模型只在 Worker 运行。压缩格式原生解码可能整段占内存，取消会丢弃结果，已启动的原生解码调用本身无法强制打断。可读元数据和 WAV 头会先检查 2 小时上限，无法探测时长的格式在解码后再次检查。

## 真实标准包实测

- 使用 scripts/e2e/local-models.mjs 的隔离测试入口，启动命令为 `node --use-env-proxy scripts/e2e/local-models.mjs asr-base --install`。测试时只为该进程配置本机回环代理，localhost 和 127.0.0.1 直连。端口 52170，独立临时数据目录和全新 Chrome 配置，未进入真实应用或用户网关。长录音跑测时由脚本调用安装路由，之后脚本已切换为页面公开安装函数，后者另经 E5 验证。
- 在本机用 Windows Microsoft Huihui Desktop 合成导数课程中文片段，重复拼接并精确截到两种长度，16 kHz、单声道、16 位 WAV。没有读用户录音。时间从调用 transcribeLessonAudio 到返回已保存素材，含读原件、解码、推理、保存，不含下载与造数据。10 分钟为冷加载，45 分钟复用已加载的 Base。期间有并行开发与检查，数据是本机端到端观测值。
- 用 Chrome DevTools SystemInfo 约每秒更新该隔离浏览器进程 ID，每约 500 ms 采样一次 Windows WorkingSet64 总和，取最大值。含浏览器、渲染器和子进程，共享页可能重复计数，不含本地服务或其他 Chrome 实例，采样可能漏掉瞬时尖峰。

| 长度 | 耗时 | 进程工作集合计峰值 | 采样数 | 转写行数 |
| --- | --- | --- | --- | --- |
| 10 分钟 | 132.975 s | 2,889,060,352 B（2.69 GiB） | 224 | 22 |
| 45 分钟 | 629.254 s | 2,664,701,952 B（2.48 GiB） | 1041 | 97 |

标准包能识别课程语句，但存在繁体输出以及「函数」误作「韓數」、「导数」误作「倒數」等同音错误。合成重复录音只用于验证长音频处理，不能代表真实课堂准确率。未对 small、噪声或多人环境做性能测量。未做 OCR 或真实桌面安装版验收。

另用同一测试包在空端口 61552 测 8 秒 8 位 WAV，触发原生解码兼容路径，收到四阶段事件和 0/8、8/8 秒进度，保存成功。第二段在转写开始时取消，返回 AbortError，状态恢复 none，库内仍为两份录音和一份转写。单测覆盖重叠去重、双声道重采样、过长拒绝、失败和取消、替换和回收站、证据引用及未安装时字幕导入。Worker 测试在两种任务加载和推理时主动尝试访问外部地址，底层网络调用为零。

## 合并后的检查与体积

| 命令 | 结果 |
| --- | --- |
| npm run check | 退出 0，svelte-check 0 错误、0 警告 |
| npm test | 退出 0，77 文件 710 项全部通过，16.90 s |
| npm run build | 退出 0，21.56 s，入口 index-B-COIr0p.js 370,815 B，gzip 123,728 B（123.73 kB），比上限少 2,692 B。仍有超过 400 kB 的分块提示，pdf 为 414.89 kB |

V3c 未新增第二项依赖。共用 @huggingface/transformers 3.8.1，包目录 48,306,100 B，含传递依赖 node_modules 文件净增 388,929,814 B。ORT Web 1.22.0-dev.20250409-89f8206ba4 JSEP 与朗读包 1.20.1 不匹配，dist/ort/ 单份 .wasm 21,596,019 B 和 .mjs 44,484 B，precache.json 无 ort/，assets 下无额外 WASM。最终新增独立文件未压缩字节数如下。

| 文件前缀 | 字节 |
| --- | ---: |
| transformers.min | 888173 |
| inference.worker | 6793 |
| packs | 6342 |
| runner | 1557 |
| semantic | 6669 |
| signals | 82 |
| transcription | 4974 |
