# Pronunciada 隔离 PoC 验证报告（2026-12-19）

目的：在**不改项目代码、不往 `package.json` 加依赖**的前提下，验证 Pronunciada 作为 Learning OS 英语逐句跟读评分引擎的可行性。
所有下载包、模型与脚本都放在系统临时目录 `%LOCALAPPDATA%\Temp\pron-poc\`（下载目录与脚本目录分开）；未修改仓库代码与依赖。

## 1. 取得的文件与许可

| 文件 | 来源 | 大小（字节） | SHA-256 |
|---|---|---:|---|
| `pronunciada-1.4.0.tgz`（npm 包） | registry.npmjs.org | 3,654,587 | — |
| `pronunciada-module.wasm`（包内） | npm 包 `pronunciada@1.4.0` | 13,202,365 | `1f1dfe6722468f86c09067c6fe96bc53b147101fb12d3d150b142b39932bdc9a` |
| `model.onnx`（ZIPA q4） | `huggingface.co/spaces/kimitonatsu/pronunciada/resolve/main/models/model.onnx` | 52,323,977 | `b1daf6225cd93a792c7ea2b7159eb8fed11945a38a0af4deaabea06884228308` |
| `pronunciada-en.bin`（英文 bundle） | 同上 `.../models/pronunciada-en.bin` | 9,588,704 | `06974b2e2d5bee60c047f6360fe2d5c4368c9d0f8a9111425839dffd695cd283` |

- 合计可分发运行资源：13.2 + 52.3 + 9.6 = **75.1 MB**（另需英文文本转音素数据/逻辑，见 §5）。
- npm 包无外部依赖，包含 `index.mjs`、`index.d.ts`、`pronunciada-module.mjs/.wasm`、`LICENSE`（Apache-2.0）、`NOTICE`。
- 模型：ZIPA `model.q4.onnx` 为 **CC BY 4.0**（需署名 Zhu et al. / ZIPA，并在模型说明保留修改声明）；英文词典 CMUdict 为 **BSD-2-Clause 风格**；不要使用 `-ns-`（CC BY-NC-SA）模型，也不打包意/葡/俄的 CC BY-SA adapter（Learning OS 仅需英文）。
- 模型文件实际位于 Hugging Face **Space**（`spaces/kimitonatsu/pronunciada/...`），不在模型仓库根目录；现有 Learning OS 下载器按 `packs.json` 的 modelId/revision/files 只拼接 `huggingface.co/<modelId>/resolve/<revision>/...`，需要确认 hf-mirror 是否镜像该 Space 路径，或新增受控的 Space 下载配置/自托管到合规仓库。下载白名单仍可保持 `hf-mirror.com` / `huggingface.co`。

## 2. WASM 评分实测（Node 单线程，本机 Windows）

测试方式：临时脚本从下载目录加载 `pronunciada@1.4.0` 的 `index.mjs`，把 `model.onnx`、`pronunciada-en.bin` 作为 `Uint8Array` 传入 `createScorer({lang:'en', threads:1})`；音频用官方英文样例 `en-clean.mp3` / `en-learner-1.mp3` 经 ffmpeg 转为 16 kHz 单声道 Float32；目标音素用 Pronunciada Python `phones_for(...,'en')`（1.4.1，仅安装到临时目录）生成。

| 项目 | 实测 |
|---|---|
| 初始化（加载 52MB 模型 + 9.6MB 英文 bundle + WASM） | **754 ms** |
| 初始化后进程内存 | RSS **315.2 MB**（external 245.4 MB） |
| 2.21 秒录音首次评分 | **283 ms** |
| 2.21 秒录音重复评分（10 次） | 2,478 ms，约 **248 ms/次** |
| 3.07 秒录音评分 | 336 ms |
| 同一录音对错误句子 | 254 ms |
| 静音 2 秒评分 | 212 ms |

评分结果与官方样例对比：
- `en-clean`（"It was good for me"）对正确目标：`prob = 0.9863`、completeness `1`、accuracy `0.930`、fluency `0.962`、prosodic `0.928`、total `0.904`；逐词 `It 1.00 / was 0.97 / good 0.99 / for 0.98 / me 1.00`，并带每个音素的 `prob/start/end/p_lenient/p_strict/llr_*` 等字段。
- `en-learner-1`（"It was a beautiful day for a float"）：WASM 输出 `prob = 0.7482095026716258`，与官方样例 JSON 中的 `result.prob` **逐位一致**；`scores = {accuracy:0.7809, fluency:0.8566, prosodic:0.7902, total:0.7338}`，`float` 词得分仅 0.09（学习者发音弱项可定位）。
- 正确目标 vs 错误目标：同一段录音，正确句 `prob 0.986 / completeness 1`；错误句 `prob 0.268 / completeness 0.33`，多词被标 `omitted=true`。
- 静音输入：`prob 0.0001`，`warnings` 返回 `audio is silent` 与 `none of the text's sounds was heard...`，可用于拒绝评分并提示重录。
- 结论：区分度、输出结构和离线推理都满足逐句跟读需求；Node 单线程耗时约为音频时长的 11–15%，5 秒句子预计 ~0.5–0.7 秒，Windows WebView2 仍需单独实测。
- 重要：同一进程调用 `scorer.free()` 后 RSS 仍约 312 MB（WASM 线性内存/分配器未归还 OS）。因此正式接入**必须**使用专用 Worker，退出跟读时 `free()` + `terminate()` Worker，才能释放约 300 MB 内存；不能只在主线程 create/free。

## 3. 评分输出字段（实测）

`scorer.score(samples, target, strictness=0.5)` 返回：
- 顶层：`prob`（0–1）、`strictness`、`completeness`（0–1）、`scores`（`accuracy`/`fluency`/`prosodic`/`total` 0–1）、`warnings`、`timing_ms`、`words[]`。
- `words[]`：`text`、`prob`、`start`、`end`、`omitted`（漏读标志）、`phones[]`。
- `phones[]`：`ipa`、`prob`、`start`、`end`、`omitted?`、`heard?`/替代相关特征（`p_lenient`、`p_strict`、`score`、`llr_sub`、`llr_del` 等）、`syllables`（含 stress/tone 信息）。
- 词级 `omitted=true` 可直接用于「漏读」提示；`prob` 与句子 `scores` 可用于 UI 分数；音素级 `ipa/prob` 可做逐音素反馈；需要按既定阈值保守展示（避免把正常变体当错误）。

## 4. 英语 text→phones 的验证（关键结论）

Pronunciada WASM 确实不提供 text→phones，只接受 Python `phones_for(text,'en')` 生成的 target JSON。我们验证了三条路线：

### 路线 A：现有 Piper（espeak-ng）音素直接转换 —— 不推荐
- 现有 `public/tts/piper_phonemize.js` 可输出 `phonemes`。按 Pronunciada 基准脚本 `bench/align/espeak_targets.py` 的映射（去重音/长音、`ɡ→g`、`ɚ→ɜ˞`、`ᵻ→ɪ`、`ɐ→ə` 等）拼成最小 target 后测试：
  - `en-clean` 正确句：`prob` 从完整目标的 **0.986 降到 0.782**；`was` 被误判为 0.00（espeak 输出 `w ʌ z`，而目标/实际为 `w ɑ z`，目标缺少弱读/变体 alternatives）。
  - `en-learner-1`：espeak 把 `was a` 合并为一个词，导致词边界错位，`prob` 只有 **0.400**（完整目标 0.748），多个词错位。
- 原因：Piper/espeak 的音素约定、弱读形式、词边界、alternatives/stress 与 Pronunciada 文本前端不同。**不能直接用 Piper 音素作为生产目标**。

### 路线 B：移植 Pronunciada Python 英文文本前端到 JS/TS —— 可行
- 相关源码规模很小且依赖标准库（除词典加载用 numpy）：
  - `pronunciada/text/en.py`（13.4 KB）+ `_eu_base.py`（12.7 KB）+ `_eu_common.py`（22.1 KB）+ `_eu_lts.py`（7.9 KB）+ `numbers.py`（34.4 KB）+ `ipa.py`（3.5 KB）+ `core.py` 中 target 序列化（约 200 行）+ `r20.py`（数字替代读法，可选）。
  - 英文词典数据：`en.tsv.gz` **882 KB**（解压 3.44 MB，126,052 词）、`en_lts.tsv.gz` **88 KB**（解压 290 KB，26,261 条 LTS 规则）。
- 移植后可生成与 Python `phones_for` 一致的目标 JSON（含弱读/重音/alternatives/数字/缩写）；用同一批句子做 parity 测试即可验证。Python 侧 `phones_for` 在本机热身后 0.2–2 ms/句（首次加载词典 126 ms），JS 移植后预期同样很快，并且每句只生成一次可缓存。

### 路线 C：离线预生成紧凑英文词典 —— 备选/降复杂度
- 用 Python 对 126,052 词典词逐个生成 target：抽样 3,000 词耗时 360 ms，完整 JSON 约 102 MB（全量 target 结构冗余大），但 gzip 后抽样仅 94 KB（全量估计 ~4 MB）。需要再设计紧凑编码（把每个词的 phones/syllables/stress/alts 压成短字符串）并配合 JS 处理数字/缩写/缩写/上下文弱读；否则 JSON 解析与内存开销偏大。
- 若不想移植 ~1,000–1,500 行 G2P 规则，可把这套紧凑词典作为正式模型包的一部分（按 CMUdict BSD-2 与 Pronunciada 数据许可保留署名），OOV 走 LTS 规则或标注 `oov/uncertain`。但上下文数字、所有格、弱读仍需少量 JS 规则。

**建议**：优先路线 B（移植英文文本前端 + 词典 ~1 MB），与 Pronunciada 官方目标保持一致性最高；路线 C 作为备选。两者都不需要用户机器安装 Python，也不影响任意导入文章。

## 5. 许可与分发注意

- `pronunciada` npm 包：Apache-2.0（含 `LICENSE`、`NOTICE`），无运行时依赖，WASM 13.2 MB。
- ZIPA 声学模型 `model.q4.onnx`：CC BY 4.0，必须保留署名 Zhu et al. / ZIPA 及修改声明；不使用 `-ns-`（CC BY-NC-SA）。
- 英文词典 `en.tsv.gz` / `en_lts.tsv.gz`：CMUdict（BSD-2-Clause 风格，© Carnegie Mellon University）；需保留 LICENSE/attribution。
- 若打包 Python 包中的其它语言数据，会引入 CC BY-SA（it/pt/ru）或额外许可；**只取英文相关文件**即可避免。
- HF 模型仓库元数据复合许可为 `apache-2.0-and-cc-by-sa-4.0`（因为包含 it/pt/ru）；我们只分发英文 bundle + model + 英文词典，需在 `MODEL_CARD.txt`/设置页「本地模型包」说明中列出上述署名与来源。

## 6. 内存/生命周期建议（更新）

1. 评分引擎放**专用 Worker**；只在进入「逐句跟读/跟读复述」时创建并加载，连续练多句复用；退出/切走/卸载时 `free()` + `terminate()`，避免 300 MB 常驻（实测 `free()` 不立即归还 RSS）。
2. 评分期间不同时常驻 Whisper；Whisper 只用于语音输入/听写等其它功能。Piper 负责标准示范音频，可在生成参考音频后按需释放或保留 1 个 worker；实测 WebView2 里需确认两者叠加峰值。
3. 目标音素与示范音频按句缓存本地（建议 cache per article/sentence；不占备份体积）；只持久化成绩/薄弱音素，不存原始录音（或用户可选保留）。
4. 分数 UI 使用 Pronunciada 的 `words[].prob`、`scores`、`omitted`、`phones[]`，再叠加本地完整度/流利度规则；避免把单个音素低分直接当绝对错误，采用保守阈值；静音/太轻/录到系统回放等先拒绝评分。

## 7. 英文 text→phones 的 JS 原型验证（已完成）

为避免在用户机器上安装 Python，我们在临时目录做了 JS 目标生成原型（`t2p-js.mjs`，不在仓库内）：
1. 用 Pronunciada Python 前端离线生成 **126,052 个英文词典词**的紧凑目标数据（含音节、重音、phone alts、whole-word alternatives、uncertain/oov）：耗时 13.3 s；原始 JSON **12.83 MB**，gzip 后 **1.08 MB**。
2. 运行时 JS 使用该紧凑词典 + `en_lts.tsv.gz`（26,261 条 OOV 规则）+ 移植的 tokenizer / 数字读法 / 缩写与符号展开 / 连读变体规则生成 Pronunciada v1 target。
3. Parity 测试（24 句，覆盖普通文章句、数字/年份/小数/货币/百分比/序数/缩写/所有格/缩写词/连字符复合词/OOV 人名、带破折号与引号句）：
   - 所有词的 phone 序列、音节重音、`oov`/`uncertain` 标记、warnings、char span 与 Python `phones_for` **完全一致**；
   - 仅 4 个句子中的 6 个 phone 的 **alts 顺序**不同（如 `["", -2.3]` 与 `["ɾ", -1.39]` 顺序调换），变体集合完全相同，语义等价；
   - 用 JS 生成的目标调用 WASM 评分：`en-clean` 的 `prob` 与 Python 目标相差 2.6e-8，`en-learner-1` 的 `prob` 完全一致，词级概率四位小数内一致；
   - 目标生成耗时约 **0.08 ms/句**（100 句 8.3 ms）。
4. 内存优化验证：直接把 12.8 MB 紧凑 JSON 全量 `JSON.parse` 会在 Node 中增加约 160–180 MB heap（与评分器同进程时 RSS 约 588 MB）。改为**行格式 gzip（1.13 MB，解压 13.2 MB）+ Map 索引 + 单条懒解析**后：
   - 词典加载后 RSS **85.5 MB**（heap 13.1 MB）；
   - 与评分器同进程 ready 后 RSS **356.3 MB**（heap 16.1 MB）；评分结果与前面一致；
   - `free()` 后同进程 RSS 341 MB（仍需 Worker terminate 才能释放）；
   - 100 句目标生成平均 0.08 ms/句。
5. 浏览器兼容性：用本机 Chromium（headless）从本地 HTTP 加载 npm 包的 `index.mjs` + `model.onnx` + `pronunciada-en.bin` + `en-clean.f32` 成功运行，`prob = 0.9862866546594585`、`en-learner-1` `prob = 0.7482095026716258`，与 Node/Python 目标一致；JS heap 约 62 MB（不含 WASM 线性内存）。WebView2 实机内存/耗时仍待测。
6. 下载来源注意：`hf-mirror.com` 对 `spaces/kimitonatsu/pronunciada/resolve/...` 返回 308 跳回 `huggingface.co`（未镜像 Space），Space 文件再 302 到 `us.aws.cdn.hf.co`。正式模型包需要处理 Space 路径/镜像策略，或改用 Hugging Face 模型仓库的 `browser/pronunciada-browser.zip`（93.2 MB，含浏览器资源）并评估解包，或自托管到支持 hf-mirror 的仓库。

## 7.1 模型包已上传到 CNB `learningos-release`（2026-12-19）

- 仓库 `sunshineboy06/learningos-release`，Release tag **`pronunciation-en-v1`**（release id `2134285177895079936`，`is_latest=false`，不影响桌面版更新清单）。
- 公开下载地址（匿名可访问）：
  `https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/pronunciation-en-v1/<文件名>`
- 已上传 10 个文件（9 个模型/许可文件 + `manifest.json`，合计 76,361,980 B），匿名重新下载逐文件校验字节数与 SHA-256 全部一致：

| 文件 | 大小（字节） | SHA-256 |
|---|---:|---|
| `pronunciada-model-q4.onnx` | 52,323,977 | `b1daf6225cd93a792c7ea2b7159eb8fed11945a38a0af4deaabea06884228308` |
| `pronunciada-en.bin` | 9,588,704 | `06974b2e2d5bee60c047f6360fe2d5c4368c9d0f8a9111425839dffd695cd283` |
| `pronunciada-module.wasm` | 13,202,365 | `1f1dfe6722468f86c09067c6fe96bc53b147101fb12d3d150b142b39932bdc9a` |
| `pronunciada-en-words.json.gz` | 1,134,347 | `0c629e9065ac0ea352a4170e3755c5a6f1fe005ea54966b540215b9ffc46f874` |
| `pronunciada-en-lts.tsv.gz` | 88,142 | `a45806e22f85617cfc6813a10bb8c360a6dd053d9fe1dd2660f8062650171cec` |
| `pronunciada-LICENSE.txt` | 11,358 | `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30` |
| `pronunciada-NOTICE.txt` | 5,638 | `fed5b24f2cb0cf394f7021e6461ef03a5c16b5672990cb94b40d163f9ccdcec5` |
| `pronunciada-lex-LICENSE.txt` | 3,208 | `7b354bbe02686386593a4f5bfe72e9968ac6c17d987011f9cb767d7221649638` |
| `pronunciada-lex-SOURCES-eu.txt` | 1,572 | `cac4ab6de21e5993a0326002ace499d5967853cbfdc5f57b8a5948f22aa58dd7` |
| `manifest.json` | 2,669 | `3c2877760b2c9be962a63baa395d2bf2e612bdb02191856f1c729d5470e63606` |

- 正式接入时 `packs.json` / 下载器可直接以该 Release 为来源；许可与署名信息已随包携带并在 `manifest.json` 记录。

## 8. 下一步（待确认后正式接入）

1. 完成英文 `phones_for` 的 JS/TS 移植（或紧凑词典方案）并与 Python 输出做 parity 测试；覆盖数字、缩写、所有格、`a/the/to` 弱读、OOV、长句。
2. 在 Windows WebView2 中实测加载/内存/耗时（含 Piper+Pronunciada 叠加与 Worker 销毁后内存回落）。
3. 准备本地模型包 `pronunciation-en`：`pronunciada-module.wasm`（随应用或包内）、`model.onnx`、`pronunciada-en.bin`、英文 T2P 数据；packs.json 登记文件大小/SHA-256/许可与署名；确认 HF Space 文件镜像/下载方式或自托管路径。
4. 接入跟读 UI 与数据表（句/词/音素成绩、薄弱音素、重练）；先做「参考评分」保守展示，再依据真实样本校准 strictness/权重。
