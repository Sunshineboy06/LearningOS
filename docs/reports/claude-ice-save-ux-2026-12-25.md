# Ice 文件卡片与本地保存体验（2026-12-25）

## 背景

用户在阅读页对 Ice 说「帮我看看这个作业应该怎么做」，期望得到做法分析，但 Ice 先在工作区生成了 HTML、PDF 并添加了学习待办；生成的文件只出现在回答文字里，无法直接点击打开；文件默认落在 Ice 工作区，用户既不知道路径，也没有选择保存位置的入口。

## 原因核查：为什么 Ice 主动生成了文件

- **不是代码自动触发**：`isArtifactRequest('帮我看看这个作业应该怎么做')` 为 `false`，`isDocumentRequest` 也为 `false`，因此该轮不会注入 `ARTIFACT_POLICY` 或文档技能引导（测试断言 `environment('direct', {}, '帮我看看这个作业应该怎么做')` 不包含 `ARTIFACT_POLICY`）。
- **没有自动生成路径**：HTML、PDF 与待办都是模型在回复中自行发起 `files.write` / `files.export_pdf` / `plan.create_task` 调用，且写入前仍经过授权确认卡，不是宿主代码替它生成。
- **结论**：直接原因是模型（截图中为 `deepseek-chat`）看到页面里的作业要求后过度主动，自行决定“顺手把报告骨架和待办也做了”；旧系统提示中“直接使用可用工具完成，不要过度推辞”等语气可能有一点推力，但没有触发文档工作流规则。按用户要求，**未保留任何提示词改动**（上一轮曾临时加过提示词，现已撤回）。

## 改动（仅界面与保存能力）

### 1. 生成文件可点击打开

- `src/components/chat/ArtifactReview.svelte`：不再只在资料产出任务中显示；只要本轮工具步骤写入了文件，就显示「已生成文件」卡片，文件项为可点击按钮/链接（点击调用 `onOpenFile` 打开预览；已保存到资料库的 PDF/资料直接跳转对应页面）。普通问答下隐藏字数验收与「继续补全」。
- `src/components/reader/ReaderChatPanel.svelte`：阅读页对话补上 `ArtifactReview`，最后一轮回复的生成文件可直接点击预览。
- `src/components/ice/desk/IcePanelWindow.svelte`：桌面快捷窗接入文件预览弹层，并把 `onOpenFile` 传给产出卡片；工作区列表新增「打开」。
- `src/components/ice/host/IceAuthorizationCard.svelte`：创建/导出文件授权卡的说明改为：先保存到 Ice 本地工作区，生成后点文件卡片预览，再用「保存到本地…」选电脑上的位置，或保存到资料库。

### 2. 选择本地保存位置与位置提示

- `src/components/chat/save-local.ts`（新增）：
  - `saveWorkspaceFileAs()`：桌面端调用新增 Tauri 命令 `save_workspace_file_as` 弹出系统「另存为」对话框，把工作区文件复制到用户选择的位置；旧桌面版本/非桌面环境回退到浏览器保存选择器，再回退为普通下载。
  - `saveFileToLocal()`、`mimeForFileName()`、`localSaveNotice()` 等辅助函数。
- `src-tauri/src/lib.rs`（新增）：
  - `save_workspace_file_as` 命令（仅 `main` / `ice-panel` 窗口可调用）：校验相对路径只允许 Ice 工作区 `files` 目录内的真实文件（拒绝 `..`、绝对路径、符号链接逃逸、超过 25 MB），用 Windows `GetSaveFileNameW` 弹出系统另存为对话框并复制文件；非 Windows 返回不支持，由前端回退。
  - 新增 Rust 单元测试覆盖路径越界、缺失文件与目录拒绝。
- `src/components/chat/GeneratedFilePreview.svelte`：
  - 顶部显示当前 Ice 工作区真实路径与文件名；
  - 主按钮改为「保存到本地…」，弹出保存对话框；可选「保存到资料库」「在阅读器中打开」「生成 PDF」。
- `src/components/CompanionPanel.svelte`、`src/components/ice/desk/IcePanelWindow.svelte`：文件工作区显示本机路径（桌面端数据目录 `files`）；「下载」改为「另存为…」，同时支持文本与 PDF 二进制文件。

## 验证结果

- `node scripts/dev.mjs test src/components/chat/save-local.test.ts src/components/chat/ArtifactReview.test.ts src/components/chat/GeneratedFilePreview.test.ts src/components/reader/ReaderChatPanel.test.ts src/components/CompanionPanel.test.ts src/components/ice/desk/IcePanelWindow.test.ts src/components/ice/host/IceAuthorizationCard.test.ts src/lib/companion-policy.test.ts`：**8 个文件、87 项全部通过**（提示词断言撤回后复跑 `companion-policy` 仍通过）。
- `node scripts/dev.mjs test src/lib/artifact-review.test.ts src/lib/artifact-review-doc.test.ts src/lib/contract.test.ts src/lib/ice/file-binary.test.ts src/lib/ice/runtime.test.ts`：**5 个文件、593 项全部通过**。
- `npm run check`：**1766 files，0 errors / 0 warnings**。
- `npm run build`：成功（`✓ built in 10.89s`，仅有既有 chunk 体积警告）。
- `cargo test --manifest-path src-tauri/Cargo.toml --no-default-features`（独立 `CARGO_TARGET_DIR`，避免占用运行中 Dev 的构建锁）：**14 项通过**（含新增 `workspace_file_source_only_allows_files_inside_the_workspace`）。

## 未做 / 已知限制

- 「分析类问题不主动生成文件」是模型自身决策问题，本次没有再改提示词；宿主侧仍有写入前授权确认卡，用户可以选择拒绝。
- 系统「另存为」对话框已在 Rust 侧编译通过并单测路径校验，但本次没有自动点击真实对话框；运行中的 Dev 需要重启/等待 Rust 重新编译后才会加载新命令，之前会回退到浏览器保存选择器或下载。
- 历史消息不保存工具步骤，刷新会话后旧回复只保留回答文字，不会重新出现「已生成文件」卡片；文件仍可在「文件工作区」打开或另存。
- 未运行全量 `npm test`（按日常流程只跑相关用例与类型检查/构建）。
