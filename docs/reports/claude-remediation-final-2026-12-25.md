# 整改集成与最终检查（2026-12-25）

## 范围

本轮整改方案 `docs/tasks/remediation-2026-12-25.md` 的包 **A–L** 全部完成并核对：

- 第一批：A（今日页导入与推送卡）、B（导览降噪）、C（每日推送与记忆搜索路由，其中 D2 已按用户要求撤回）、D（知识库 raw 可见与整理）。
- 第二批：E（英语与阅读 E1/E2）、F（课程/知识/成长页清理与失败态 F1/F2）、G（到期复习不再制造未读通知）、H（记忆中心白话化与提炼入口）、I（Ice 统一与降噪）、J（跟读评分写入 speak 证据）、K（Z-Library 入口降级）。
- 第三批：L（今日页「接着来」接入 `digest.resume/suggestion`）。
- 用户实测触发的补修：Ice 重复写入 60 步循环（`claude-ice-repeat-write-loop-2026-12-25.md`）、Ice 流式生成中断恢复（`ice-interrupt-recovery-2026-12-25.md`）。

## 整合时协调者补修

- 足迹「学习记忆」页头改为对应标题（不再显示「成长」），并去掉 `MemoriesPane` 内重复的 h2；`FootprintsView.test.ts` 补充断言。
- 备考页 AI 入口统一为「问 Ice / 收起 Ice」，同步 `ExamPrepView` 测试与 tours 文案。
- `ChatSubWindow` 助手角色名由「伴读助手」改为「Ice」。
- 每日推送：按用户要求把 `src/lib/ice/bookshelf.ts` 的 `defaults.enabled` 恢复为 `true`（原行为），关闭状态提示与显式关闭不抓取的测试保留；整改方案 D2 / 包 C / 验收清单同步标注撤回。

## 最终三项检查（最新代码）

- `npm run check`：**1757 FILES，0 ERRORS，0 WARNINGS，0 FILES_WITH_PROBLEMS**。
- `npx vitest run --reporter=dot`（全量）：**283 个测试文件、2455 项全部通过**（约 50.6s）。
- `npm run build`：**退出码 0，构建成功**（11.88s；仅有既有 chunk 体积提示与 Vite 既有 warning，无错误）。

定向核对补充：Ice 中断恢复 5 个测试文件 22 项通过；每日推送相关 6 个测试文件 48 项通过；合并整改回归 41 个测试文件 382 项通过。

## 未做 / 已知非阻塞项

- 包 N（`SitesView` 并入阅读发现、`ConvertView` 收进导入、删除未挂载 `MemoryTab`、精简 `tours.ts`）：按计划需先列清单给用户确认，未执行。
- 记忆蒸馏一期（`docs/design/memory-distill.md`）：按 D5 另立任务，未执行。
- Ice 中断恢复仅覆盖快捷弹窗的 Ice runtime 路径；主窗口 `#/ice` 旧通道未启用周期 partial 落盘。快捷弹窗恢复正文、状态、用量与附件，不还原完整步骤 trail（步骤详情保存在 resume 检查点供续写）。
- 少量非阻塞旧文案：`src/lib/vocab-books.ts:396` 错误提示仍含「已背诵」；`src/lib/chat-store.ts:936` 系统提示仍称「伴读助手」；`tours.ts` 多处仍用「伴学」；`ReaderView` 顶栏 `aria-label` 仍为「边读边问 AI」；整篇「用这篇练」经 `handoff.ts` 的素材标题仍为「文章名 · 选段」。
- 未执行 git 提交、未打包、未发布。
