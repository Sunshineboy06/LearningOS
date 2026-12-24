# Ice 文件工具与重复写入修复（2026-12-25）

## 背景

用户在应用内用 Ice 生成《数学分析III》第四次测试讲义时连续出现两轮异常：

1. 第一轮生成到 20/60 步时中止，执行步骤里有 40 步 `files.delete` 失败，返回 `not_found`（“工作区中没有这个文件”），但 `files.list` 明明能列出这些 PDF；模型反复 `list` + `delete` 直到触发 120 轮请求上限。
2. 修复后重试一轮成功生成 HTML 与 PDF（31/33 步完成），剩下 2 步报“未完成”，其中一步的调用参数是 `{"content":"…（已成功写入，共 11168 字，正文不再在历史中重复携带）","mode":"append","path":"数学分析III_第四次课程测试_讲义.html"}`，返回“本轮已经执行，禁止重复写入”。

## 根因

1. **PDF 被当成不存在**：`src/lib/ice/files.ts` 用 `fs.read(path)`（文本读取）判断文件是否存在。PDF 是二进制文件，`readIceWorkspaceFile` 返回 `null`，于是 `delete/move/stat` 等都判成 `not_found`；而 `files.list` 能列出，导致模型陷入删除循环。
2. **重复失败没有熔断**：同一个失败调用可以无限重试，最终耗尽轮次。
3. **模型回抄了历史压缩占位文字**：`runtime.feedback` 把已成功写入且超过 400 字的参数压缩成占位字符串后放进对话历史，模型下一轮重复发送该写入调用时把占位字符串当成正文原样发回；它和原始调用的参数不同，因此绕过了“完全相同参数”的重复写入判断，也没有被识别为已写入内容，还可能把占位文字写进文件。

## 改动

涉及文件：`src/lib/ice/files.ts`、`src/lib/ice/workspace.ts`、`src/lib/ice/gateway.ts`、`src/lib/ice/turn.ts`、`src/lib/ice/runtime.ts`、`src/lib/ice/file-binary.test.ts`（新增）。

### 1. 二进制文件感知（PDF 等）

- `files.ts`：`directWriteTool` 判断存在性时同时看文本读取和 `fs.list()`；`files.read / read_many` 对二进制文档尝试 `readIceWorkspaceBinaryText` 提取文字，提不出时返回明确的 `not_supported`；`files.stat` 返回 `kind: 'binary'`；`files.write` 禁止用文本覆盖同名二进制文件；`files.patch` 拒绝编辑二进制文件；`files.move` 支持移动二进制文件；`files.delete` 支持删除二进制文件并保留撤销快照。
- `files.delete` 的会话授权缓存 `sessionDeletes` 生效，同一会话内重复删除不再每次弹确认。
- `workspace.ts` 新增 `readIceWorkspaceBinaryText(path)`，复用导入解析链路从工作区 PDF 提取正文。
- `gateway.ts`：`library.save_markdown / library.update_article` 指向 PDF 等二进制工作区文件时给出明确提示，而不是 `not_found`。

### 2. 重复失败熔断

- `turn.ts`：同一 `name+args` 失败 2 次后返回 `denied`（“重复操作已跳过：…请停止重试并继续完成其他步骤”）；`files.delete` 出现 2 次 `not_found`（其他工具 3 次）后熔断同类操作；若一轮全部被熔断则追加宿主提示；系统提示增加出错处理要求（同一操作最多重试一次，删除旧文件失败就跳过，不阻塞生成）。

### 3. 历史占位回抄处理

- `runtime.ts` 新增 `compressedWriteEcho(args)`，识别写入参数中是否回抄了压缩占位：
  - 整段参数就是占位文字 → 视为重复写入，返回成功且步骤摘要为“重复写入已跳过：这段正文本轮已成功写入，无需再次写入”，不再计为“未完成”；
  - 占位文字与新增正文混在一起 → 拒绝并提示只发送新增正文，避免占位写进文件或丢失新增部分。
- 原来的“完全相同参数重复写入”仍保持 `conflict`（已有回归用例覆盖）。

### 4. 回归用例

`src/lib/ice/file-binary.test.ts`（7 项）：
- 列出/统计/删除/撤销工作区 PDF；
- 移动 PDF；
- 读取 PDF 报告为二进制而非不存在；
- 回抄压缩占位的写入被跳过且文件内容正确；
- 占位与新增正文混合的写入被拒绝、占位不落盘；
- 相同失败调用重试 2 次后被熔断并正常收尾；
- 不同缺失路径的连续删除在第 3 次被熔断。

## 验证结果

- `node scripts/dev.mjs test src/lib/ice/ src/components/ice/`：**31 个文件、252 项全部通过**。
- `npm run check`：**1748 files, 0 errors, 0 warnings**。
- 未运行 `npm test`（全量）与 `npm run build`：按日常流程只跑相关用例与类型检查。
- 用户 Dev 工作区实际产物已核对：`数学分析III_第四次课程测试_讲义.html`（8 个章节完整，无占位文字）和同名 PDF 均已生成；两个旧 PDF（`数学分析III_第四次测试_合集.pdf`、`数学分析III_第四次测试_合集_排版修订.pdf`）已经用户确认后通过本地数据服务 `file-tools/delete` 移到工作区 `.trash` 并从列表移除，当前工作区只剩新版 HTML 与 PDF。

## 未做 / 风险

- 没有在 Dev 桌面窗口里用真实模型完整重跑“生成讲义”全流程；回抄占位与删除循环由新增回归用例模拟覆盖（真实模型对照需要用户在 Dev 里再试一轮确认）。
- 改动未提交，等待用户确认体验后统一处理。
