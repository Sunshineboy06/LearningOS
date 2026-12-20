# 任务包 C · Gemini 独立验收报告（最终全量签字版）

日期：2026-12-20（终验签字：20:38）  
验收依据：[tts-piper-gb-ux.md](../tasks/tts-piper-gb-ux.md) · [AGENTS.md](../../AGENTS.md)  
交付核查：[tts-core-Codex.md](./tts-core-Codex.md) · [tts-ux-DeepSeek.md](./tts-ux-DeepSeek.md)

---

## 一、最终裁决

- **整轮验收结论**：**ALL PASS（10 / 10 项硬验收全部通过，正式签字放行）**。
- **任务包 A（Codex · 底层引擎、试听样片与 CNB 资产）**：**PASS（签字通过）**。
- **任务包 B（DeepSeek · 前端交互、轻引导与合规署名）**：**PASS（签字通过）**。

### 验收闭环时间线
1. **首轮独立验收（17:40）**：8/10 PASS，发现 1 项 P0 缺陷（`public/tts/piper-worker.js` 未支持 Piper 1.5 `vowel_clusters` 合簇映射导致 Cori/Joe 双元音畸变）与 1 项 CNB 未上传阻塞，打回返修。
2. **第二轮代码复验（19:55）**：Codex P0 修复与重制试听 MP3、DeepSeek 2 项前端 UX 收口全部实测通过（9/10 PASS，CODE PASS）。
3. **第三轮线上补测与最终签字（20:38）**：CNB Release `tts-en-cori-medium-v1` 上传完成后，独立核验远端 4 文件均返回 HTTP 200 与精确字节数，并在真实无头 Chrome + 正式 `dist/` + 真实 `server/index.mjs`（零拦截公网下载）完成 63 MB 在线安装、落盘 SHA-256 校验与实时英音合成亲耳复听，第 3 项正式关闭，**10 / 10 全量签字放行**。

---

## 二、10 项硬验收最终总表（10 / 10 PASS）

| 编号 | 验收项 | 结论 | 核心实测依据 |
|---|---|---|---|
| 1 | 三检归零 | **PASS** | 独立复跑：`npm run check` 0 errors / 0 warnings；`npm test` 一次性 **147 文件 / 1,112 项全部通过**（28.44 s）；`npm run build` 9.73 s 成功，主入口 `index-DHgeCGkH.js` = `438.04 kB`（gzip `150.83 kB`） |
| 2 | 正式构建包体红线 | **PASS** | `dist/` 全目录（737 文件）**0 个 `.onnx`**；`dist/tts/previews/` 3 个 MP3 与 `public/tts/previews/` SHA-256 100% 一致（`13,626 + 16,134 + 13,626 = 43,386 B` ≤ 90 KB）；`dist/tts/piper-worker.js` 与源文件 SHA-256 一致；`precache.json` / `sw.js` 内嵌清单 **0 条 `tts/` 资源** |
| 3 | CNB 资产与哈希核对 | **PASS** | 远端 CNB 4 文件 `HEAD` 全部返回 **HTTP 200** 且 `Content-Length` 与 `server/packs.json` 一致；真实桌面端无拦截线上下载 `12.89 s` 完成，落盘 4 文件 SHA-256 100% 匹配并实时合成纯正英音 |
| 4 | 真实音色与英音音素核验 | **PASS** | `piper-worker.js` `modelPhonemeIds()` 正确支持 Piper 1.5 `vowel_clusters` 最长匹配合簇与 `phoneme_id_map` 映射（兼容 1.0 模型）；实测 Cori 示例文章第 2 段、Cori/Joe 双元音覆盖句、线上安装包实时合成及重制 `gb-female.mp3`/`us-male.mp3` 发音全部自然准确；长文双缓冲切换 **`-0.2 ms`** |
| 5 | 下载前试听 0 内存验证 | **PASS** | 真实 `server/index.mjs` 返回 `audio/mpeg`；180 ms 连点 3 行试听 `maxAudio = 1`（自动打断、绝不重音），`window.Worker` 构造计数 **0**，网络仅加载 3 个 MP3，0 次加载 `piper-worker.js`/`.wasm`/`.onnx` |
| 6 | 一站式设置闭环实测 | **PASS** | 试听 → 下载进度与取消 → CNB 线上真实下载英音自动启用 → 切美男 → 二次确认/不删了/删除英音回退美男 → 删光回退系统语音 → 数据页 3 语音包收拢与删除自动清 `lo.voice` → 两项 UX 口径/按钮守卫 → `SettingsView.svelte` 0 条旧文案残留，全链路实测通过 |
| 7 | 词缓存与内存回收验证 | **PASS** | 美音连点 `"dictionary"` 第 2 次命中 `wordAudioCache`；切英音立刻终止旧 Worker 并清空词缓存，再点重新合成英音 WAV（46,636 B ≠ 美音 36,396 B）；停读真实等待 **`45,599 ms`** 自动销毁 Worker，`JSHeapUsedSize` 从 `11.11 MB` 回落至 `8.81 MB` |
| 8 | 轻引导克制验证 | **PASS** | 空包桌面下，阅读器、英语精听、英语跟读点击朗读均立刻出声不阻断并展示轻提示，点「选择语音」直达 `#/settings?tab=reading`，点 `×` 持久化刷新不复现，装包后自动消失 |
| 9 | 去黑话与合规署名复核 | **PASS** | 阅读与语音主卡片 3 行详情均默认收起（主卡片可见区 0 个技术黑话）；关于页署名折叠区展开后完整包含 `en_GB-cori-medium` 的 **CC BY 4.0（NVIDIA Hi-Fi TTS）** 及全量开源组件署名；4 张改后截图复核通过 |
| 10 | 无跨界与安全检查 | **PASS** | `package.json`、`package-lock.json`、`vite.config.ts`、`src/lib/local-ai.ts`、`ListeningPane.svelte` diff 均为空；双方严守独占范围；0 处 `{@html}`/`innerHTML`；UI 100% 经 `src/lib/index.ts` 导入；验收全程未改动业务代码与 Git 状态 |

---

## 三、第三轮 CNB 线上资产与真实下载实证

### 1. 远端 HEAD 与字节数校验
对照 [server/packs.json](../../server/packs.json) 中 `tts-std-gb-female`（`baseUrl: https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/tts-en-cori-medium-v1/`）独立探测全部 4 个公开 URL：

| 文件名 | HTTP 状态 | `Content-Length` | `packs.json` 预期字节 | 一致性 |
|---|---:|---:|---:|---|
| `en_GB-cori-medium.onnx` | 200 | 63,221,984 | 63,221,984 | 精确一致 |
| `en_GB-cori-medium.onnx.json` | 200 | 6,354 | 6,354 | 精确一致 |
| `MODEL_CARD` | 200 | 1,171 | 1,171 | 精确一致 |
| `manifest.json` | 200 | 776 | 776 | 精确一致 |

### 2. 桌面端无拦截真实线上下载、SHA-256 落盘与实时朗读
在真实无头 Chrome（模拟 Tauri 桌面壳 `http://tauri.localhost`）连接正式产物 `dist/` 与真实本地数据服务 `server/index.mjs`（**对 `/api/v1/models/*` 零拦截，100% 通过 `server/models.mjs` 从公网 CNB 下载**）：
- **UI 交互与进度**：在「设置 › 阅读与语音」点击英式女声「下载」，捕获 **48 次**流式进度刷新（`正在连接下载来源…` → `32 MB / 63 MB · 50%` → `63 MB / 63 MB · 100%`），总耗时 **`12.89 s`**；安装完成后 UI 自动标为「使用中」，`localStorage.getItem('lo.voice') === 'piper:gb-female'`。
- **落盘完整性校验**：独立计算临时数据目录 `models/tts-std-gb-female/` 下 4 个落盘文件的字节数与 64 位 SHA-256，与 `server/packs.json` **4/4 100% 一致**：
  - `en_GB-cori-medium.onnx`：63,221,984 B，`shaMatch: true`
  - `en_GB-cori-medium.onnx.json`：6,354 B，`shaMatch: true`
  - `MODEL_CARD`：1,171 B，`shaMatch: true`
  - `manifest.json`：776 B，`shaMatch: true`
- **实时合成与亲耳复听**：直接用刚从 CNB 下载落盘的模型通过正式产物 `dist/tts/piper-worker.js` 合成 `"I find my time right now in the great big house, boy, make way for day and go home."`（`3.866 s` / `170,540 B`），亲耳复听发音字正腔圆、标准 BBC RP 英音。

---

## 四、首轮至第二轮核心实测溯源摘要

- **三检归零与构建产物**（第二轮最终态）：`npm run check` 0 errors / 0 warnings；`npm test` 一次性 **147 文件 / 1,112 项全部通过**（28.44 s）；`npm run build` 9.73 s 成功，主入口 `index-DHgeCGkH.js` = `438.04 kB`（gzip `150.83 kB`）；`dist/` 全目录 0 个 `.onnx`，3 条试听 MP3 合计 `43,386 B`（≤ 90 KB），`precache.json` / `sw.js` 内嵌清单 0 条 `tts/` 资源。
- **P0 音素合簇修复与试听验证**：[piper-worker.js](../../public/tts/piper-worker.js)（L238–266）`modelPhonemeIds()` 修复了 Piper 1.5 `vowel_clusters` 合簇编码，实测 Cori 示例文章第 2 段（7.755 s）、Cori/Joe 双元音全覆盖句（3.855 s / 5.271 s）与重制 [gb-female.mp3](../../public/tts/previews/gb-female.mp3) / [us-male.mp3](../../public/tts/previews/us-male.mp3) 均已亲耳复听通过；长文双缓冲句间切换延迟实测 **`-0.2 ms`**。
- **试听 0 Worker、词缓存与 45 秒空闲回收**：180 ms 连点 3 行试听 `maxAudio = 1` 且 `window.Worker` 构造数 `0`；美音切英音立刻终止旧 Worker 并清空 `wordAudioCache`，再点 `"dictionary"` 重新合成英音 WAV（46,636 B ≠ 美音 36,396 B）；停止朗读真实等待 **`45,599 ms`** 自动销毁 Worker，`JSHeapUsedSize` 从 `11.11 MB` 回落至 `8.81 MB`。
- **一站式设置、轻引导克制、去黑话署名与 UX 收口**：[LocalModelsCard.svelte](../../src/components/settings/LocalModelsCard.svelte) 区分 `已安装 0 / 3 · 全套约 190 MB` 与 `已安装 1 / 3 · 已占 63 MB（全套约 190 MB）`；[VoiceSettingsCard.svelte](../../src/components/settings/VoiceSettingsCard.svelte) 离线语音使用中且系统语音下拉框为空时禁用系统试听按钮并展示温和提示；阅读器、英语精听、英语跟读空包轻提示不阻断系统语音出声、跳转直达 `#/settings?tab=reading`、关闭持久化、装包自动消失；[AboutCard.svelte](../../src/components/settings/AboutCard.svelte) 署名折叠区完整落实 `en_GB-cori-medium` 的 **CC BY 4.0（NVIDIA Hi-Fi TTS）** 署名。
- **安全与边界**：`package.json`、`package-lock.json`、`vite.config.ts`、`src/lib/local-ai.ts`、`ListeningPane.svelte` diff 均为空；0 处 `{@html}` / `innerHTML`；UI 100% 经 `src/lib/index.ts` 导入；验收全程未改动业务代码与 Git 状态。

---

## 五、远期非阻塞观察（不影响本轮发版）

1. **`ListeningPane.svelte`**：用户进入英语听力尚未挑选素材直接点击旧 `ListeningPane` 播放控件时未接入同一轻引导（本轮任务书仅指定 `CoachListeningWorkbench.svelte`，后续可顺手统一）。
2. **`src/lib/local-ai.ts`**：目前 Codex 已在独占文件 `src/lib/local/packs.ts` 通过 `resetCori` 完整兜底删除英音包时的缓存与 `lo.voice` 清理，后续统筹时可将 `tts-std-gb-female` 一并合并进 `local-ai.ts` 的 `VOICE_PACKS` 保持代码风格统一。
