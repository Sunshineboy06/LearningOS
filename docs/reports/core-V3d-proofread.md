# core-V3d-proofread 报告：用 AI 校对本地转写稿

任务单：`docs/tasks/core-V3d-proofread.md`。2026-12-17，Core 角色。

## 做了什么

- **新增 `src/lib/transcript-proofread.ts`**，导出
  `proofreadTranscript(assetId, opts?: ProofreadOptions): Promise<LessonAsset>`：
  - 只接受未删除的 `kind === 'transcript'` 素材；`verified === true` 时拒绝并提示
    「已核对的转写不再校对，避免覆盖你的修改。」；`getAiSettings()` 为 `null` 时提示
    「请先在设置里配置 AI 服务。」。
  - 复用 `courseTerms(lessonId)` 取课程术语；按非空行切段，每段不超过 1500 字（含换行，
    单行超过 1500 字时独占一段），按顺序逐段调用 `complete()`，不并发。
  - `complete()` 传 `{ feature: 'lesson', spaceId, temperature: 0 }`，`maxTokens = 4096`；
    每段处理完（包括未采用回退原文的段）通过 `onProgress` 报告 `{ done, total }`。
  - 系统提示按任务单「校对规则」写：只改同音/近音错字、删除接缝处重复半句、补全明显漏字；
    不改写、不润色、不增删内容、不改顺序；保留每行开头 `[mm:ss]` 与分行；附上课程术语；
    只输出校对后的稿子。用户消息只有本段转写文字，整个流程不读取、不发送录音。
  - 逐段校验前先去掉代码块围栏、空行；若原段各行都带 `[mm:ss]` 时间戳，再过滤掉不含时间戳的
    说明行。校验规则：行数相同；每行开头时间戳与原文一致；每行长度变化在 ±25% 以内；每行与
    原文的编辑距离不超过原文长度的 40%。任一条不满足则整段保留原文。
  - 整篇处理完且至少有一处实际修改后才写库；中途失败或取消（`signal` 触发时抛
    `name === 'AbortError'`）不写库。全部段落都未采用（包括模型逐字返回原文）时不保存并报
    「AI 校对没有可采用的修改。」。
  - 保存与 `transcribeLessonAudio` 的 `replace` 一致：在同一个 Dexie 事务里把旧转写标记
    `deletedAt` 并加入回收站（`transcript:<id>`，30 天保留，可恢复），写入新文本对象（SHA-256
    去重、维护 `refCount`），新增一条 `proofreadAt = Date.now()`、`verified: false`、
    `sourceAssetId` 与 `name` 不变的转写素材，并更新课堂 `updatedAt`。事务内会再次确认旧转写
    未被删除/核对/改动，防止处理期间被并发修改。写入后触发 `trashChanged` 与 `lessonsChanged`。
  - 错误信息均为中文；检测到 `status === 429` 或消息含 429/限流/rate limit 等提示时统一报
    「AI 服务暂时限流，请稍后再试。」。
- **新增 `src/lib/transcript-proofread.test.ts`**（5 个用例，mock `./ai` 的 `complete` 与
  `getAiSettings`）：
  - 已核对转写、非转写素材、缺少 AI 设置均被拒绝且不写库；
  - 含代码块围栏的校对段被采用；时间点被改、少一行、整句改写的段分别回退原文；验证调用顺序
    串行（最大并发 1）、`meta`、系统提示含规则与课程术语、进度 `done/total` 正确；旧版进入
    回收站并可恢复；
  - 取消（首段完成后的 `onProgress` 中触发 abort，以及预取消的 signal）抛 `AbortError`、不再
    发送后续段、不写库；
  - 全部段落未采用时报「AI 校对没有可采用的修改。」不写库；429 报限流中文提示且不写库；
  - 导入型转写（无录音 `sourceAssetId`）校对成功且旧版可恢复；
  - 所有用例均断言未发生额外 `fetch` 请求。
- **小幅修改 `src/lib/study-trash.ts`**（为满足「旧转写可恢复」）：原来仅当转写带有
  `sourceAssetId` 时才按 `transcript:<id>` 恢复/清理回收站项，导致导入型转写被校对替换后旧版
  无法恢复、且删除课堂时其回收站项会残留。现在允许任意 `transcript` 素材走该分支；无
  `sourceAssetId` 时按同课堂、无来源、同名判断是否已有新版本（有则在恢复名后加「（恢复）」）。
  带录音的本地转写行为不变。

## 没做什么及原因

- 没有改 `src/lib/index.ts` 导出（按任务单由协调者验收时加 `proofreadTranscript`），因此本次
  构建产物中还没有新模块；`types.ts`、`contract.test.ts`、界面文件、`package.json` 均未改。
- 没有做界面上的「AI 校对」按钮/进度/标记（由协调者负责）。
- 没有做真实模型实测：任务单标注为可选，且明确禁止请求本机 `/gw` 网关或使用真实账号。
- 没有改转写（V3c）或语义检索（V3b），没有新增依赖，没有执行任何 git 写操作。

## 三条命令的确切输出结果

- `npm run check`：
  ```
  svelte-check found 0 errors and 0 warnings
  ```
- `npm test`：
  - 第一次全量运行：`src/lib/stats.test.ts` 的性能阈值用例失败（中位数 54.12 ms > 50 ms），
    与本次改动无关的并行抖动；单独复跑该文件通过（中位数 9.72 ms）。
  - 再次全量运行：
    ```
    Test Files  79 passed (79)
         Tests  721 passed (721)
    ```
- `npm run build`：
  ```
  ✓ 449 modules transformed.
  ✓ built in 10.24s
  ```
  首屏 `assets/index-trjR_dWx.js`：370.82 kB │ gzip **123.74 kB**（与上一份报告一致；本次新模块
  尚未从 `index.ts` 导出，未进入首屏）。构建有一条既有的 `pdf-*.js` 大于 400 kB 的提示
  （懒加载 PDF 块，与本次改动无关）。

## 已知问题

- `src/lib/transcript-proofread.ts` 尚未从 `src/lib/index.ts` 导出，待协调者验收时接上。
- 模型回复中的说明行仅在原段各行都带 `[mm:ss]` 时间戳时自动过滤；若原段没有时间戳且模型
  额外输出了说明行，会因行数不一致而整段回退原文（安全，但该段不采用修改）。
- 若某一行本身超过 1500 字，会作为单独一段发送，略超过「约 1500 字」的限制（按行切段的必然
  结果）。
- 模型对所有段落都逐字返回原文时会报「AI 校对没有可采用的修改。」，不会保存内容相同的副本。
- 未做真实 AI 端到端实测（见「没做什么」）。
