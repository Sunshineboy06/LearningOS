# 英语听力完整流程接回 Coach 工作台（2026-12-24，Claude）

## 做了什么

把旧 `ListeningPane.svelte` 中的五阶梯精听流程完整接回新的 `CoachListeningWorkbench.svelte`，并保留原有整段播放、听后出题、提示、判题与原文证据定位。

- **五阶梯阶段与进度**：盲听 → 英文字幕 → 双语对照 → 逐句精听 → 跟读复述；使用 `listeningProgress` 表按素材 id 持久化，刷新/切换后恢复当前阶段、已完成阶段与难句列表。
- **播放能力**：保留播放整段、暂停/继续、停止、重播当前句；新增 0.75× / 0.9× / 1× / 1.15× / 1.25× 倍速；句子与段落播放在当前语速下执行。
- **字幕与双语**：盲听阶段隐藏文字；英文字幕阶段显示句级文本；双语对照/逐句精听阶段按段「看中文 / 收起中文」，调用 `translateText` 并缓存结果。
- **逐句精听**：段落级难句标记/取消（`toggleHardSentence`）、难句重听 chips、「只看难句」筛选、段落试听。
- **可选逐句听写**：逐句精听阶段可对单段听写，输入后按词序核对并显示正确词数，退出听写不影响复习。
- **收藏词听辨证据**：实际播放过的段落中命中收藏词的词形（含 `entry.forms`），学习者主动选择「听出了 / 没听出」，通过 `recordSkillEvidence(word, 'listen', heard)` 记录。
- **跟读复述**：每段播完按字数停顿后自动进入下一段跟读；提供「逐段跟读」「听这段并跟读」；「去跟读评分」切到口语工作台并自动选中当前段落（`EnglishView.handleSwitchToSpeaking` → `shadowRef.selectTarget`），给出提示「已切到口语跟读：第 N 段，先听示范，再点开始录音」。
- **听后出口**：播放完成后保留「需要做题检验一下吗？」四级/六级/不做题，并新增「转跟读」按钮。
- **证据定位**：判题后「定位原文」会展开字幕、取消筛选并定位到对应段落，不丢失原听力范围。

## 改动文件

- `src/components/english/coach/CoachListeningWorkbench.svelte`
- `src/components/english/coach/CoachListeningWorkbench.test.ts`
- `src/views/EnglishView.svelte`
- `src/views/EnglishView.test.ts`（测试隔离：每个用例前清理 `listeningProgress` 与 `skillEvidence`，避免固定素材 id 造成阶段跨用例污染）

## 验证结果

- `node scripts/dev.mjs test src/components/english/coach/CoachListeningWorkbench.test.ts`：9/9 通过（新增五阶梯/双语/倍速/难句、跟读复述切换、收藏词证据与听写、听后转跟读）。
- `node scripts/dev.mjs test src/views/EnglishView.test.ts src/components/english/coach/CoachShadowWorkbench.test.ts src/components/english/coach/handoff.test.ts src/components/english/coach/CoachQuizPanel.test.ts`：41/41 通过。
- `npm run check`：1695 files，0 errors，0 warnings。
- `npm run build`：成功（仅有既有动态导入提示与 pronunciation wasm 提示）。
- Dev 浏览器实际走查（独立浏览器数据，未触碰用户 Dev 桌面数据）：
  - 粘贴文本创建素材后五阶梯完整显示，默认盲听隐藏正文；
  - 切到英文字幕显示段落文本，切到双语出现「看中文」；
  - 逐句精听标记难句后「只看难句（1）」与难句 chip 生效，筛选展开/恢复 1↔3 段；
  - 听写本段输入后核对显示「正确 7 / 12 词」；
  - 跟读复述阶段显示「逐段跟读 / 去跟读评分」；
  - 点击「去跟读评分」切到口语工作台，提示第 1 段且「当前评分文本：第 1 段」；
  - 切回听力后仍为「跟读复述」，难句标记保留；刷新页面后素材、阶段与难句仍从 IndexedDB 恢复；
  - 选择 1.25× 后点击播放整段，界面进入「正在播放第 1 段第 1 / 1 句」，停止可中断。
- 未在真实 Dev 桌面验证项：
  - 双语翻译的实际模型返回：浏览器隔离环境下未配置 AI，点击「看中文」停留在翻译中；单测已验证 `translateText` 返回渲染与缓存。桌面端已配置模型时可正常返回。
  - 真实语音朗读音质与倍速听感：单元测试验证传给 `readAloud` 的倍速参数，页面验证了播放状态切换。

## 已知说明

- 工作区中 `src/components/ice/desk/IcePet.svelte` 是另一智能体的未提交改动，本轮未触碰。
- 本轮未执行 git 提交。
