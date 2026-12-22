import type { IceExecutionOptions, IceToolCall, IceToolResult, IceUiEffect, ExamPlan } from '../types';
import { snapshot, getHandler, getIcePageContext, setIcePageContext } from './context';
import { capability, fail, listIceCapabilities, navigation } from './manifest';
import { IceRuntime } from './runtime';

export const success = (data: unknown): IceToolResult => data == null ? fail('not_found', '未找到目标') : { ok: true, data };
const denied = () => fail('denied', '目标不属于当前授权范围');
const invalid = (key: string) => fail('invalid_input', '请检查 ' + key, [key]);
const missing = () => fail('not_found', '目标不存在或已移除');
const dateValid = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const identifier = (s: string) => /^[\p{L}\p{N}_.-]{1,160}$/u.test(s) && s !== '.' && s !== '..';

export async function effectResult(effect: IceUiEffect, opts: IceExecutionOptions): Promise<IceToolResult> {
  const handler = opts.ui ?? getHandler();
  const auth = effect.type === 'request_authorization';
  if (!handler) return fail(auth ? 'denied' : 'effect_failed', '当前没有可用的界面回执');
  opts.signal?.throwIfAborted();
  const receipt = await handler(structuredClone(effect), opts.signal);
  opts.signal?.throwIfAborted();
  if (!receipt?.ok || (auth && receipt.approved !== true)) return fail(auth ? 'denied' : 'effect_failed', auth ? '未获用户授权' : '界面操作未完成');
  if (effect.type === 'navigate') {
    const page = receipt.context;
    const expected = effect.target === 'article' ? 'reader' : effect.target === 'english_coach' ? 'coach' : effect.target;
    if (!page?.route || !page.route.startsWith('/') && !page.route.startsWith('#/') || (page.page !== expected && !(expected === 'coach' && page.page === 'english'))) return fail('effect_failed', '未到达目标页面');
    for (const key of ['spaceId', 'lessonId', 'articleId', 'examPlanId'] as const) {
      if (effect.params?.[key] && page[key] !== effect.params[key]) return fail('effect_failed', '实际页面与目标不符');
    }
  } else if (effect.waitFor === 'target_visible' && !receipt.visible) return fail('effect_failed', '目标不可见');
  if (!auth && receipt.context) {
    setIcePageContext(receipt.context);
    opts.context = getIcePageContext();
  }
  return {
    ok: true, data: {
      ok: true, visible: receipt.visible, approved: receipt.approved, scope: receipt.scope,
      ...(receipt.context ? { context: snapshot(receipt.context) } : {})
    }, effects: [effect]
  };
}

// The caller supplies the scope. A model-directed navigation never grants more course access.
export function scopeOptions(opts: IceExecutionOptions) {
  const context = opts.context ? snapshot(opts.context) : getIcePageContext();
  return { ...opts, context, allowedSpaceIds: opts.allowedSpaceIds?.slice() ?? (context.spaceId ? [context.spaceId] : []) };
}
export async function executeIceTool(call: IceToolCall, opts: IceExecutionOptions = {}): Promise<IceToolResult> {
  const bound = scopeOptions(opts);
  call = structuredClone(call);
  return new IceRuntime(bound).dispatch(call, c => adapt(c, bound));
}

export async function adapt({ name, args }: IceToolCall, opts: IceExecutionOptions, input = '', legacyOutline?: (plan: ExamPlan) => Promise<IceToolResult>): Promise<IceToolResult> {
  const a = args as Record<string, string>;
  const page = opts.context ?? getIcePageContext();
  const lib = await import('../index');
  opts.signal?.throwIfAborted();
  const target = navigation.get(name);
  const label = capability(name)!.title;
  const navigate = (target: string, params: Record<string, unknown>) => effectResult({ type: 'navigate', target, params, stepLabel: label, waitFor: 'route_ready' }, opts);
  const openCreated = async (data: { id: string; }, target: string, params: Record<string, unknown>): Promise<IceToolResult> => {
    const effect = await navigate(target, params).catch(() => fail('effect_failed', '已创建，页面未打开'));
    return { ok: true, data: { ...data, opened: effect.ok }, summary: effect.ok ? '已创建并打开' : '已创建，页面未打开，请勿重复创建', effects: effect.ok ? effect.effects : [] };
  };
  if (name.startsWith('coach.')) return fail('denied', '请在英语会话中执行');
  if (name === 'ice.current_context') return success(page);
  if (name === 'ice.current_input') return success(input);
  if (name === 'ice.list_capabilities') return success(listIceCapabilities());
  if (name === 'ice.search_capabilities') return success(listIceCapabilities().filter(c => (c.name + c.description).toLowerCase().includes(a.query.toLowerCase())));
  if (name.startsWith('ui.')) {
    if (name !== 'ui.toast' && (!identifier(a.target) || !page.availablePageActions?.includes(a.target))) return missing();
    return effectResult({ type: name.slice(3) as IceUiEffect['type'], target: a.target, params: args, stepLabel: label, waitFor: a.target ? 'target_visible' : 'none' }, opts);
  }
  if (name === 'notes.save_web_excerpt') {
    const excerpt = opts.webExcerpt && { ...opts.webExcerpt };
    if (!excerpt) return fail('not_supported', '尚未提供受控网页摘录');
    if (!opts.sessionId || opts.sessionId !== excerpt.sessionId || !opts.allowedSpaceIds?.includes(excerpt.spaceId)) return denied();
    if (!excerpt.text.trim() || !excerpt.title.trim() || excerpt.text.length > 12000) return invalid('webExcerpt');
    if (!await lib.getSpace(excerpt.spaceId)) return missing();
    const source = new URL(excerpt.source);
    if (source.protocol !== 'https:' || source.username || source.password) return denied();
    const markdown = excerpt.text + '\n\n来源 ' + source.origin + source.pathname;
    const approved = await effectResult({ type: 'request_authorization', target: name, params: { title: excerpt.title, markdown, spaceId: excerpt.spaceId } }, opts);
    if (!approved.ok) return approved;
    opts.signal?.throwIfAborted();
    const saved = await lib.createNote({ layer: 'knowledge', title: excerpt.title, markdown, spaceId: excerpt.spaceId });
    return success({ id: saved.id, title: saved.title });
  }
  if (name.startsWith('files.')) return (await import('./files')).fileTool(name, args, opts);
  const sid = a.spaceId;
  const allowed = opts.allowedSpaceIds ?? [];
  if (!allowed.length && (name === 'exam.create_plan' || name === 'exam.update_plan')) return denied();
  const scoped = (id: string) => allowed.includes(id);
  if (sid && !await lib.getSpace(sid)) return missing();
  if (sid && !scoped(sid) && !target && name !== 'courses.list_lessons') return denied();
  const lesson = a.lessonId ? await lib.getLesson(a.lessonId) : undefined;
  if (a.lessonId && !lesson) return missing();
  if (lesson && ((sid && lesson.spaceId !== sid) || (!target && !scoped(lesson.spaceId)))) return denied();
  const exam = a.examPlanId ? await lib.getExamPlan(a.examPlanId) : undefined;
  if (a.examPlanId && !exam) return missing();
  if (exam && !target && (!exam.spaceIds.length || !exam.spaceIds.every(scoped))) return denied();
  if (target) {
    if (a.articleId && !await lib.getArticle(a.articleId)) return missing();
    if (a.sessionId && !await lib.getEnglishCoachSession(a.sessionId)) return missing();
    if (Object.values(a).some(v => !identifier(v)) && !(target === 'search' && !/[/:?#\\]/.test(a.query))) return invalid('target');
    return navigate(target, args);
  }
  if (name === 'exam.create_plan' || name === 'exam.update_plan') {
    if (a.date !== undefined && !dateValid(a.date)) return invalid('date');
    const ids = args.spaceIds as string[] | undefined;
    if (ids) {
      if (!ids.length || new Set(ids).size !== ids.length) return invalid('spaceIds');
      for (const id of ids) if (!await lib.getSpace(id)) return missing();
      if (!ids.every(scoped)) return denied();
    }
    if (a.title !== undefined && !a.title.trim()) return invalid('title');
    if (exam && Object.keys(args).length === 1) return invalid('title/date/spaceIds/kind');
  }
  if (a.dueDate !== undefined && !dateValid(a.dueDate)) return invalid('dueDate');
  if (a.taskId && !(await lib.listStudyTasks(sid)).some(t => t.id === a.taskId)) return missing();
  const note = a.noteId ? await lib.getNote(a.noteId) : undefined;
  if (a.noteId && !note) return missing();
  if (note && note.spaceId !== sid) return denied();
  if (capability(name)?.effects.includes('request_authorization')) {
    const receipt = await effectResult({ type: 'request_authorization', target: name, stepLabel: label, params: args }, opts);
    if (!receipt.ok) return receipt;
  }
  opts.signal?.throwIfAborted();
  switch (name) {
    case 'courses.list': return success((await lib.listSpaces()).map(({ id, name }) => ({ id, name })));
    case 'courses.get_overview': return success(await lib.getSpaceStats(sid));
    case 'courses.list_lessons': return success((await lib.listLessons(sid)).map(({ id, index, title }) => ({ id, index, title })));
    case 'courses.list_materials': return success((await lib.listArticles({ spaceId: sid })).map(({ id, title }) => ({ id, title })));
    case 'lessons.get': return success(lesson);
    case 'lessons.get_notes': return success(lesson?.notesMarkdown);
    case 'lessons.list_marks': return success(await lib.listLessonMarks({ lessonId: a.lessonId }));
    case 'notes.search': return success((await lib.listNotes({ spaceId: sid, query: a.query })).slice(0, 20).map(({ id, title }) => ({ id, title })));
    case 'notes.get': return success(note);
    case 'notes.create': return success(await lib.createNote({ spaceId: sid, layer: 'knowledge', title: a.title, markdown: a.markdown, lessonId: lesson?.id }));
    case 'notes.save_from_answer': {
      if (!opts.sessionId) return denied();
      const session = await lib.getChatSession(opts.sessionId);
      if (!session || session.spaceId !== sid) return denied();
      const message = (await lib.listChatMessages(session.id)).find(m => m.role === 'assistant' && m.id === a.messageId);
      if (!message) return missing();
      opts.signal?.throwIfAborted();
      const { note } = await lib.saveAnswerToNotes(message.id);
      return success(note);
    }
    case 'notes.update': return success(await lib.saveNote(a.noteId, { markdown: a.markdown, title: a.title ?? note!.title }));
    case 'review.get_due': return success(await lib.dueFlashcards(Date.now(), { spaceId: sid }));
    case 'review.list_flashcards': return success(await lib.listFlashcards({ spaceId: sid }));
    case 'review.create_flashcard': return success(await lib.createFlashcard({ spaceId: sid, front: a.front, back: a.back }));
    case 'exam.list_plans': return success((await lib.listExamPlans()).filter(p => p.spaceIds.every(scoped)).map(({ id, title, date }) => ({ id, title, date })));
    case 'exam.get_plan': return success(exam);
    case 'exam.get_overview': return success(await lib.getExamPracticeOverview(a.examPlanId));
    case 'exam.generate_outline':
      if (legacyOutline && exam) return legacyOutline(exam);
      return success(await lib.generateExamSheet(a.examPlanId, 'outline', { signal: opts.signal }));
    case 'exam.create_questions': {
      const count = args.count as number | undefined;
      if (count !== undefined && (count < 1 || count > 20)) return invalid('count');
      return success(await lib.generateExamQuestions(a.examPlanId, { count, signal: opts.signal }));
    }
    case 'exam.get_drill': return success(await lib.getExamDrillQueue(a.examPlanId));
    case 'exam.create_plan': {
      const plan = await lib.createExamPlan({ title: a.title, date: a.date, spaceIds: args.spaceIds as string[], kind: a.kind as ExamPlan['kind'] });
      return openCreated(plan, 'exam', { examPlanId: plan.id });
    }
    case 'exam.update_plan': {
      const { examPlanId, ...patch } = args;
      return success(await lib.updateExamPlan(String(examPlanId), patch));
    }
    case 'plan.list_tasks': return success(await lib.listStudyTasks(sid));
    case 'plan.create_task': return success(await lib.createStudyTask({ spaceId: sid, title: a.title, dueDate: a.dueDate, sourceType: 'ai' }));
    case 'plan.update_task': {
      if (!a.title && !a.dueDate) return invalid('title/dueDate');
      return success(await lib.updateStudyTask(a.taskId, { ...(a.title ? { title: a.title } : {}), ...(a.dueDate ? { dueDate: a.dueDate } : {}) }));
    }
    case 'plan.cancel_task': return await lib.deleteStudyTask(a.taskId) ? success({ id: a.taskId, spaceId: sid }) : missing();
    case 'english.list_coach_sessions': return success((await lib.listEnglishCoachSessions()).map(({ id, title }) => ({ id, title })));
    case 'english.handoff_to_coach': {
      const detail = await lib.createEnglishCoachSession({ title: a.title, mode: 'listening', material: { title: a.title, blocks: [{ type: 'p', text: a.text }] } });
      return openCreated({ id: detail.session.id }, 'english_coach', { sessionId: detail.session.id });
    }
    case 'library.import': {
      const article = await lib.importText(a.text, a.title, { readingNamespace: 'reading' });
      return success({ id: article.id, title: article.title });
    }
    case 'library.open_browser':
      if (!page.availablePageActions?.includes('study_browser')) return fail('not_supported', '当前页面未提供受控浏览器');
      return effectResult({ type: 'open_panel', target: 'study_browser', waitFor: 'target_visible', stepLabel: label }, opts);
    case 'bookshelf.import_url': {
      const settings = await lib.getBookshelfSettings();
      if (!settings.enabled || !settings.sources.includes(a.url)) return denied();
      const row = await (await import('./bookshelf')).importBookshelfUrl(a.url, opts.signal);
      return row ? success(row) : fail('not_found', '未新增，可能已重复、达到上限或无法读取');
    }
    case 'bookshelf.discover': return success((await lib.getBookshelfSettings()).sources);
    case 'bookshelf.remove': {
      const article = await lib.getArticle(a.articleId);
      if (!article?.dailyPush || article.spaceId || article.readingNamespace !== 'reading') return denied();
      opts.signal?.throwIfAborted();
      await lib.deleteArticle(article.id);
      return await lib.getArticle(article.id) ? fail('execution_failed', '未移除') : success({ id: article.id });
    }
    case 'library.list_articles': return success((await lib.listReadingArticles('reading')).map(({ id, title }) => ({ id, title })));
    case 'footprints.list_inquiries':
    case 'footprints.search': return success((await lib.listInquiries({ spaceId: sid })).filter(i => !a.query || i.text.includes(a.query)).slice(0, 20).map(({ id, text }) => ({ id, text })));
    case 'dictionary.lookup': return success(await lib.lookup(a.word));
    case 'dictionary.list_wordbooks': return success(await lib.listVocabBooks());
    case 'settings.get_status': return success({ memoryEnabled: lib.isMemoryEnabled() });
    case 'bookshelf.get_daily': return success(await lib.getBookshelfDaily());
    case 'bookshelf.refresh': return success(await lib.refreshBookshelf({ force: true, signal: opts.signal }));
    case 'bookshelf.get_settings': return success(await lib.getBookshelfSettings());
    case 'bookshelf.set_settings': return success(await lib.setBookshelfSettings({ enabled: args.enabled as boolean, sources: args.sources as string[], dailyLimit: args.dailyLimit as number }));
    default:
      if (name.startsWith('memory.') || name === 'footprints.list_memories') return (await import('./memory')).memoryTool(name, a, allowed);
      return fail('not_supported', '当前没有这个接口');
  }
}
