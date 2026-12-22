# Ice 夜间冻结契约 v1

UI 一律从 src/lib/index.ts 导入。签名按本页先接线，接口实现进度见 STATUS-codex.md。保留原聊天持久化和 Coach 入口。

## Z1、Z2

```ts
const context: IcePageContext = {page:'lesson', route:'#/lessons/abc', title:'第三讲', spaceId:'s', lessonId:'abc'}
setIcePageContext(context)
const unsubscribe = setIceUiHandler(async (effect, signal) => {
  // 由 UI 按语义目标执行，等待页面就绪，失败返回 {ok:false,message:'未找到目标'}
  const next = await performAndCollect(effect, signal)
  return {ok:true, context:next, visible:true}
})
const result = await runIceTurn({mode:'ice', sessionId, content, context, signal, onEvent(event) {
  if (event.type === 'delta') append(event.delta)
  if (event.type === 'step') showStep(event.step)
}})
const receipt = await executeIceTool({name:'nav.open_lesson',args:{lessonId:'abc'}},{context,sessionId,signal})
```

- IcePageContext 必填 route/page/title，选填 tab/spaceId/lessonId/articleId/examPlanId/wordbookId/selection/pending 为 string，visibleItems/availablePageActions 为 string[]。页面名见 types.ts。getIcePageContext() 同步返回快照。不要传入账户、密钥或未授权正文。
- runIceTurn 返回 Promise<IceTurnResult>，字段 ok、content、steps、metrics、error?。传 history?: {role:'user'|'assistant',content:string}[]，不自动落聊天库。已有 EnglishView 保持 sendEnglishCoachMessage。事件 type 为 thinking、delta、step、done、error、cancelled。step 含 id/name/title/status/result?/durationMs?。
- IceUiEffect 含 type/target/params/stepLabel/waitFor。navigate 目标 today、space、lesson、article、exam、review、words、footprints、english_coach、settings、search、import、reading。参数按目标取 spaceId、lessonId、articleId、examPlanId、sessionId、section、query。reading 对应 #/reading，article 走 #/read/:id，英语阅读 #/english?tab=read。focus/highlight/scroll/open_panel 仅用页面声明的语义动作名，不接 URL 或选择器。toast 展示文本。request_authorization 必须等待真实点击，返回 {ok:true,approved:true,scope:'once'|'session'}，拒绝或关闭返回 {ok:false,message:'已拒绝'}。其他回执返回 context 或 visible。卸载调用 unsubscribe()。
- listIceCapabilities(mode?:IceMode) 同步返回可用清单，ICE_CAPABILITY_NAMES 含预留名。executeIceTool 返回 Promise<IceToolResult>。成功取 data、effects?、undoToken?，失败取 code/message/recoverable/suggestions。invalid_input 缺参或无效，not_found 不存在，denied 越界或拒绝，expired 过期，not_supported 未接入，effect_failed 页面未就绪，cancelled 中止，model_error 模型异常。失败不可显示成功卡。
- Z4 表单沿用 createExamPlan({title,date,spaceIds,kind?})，date 为本地 YYYY-MM-DD。Ice 使用 exam.create_plan 同参，exam.update_plan 另传 examPlanId。
- Z5 直接 await getBookshelfDaily()、refreshBookshelf({force:true}) 返回 BookshelfDaily，含 date、items、errors、enabled、lastPushDate?。getBookshelfSettings()、setBookshelfSettings({enabled,sources,dailyLimit}) 均异步。sources 为 string[]，通用文章 namespace 为 reading，英语为 english。listReadingArticles(namespace) 返回 Promise<ArticleSummary[]>。
- Z6 await getIceMemoryState() 返回 IceMemoryState，含 events/summaries/candidates/conflicts/batches/memories。consolidateIceMemory() 手动整理，confirmIceMemory(candidateId) 确认，undoIceMemoryBatch(batchId) 撤回，clearIceMemoryData() 清理事件和整理数据，长期记忆沿用原 API。exportIceMemoryData() 返回 Promise<string>。
- 文件请求 params 内含 operation/path/purpose/preview/scope/content，编辑需要 diff。UI 仅展示纯文本，文件后端由受信任宿主注入，默认不具备文件写权限。grant 绑定会话、操作、路径和内容，过期失效。

## 冻结能力名（含预留）


ice.current_context、ice.list_capabilities、ice.search_capabilities、nav.open_today、nav.open_space、nav.open_lesson、nav.open_article、nav.open_exam、nav.open_review、nav.open_words、nav.open_footprints、nav.open_english_coach、nav.open_settings_section、nav.open_search、nav.open_import、courses.list、courses.get_overview、courses.list_lessons、courses.list_materials、lessons.get、lessons.list_marks、lessons.get_notes、notes.search、notes.get、notes.create、notes.update、notes.save_from_answer、notes.save_web_excerpt、review.get_due、review.list_flashcards、review.create_flashcard、review.open_review、exam.list_plans、exam.get_plan、exam.create_plan、exam.update_plan、exam.get_overview、exam.get_drill、exam.generate_outline、exam.create_questions、bookshelf.get_daily、bookshelf.refresh、bookshelf.discover、bookshelf.import_url、bookshelf.remove、bookshelf.get_settings、bookshelf.set_settings、plan.list_tasks、plan.create_task、plan.update_task、plan.cancel_task、english.handoff_to_coach、english.open_coach、english.list_coach_sessions、coach.read_material_range、coach.read_draft_range、coach.lookup_word_context、coach.control_playback、coach.switch_or_resume_task、coach.select_recent_article、coach.generate_material、coach.manage_quiz、coach.grade_draft、coach.analyze_pronunciation、coach.manage_expressions、coach.get_learning_profile、library.list_articles、library.open_article、library.import、library.open_browser、footprints.list_inquiries、footprints.list_memories、footprints.search、dictionary.lookup、dictionary.list_wordbooks、settings.get_status、settings.open_section、files.request_permission、files.create、files.edit、files.undo、files.list_operations、memory.list、memory.search、memory.create、memory.update、memory.forget、memory.consolidate、memory.resolve_conflict、ui.focus、ui.highlight、ui.scroll、ui.open_panel、nav.open_reading、ice.current_input、ui.toast

## 资源范围与宿主

- IceExecutionOptions 的 allowedSpaceIds 只能由宿主根据当前课程或用户选择传入，默认仅当前 spaceId。无课程时可先列课程和课堂标题，再由 UI 选定资源。跨页导航不自动扩大权限。创建考试成功时 data.opened 区分已创建和已打开。更新、覆盖、取消与遗忘需要 request_authorization，target 为能力全名。Z2 应逐项展示 params。
- 文件仅允许受信学习目录内的 .md、.txt、.json 文件名。setIceFileBackend({read,compareAndWrite}) 由宿主注入，read(path) 返回 Promise<string|null>，compareAndWrite(path,expected,next) 仅当现值等于 expected 时替换，null 表示不存在。切换或结束会话调用 revokeIceFileSession(sessionId)。files.request_permission 需提交完整 content，确认卡 preview 取实际 content。once 一分钟，session 十五分钟。undo 也需确认。
- 书架默认关闭，仅抓取明确配置的公开 HTTPS 正文链接，不带查询参数。进入页面调用 refreshBookshelf() 按本地日期检查一次，手动才传 force。CSP 或跨域阻止时读取 errors，不自动改用其他域名。通用文章可用 createArticle 传 readingNamespace:'reading'。

## Z1 持久化入口（已提供）

原有 sendChatMessageStream 的参数可追加 ice: { context: getIcePageContext(), onEvent }，复用会话、引用、模型选择、附件、压缩和消息写入。仍由原 onDelta 渲染文字，onEvent 仅更新步骤，避免双写。只发一次请求，勿再并调 runIceTurn。未传 ice 保留原行为。Coach 不需要显式切换，可在 EnglishCoachTurnContext 增加 onIceEvent。
```ts
const message = await sendChatMessageStream({
  sessionId, sourceMode:'chat', content, signal,
  ice:{context:getIcePageContext(),onEvent:handleIce}, onDelta
})
```

Z6 使用 recordIceMemoryEvent({kind:'behavior'|'conversation',category,sourceId,spaceId?,text}) 传入已筛选学习线索，避免整段私人对话。resolveIceMemoryConflict(conflictId,'keep_existing'|'keep_both'|'merge'|'replace',content?) 解决冲突。关闭自动记忆不禁止手动查看及删除。

## 增量说明

- 清理范围可传 clearIceMemoryData({spaceId?,kind?,from?,to?})，时间为毫秒，区间闭合，连带清理相关摘要与整理候选。rejectIceMemoryCandidate(candidateId) 放弃未确认的整理候选。已确认长期记忆另行删除。原库的候选沿用 confirmMemory / rejectMemory。导出返回 JSON 字符串。
- importText、importFile、importHtml 的 opts 增加 readingNamespace。通用书房传 reading，英语传 english。library.open_browser 仅打开页面声明的 study_browser 面板。notes.save_web_excerpt 只接收宿主在 ice.webExcerpt 提供的 {sessionId,spaceId,title,text,source}，模型不传正文，必须由用户确认。
- 清单由 listIceCapabilities('ice') 和 listIceCapabilities('coach') 提供。getIceToolSchemas(mode) 给模型使用，将点编码为双下划线，UI 始终使用点名。模型可用接口由运行时环境与授权进一步限制。

## Z5 补充接口（NEEDS-z5）

importFromUrl(url, {readingNamespace:'reading'}) 支持网页和文件链接。importFile(file,opts)、importHtml(html,url,opts)、importText(text,title,opts) 同样支持。refreshBookshelf({force?,signal?,onProgress?}) 接收 BookshelfProgress，phase 为 check/fetch/extract/save/failed/done，index 从 1 开始，total、url 可选。saveBookshelfItem(articleId,saved=true)、dismissBookshelfItem(articleId,dismissed=true) 返回 Promise<boolean>，传 false 可恢复。与 Z5 pushState 同用 lo.reading.push.saved.v1 和 lo.reading.push.dismissed.v1，getBookshelfDaily 隐藏不感兴趣条目，保留正文和当日配额占用。bookshelf.remove 属于单独的确认删除。

## 早晨增补

- 普通聊天的 ice.allowedSpaceIds 显式值优先，空数组禁止课程写入。未传时依次采用有效考试的非空课程列表、会话课程、页面课程。没有范围时 Ice 不创建或更新考试。直接调用 createExamPlan 的表单接口不变。
- 旧版 [[梳理考点:修改要求]] 和 outline 工具映射到 exam.generate_outline。备考会话传入选定 outlineId，计划由宿主绑定。流式 delta 是过程文本，写入结果以最终 error 或 done 及步骤回执为准。
- Z6 从 src/lib/index.ts 导入 resolveIceMemoryConflict(conflictId, resolution, content?)，返回 Promise<boolean>。keep_existing 保留旧记忆，keep_both 同时保留，merge 要求提供合并正文，replace 使用候选正文。后两种要求先解锁。冲突已过期或正文无效时抛错，请重新读取 getIceMemoryState()。rejectIceMemoryCandidate(candidateId) 返回 Promise<boolean>，未找到返回 false。iceMemoryContext(query, spaceId?, budget = 300) 返回 Promise<string[]>，预算按 UTF-8 字节和条目开销计算，记忆关闭时返回空数组。
- Z5 来源保存和每次刷新均检查域名，拒绝 IP 字面量、本地域名及常见通配解析服务，禁止凭据和跳转。浏览器 fetch 无法读取或固定 DNS 解析结果，不能保证自定义域名指向公网，也无法彻底防止 DNS 重绑定。仅配置可信公开来源。
