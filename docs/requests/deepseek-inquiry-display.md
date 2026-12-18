# DeepSeek 请求：足迹问题展示与疑惑摘录（2026-12-18）

- **内容**：
  1. `src/lib/types.ts` 的 `Inquiry` 追加可选字段 `excerpt?: string`（创建提问时保存的原资料摘录/选中文本，240 字符内；旧行缺省，不影响读写与备份）。
  2. `src/lib/inquiries.ts` 的 `CreateInquiryInput` 追加可选 `excerpt?: string`。
  3. `src/lib/index.ts` 追加导出 `isUtilityPrompt(text: string): boolean`（识别快捷起手式与画图/格式操作指令，归类为一般提问并在足迹问题列表隐藏）。
- **原因**：用户反馈足迹「我的所有问题」直接照搬原始提问，出现「画个图」「这段在说什么」等无效问题，希望展示真正疑惑的原文片段。`Inquiry` 需要保存选中文本/所在资料页摘录，UI 需要判断快捷/操作类提问；`classifyInquiryKind` 内部也复用该判断。
- **兼容性**：仅新增可选字段、可选输入字段与一个只读函数；`src/lib/types.ts` 既有字段、`src/lib/contract.test.ts`、聊天/ Inquiry/答案操作相关测试全部通过；已登记在 `docs/reports/DeepSeek-319.0.2.md`。
