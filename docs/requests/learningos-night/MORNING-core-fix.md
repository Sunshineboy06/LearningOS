# LearningOS 早晨 Core 修复交接

## 变更范围

1. src/lib/ice/gateway.ts 在读取目标考试和触发授权前，拒绝空课程范围的 exam.create_plan 与 exam.update_plan。非空范围仍逐一校验原课程与新课程。QuickExamForm 直接使用的 createExamPlan 未改。
2. src/lib/ice/turn.ts 复用旧解析器识别独立的 [[梳理考点:…]]，将旧工具名 outline 映射为 exam.generate_outline，保留原参数校验。src/lib/chat-store.ts 提供绑定的考试、选中版本、会话、课程、模型和重试标识。网关确认课程归属后，备考会话复用旧执行器和版本提交记录，单次终止回复不多请求一轮。独立调用没有会话重试记录，按页面考试、用户要求与最新有效底稿生成，不接受指定同步课程。
3. src/lib/chat-store.ts 优先取显式 allowedSpaceIds（含空数组），缺省按有效计划的非空课程、会话课程、页面课程回退。页面课程由 scopeOptions 推导。
4. src/lib/ice/turn.ts 从整轮步骤汇总失败写入，后续成功读取不能改判成功，取消仍优先。src/lib/ice/runtime.ts 恢复失败后正文 delta。流式文本可能包含模型未经证实的说法，最终错误回执和持久化正文以工具失败原因为准。
5. src/lib/ice/bookshelf.ts 保存设置和刷新旧配置时均拒绝 IP 字面量、明显本地域名、常见回环和通配 DNS 别名，保留禁跳转、禁凭据。浏览器无法检查或固定 DNS 解析地址，自定义域名解析到内网、DNS 重绑定仍需可信宿主在实际连接时校验。CONTRACT.md 补齐 resolveIceMemoryConflict、rejectIceMemoryCandidate、iceMemoryContext 签名与限制。STATUS-codex.md 分项更新。

## 定向验证

新增用例在 src/lib/ice/runtime.test.ts 和 src/lib/ice/services.test.ts。覆盖空授权拒写、两种旧协议与底稿、独立工具别名和拒绝、页面范围回退及显式收窄、失败后继续读和流式解释、旧来源配置零请求。使用本目录 offline.cjs 屏蔽环境文件探测，npm 离线，模型和抓取均使用合成响应。

```powershell
npx vitest run src/lib/ice/ src/lib/english-coach src/lib/chat src/lib/agent/ src/lib/contract.test.ts src/lib/exam-plans.test.ts src/components/exam/QuickExamForm.test.ts src/views/ExamPrepView.test.ts --maxWorkers=3 --minWorkers=1 --reporter=default
npm run check
```

- 最终 Vitest 退出 0，22 文件 708/708。含 ExamPrepView 13/13、QuickExamForm 11/11、Ice runtime 23/23、Ice services 6/6。既有 agent-phase234 与 contract 用例有本地 3000 端口拒绝连接的 stderr，未影响断言。
- 最终 npm run check 退出 0，0 错误、0 警告。
- 未改 UI、依赖、配置、旧报告或 Git 状态。未进行真实模型、真实 DNS、桌面端、全量测试、构建或浏览器走查。多课程保存失败重试由既有视图测试覆盖，未在真实 Ice 界面另行注入保存故障。待总指挥复跑和独立验收。
