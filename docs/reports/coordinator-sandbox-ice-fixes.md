# 考点梳理乱码、双对话框与返回逻辑修复

日期：2026-12-22
角色：Coordinator + UI（Claude）

## 已做

1. **考点梳理乱码修复**
   - `manifest.ts` / `gateway.ts`：`exam.generate_outline` 保留原能力名，新增可选 `instruction` 与 `outlineId`，按用户要求基于现有版本修订并另存新版，不再只做全量重生成。
   - `turn.ts`：放宽 Ice 系统提示，明确在 Learning OS 沙箱内直接调用工具完成用户请求，说明考点梳理修订能力。
   - `authz.ts`：放宽 legacy `outline` 写入授权对「修复排版乱码」「重新排版」「编码/格式/版式」等请求的匹配。
   - `exam-outline.ts` / `exam-plans-store.ts`：输入资料与笔记统一经过 `sanitizeOutlinePromptText` 清洗后再送入模型；修订时使用清洗后的编辑底稿，并附加修复乱码/排版的明确指令；本地可修复的 AI 输出不再多发起一次复核请求。
   - `text-garble.ts`：不再因「低频汉字比例低」误伤技术中文；支持混合文本中逐行修复 GBK 解码为 Latin-1 的乱码段。

2. **F5 后双对话框互斥与 AI 工作收起**
   - `companionHotkey.ts`：新增页面侧栏控制器注册、`COMPANION_PANEL_EVENT` 与 `ICE_WORKING_EVENT`。
   - `ExamPrepView.svelte` / `LessonView.svelte`：注册侧栏控制器；AI 工作时自动收起页面侧栏。
   - `IceHost.svelte`：打开根浮层时关闭页面侧栏；页面侧栏打开时关闭根浮层；执行步骤时两个聊天面板都收起，只保留悬浮球，步骤结束后不再自动重开。

3. **全局返回逻辑**
   - `routes.ts`：新增 `isMainAppRoute`。
   - `App.svelte`：今天/课程/阅读/英语/备考列表/足迹顶层/设置等顶层页面显示应用 logo，不显示全局返回；下钻页才显示返回，并按父页/来源智能回退。

4. **单词页过渡**
   - `VocabView.svelte`：补回 `TransitionPanel` 接入。

## 未做

- 已在此基础上打包 319.0.6 Beta，详见 `docs/reports/beta-319.0.6.md`。
- 未执行 git commit / push。
- 未改动正式版 `E:\Learning OS` 与正式数据。

## 验证命令结果

- `npm run check`：`1637 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS`
- 定向测试（6 个测试文件）：`Test Files 6 passed (6), Tests 78 passed (78)`
- 全量测试：`Test Files 1 failed | 224 passed (225)`，`Tests 1 failed | 2022 passed (2023)`；唯一失败为 `src/lib/stats.test.ts` 的 50ms 性能阈值（中位数 50.31ms）。单独重跑该文件：`Test Files 1 passed (1), Tests 10 passed (10)`，中位数约 10ms。
- `npm run build`：成功（`✓ built in 9.80s`）。
- 浏览器隔离预览：顶层页面均显示 logo 且无 `.global-back`；`#/privacy` 显示返回按钮；Ice 悬浮窗可展开并由「收起」按钮关闭；控制台仅出现本地服务未启动导致的 `/gw/health`、`/api/v1/health` 500。

## 已知问题 / 说明

- 全量并发测试下首页统计性能用例可能因机器负载瞬时超过 50ms；隔离运行稳定通过。
- 仍需在桌面 Beta 中用真实模型验证一次考点梳理「修复排版乱码」端到端体验。