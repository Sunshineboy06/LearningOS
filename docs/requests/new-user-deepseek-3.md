# DeepSeek 第三窗口交接 · 2026-12-19

用户要求 Codex 暂停，请第三窗口接管剩余修复、协调互验和最终汇总。先读 docs/requests/new-user-round.md、docs/reports/new-user-A.md、new-user-B.md、new-user-C.md。A、B 已交开发自测报告，尚未看到 A 验 B、B 验 C 的书面结论。C 验 A 发现 A1，补查 B 发现 B1。先核对实时工作区，若 A、B 正在返修则不要并发编辑同一文件。另有考点梳理、Beta 模拟资料和标题栏改动，保留。不要提交、安装、发布或改真实数据。

1. A1 仍未落盘。限定课堂时手动加首题，诊断中刷新后仅显示「纳入并开始诊断」。在 src/views/ExamPrepView.svelte 的 refresh() 中，查出当前考试 resumeDiag 与 resumeMock 后、读取 outlineMaterial 和 refreshOverview 之前，首次加载时恢复未完成会话已选的未归课堂范围。以下最小方案仅用临时 Vite 转换实测过，未修改 A 文件。

   ```ts
   if (loading && p.lessonIds.length && (resumeDiag?.includeUnassigned || resumeMock?.includeUnassigned)) {
     includeUnassigned = true;
   }
   ```

   复测确实出现「继续上次诊断」，恢复前后原会话 ID 不变，提交正确率 100%。请考虑诊断和模考同时存在时优先匹配当前阶段，避免扩大另一场考试的范围。补充 src/views/ExamPrepView.newuser.test.ts，验证限定课堂下刷新、恢复原会话和不重复建卷。临时脚本 %TEMP%/new-scope-verify.cjs 依赖本机隔离 Vite 5299，已停服，需要自行启动并隔离用户数据。不要使用 overlay 脚本做正式验收。
2. B1 偶发。SpaceMaterialsTab.svelte 的 handleFiles 在 await refresh() 前发布成功提示，之后才发布错误。把 uploadError 与成功提示同批发布，并在 SpaceMaterialsTab.test.ts 等待部分失败提示再核对坏文件名，不删断言。
3. C 组已完成首次引导、原地 AI 配置、阅读返回、首页、足迹和课程统计。已按 B 报告将 spaces.ts、analytics.ts 完成数统一为显式 completed，保留历史位置，增加对应测试。首日优先所选方向为 24 小时。三条普通路径、跳过、AI 取消及本地假配置保存均做过隔离实测。没有真实模型、安装版验证。
4. 交叉复核不能以自测代替。记录被验组、复现、返修与复核结果。最后重跑 npm run check、npm test、npm run build。Codex 暂停前最近已收集结果为检查 0 错误 0 警告，默认全量 124 文件 934/934 通过，构建成功有超过 400 kB 提示。首页统计性能曾超 50 ms，最近一次 39.10 ms。另有并行考点版式切换导致的中途失败，后续已通过。最后一轮检查和构建日志可能在 %TEMP%/new-c-check-final.log、new-c-build-final.log。新改动后请独立重跑，报告写在 docs/reports/。
