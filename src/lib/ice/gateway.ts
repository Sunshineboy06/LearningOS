import type { IceExecutionOptions, IceToolCall, IceToolResult, IceUiEffect, ExamPlan } from '../types';
import { snapshot, getHandler, getIcePageContext, setIcePageContext } from './context';
import { capability, fail, listIceCapabilities, navigation, searchIceCapabilities } from './manifest';
import { chooseDocumentFormat, documentSkillFullPrompt, getDocumentSkill, getSessionDocumentFormats, listDocumentSkills } from './document-skills';
import { IceRuntime, toolProgressFor } from './runtime';
import { runBrowserCapability } from './browser';

export const success = (data: unknown): IceToolResult => data == null ? fail('not_found', '未找到目标') : { ok: true, data };
const denied = () => fail('denied', '目标不属于当前授权范围');
const invalid = (key: string) => fail('invalid_input', '请检查 ' + key, [key]);
const missing = () => fail('not_found', '目标不存在或已移除');
const dateValid = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
function normalizeRelativeDate(value: string): string {
  const offsets: Record<string, number> = { 今天: 0, 今日: 0, 明天: 1, 明日: 1, 后天: 2, 大后天: 3 };
  const offset = offsets[value.trim()];
  if (offset === undefined) return value.trim();
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
const identifier = (s: string) => /^[\p{L}\p{N}_.-]{1,160}$/u.test(s) && s !== '.' && s !== '..';
const QUERY_CONCURRENCY = 4;

/** Runs async work with bounded concurrency while preserving input order. */
export async function mapLimited<T, R>(items: readonly T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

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
    const expectedMap: Record<string, string> = {
      article: 'reader',
      english_coach: 'coach',
      exams: 'exam',
      notifications: 'ice',
      ice_appearance: 'ice',
      convert: 'import',
      privacy: 'settings'
    };
    const expected = expectedMap[effect.target ?? ''] ?? effect.target;
    if (!page?.route || !page.route.startsWith('/') && !page.route.startsWith('#/') || (page.page !== expected && !(expected === 'coach' && page.page === 'english'))) return fail('effect_failed', '未到达目标页面');
    for (const key of ['spaceId', 'lessonId', 'articleId', 'examPlanId'] as const) {
      if (effect.params?.[key] && page[key] !== effect.params[key]) return fail('effect_failed', '实际页面与目标不符');
    }
  } else if (effect.waitFor === 'target_visible' && !receipt.visible) return fail('effect_failed', '目标不可见');
  if (!auth && receipt.context) {
    setIcePageContext(receipt.context);
    opts.context = getIcePageContext();
  }
  const choice =
    auth && typeof receipt.choice === 'string' && /^[a-z][a-z0-9_-]{0,23}$/.test(receipt.choice)
      ? receipt.choice
      : undefined;
  return {
    ok: true, data: {
      ok: true, visible: receipt.visible, approved: receipt.approved, scope: receipt.scope,
      ...(choice ? { choice } : {}),
      ...(receipt.context ? { context: snapshot(receipt.context) } : {})
    }, effects: [effect]
  };
}

// The caller may supply an explicit narrower scope. Omitting it means the whole Learning OS
// sandbox, so Ice can read and modify any course the user asks about; explicit [] still denies.
export function scopeOptions(opts: IceExecutionOptions) {
  const context = opts.context ? snapshot(opts.context) : getIcePageContext();
  return { ...opts, context, allowedSpaceIds: opts.allowedSpaceIds?.slice() };
}
export async function executeIceTool(call: IceToolCall, opts: IceExecutionOptions = {}): Promise<IceToolResult> {
  const bound = scopeOptions(opts);
  call = structuredClone(call);
  return new IceRuntime(bound).dispatch(call, c => adapt(c, bound));
}

export async function adapt(call: IceToolCall, opts: IceExecutionOptions, input = '', legacyOutline?: (plan: ExamPlan) => Promise<IceToolResult>): Promise<IceToolResult> {
  const { name, args } = call;
  const a = args as Record<string, string>;
  if (args.markdown !== undefined || args.html !== undefined || args.content !== undefined) {
    const { diagramFenceIssues } = await import('../ai-review');
    for (const key of ['markdown', 'html', 'content'] as const) {
      const value = (args as Record<string, unknown>)[key];
      if (typeof value !== 'string') continue;
      const issues = diagramFenceIssues(value);
      if (issues.length) return fail('invalid_input', `图示校验失败：${issues.join('；')}。请修正图示 JSON 后重试。`, [key]);
    }
  }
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
  if (name.startsWith('browser.')) return runBrowserCapability(name, args, opts.signal);
  if (name.startsWith('background.')) {
    const { runBackgroundCapability } = await import('./background');
    return runBackgroundCapability(name, args);
  }
  if (name === 'ice.current_context') {
    const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    const roleFilter = typeof args.role === 'string' ? args.role.trim().toLowerCase() : '';
    const rawLimit = typeof args.limit === 'number' ? args.limit : undefined;
    if (rawLimit !== undefined && (!Number.isSafeInteger(rawLimit) || rawLimit < 1 || rawLimit > 350)) {
      return invalid('limit');
    }
    if (!query && !roleFilter && rawLimit === undefined) return success(page);
    const allControls = page.controls ?? [];
    const tokens = query ? query.split(/\s+/).filter(Boolean) : [];
    const matched = allControls.filter((control) => {
      if (roleFilter && control.role.toLowerCase() !== roleFilter) return false;
      if (!tokens.length) return true;
      const hay = [
        control.label,
        control.hint ?? '',
        control.state ?? '',
        control.role,
        ...(control.options ?? [])
      ].join(' ').toLowerCase();
      return tokens.every((token) => hay.includes(token));
    });
    const sliced = rawLimit !== undefined ? matched.slice(0, rawLimit) : matched;
    return success({
      ...page,
      controls: sliced,
      totalControls: allControls.length,
      matchedControls: matched.length,
      controlsFiltered: true
    });
  }
  if (name === 'ice.current_input') return success(input);
  if (name === 'ice.list_capabilities') return success(listIceCapabilities().map(c => ({ name: c.name, title: c.title })));
  if (name === 'ice.search_capabilities') {
    const query = typeof args.query === 'string' ? args.query : '';
    return success(searchIceCapabilities(query).slice(0, 12).map(c => ({
      name: c.name, title: c.title, description: c.description, readOnly: c.readOnly, inputSchema: c.inputSchema
    })));
  }
  if (name === 'ice.list_skills') {
    return success(listDocumentSkills().map(({ id, title, triggers, defaultFormat, outline }) => ({ id, title, triggers, defaultFormat, outline })));
  }
  if (name === 'ice.read_skill') {
    const skill = getDocumentSkill(typeof args.id === 'string' ? args.id : '');
    if (!skill) return fail('not_found', '没有这个文档技能，可调用的 id 见 ice.list_skills', ['id']);
    const sessionFormats = getSessionDocumentFormats(opts.sessionId);
    return success({ ...skill, prompt: documentSkillFullPrompt(skill, sessionFormats ?? chooseDocumentFormat('', skill)) });
  }
  if (name.startsWith('ui.')) {
    if (name === 'ui.toast') {
      return effectResult({ type: 'toast', params: args, stepLabel: label, waitFor: 'none' }, opts);
    }
    const effectTypes: Record<string, IceUiEffect['type']> = {
      'ui.focus': 'focus',
      'ui.highlight': 'highlight',
      'ui.scroll': 'scroll',
      'ui.open_panel': 'open_panel',
      'ui.click': 'open_panel',
      'ui.fill': 'fill'
    };
    const effectType = effectTypes[name];
    if (!effectType) return fail('not_supported', '当前没有这个界面动作');
    if (!identifier(a.target) || !page.availablePageActions?.includes(a.target)) return missing();
    return effectResult({
      type: effectType,
      target: a.target,
      params: args,
      stepLabel: label,
      waitFor: 'target_visible'
    }, opts);
  }
  if (name === 'notes.save_web_excerpt') {
    const excerpt = opts.webExcerpt && { ...opts.webExcerpt };
    if (!excerpt) return fail('not_supported', '尚未提供受控网页摘录');
    if (!opts.sessionId || opts.sessionId !== excerpt.sessionId || (opts.allowedSpaceIds && !opts.allowedSpaceIds.includes(excerpt.spaceId))) return denied();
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
  if (name.startsWith('files.')) {
    const progress = toolProgressFor(call);
    return (await import('./files')).fileTool(name, args, progress ? { ...opts, onProgress: progress } : opts);
  }
  if (name === 'deps.install') return (await import('./deps')).dependencyTool(args, opts);
  const resolveSpaceByName = async (rawName?: string): Promise<{ id: string; name: string } | undefined> => {
    const clean = rawName?.trim();
    if (!clean) return undefined;
    const spaces = await lib.listSpaces();
    return spaces.find((s) => s.name === clean)
      ?? spaces.find((s) => s.name.includes(clean) || clean.includes(s.name));
  };
  let sid = a.spaceId;
  if (target === 'space') {
    const requestedId = typeof a.spaceId === 'string' ? a.spaceId.trim() : '';
    const requestedName = typeof a.courseName === 'string' ? a.courseName.trim() : '';
    if (!requestedId && !requestedName) return fail('invalid_input', '请指定课程（spaceId 或 courseName）', ['spaceId', 'courseName']);
    let space: { id: string; name: string } | undefined = requestedId ? await lib.getSpace(requestedId) : undefined;
    if (!space) space = await resolveSpaceByName(requestedName || requestedId);
    if (!space && requestedId && requestedName) space = await resolveSpaceByName(requestedId);
    if (!space) return missing();
    a.spaceId = space.id;
    delete a.courseName;
    sid = a.spaceId;
  }
  const restricted = opts.allowedSpaceIds !== undefined;
  const allowed = opts.allowedSpaceIds ?? [];
  if (restricted && !allowed.length && (name === 'exam.create_plan' || name === 'exam.update_plan' || name === 'courses.create')) return denied();
  const scoped = (id: string) => !restricted || allowed.includes(id);
  if (sid) {
    const space = await lib.getSpace(sid, { includeDeleted: name === 'courses.restore' });
    if (!space) return missing();
  }
  if (sid && !scoped(sid) && !target) return denied();
  const lesson = a.lessonId ? await lib.getLesson(a.lessonId) : undefined;
  if (a.lessonId && !lesson) return missing();
  if (lesson && ((sid && lesson.spaceId !== sid) || (!target && !scoped(lesson.spaceId)))) return denied();
  const exam = a.examPlanId ? await lib.getExamPlan(a.examPlanId) : undefined;
  if (a.examPlanId && !exam) return missing();
  if (exam && !target && (!exam.spaceIds.length || !exam.spaceIds.every(scoped))) return denied();
  const flashcard = a.flashcardId ? await lib.getFlashcard(a.flashcardId) : undefined;
  if (a.flashcardId && !flashcard) return missing();
  if (flashcard?.spaceId && !scoped(flashcard.spaceId)) return denied();
  const articleId = a.articleId;
  const article = articleId ? await lib.getArticle(articleId) : undefined;
  if (articleId && !article) return missing();
  if (article?.spaceId && !scoped(article.spaceId)) return denied();
  if (target) {
    if (a.sessionId && !await lib.getEnglishCoachSession(a.sessionId)) return missing();
    if (Object.values(a).some(v => !identifier(v)) && !(target === 'search' && !/[/:?#\\]/.test(a.query))) return invalid('target');
    return navigate(target, args);
  }
  if (name === 'exam.create_plan' || name === 'exam.update_plan') {
    if (a.date !== undefined) {
      a.date = normalizeRelativeDate(a.date);
      if (!dateValid(a.date)) return invalid('date');
    }
    const ids = args.spaceIds as string[] | undefined;
    if (ids) {
      if (!ids.length || new Set(ids).size !== ids.length) return invalid('spaceIds');
      for (const id of ids) if (!await lib.getSpace(id)) return missing();
      if (!ids.every(scoped)) return denied();
    }
    if (a.title !== undefined && !a.title.trim()) return invalid('title');
    if (exam && Object.keys(args).length === 1) return invalid('title/date/spaceIds/kind');
  }
  if (a.dueDate !== undefined) {
    a.dueDate = normalizeRelativeDate(a.dueDate);
    if (!dateValid(a.dueDate)) return invalid('dueDate');
  }
  const note = a.noteId ? await lib.getNote(a.noteId) : undefined;
  if (a.noteId && !note) return missing();
  if (note && sid && note.spaceId !== sid) return denied();
  const targetSpaceFor = async (): Promise<string | IceToolResult> => {
    let target = sid;
    if (!target && a.courseName?.trim()) {
      const found = await resolveSpaceByName(a.courseName);
      if (!found) return missing();
      target = found.id;
    }
    if (!target && page.spaceId) target = page.spaceId;
    if (!target) return fail('invalid_input', '请指定课程（spaceId 或 courseName）', ['spaceId', 'courseName']);
    if (!scoped(target)) return denied();
    if (!await lib.getSpace(target)) return missing();
    return target;
  };
  const taskSummary = (task: import('../types').StudyTask) => ({
    id: task.id, spaceId: task.spaceId, title: task.title,
    ...(task.dueDate ? { dueDate: task.dueDate } : {}), status: task.status
  });
  const findScopedTask = async (taskId: string, spaceId?: string): Promise<import('../types').StudyTask | undefined> => {
    if (spaceId) {
      if (!scoped(spaceId)) return undefined;
      return (await lib.listStudyTasks(spaceId)).find((task) => task.id === taskId);
    }
    for (const space of (await lib.listSpaces()).filter((s) => scoped(s.id))) {
      const found = (await lib.listStudyTasks(space.id)).find((task) => task.id === taskId);
      if (found) return found;
    }
    return undefined;
  };
  const guarded = async (run: () => Promise<IceToolResult>): Promise<IceToolResult> => {
    try {
      return await run();
    } catch (error) {
      const reason = error instanceof Error ? error.message : '';
      return fail('invalid_input', reason && reason.length <= 120 ? reason : '操作未完成');
    }
  };
  const articleText = async (target: { id: string; rawMarkdown?: string; blocks: { text: string }[]; }): Promise<string> => {
    if ((target.rawMarkdown ?? '').trim()) return target.rawMarkdown!;
    const blocks = target.blocks.map((block) => block.text).join('\n\n').trim();
    if (blocks) return blocks;
    const pages = await lib.getArticlePages(target.id).catch(() => []);
    return pages.map((page) => (page.text ?? '').trim()).filter(Boolean).join('\n\n');
  };
  if (capability(name)?.effects.includes('request_authorization')) {
    const receipt = await effectResult({ type: 'request_authorization', target: name, stepLabel: label, params: args }, opts);
    if (!receipt.ok) return receipt;
  }
  opts.signal?.throwIfAborted();
  switch (name) {
    case 'courses.list': return success((await lib.listSpaces()).map(({ id, name }) => ({ id, name })));
    case 'courses.create': {
      const space = await lib.createSpace({
        name: a.name,
        category: a.category as import('../types').SpaceCategory | undefined,
        description: a.description
      });
      return success({ id: space.id, name: space.name, category: space.category, description: space.description });
    }
    case 'courses.update': {
      if (a.name === undefined && a.category === undefined && a.description === undefined && args.isFavorite === undefined) {
        return invalid('name/category/description/isFavorite');
      }
      const updated = await lib.updateSpace(sid, {
        ...(a.name !== undefined ? { name: a.name } : {}),
        ...(a.category !== undefined ? { category: a.category as import('../types').SpaceCategory } : {}),
        ...(a.description !== undefined ? { description: a.description } : {}),
        ...(args.isFavorite !== undefined ? { isFavorite: args.isFavorite as boolean } : {})
      });
      return updated ? success({ id: updated.id, name: updated.name, category: updated.category, description: updated.description, isFavorite: updated.isFavorite }) : missing();
    }
    case 'courses.delete': {
      const removed = await lib.deleteSpace(sid);
      return removed ? success({ id: sid, deleted: true }) : missing();
    }
    case 'courses.restore': {
      const restored = await lib.restoreSpace(sid);
      return restored ? success({ id: restored.id, name: restored.name }) : missing();
    }
    case 'courses.get_overview': {
      const target = await targetSpaceFor();
      return typeof target === 'string' ? success(await lib.getSpaceStats(target)) : target;
    }
    case 'courses.list_lessons': {
      const target = await targetSpaceFor();
      return typeof target === 'string'
        ? success((await lib.listLessons(target)).map(({ id, index, title }) => ({ id, index, title })))
        : target;
    }
    case 'courses.list_materials': {
      const target = await targetSpaceFor();
      return typeof target === 'string'
        ? success((await lib.listArticles({ spaceId: target })).map(({ id, title, kind, pageCount, studyStatus, sourceType, rawMarkdown, rawHtml }) => ({
            id, title, kind, ...(pageCount !== undefined ? { pageCount } : {}), studyStatus, sourceType,
            readable: true, format: rawMarkdown ? 'markdown' : rawHtml ? 'html' : kind
          })))
        : target;
    }
    case 'courses.resolve': {
      const found = await resolveSpaceByName(a.name);
      const matches = found && scoped(found.id) ? [found] : (await lib.listSpaces()).filter((s) => scoped(s.id) && (s.name.includes(a.name.trim()) || a.name.trim().includes(s.name))).slice(0, 8);
      return success({ matches });
    }
    case 'lessons.create': {
      const target = await targetSpaceFor();
      if (typeof target !== 'string') return target;
      const created = await lib.createLesson({ spaceId: target, title: a.title, ...(a.date ? { date: a.date } : {}) });
      return success({ id: created.id, spaceId: created.spaceId, title: created.title, date: created.date });
    }
    case 'lessons.update': {
      if (a.title === undefined && a.date === undefined && a.status === undefined && a.notesMarkdown === undefined && a.draftMarkdown === undefined) {
        return invalid('title/date/status/notesMarkdown/draftMarkdown');
      }
      const updated = await lib.updateLesson(a.lessonId, {
        ...(a.title !== undefined ? { title: a.title } : {}),
        ...(a.date !== undefined ? { date: a.date } : {}),
        ...(a.status !== undefined ? { status: a.status as import('../types').LessonStatus } : {}),
        ...(a.notesMarkdown !== undefined ? { notesMarkdown: a.notesMarkdown } : {}),
        ...(a.draftMarkdown !== undefined ? { draftMarkdown: a.draftMarkdown } : {})
      });
      return updated ? success({ id: updated.id, title: updated.title, date: updated.date, status: updated.status }) : missing();
    }
    case 'lessons.confirm_notes': {
      const confirmed = await lib.confirmLessonNotes(a.lessonId, a.markdown);
      return success({ id: confirmed.id, title: confirmed.title, notesMarkdown: confirmed.notesMarkdown });
    }
    case 'lessons.delete': {
      await lib.deleteLesson(a.lessonId);
      return success({ id: a.lessonId, deleted: true });
    }
    case 'lessons.get': return success(lesson);
    case 'lessons.get_notes': return success(lesson?.notesMarkdown);
    case 'lessons.list_marks': return success(await lib.listLessonMarks({ lessonId: a.lessonId }));
    case 'notes.search': return success((await lib.listNotes({ ...(sid ? { spaceId: sid } : {}), query: a.query })).slice(0, 20).map(({ id, title, spaceId, updatedAt, markdown }) => ({
      id, title, ...(spaceId ? { spaceId } : {}), updatedAt, excerpt: markdown.slice(0, 120)
    })));
    case 'notes.get': return success(note);
    case 'study.save': {
      const pick = (keys: string[]) => {
        const out: Record<string, unknown> = {};
        for (const key of keys) if (args[key] !== undefined) out[key] = args[key];
        return out;
      };
      const annotate = (result: IceToolResult, savedTo: string, summary: string, extra?: IceToolResult): IceToolResult => {
        if (!result.ok) return result;
        const base = result.data && typeof result.data === 'object' && !Array.isArray(result.data)
          ? { ...(result.data as Record<string, unknown>) }
          : { value: result.data };
        const effects = [...(result.effects ?? []), ...(extra?.ok ? extra.effects ?? [] : [])];
        return {
          ...result,
          data: {
            ...base, savedTo,
            ...(extra?.ok ? { document: extra.data && typeof extra.data === 'object' ? { savedTo: 'library', ...(extra.data as Record<string, unknown>) } : extra.data } : {})
          },
          ...(result.summary ? {} : { summary }),
          ...(effects.length ? { effects } : {})
        };
      };
      const requested = typeof a.target === 'string' ? a.target.trim().toLowerCase() : 'auto';
      let chosen: 'library' | 'notes' | 'wrongs' | 'exam';
      if (['library', '资料库', '课程资料'].includes(requested)) chosen = 'library';
      else if (['notes', 'note', 'knowledge', '知识库', '笔记'].includes(requested)) chosen = 'notes';
      else if (['wrongs', 'wrong', '错题', '错题本'].includes(requested)) chosen = 'wrongs';
      else if (['exam', 'outline', '考点', '考试'].includes(requested)) chosen = 'exam';
      else if (requested === 'auto' || !requested) {
        if (a.prompt !== undefined || a.wrongAnswer !== undefined || a.errorReason !== undefined) chosen = 'wrongs';
        else if (page.page === 'footprints' && (page.tab === 'notes' || page.tab === 'knowledge')) chosen = 'notes';
        else chosen = 'library';
      } else {
        return fail('invalid_input', 'target 只能是 auto、library、notes、wrongs 或 exam', ['target']);
      }
      if (chosen === 'wrongs') {
        let documentResult: IceToolResult | undefined;
        if (a.markdown !== undefined || a.html !== undefined || a.workspacePath !== undefined) {
          documentResult = await adapt({
            name: 'library.save_markdown',
            args: pick(['title', 'markdown', 'html', 'workspacePath', 'format', 'spaceId', 'courseName', 'source', 'open'])
          }, opts);
          if (!documentResult.ok) return documentResult;
        }
        const saved = await adapt({
          name: 'wrongs.add',
          args: pick(['spaceId', 'courseName', 'prompt', 'answer', 'questionId', 'type', 'options', 'explanation',
            'wrongAnswer', 'errorReason', 'note', 'knowledgePointId', 'articleId', 'difficulty'])
        }, opts);
        if (!saved.ok) return saved;
        return annotate(saved, 'wrongs', documentResult?.ok ? '已保存到错题本，整理文档已保存到资料库' : '已保存到错题本', documentResult);
      }
      if (chosen === 'notes') {
        if (a.noteId) {
          if (!a.markdown?.trim()) return invalid('markdown');
          const updated = await adapt({
            name: 'notes.update',
            args: pick(['noteId', 'markdown', 'spaceId', 'title', 'overwrite'])
          }, opts);
          return annotate(updated, 'notes', '已更新知识库笔记');
        }
        if (!a.title?.trim() || !a.markdown?.trim()) {
          return fail('invalid_input', '保存到知识库需要 title 和 markdown', [!a.title?.trim() ? 'title' : 'markdown']);
        }
        const created = await adapt({
          name: 'notes.create',
          args: pick(['title', 'markdown', 'spaceId', 'courseName', 'lessonId'])
        }, opts);
        return annotate(created, 'notes', '已保存到知识库');
      }
      if (chosen === 'exam') {
        const examPlanId = String(a.examPlanId ?? page.examPlanId ?? '').trim();
        if (!examPlanId) return fail('invalid_input', '保存考点需要 examPlanId', ['examPlanId']);
        if (!a.markdown?.trim()) return invalid('markdown');
        const saved = await adapt({
          name: 'exam.save_outline',
          args: { examPlanId, markdown: a.markdown, ...(a.courseName ? { courseName: a.courseName } : {}) }
        }, opts);
        return annotate(saved, 'exam', '已保存考点梳理');
      }
      if (!a.markdown && !a.html && !a.workspacePath) {
        return fail('invalid_input', '保存资料需要 markdown、html 或 workspacePath', ['markdown']);
      }
      const saved = await adapt({
        name: 'library.save_markdown',
        args: pick(['title', 'markdown', 'html', 'workspacePath', 'format', 'spaceId', 'courseName', 'source', 'open'])
      }, opts);
      return annotate(saved, 'library', '已保存到资料库');
    }
    case 'study.undo': {
      const restored = await (await import('./snapshots')).undoSnapshot(a.undoToken);
      if (!restored) return fail('not_found', '撤销凭证无效或已使用');
      return success({
        ...restored, restored: true,
        url: restored.target === 'note'
          ? `#/footprints/notes/${encodeURIComponent(restored.id)}`
          : `#/read/${encodeURIComponent(restored.id)}`
      });
    }
    case 'notes.create': {
      let targetSpace = sid;
      if (!targetSpace && page.spaceId && scoped(page.spaceId)) targetSpace = page.spaceId;
      if (!targetSpace && a.courseName) {
        const found = await resolveSpaceByName(a.courseName);
        if (!found) return missing();
        if (!scoped(found.id)) return denied();
        targetSpace = found.id;
      }
      const created = await lib.createNote({
        layer: 'knowledge', title: a.title, markdown: a.markdown,
        ...(targetSpace ? { spaceId: targetSpace } : {}),
        ...(lesson?.id ? { lessonId: lesson.id } : {})
      });
      return success({ id: created.id, title: created.title, ...(created.spaceId ? { spaceId: created.spaceId } : {}), url: `#/footprints/notes/${encodeURIComponent(created.id)}` });
    }
    case 'notes.append': {
      const updated = await lib.saveNote(a.noteId, { markdown: `${note!.markdown.trimEnd()}\n\n${a.markdown}` });
      return success({ id: updated!.id, title: updated!.title, chars: updated!.markdown.length, url: `#/footprints/notes/${encodeURIComponent(updated!.id)}` });
    }
    case 'notes.delete': {
      await lib.deleteNote(a.noteId);
      return success({ id: a.noteId, deleted: true });
    }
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
    case 'notes.update': {
      const before = note!;
      const contentChanged = a.markdown !== before.markdown;
      if (contentChanged && before.markdown.trim() && args.overwrite !== true) {
        return fail('conflict', '将覆盖已有笔记正文，请传 overwrite: true 确认；旧版本会保留供撤销', ['overwrite']);
      }
      const undoToken = contentChanged ? await (await import('./snapshots')).saveNoteSnapshot(before) : undefined;
      const updated = await lib.saveNote(a.noteId, { markdown: a.markdown, title: a.title ?? note!.title });
      return {
        ok: true,
        data: {
          id: updated!.id, title: updated!.title, chars: updated!.markdown.length, url: `#/footprints/notes/${encodeURIComponent(updated!.id)}`,
          ...(undoToken ? { undoToken } : {})
        },
        ...(undoToken ? { undoToken } : {})
      };
    }
    case 'review.get_due': {
      const cards = await lib.dueFlashcards(Date.now(), sid ? { spaceId: sid } : {});
      return success(cards.filter((card) => !restricted || !card.spaceId || scoped(card.spaceId)));
    }
    case 'review.list_flashcards': {
      const cards = await lib.listFlashcards(sid ? { spaceId: sid } : {});
      return success(cards.filter((card) => !restricted || !card.spaceId || scoped(card.spaceId)));
    }
    case 'review.create_flashcard': {
      const target = await targetSpaceFor();
      if (typeof target !== 'string') return target;
      return success(await lib.createFlashcard({ spaceId: target, front: a.front, back: a.back }));
    }
    case 'review.update_flashcard': {
      if (a.front === undefined && a.back === undefined) return invalid('front/back');
      if (a.front !== undefined && !a.front.trim()) return invalid('front');
      if (a.back !== undefined && !a.back.trim()) return invalid('back');
      const updated = await lib.updateFlashcard(a.flashcardId, {
        ...(a.front !== undefined ? { front: a.front } : {}),
        ...(a.back !== undefined ? { back: a.back } : {})
      });
      return updated ? success({ id: updated.id, front: updated.front, back: updated.back }) : missing();
    }
    case 'review.delete_flashcard': {
      await lib.deleteFlashcard(a.flashcardId);
      return success({ id: a.flashcardId, deleted: true });
    }
    case 'exam.list_plans': return success((await lib.listExamPlans()).filter(p => p.spaceIds.every(scoped)).map(({ id, title, date }) => ({ id, title, date })));
    case 'exam.get_plan': return success(exam);
    case 'exam.get_overview': return success(await lib.getExamPracticeOverview(a.examPlanId));
    case 'exam.generate_outline': {
      if (typeof a.markdown === 'string' && a.markdown.trim()) {
        if (!exam) return missing();
        let targetSpaceId: string | undefined;
        if (a.courseName) {
          const found = await resolveSpaceByName(a.courseName);
          if (!found) return missing();
          if (!scoped(found.id)) return denied();
          targetSpaceId = found.id;
        }
        const sheet = await lib.saveOutlineMarkdown(exam.id, a.markdown, { ...(targetSpaceId ? { targetSpaceId } : {}) });
        return success({ id: sheet.id, title: sheet.title, label: '考点梳理', origin: sheet.origin, synced: Boolean(targetSpaceId ?? (exam.spaceIds.length === 1 ? exam.spaceIds[0] : '')) });
      }
      if (legacyOutline && exam) return legacyOutline(exam);
      if (!exam) return missing();
      const instruction = typeof a.instruction === 'string' ? a.instruction.trim() : '';
      const requestedBaseId = typeof a.outlineId === 'string' ? a.outlineId.trim() : '';
      if (instruction || requestedBaseId) {
        const versions = (await lib.listExamSheets(exam.id)).filter(s => s.kind === 'outline');
        const base = requestedBaseId ? versions.find(s => s.id === requestedBaseId) : versions[0];
        if (requestedBaseId && !base) return missing();
        if (instruction) {
          const sheet = await lib.generateExamSheet(exam.id, 'outline', {
            signal: opts.signal,
            revision: {
              request: input || instruction,
              brief: instruction,
              ...(base ? { baseId: base.id } : {}),
              planUpdatedAt: exam.updatedAt
            }
          });
          return success({ id: sheet.id, title: sheet.title, label: '考点梳理', origin: sheet.origin });
        }
      }
      const sheet = await lib.generateExamSheet(exam.id, 'outline', { signal: opts.signal });
      return success({ id: sheet.id, title: sheet.title, label: '考点梳理', origin: sheet.origin });
    }
    case 'exam.save_outline': {
      if (!exam) return missing();
      let targetSpaceId: string | undefined;
      if (a.courseName) {
        const found = await resolveSpaceByName(a.courseName);
        if (!found) return missing();
        if (!scoped(found.id)) return denied();
        targetSpaceId = found.id;
      }
      const sheet = await lib.saveOutlineMarkdown(exam.id, a.markdown, { ...(targetSpaceId ? { targetSpaceId } : {}) });
      return success({ id: sheet.id, title: sheet.title, label: '考点梳理', origin: sheet.origin, url: `#/exam/${encodeURIComponent(exam.id)}` });
    }
    case 'wrongs.add': {
      let targetSpace: string | undefined = sid;
      if (!targetSpace && a.courseName) {
        const found = await resolveSpaceByName(a.courseName);
        if (!found) return missing();
        if (!scoped(found.id)) return denied();
        targetSpace = found.id;
      }
      if (!targetSpace && page.spaceId) targetSpace = page.spaceId;
      if (!targetSpace) return fail('invalid_input', '请指定错题所属课程（spaceId 或 courseName）', ['spaceId', 'courseName']);
      if (!scoped(targetSpace)) return denied();
      if (!await lib.getSpace(targetSpace)) return missing();
      const wrongSpace = targetSpace;
      try {
        const saved = await lib.addWrongQuestion({
          spaceId: wrongSpace,
          prompt: a.prompt,
          answer: a.answer ?? '',
          ...(a.questionId ? { questionId: a.questionId } : {}),
          ...(a.type ? { type: a.type as import('../types').BankQuestionType } : {}),
          ...(Array.isArray(args.options) ? { options: args.options as string[] } : {}),
          ...(a.explanation ? { explanation: a.explanation } : {}),
          ...(a.wrongAnswer ? { wrongAnswer: a.wrongAnswer } : {}),
          ...(a.errorReason ? { errorReason: a.errorReason } : {}),
          ...(a.note ? { note: a.note } : {}),
          ...(a.knowledgePointId ? { knowledgePointId: a.knowledgePointId } : {}),
          ...(a.articleId ? { articleId: a.articleId } : {}),
          ...(args.difficulty !== undefined ? { difficulty: args.difficulty as 1 | 2 | 3 | 4 | 5 } : {})
        });
        return success({ id: saved.wrong.id, questionId: saved.question.id, created: saved.created, spaceId: wrongSpace, title: a.prompt.slice(0, 60) });
      } catch (err) {
        return fail('invalid_input', err instanceof Error ? err.message : '错题保存失败');
      }
    }
    case 'wrongs.list': {
      let targetSpace = sid;
      if (!targetSpace && a.courseName) {
        const found = await resolveSpaceByName(a.courseName);
        if (!found) return missing();
        if (!scoped(found.id)) return denied();
        targetSpace = found.id;
      }
      const rows = await lib.listWrongQuestions(targetSpace, a.status as import('../types').WrongQuestionStatus | undefined);
      return success(rows.filter((w) => scoped(w.spaceId)).slice(0, 100).map((w) => ({
        id: w.id, spaceId: w.spaceId, status: w.status, prompt: w.questionSnapshot?.prompt ?? '', answer: w.correctAnswer ?? w.questionSnapshot?.answer ?? '',
        wrongAnswer: w.lastWrongAnswer, errorReason: w.errorReason, note: w.note, wrongCount: w.wrongCount, updatedAt: w.updatedAt
      })));
    }
    case 'wrongs.resolve': {
      const updated = await lib.resolveWrongQuestion(a.wrongId);
      return updated ? success({ id: updated.id, status: updated.status }) : missing();
    }
    case 'wrongs.delete': {
      const removed = await lib.deleteWrongQuestion(a.wrongId);
      return removed ? success({ id: a.wrongId, deleted: true }) : missing();
    }
    case 'knowledge.create_point': {
      let targetSpace: string | undefined = sid;
      if (!targetSpace && a.courseName) {
        const found = await resolveSpaceByName(a.courseName);
        if (!found) return missing();
        if (!scoped(found.id)) return denied();
        targetSpace = found.id;
      }
      if (!targetSpace && page.spaceId) targetSpace = page.spaceId;
      if (!targetSpace) return fail('invalid_input', '请指定课程（spaceId 或 courseName）', ['spaceId', 'courseName']);
      if (!scoped(targetSpace)) return denied();
      const point = await lib.createKnowledgePoint({ spaceId: targetSpace, name: a.name, description: a.description });
      return success({ id: point.id, name: point.name, spaceId: point.spaceId });
    }
    case 'knowledge.update_point': {
      if (a.name === undefined && a.description === undefined) return invalid('name/description');
      if (a.name !== undefined && !a.name.trim()) return invalid('name');
      let targetSpace: string | undefined = sid;
      if (!targetSpace && a.courseName) {
        const found = await resolveSpaceByName(a.courseName);
        if (!found) return missing();
        if (!scoped(found.id)) return denied();
        targetSpace = found.id;
      }
      if (!targetSpace && page.spaceId && scoped(page.spaceId)) targetSpace = page.spaceId;
      let existing = targetSpace
        ? (await lib.listKnowledgePoints(targetSpace)).find((point) => point.id === a.pointId)
        : undefined;
      if (!existing) {
        for (const space of await lib.listSpaces()) {
          if (!scoped(space.id)) continue;
          existing = (await lib.listKnowledgePoints(space.id)).find((point) => point.id === a.pointId);
          if (existing) break;
        }
      }
      if (!existing) return missing();
      if (!scoped(existing.spaceId)) return denied();
      const updated = await lib.updateKnowledgePoint(existing.id, {
        ...(a.name !== undefined ? { name: a.name } : {}),
        ...(a.description !== undefined ? { description: a.description } : {})
      });
      return updated
        ? success({ id: updated.id, name: updated.name, description: updated.description, spaceId: updated.spaceId })
        : missing();
    }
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
    case 'exam.delete_plan': {
      await lib.deleteExamPlan(String(a.examPlanId));
      return success({ id: a.examPlanId, deleted: true });
    }
    case 'exam.delete_sheet': {
      const sheets = await lib.listExamSheets(String(a.examPlanId));
      if (!sheets.some(sheet => sheet.id === a.sheetId)) return missing();
      await lib.deleteExamSheet(a.sheetId);
      return success({ id: a.sheetId, deleted: true });
    }
    case 'plan.list_tasks': {
      if (sid) return success((await lib.listStudyTasks(sid)).map(taskSummary));
      const spaces = (await lib.listSpaces()).filter((space) => scoped(space.id));
      const taskLists = await mapLimited(spaces, QUERY_CONCURRENCY, (space) => lib.listStudyTasks(space.id));
      return success(taskLists.flat().map(taskSummary).slice(0, 100));
    }
    case 'plan.create_task': {
      const target = await targetSpaceFor();
      if (typeof target !== 'string') return target;
      return success(taskSummary(await lib.createStudyTask({ spaceId: target, title: a.title, dueDate: a.dueDate, sourceType: 'ai' })));
    }
    case 'plan.update_task': {
      if (a.title === undefined && a.dueDate === undefined && a.status === undefined) return invalid('title/dueDate/status');
      const task = await findScopedTask(a.taskId, sid);
      if (!task) return missing();
      const updated = await lib.updateStudyTask(task.id, {
        ...(a.title !== undefined ? { title: a.title } : {}),
        ...(a.dueDate !== undefined ? { dueDate: a.dueDate } : {}),
        ...(a.status !== undefined ? { status: a.status as import('../types').StudyTaskStatus } : {})
      });
      return updated ? success(taskSummary(updated)) : missing();
    }
    case 'plan.cancel_task': {
      const task = await findScopedTask(a.taskId, sid);
      if (!task) return missing();
      return await lib.deleteStudyTask(task.id) ? success({ id: task.id, spaceId: task.spaceId, deleted: true }) : missing();
    }
    case 'english.list_coach_sessions': return success((await lib.listEnglishCoachSessions()).map(({ id, title }) => ({ id, title })));
    case 'english.handoff_to_coach': {
      const detail = await lib.createEnglishCoachSession({ title: a.title, mode: 'listening', material: { title: a.title, blocks: [{ type: 'p', text: a.text }] } });
      return openCreated({ id: detail.session.id }, 'english_coach', { sessionId: detail.session.id });
    }
    case 'library.import': {
      let targetSpace = sid;
      const wantsCustomFolder = Boolean(a.folderId?.trim() || a.folderName?.trim());
      if (!targetSpace && !wantsCustomFolder && page.spaceId && scoped(page.spaceId)) targetSpace = page.spaceId;
      if (!targetSpace && a.courseName) {
        const found = await resolveSpaceByName(a.courseName);
        if (!found) return missing();
        if (!scoped(found.id)) return denied();
        targetSpace = found.id;
      }
      const text = a.text ?? '';
      const looksMarkdown = /(?:^|\n)\s*(?:#{1,6}\s|[-*]\s|\d+\.\s|\*\*[^*]+\*\*|```|\|[^\n|]+\|)/.test(text);
      const article = looksMarkdown
        ? await lib.importMarkdown(text, a.title, { ...(targetSpace ? { spaceId: targetSpace } : {}), readingNamespace: 'reading', ...(!targetSpace && wantsCustomFolder ? { sourceType: 'article' } : {}) })
        : await lib.importText(text, a.title, { readingNamespace: 'reading', ...(targetSpace ? { spaceId: targetSpace } : {}), ...(!targetSpace && wantsCustomFolder ? { sourceType: 'article' } : {}) });
      let folderInfo: { folderId: string; folderName: string } | undefined;
      if (!targetSpace && wantsCustomFolder) {
        let state = lib.readShelfFolderState();
        let target = a.folderId?.trim() ? state.folders.find((f) => f.id === a.folderId.trim()) : undefined;
        if (!target && a.folderName?.trim()) {
          const clean = lib.sanitizeFolderName(a.folderName);
          target = state.folders.find((f) => f.name.toLowerCase() === clean.toLowerCase());
          if (!target) {
            const created = lib.createCustomFolder(state, clean);
            if (created.folder) {
              state = created.state;
              target = created.folder;
            }
          }
        }
        if (target) {
          if (target.purpose === 'english') {
            await lib.updateArticleMeta(article.id, { readingNamespace: 'english' });
          }
          state = lib.assignArticleToCustomFolder(state, article.id, target.id);
          lib.writeShelfFolderState(state);
          folderInfo = { folderId: target.id, folderName: target.name };
        }
      }
      if (a.open) {
        const effect = await navigate('article', { articleId: article.id }).catch(() => fail('effect_failed', '已保存，页面未打开'));
        return { ok: true, data: { id: article.id, title: article.title, url: `#/read/${encodeURIComponent(article.id)}`, opened: effect.ok, ...(targetSpace ? { spaceId: targetSpace } : {}), ...(folderInfo ?? {}) }, summary: `已保存《${article.title}》` };
      }
      return success({ id: article.id, title: article.title, url: `#/read/${encodeURIComponent(article.id)}`, ...(targetSpace ? { spaceId: targetSpace } : {}), ...(folderInfo ?? {}) });
    }
    case 'library.save_markdown': {
      let targetSpace = sid;
      const wantsCustomFolder = Boolean(a.folderId?.trim() || a.folderName?.trim());
      if (!targetSpace && !wantsCustomFolder && page.spaceId && scoped(page.spaceId)) targetSpace = page.spaceId;
      if (!targetSpace && a.courseName) {
        const found = await resolveSpaceByName(a.courseName);
        if (!found) return missing();
        if (!scoped(found.id)) return denied();
        targetSpace = found.id;
      }
      let raw = a.markdown ?? a.html ?? '';
      let source = a.source || '';
      if (!raw && a.workspacePath) {
        const { readIceWorkspaceFile } = await import('./workspace');
        const fileText = await readIceWorkspaceFile(a.workspacePath);
        if (fileText === null) {
          const { readIceWorkspaceBinary } = await import('./workspace');
          const binary = await readIceWorkspaceBinary(a.workspacePath).catch(() => null);
          return binary
            ? fail('invalid_input', '工作区路径是 PDF 等二进制文档，请改用 HTML/Markdown 文件或直接导出 PDF')
            : fail('not_found', '工作区中没有这个文件');
        }
        raw = fileText;
        source = source || a.workspacePath;
      }
      source = source || 'Ice 生成';
      if (!raw.trim()) return fail('invalid_input', '请提供 markdown、html 或 workspacePath', ['markdown']);
      const format = a.format === 'html' || a.format === 'markdown'
        ? a.format
        : (a.html !== undefined || /\.html?$/i.test(a.workspacePath ?? '') || /^\s*(?:<!doctype\s+html|<html[\s>])/i.test(raw)) ? 'html' : 'markdown';
      const title = (a.title || '').trim() || undefined;
      const importOpts = {
        ...(targetSpace ? { spaceId: targetSpace } : {}),
        source,
        sourceType: (!targetSpace && wantsCustomFolder ? 'article' : 'notes') as import('../types').MaterialSourceType,
        ...(!targetSpace && wantsCustomFolder ? { readingNamespace: 'reading' as const } : {})
      };
      let article;
      try {
        article = format === 'html'
          ? await lib.importReadableHtml(raw, title, importOpts)
          : await lib.importMarkdown(raw, title, importOpts);
      } catch (err) {
        return fail('invalid_input', err instanceof Error ? err.message : '资料保存失败');
      }
      let folderInfo: { folderId: string; folderName: string } | undefined;
      if (!targetSpace && wantsCustomFolder) {
        let state = lib.readShelfFolderState();
        let target = a.folderId?.trim() ? state.folders.find((f) => f.id === a.folderId.trim()) : undefined;
        if (!target && a.folderName?.trim()) {
          const clean = lib.sanitizeFolderName(a.folderName);
          target = state.folders.find((f) => f.name.toLowerCase() === clean.toLowerCase());
          if (!target) {
            const created = lib.createCustomFolder(state, clean);
            if (created.folder) {
              state = created.state;
              target = created.folder;
            }
          }
        }
        if (target) {
          if (target.purpose === 'english') {
            await lib.updateArticleMeta(article.id, { readingNamespace: 'english' });
          }
          state = lib.assignArticleToCustomFolder(state, article.id, target.id);
          lib.writeShelfFolderState(state);
          folderInfo = { folderId: target.id, folderName: target.name };
        }
      }
      const resultData = { id: article.id, title: article.title, format, url: `#/read/${encodeURIComponent(article.id)}`, ...(targetSpace ? { spaceId: targetSpace } : {}), ...(folderInfo ?? {}), source };
      if (a.open) {
        const effect = await navigate('article', { articleId: article.id }).catch(() => fail('effect_failed', '已保存，页面未打开'));
        return { ok: true, data: { ...resultData, opened: effect.ok }, summary: `已保存《${article.title}》到资料库`, ...(effect.ok ? { effects: effect.effects } : {}) };
      }
      return { ok: true, data: resultData, summary: folderInfo ? `已保存《${article.title}》到阅读文件夹「${folderInfo.folderName}」` : `已保存《${article.title}》到资料库` };
    }
    case 'library.list_folders': {
      const [articles, spaces] = await Promise.all([
        lib.listArticles(),
        lib.listSpaces({ includeArchived: true }).catch(() => [])
      ]);
      const state = lib.readShelfFolderState();
      const visibleArticles = articles.filter((item) => !item.spaceId || scoped(item.spaceId));
      const englishCount = visibleArticles.filter((item) => lib.classifyShelfArticle(item) === 'english').length;
      const customCounts = new Map<string, number>();
      let unfiledCount = 0;
      for (const item of visibleArticles) {
        const folderId = lib.customFolderForArticle(item, state)?.id;
        if (folderId) {
          customCounts.set(folderId, (customCounts.get(folderId) ?? 0) + 1);
        } else if (lib.classifyShelfArticle(item) === 'other') {
          unfiledCount++;
        }
      }
      const courses = spaces
        .filter((space) => scoped(space.id))
        .map((space) => ({
          id: lib.courseFolderId(space.id),
          spaceId: space.id,
          name: space.name,
          count: visibleArticles.filter((item) => item.spaceId === space.id).length
        }));
      return success({
        builtin: [{ id: lib.ENGLISH_FOLDER_ID, name: '英语资料', count: englishCount }],
        courses,
        custom: state.folders.map((folder) => ({
          id: folder.id,
          name: folder.name,
          count: customCounts.get(folder.id) ?? 0,
          createdAt: folder.createdAt
        })),
        unfiledCount
      });
    }
    case 'library.create_folder': {
      const state = lib.readShelfFolderState();
      const clean = lib.sanitizeFolderName(a.name ?? '');
      if (!clean) return invalid('name');
      const existing = state.folders.find((f) => f.name.toLowerCase() === clean.toLowerCase());
      if (existing) {
        return {
          ok: true,
          data: { id: existing.id, name: existing.name, existed: true, url: `#/reading?tab=shelf&folder=${encodeURIComponent(existing.id)}` },
          summary: `阅读文件夹「${existing.name}」已存在`
        };
      }
      const created = lib.createCustomFolder(state, clean);
      if (created.error || !created.folder) return fail('invalid_input', created.error ?? '创建文件夹失败', ['name']);
      lib.writeShelfFolderState(created.state);
      return {
        ok: true,
        data: { id: created.folder.id, name: created.folder.name, created: true, url: `#/reading?tab=shelf&folder=${encodeURIComponent(created.folder.id)}` },
        summary: `已创建阅读文件夹「${created.folder.name}」`
      };
    }
    case 'library.move_to_folder': {
      if (!article) return missing();
      const targetMode = a.target?.trim().toLowerCase();
      const rawFolderId = a.folderId?.trim();
      const rawFolderName = a.folderName?.trim();
      if (targetMode === 'english' || rawFolderId === lib.ENGLISH_FOLDER_ID || rawFolderName === '英语资料') {
        const state = lib.assignArticleToCustomFolder(lib.readShelfFolderState(), article.id, null);
        lib.writeShelfFolderState(state);
        const updated = await lib.updateArticleMeta(article.id, { spaceId: '', sourceType: 'article', readingNamespace: 'english' });
        if (!updated) return missing();
        return {
          ok: true,
          data: { articleId: updated.id, title: updated.title, folderId: lib.ENGLISH_FOLDER_ID, folderName: '英语资料', url: '#/reading?tab=shelf&folder=english' },
          summary: `已将《${updated.title}》移入「英语资料」`
        };
      }
      if (targetMode === 'unfiled') {
        const state = lib.assignArticleToCustomFolder(lib.readShelfFolderState(), article.id, null);
        lib.writeShelfFolderState(state);
        const updated = await lib.updateArticleMeta(article.id, { spaceId: '', sourceType: 'article', readingNamespace: 'reading' });
        if (!updated) return missing();
        return {
          ok: true,
          data: { articleId: updated.id, title: updated.title, folderId: null, folderName: '书架根目录', url: '#/reading?tab=shelf' },
          summary: `已将《${updated.title}》移回阅读书架根目录`
        };
      }
      const courseSpaceFromFolder = lib.courseSpaceIdFromFolder(rawFolderId);
      let targetCourseId = sid || courseSpaceFromFolder || undefined;
      if (!targetCourseId && a.courseName?.trim()) {
        const found = await resolveSpaceByName(a.courseName);
        if (!found) return missing();
        targetCourseId = found.id;
      }
      if (targetCourseId) {
        if (!scoped(targetCourseId)) return denied();
        const space = await lib.getSpace(targetCourseId);
        if (!space) return missing();
        const state = lib.assignArticleToCustomFolder(lib.readShelfFolderState(), article.id, null);
        lib.writeShelfFolderState(state);
        const updated = await lib.updateArticleMeta(article.id, { spaceId: space.id, readingNamespace: undefined });
        if (!updated) return missing();
        const folderId = lib.courseFolderId(space.id);
        return {
          ok: true,
          data: { articleId: updated.id, title: updated.title, spaceId: space.id, folderId, folderName: space.name, url: `#/reading?tab=shelf&folder=${encodeURIComponent(folderId)}` },
          summary: `已将《${updated.title}》移入课程文件夹「${space.name}」`
        };
      }
      if (!rawFolderId && !rawFolderName) {
        return fail('invalid_input', '请指定目标文件夹（folderId、folderName、courseName、spaceId 或 target）', ['folderName']);
      }
      let state = lib.readShelfFolderState();
      let folder = rawFolderId ? state.folders.find((f) => f.id === rawFolderId) : undefined;
      if (!folder && rawFolderName) {
        const clean = lib.sanitizeFolderName(rawFolderName);
        folder = state.folders.find((f) => f.name.toLowerCase() === clean.toLowerCase());
        if (!folder) {
          const created = lib.createCustomFolder(state, clean);
          if (created.error || !created.folder) return fail('invalid_input', created.error ?? '无法创建文件夹', ['folderName']);
          state = created.state;
          folder = created.folder;
        }
      }
      if (!folder) return missing();
      const updated = await lib.updateArticleMeta(article.id, {
        spaceId: '', sourceType: 'article', readingNamespace: folder.purpose === 'english' ? 'english' : 'reading'
      });
      if (!updated) return missing();
      state = lib.assignArticleToCustomFolder(state, article.id, folder.id);
      lib.writeShelfFolderState(state);
      return {
        ok: true,
        data: { articleId: updated.id, title: updated.title, folderId: folder.id, folderName: folder.name, url: `#/reading?tab=shelf&folder=${encodeURIComponent(folder.id)}` },
        summary: `已将《${updated.title}》放入阅读文件夹「${folder.name}」`
      };
    }
    case 'library.read_article': {
      if (!article) return missing();
      if (article.spaceId && !scoped(article.spaceId)) return denied();
      const full = await articleText(article);
      const offset = Math.max(0, Number.isInteger(args.offset) ? args.offset as number : 0);
      const limit = Math.min(40_000, Math.max(500, Number.isInteger(args.limit) ? args.limit as number : 20_000));
      const content = full.slice(offset, offset + limit);
      return success({
        id: article.id, title: article.title, kind: article.kind, ...(article.spaceId ? { spaceId: article.spaceId } : {}),
        format: article.rawMarkdown ? 'markdown' : article.rawHtml ? 'html' : 'text',
        totalChars: full.length, offset, content, nextOffset: offset + content.length, hasMore: offset + content.length < full.length
      });
    }
    case 'library.search_articles': {
      const query = a.query.trim().toLowerCase();
      if (!query) return invalid('query');
      const limit = Math.min(50, Math.max(1, Number.isInteger(args.limit) ? args.limit as number : 10));
      const summaries = (await lib.listArticles(sid ? { spaceId: sid } : {})).filter((s) => scoped(s.spaceId ?? '') || !s.spaceId || scoped(s.spaceId));
      const hits: Array<{ id: string; title: string; spaceId?: string; kind: string; snippet: string; offset: number }> = [];
      for (let chunkStart = 0; chunkStart < summaries.length && hits.length < limit; chunkStart += QUERY_CONCURRENCY) {
        const chunk = summaries.slice(chunkStart, chunkStart + QUERY_CONCURRENCY);
        const batch = await mapLimited(chunk, QUERY_CONCURRENCY, async (summary) => {
          const article = await lib.getArticle(summary.id);
          if (!article) return undefined;
          const text = await articleText(article);
          if (summary.title.toLowerCase().includes(query)) {
            return { id: summary.id, title: summary.title, ...(summary.spaceId ? { spaceId: summary.spaceId } : {}), kind: summary.kind, snippet: text.slice(0, 120), offset: 0 };
          }
          const index = text.toLowerCase().indexOf(query);
          if (index < 0) return undefined;
          const start = Math.max(0, index - 60);
          return {
            id: summary.id, title: summary.title, ...(summary.spaceId ? { spaceId: summary.spaceId } : {}), kind: summary.kind,
            snippet: text.slice(start, start + 220), offset: index
          };
        });
        for (const hit of batch) {
          if (!hit || hits.length >= limit) continue;
          hits.push(hit);
        }
      }
      return success({ hits, total: hits.length });
    }
    case 'library.import_url': {
      try {
        const imported = await lib.importFromUrl(a.url.trim(), { readingNamespace: 'reading' });
        opts.signal?.throwIfAborted();
        const updated = a.title ? await lib.updateArticleMeta(imported.id, { title: a.title }) : undefined;
        return success({ id: imported.id, title: updated?.title ?? imported.title, url: a.url.trim() });
      } catch (err) {
        return fail('execution_failed', err instanceof Error ? err.message : '网页导入失败');
      }
    }
    case 'library.update_article': {
      const hasContent = a.markdown !== undefined || a.html !== undefined || a.workspacePath !== undefined;
      if (a.title === undefined && a.spaceId === undefined && !hasContent) return invalid('title/spaceId/markdown');
      if (a.title !== undefined && !a.title.trim()) return invalid('title');
      let targetSpaceId = a.spaceId;
      if (targetSpaceId && !await lib.getSpace(targetSpaceId)) return missing();
      if (targetSpaceId && !scoped(targetSpaceId)) return denied();
      let nextMarkdown: string | undefined;
      let nextHtml: string | undefined;
      let nextBlocks: import('../types').Block[] | undefined;
      if (hasContent) {
        let raw = a.markdown ?? a.html ?? '';
        if (!raw && a.workspacePath) {
          const { readIceWorkspaceFile } = await import('./workspace');
          const fileText = await readIceWorkspaceFile(a.workspacePath);
          if (fileText === null) {
            const { readIceWorkspaceBinary } = await import('./workspace');
            const binary = await readIceWorkspaceBinary(a.workspacePath).catch(() => null);
            return binary
              ? fail('invalid_input', '工作区路径是 PDF 等二进制文档，请改用 HTML/Markdown 文件或直接导出 PDF')
              : fail('not_found', '工作区中没有这个文件');
          }
          raw = fileText;
        }
        if (!raw.trim()) return fail('invalid_input', '正文不能为空', ['markdown']);
        const htmlFormat = a.format === 'html' || a.html !== undefined || /\.html?$/i.test(a.workspacePath ?? '') || /^\s*(?:<!doctype\s+html|<html[\s>])/i.test(raw);
        if (htmlFormat) {
          const { sanitizeReadableHtml, htmlToPlainBlocks } = await import('../html-reader');
          const clean = sanitizeReadableHtml(raw, a.title);
          if (!clean.html) return fail('invalid_input', 'HTML 内容为空');
          nextHtml = clean.html;
          nextBlocks = htmlToPlainBlocks(clean.html);
        } else {
          nextMarkdown = raw.replace(/\r\n?/g, '\n');
          nextBlocks = lib.markdownToBlocks(nextMarkdown).map((b) => ({ type: b.type, text: b.type === 'pre' ? b.text : b.text.replace(/\s+/g, ' ').trim() })).filter((b) => b.text.length > 0);
        }
      }
      const existingContent = article
        ? (article.rawMarkdown ?? article.rawHtml ?? article.blocks.map((b) => b.text).join('\n\n'))
        : '';
      const nextText = nextMarkdown ?? nextHtml ?? '';
      const contentChanged = hasContent && nextText.replace(/\r\n?/g, '\n').trim() !== existingContent.replace(/\r\n?/g, '\n').trim();
      if (contentChanged && existingContent.trim() && args.overwrite !== true) {
        return fail('conflict', '将覆盖已有资料正文，请传 overwrite: true 确认；旧版本会保留供撤销', ['overwrite']);
      }
      const undoToken = contentChanged && article ? await (await import('./snapshots')).saveArticleSnapshot(article) : undefined;
      const updated = await lib.updateArticleMeta(a.articleId, {
        ...(a.title !== undefined ? { title: a.title } : {}),
        ...(targetSpaceId !== undefined ? { spaceId: targetSpaceId } : {}),
        ...(nextMarkdown !== undefined ? { rawMarkdown: nextMarkdown } : {}),
        ...(nextHtml !== undefined ? { rawHtml: nextHtml } : {}),
        ...(nextBlocks !== undefined ? { blocks: nextBlocks } : {})
      });
      return updated ? {
        ok: true,
        data: {
          id: updated.id, title: updated.title, spaceId: updated.spaceId, url: `#/read/${encodeURIComponent(updated.id)}`,
          ...(undoToken ? { undoToken } : {})
        },
        ...(undoToken ? { undoToken } : {})
      } : missing();
    }
    case 'library.delete_article': {
      await lib.deleteArticle(a.articleId);
      return success({ id: a.articleId, deleted: true });
    }
    case 'library.open_browser':
      if (!page.availablePageActions?.includes('study_browser')) return fail('not_supported', '当前页面没有网页资料面板，请先打开课堂、课程资料或备考页面');
      return effectResult({ type: 'open_panel', target: 'study_browser', waitFor: 'target_visible', stepLabel: label }, opts);
    case 'library.search_books': {
      const query = (a.query ?? '').trim();
      if (query.length > 80 || /[\\/\x00-\x1f]/.test(query)) return fail('invalid_input', '请用不超过 80 字的书名或关键词', ['query']);
      try {
        await lib.openBookBrowser(query);
        return { ok: true, data: { opened: true, query }, summary: query ? `已打开学习浏览器搜索「${query}」` : '已打开学习浏览器' };
      } catch (err) {
        return fail('execution_failed', err instanceof Error && err.message ? err.message : '找书窗口未能打开');
      }
    }
    case 'library.open_in_browser': {
      const url = `${a.url ?? ''}`.trim();
      if (!url) return invalid('url');
      const title = `${a.title ?? ''}`.trim().slice(0, 80);
      try {
        await lib.openReadingBrowser(url, title);
        return { ok: true, data: { opened: true, url }, summary: title ? `已用学习浏览器打开《${title}》` : '已用学习浏览器打开网页' };
      } catch (err) {
        return fail('execution_failed', err instanceof Error && err.message ? err.message : '学习浏览器未能打开');
      }
    }
    case 'bookshelf.import_url': {
      const settings = await lib.getBookshelfSettings();
      if (!settings.enabled || !settings.sources.includes(a.url)) return denied();
      const row = await (await import('./bookshelf')).importBookshelfUrl(a.url, opts.signal);
      return row ? success(row) : fail('not_found', '未新增，可能已重复、达到上限或无法读取');
    }
    case 'bookshelf.discover': return success((await lib.getBookshelfSettings()).sources);
    case 'bookshelf.remove': {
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
    case 'settings.set_memory_enabled': {
      lib.setMemoryEnabled(args.enabled === true);
      return success({ memoryEnabled: lib.isMemoryEnabled() });
    }
    case 'knowledge.list_points': {
      let target: string | undefined = sid;
      if (!target && a.courseName?.trim()) {
        const found = await resolveSpaceByName(a.courseName);
        if (!found) return missing();
        if (!scoped(found.id)) return denied();
        target = found.id;
      }
      if (!target && page.spaceId && scoped(page.spaceId)) target = page.spaceId;
      const spaceIds = target ? [target] : (await lib.listSpaces()).filter((space) => scoped(space.id)).map((space) => space.id);
      if (!spaceIds.length) return missing();
      const points = (await Promise.all(spaceIds.map((id) => lib.listKnowledgePoints(id)))).flat();
      return success(points.slice(0, 120).map(({ id, spaceId, name, description, masteryScore, attemptCount, correctCount }) => ({
        id, spaceId, name, ...(description ? { description } : {}), masteryScore, attemptCount, correctCount
      })));
    }
    case 'knowledge.delete_point': {
      let existing = sid ? (await lib.listKnowledgePoints(sid)).find((point) => point.id === a.pointId) : undefined;
      if (!existing) {
        for (const space of (await lib.listSpaces()).filter((item) => scoped(item.id))) {
          existing = (await lib.listKnowledgePoints(space.id)).find((point) => point.id === a.pointId);
          if (existing) break;
        }
      }
      if (!existing) return missing();
      const removed = await lib.deleteKnowledgePoint(a.pointId);
      return removed ? success({ id: a.pointId, spaceId: existing.spaceId, deleted: true }) : missing();
    }
    case 'vocab.list_books': {
      const [state, books] = await Promise.all([lib.getVocabGoalState(), lib.listVocabBooks()]);
      return success({
        onboarded: state.onboarded,
        goals: state.goals,
        books: books.map(({ id, title, subtitle, wordCount, added, active, memorizedCount, progress }) => ({
          id, title, subtitle, wordCount, added, active, memorizedCount, progress
        }))
      });
    }
    case 'vocab.today': return guarded(async () => {
      const day = await lib.getVocabBookToday();
      return success({
        ...(day.book ? {
          book: {
            id: day.book.id, title: day.book.title, active: day.book.active,
            progress: day.book.progress, memorizedCount: day.book.memorizedCount, wordCount: day.book.wordCount
          }
        } : { book: null }),
        dailyNew: day.dailyNew,
        learnedToday: day.learnedToday,
        dueCount: day.dueCount,
        newWords: day.newWords.slice(0, 40).map((item) => ({
          word: item.word,
          ...(item.entry.phonetic ? { phonetic: item.entry.phonetic } : {}),
          meaning: item.entry.senses.slice(0, 2).map((sense) => `${sense.pos ? sense.pos + ' ' : ''}${sense.meaning}`).join('；'),
          ...(item.example ? { example: item.example } : {})
        })),
        otherBooks: day.otherBooks
      });
    });
    case 'vocab.add_book': return guarded(async () => {
      await lib.addVocabBook(a.bookId);
      return success({ id: a.bookId, added: true });
    });
    case 'vocab.remove_book': return guarded(async () => {
      await lib.removeVocabBook(a.bookId);
      return success({ id: a.bookId, removed: true });
    });
    case 'vocab.set_active_book': return guarded(async () => {
      await lib.setActiveVocabBook(a.bookId);
      return success({ activeBookId: a.bookId });
    });
    case 'vocab.set_daily_new': return guarded(async () => {
      await lib.setVocabDailyNew(args.count as number);
      return success({ dailyNew: args.count as number });
    });
    case 'vocab.set_goals': return guarded(async () => {
      await lib.chooseVocabGoals(args.goals as import('../types').VocabGoal[]);
      const state = await lib.getVocabGoalState();
      return success({ onboarded: state.onboarded, goals: state.goals });
    });
    case 'vocab.learn_word': return guarded(async () => {
      const saved = await lib.learnVocabBookWord(a.word, args.rating as import('../types').Rating);
      return success({ word: saved.word, ...(saved.memorized !== undefined ? { memorized: saved.memorized } : {}) });
    });
    case 'vocab.set_memorized': return guarded(async () => {
      const saved = await lib.setWordMemorized(a.word, args.memorized === true);
      if (!saved) return missing();
      return success({ word: saved.word, memorized: saved.memorized === true });
    });
    case 'trash.list': {
      const entityType = typeof args.entityType === 'string' && args.entityType.trim()
        ? args.entityType.trim() as import('../types').TrashEntityType
        : undefined;
      const [stats, items] = await Promise.all([lib.getTrashStats(), lib.listTrashItems(entityType)]);
      const data = {
        stats,
        items: items
          .filter((item) => !item.spaceId || !restricted || scoped(item.spaceId))
          .slice(0, 60)
          .map(({ id, entityType: type, entityId, title, spaceId, deletedAt, expiresAt }) => ({
            id, entityType: type, entityId, title, ...(spaceId ? { spaceId } : {}), deletedAt, expiresAt
          }))
      };
      return {
        ok: true,
        data,
        summary: stats.total
          ? `回收站共 ${stats.total} 项${entityType ? `（当前按 ${entityType} 筛选）` : ''}`
          : '回收站为空：不传 entityType 的一次查询已覆盖全部类型，不需要再逐类查询'
      };
    }
    case 'trash.restore': {
      const item = (await lib.listTrashItems()).find((row) => row.id === a.id);
      if (!item) return missing();
      if (item.spaceId && restricted && !scoped(item.spaceId)) return denied();
      const restored = await lib.restoreTrashItem(item.id);
      return restored ? success({ id: item.id, entityType: item.entityType, entityId: item.entityId, restored: true }) : missing();
    }
    case 'search.global': {
      const query = (a.query ?? '').trim();
      if (!query) return invalid('query');
      const limit = Math.min(30, Math.max(1, Number.isInteger(args.limit) ? args.limit as number : 10));
      const types = Array.isArray(args.types)
        ? (args.types as unknown[]).filter((item): item is string => typeof item === 'string' && Boolean(item))
        : undefined;
      const result = await lib.globalSearch({
        query,
        ...(sid ? { spaceId: sid } : {}),
        ...(types?.length ? { types: types as import('../types').SearchHitType[] } : {}),
        topK: limit
      });
      return success({
        query,
        total: result.total,
        hits: result.hits
          .filter((hit) => !hit.spaceId || !restricted || scoped(hit.spaceId))
          .slice(0, limit)
          .map(({ id, type, title, snippet, route, spaceId, articleId, page: pageNumber, updatedAt }) => ({
            id, type, title, snippet: snippet.slice(0, 240),
            ...(route ? { route } : {}), ...(spaceId ? { spaceId } : {}),
            ...(articleId ? { articleId } : {}), ...(pageNumber !== undefined ? { page: pageNumber } : {}),
            ...(updatedAt ? { updatedAt } : {})
          }))
      });
    }
    case 'stats.summary': return success(await lib.getHomeStats());
    case 'notifications.list': {
      const limit = Math.min(50, Math.max(1, Number.isInteger(args.limit) ? args.limit as number : 20));
      const [unread, items] = await Promise.all([
        lib.unreadNotificationCount(),
        lib.listNotifications({ unreadOnly: args.unreadOnly === true, limit })
      ]);
      return success({
        unread,
        items: items.map(({ id, type, level, title, message, read, actionRoute, createdAt }) => ({
          id, type, level, title, message, read, ...(actionRoute ? { actionRoute } : {}), createdAt
        }))
      });
    }
    case 'notifications.mark_read': {
      if (a.id?.trim()) {
        const updated = await lib.markNotificationRead(a.id.trim());
        return updated
          ? success({ id: a.id.trim(), read: true, unread: await lib.unreadNotificationCount() })
          : missing();
      }
      const updated = await lib.markAllNotificationsRead();
      return success({ updated, unread: await lib.unreadNotificationCount() });
    }
    case 'bookshelf.get_daily': return success(await lib.getBookshelfDaily());
    case 'bookshelf.refresh': return success(await lib.refreshBookshelf({ force: true, signal: opts.signal }));
    case 'bookshelf.get_settings': return success(await lib.getBookshelfSettings());
    case 'bookshelf.set_settings': return success(await lib.setBookshelfSettings({ enabled: args.enabled as boolean, sources: args.sources as string[], dailyLimit: args.dailyLimit as number }));
    default:
      if (name.startsWith('memory.') || name === 'footprints.list_memories') return (await import('./memory')).memoryTool(name, a, opts.allowedSpaceIds);
      return fail('not_supported', '当前没有这个接口');
  }
}
