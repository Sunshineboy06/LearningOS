# Ice 取消机制与浮窗快照兜底（2026-12-24）

## 做了什么

1. **工具真正卡死时可取消**
   - `src/lib/ice/runtime.ts`：`dispatch` 的工具执行增加 `AbortSignal` 竞速；取消后立即以 `cancelled` 结算步骤，不再等待底层 Promise。
   - `src/components/ice/desk/IceDeskBridge.svelte`：abort 后仍接收运行时的 `step` 取消事件，避免停止后浮窗步骤仍显示运行中。
   - `src/lib/ice/runtime.test.ts`：新增“并行只读工具永不返回时，abort 立即结算为 cancelled”的回归测试。
2. **去掉资料重复读取与并发只读事务**
   - `src/lib/ice/gateway.ts`：`library.read_article`、资料导航校验、`bookshelf.remove` 复用入口已加载的 `article`，不再二次调用 `getArticle`。
   - `src/lib/articles.ts`：`getArticle` 改为顺序读取 `articles` 与 `articleSummaries`，不再在外层持有一个 Dexie 只读事务并用 `Promise.all` 并发查询。
   - `src/lib/ice/organize-tools.test.ts`：补充 `library.read_article` 分页读取回归用例。
3. **超大快照兜底**
   - `src/components/ice/desk/deskTauri.ts`：`prepareDeskPatch` 在超过 Rust 2 MiB 限制时逐级降级：裁剪工具详情 → 截断历史消息 → 截断思考文本 → 压缩历史标题 → 截断超长回答 → 丢弃批量历史，始终保留任务状态与回答正文；并统一处理残缺代理字符。
   - `src/components/ice/desk/deskTauri.test.ts`：新增超大消息/思考、以及无运行中轮次时超大历史消息的回归测试。

## 验证结果

- 相关测试：`deskTauri.test.ts`、`IcePanelWindow.test.ts`、`iceDeskState.test.ts`、`organize-tools.test.ts`、`runtime.test.ts` 共 **59 项全部通过**。
- `npm run check`：**1694 files, 0 errors, 0 warnings**。
- `npm run build`：成功，8.46s。
- `npm test`：**2194 通过，1 失败**。失败为既有日期相关用例 `src/lib/persistence.test.ts:162`（期望 `/^\d+ 天$/`，当前日期返回 `1 周`），与本次改动无关。

## 未做与已知限制

- 未重新运行真实桌面环境的同规模长对话；未启动 Dev 桌面进程。
- 本报告涉及改动均尚未提交。
- 浮窗快照极端超限时仍会裁剪历史消息、思考或超长回答的显示副本；主窗口持久化数据不受影响。
- 真实授权确认（`pendingApproval.params`）未做静默裁剪，避免篡改用户确认内容。
