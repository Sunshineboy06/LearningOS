# Core 夜间进度

C0 进行中。已读两份计划并冻结 UI 接入签名。仅写 src/lib 与本目录，测试禁止外网。
C0 已落地 types.ts、index.ts、contract.test.ts、ice/names.ts、ice/context.ts 与 CONTRACT.md。npx vitest run src/lib/contract.test.ts 退出 0，1 文件 502/502。样例文章测试出现本地 3000 连接失败 stderr。offline.cjs 屏蔽 .env 探测，npm 离线。C1/C2 进行中。

C1/C2 已增加 ice/manifest.ts、runtime.ts、gateway.ts，扩展 ai.ts 的可选原生工具收集与 english-coach/harness.ts 皮肤适配。npx vitest run src/lib/english-coach --maxWorkers=4 --minWorkers=1 退出 0，5 文件 46/46。网关与 C3/C4 接线中。

C3/C4 已增加 ice/turn.ts、files.ts、bookshelf.ts、memory.ts 并导出。授权目录需受信宿主提供，书架默认关闭。准备静态检查和合成测试。

C1 持久化桥接已在 chat-store.ts 提供可选 ice 参数。C2 英语入口通过 IceRuntime.dispatch 调度的原生 tools 测试通过。初次 npm run check 0 错误 0 警告，初次 ice/runtime.test.ts 6/6、ice/services.test.ts 3/3。正在补充桥接与异常覆盖。

首轮综合定向回归 23 文件 703/703，退出 0，覆盖旧聊天、Agent、Coach、契约、考试、记忆等。中途静态检查发现新增测试误用 Vitest mock.instances 的类型，已改为 mock.contexts。新增宿主目录适配器、授权撤销保护、成功操作标签事件和记忆预算选择。

Z5 的 NEEDS-z5 1–3 已接入，含 importFromUrl 命名空间、真实来源进度、可撤销收藏和隐藏。Z6 可传 clearIceMemoryData({kind?,spaceId?,from?,to?}) 或 rejectIceMemoryCandidate(id)。详见 CONTRACT.md。

Z5 新增链接导入、推送进度和收藏／隐藏回归通过，npx vitest run src/lib/ice/services.test.ts src/lib/import/web-import.test.ts 退出 0，2 文件 9/9。96 个冻结名称已由两个模式注册并由契约集合断言约束。重测前修复了记忆隐私筛选将毫秒时间戳当成电话号码的问题。
扩大回归后 C09 的 504 超时因共享重试消耗了下一条响应而被归类为 ai-error。已保留 Coach 原有即时超时语义，重测中。并行 UI 的 MemoryDataPanel 诊断见 ISSUES-codex.md。
C5 已收尾。最终定向 26 文件 738/738，npm run check 0 错误 0 警告，均退出 0。C0–C4 接口、验证范围、部分实现和宿主缺口详见 FINAL-codex.md。

早晨修复 1/5 已在网关拒绝空范围考试创建与更新。新增显式空数组回归，验证直接创建仍可用、无弹窗和无数据变化。

早晨修复 2/5 两种旧控制块和 outline 工具名统一映射到 exam.generate_outline，绑定宿主计划，保留底稿、修改要求和旧执行器。首次定向 runtime 17/17、ExamPrepView 13/13、QuickExamForm 11/11，退出 0。

早晨修复 3/5 显式范围（含 []）优先，未指定时按有效考试课程、会话课程、页面课程回退。新增页面单独绑定和两种收窄授权回归。首轮 npm run check 退出 0，0 错误 0 警告。

早晨修复 4/5 最终状态检查整轮写入失败记录，保留错误原因和后续文本流。新增失败写→成功读→错误成功声明及失败后流式追问测试。

早晨修复 5/5 加强书架域名校验，新增旧配置刷新前拦截测试。契约补列记忆冲突处理、候选拒绝及上下文读取，注明浏览器 DNS 边界。runtime 22/22，退出 0。

早晨收尾。补测无会话 outline 的显式拒绝、空范围与正常生成。最终定向 22 文件 708/708，npm run check 0 错误 0 警告，均退出 0。详见 MORNING-core-fix.md。
