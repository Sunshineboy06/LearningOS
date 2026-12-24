import type { IceCapability, IceMode, IceToolError, IceUiEffect } from '../types';
import { ICE_ROUTE_TARGETS } from './context';
import { ICE_CAPABILITY_NAMES } from './names';

type Name = typeof ICE_CAPABILITY_NAMES[number];
const catalog = new Map<string, IceCapability>();
type Field = { type: string; items?: Field; enum?: string[]; };
const fields: Record<string, Field> = {
  spaceIds: { type: 'array', items: { type: 'string' } }, speakers: { type: 'array', items: { type: 'string' } },
  sources: { type: 'array', items: { type: 'string' } }, paths: { type: 'array', items: { type: 'string' } },
  options: { type: 'array', items: { type: 'string' } },
  edits: { type: 'array', items: { type: 'object' } },
  scope: { type: 'string', enum: ['once', 'session'] },
  category: { type: 'string', enum: ['preference', 'habit', 'goal', 'terminology', 'confusion'] },
  manager: { type: 'string', enum: ['npm', 'pip'] },
  resolution: { type: 'string', enum: ['keep_existing', 'replace', 'merge', 'keep_both'] },
  sort: { type: 'string', enum: ['name', 'mtime', 'size'] },
  order: { type: 'string', enum: ['asc', 'desc'] }
};
for (const k of ['startBlock', 'endBlock', 'startParagraph', 'endParagraph', 'sentenceIndex', 'count', 'dailyLimit', 'offset', 'limit', 'startLine', 'endLine', 'page', 'difficulty']) fields[k] = { type: 'integer' };
for (const k of ['enabled', 'basedOnCurrentMaterial', 'listOnly', 'hintOnly', 'isFavorite', 'overwrite', 'open', 'saveToLibrary', 'regex', 'replaceAll', 'recursive']) fields[k] = { type: 'boolean' };

function register(name: Name, title: string, signature = '', write = false, effects: IceUiEffect['type'][] = [], returns = '结构化执行结果') {
  const properties: Record<string, Field> = {};
  const required: string[] = [];
  for (const part of signature.split(' ').filter(Boolean)) {
    const key = part.replace('?', '');
    if (!part.endsWith('?')) required.push(key);
    properties[key] = fields[key] ?? { type: 'string' };
    if (key === 'kind' && name.startsWith('exam.')) properties[key] = { type: 'string', enum: ['quiz', 'midterm', 'final', 'other'] };
    if (key === 'operation' && name.startsWith('files.')) properties[key] = { type: 'string', enum: ['create', 'edit'] };
    if (key === 'mode' && name === 'files.write') properties[key] = { type: 'string', enum: ['create', 'overwrite', 'append'] };
    if (key === 'format' && (name === 'library.save_markdown' || name === 'library.update_article' || name === 'study.save')) properties[key] = { type: 'string', enum: ['markdown', 'html', 'auto'] };
    if (key === 'target' && name === 'study.save') properties[key] = { type: 'string', enum: ['auto', 'library', 'notes', 'wrongs', 'exam'] };
    if (key === 'status' && name.startsWith('wrongs.')) properties[key] = { type: 'string', enum: ['open', 'reviewing', 'mastered'] };
    if (key === 'type' && (name === 'wrongs.add' || name === 'study.save')) properties[key] = { type: 'string', enum: ['choice', 'true_false', 'fill_blank', 'short_answer'] };
    if (key === 'category' && name.startsWith('courses.')) properties[key] = { type: 'string', enum: ['general', 'math', 'science', 'language', 'programming', 'custom'] };
    if (key === 'status' && name.startsWith('plan.')) properties[key] = { type: 'string', enum: ['todo', 'doing', 'done', 'skipped'] };
    if (key === 'status' && name.startsWith('lessons.')) properties[key] = { type: 'string', enum: ['live', 'pending', 'organized'] };
  }
  catalog.set(name, {
    name, title, description: title, group: name.split('.')[0] as IceCapability['group'],
    inputSchema: { type: 'object', properties, required, additionalProperties: false }, readOnly: !write, effects, returns
  });
}
register('ice.current_context', '读取当前页面与选区');
register('ice.current_input', '读取本轮用户输入');
register('ice.list_capabilities', '列出可用能力名称（只列名称，不加载工具）');
register('ice.search_capabilities', '按关键词查找并加载能力（加载后同一轮即可直接调用）', 'query');
register('ice.list_skills', '列出内置文档技能（讲义/复习提纲/试卷/报告/通用文档），用于生成文档前选择骨架');
register('ice.read_skill', '读取指定文档技能的内容骨架、格式与版式要求、模板和自检清单', 'id');
const routes: Record<string, string> = { space: 'spaceId', lesson: 'lessonId', article: 'articleId', exam: 'examPlanId', english_coach: 'sessionId?', settings: 'section', search: 'query?' };
const titles = ['今天', '课程', '课堂', '文章', '考试', '复习', '单词', '足迹', '英语 Coach', '设置分区', '搜索', '导入', '阅读'];
export const navigation = new Map<string, string>();
ICE_ROUTE_TARGETS.forEach((target, i) => {
  const name = ('nav.open_' + target + (target === 'settings' ? '_section' : '')) as Name;
  register(name, '打开' + titles[i], routes[target], false, ['navigate'], '页面回执');
  navigation.set(name, target);
});
for (const [name, target] of [['review.open_review', 'review'], ['library.open_article', 'article'], ['english.open_coach', 'english_coach'], ['settings.open_section', 'settings']] as const) {
  register(name, '打开' + titles[ICE_ROUTE_TARGETS.indexOf(target)], routes[target], false, ['navigate']);
  navigation.set(name, target);
}
for (const type of ['focus', 'highlight', 'scroll', 'open_panel', 'toast'] as const) {
  register('ui.' + type as Name, ({ focus: '聚焦', highlight: '高亮', scroll: '滚动到', open_panel: '打开面板', toast: '提示' })[type], type === 'toast' ? 'message' : 'target', false, [type]);
}
register('ui.click', '点击当前页面上的按钮、链接、标签、开关或菜单项', 'target', false, ['open_panel']);
register('ui.fill', '填写当前页面输入框、文本域，或选择下拉选项', 'target text?', false, ['fill']);
register('courses.list', '列出课程');
register('courses.create', '创建课程', 'name category? description?', true);
register('courses.update', '修改课程名称、分类、简介或收藏', 'spaceId name? category? description? isFavorite?', true);
register('courses.delete', '删除课程（移入回收站）', 'spaceId', true);
register('courses.restore', '恢复回收站中的课程', 'spaceId', true);
register('courses.get_overview', '课程概览', 'spaceId');
register('courses.list_lessons', '课程课堂列表', 'spaceId');
register('courses.list_materials', '列出课程资料（含标题、类型、页数、是否可读）', 'spaceId');
register('courses.resolve', '按课程名称查找课程 id，用于把资料/笔记/错题放进指定课程', 'name');
register('lessons.create', '创建课堂', 'spaceId title? date?', true);
register('lessons.update', '修改课堂标题、日期、状态、笔记或草稿', 'lessonId title? date? status? notesMarkdown? draftMarkdown?', true);
register('lessons.confirm_notes', '确认并保存课堂笔记', 'lessonId markdown', true);
register('lessons.delete', '删除课堂', 'lessonId', true);
register('lessons.get', '课堂详情', 'lessonId');
register('lessons.list_marks', '课堂标记', 'lessonId');
register('lessons.get_notes', '课堂确认笔记', 'lessonId');
register('notes.search', '搜索应用内全部知识库笔记（可按课程筛选）', 'query spaceId?');
register('notes.get', '读取应用内知识库笔记', 'noteId spaceId?');
register('notes.create', '把整理好的内容直接保存到应用知识库/笔记（当前课程或通用知识库，不需要用户手动复制）', 'title markdown spaceId? courseName? lessonId?', true);
register('study.save', '统一保存入口：用户说“保存到这里/资料库/知识库/笔记/错题本/考点”时按内容与当前页面写入对应位置；target 可选 auto/library/notes/wrongs/exam，返回真实 id 与页面入口', 'target? title? markdown? html? workspacePath? format? spaceId? courseName? lessonId? noteId? examPlanId? prompt? answer? questionId? type? options? explanation? wrongAnswer? errorReason? note? knowledgePointId? articleId? difficulty? source? open? overwrite?', true);
register('study.undo', '撤销最近一次覆盖保存（使用覆盖时返回的 undoToken 恢复旧版本）', 'undoToken', true);
register('notes.append', '向已有知识库笔记追加内容（长资料分章追加）', 'noteId markdown', true);
register('notes.save_web_excerpt', '确认保存用户在受控浏览器选中的摘录', '', true, ['request_authorization']);
register('notes.save_from_answer', '保存当前课程会话中的回答', 'spaceId messageId', true);
register('exam.generate_outline', '生成或修改考试考点梳理；传 instruction 可按要求修复乱码、重排版式、增删或改写内容并另存新版；传 markdown 可直接保存 Ice 写好的考点', 'examPlanId instruction? outlineId? courseName? markdown?', true);
register('exam.save_outline', '把 Ice 整理好的考点 Markdown 直接保存为考试新版考点并同步课程资料', 'examPlanId markdown courseName?', true);
register('exam.create_questions', '生成考试题目', 'examPlanId count?', true);
register('wrongs.add', '把整理好的错题直接写入应用错题本（自动建题并进入课程错题本，之后可练习/标记掌握）', 'prompt answer spaceId? courseName? questionId? type? options? explanation? wrongAnswer? errorReason? note? knowledgePointId? articleId? difficulty?', true);
register('wrongs.list', '列出当前课程或全部课程错题本', 'spaceId? courseName? status?');
register('wrongs.resolve', '把错题标记为已掌握', 'wrongId', true);
register('wrongs.delete', '把错题移入回收站', 'wrongId', true);
register('knowledge.create_point', '在课程知识图谱中新建知识点', 'spaceId? courseName? name description?', true);
register('knowledge.update_point', '修改课程知识点的名称或说明', 'pointId name? description? spaceId? courseName?', true);
register('notes.update', '更新知识库笔记内容（未传 spaceId 时直接按 noteId 更新；覆盖已有正文需 overwrite: true，旧版本会保留供撤销）', 'noteId markdown spaceId? title? overwrite?', true);
register('notes.delete', '删除知识库笔记（移入回收站）', 'noteId spaceId?', true);
register('review.get_due', '到期闪卡', 'spaceId');
register('review.list_flashcards', '课程闪卡', 'spaceId');
register('review.create_flashcard', '创建闪卡', 'spaceId front back', true);
register('review.update_flashcard', '修改闪卡正面或背面', 'flashcardId front? back?', true);
register('review.delete_flashcard', '删除闪卡', 'flashcardId', true);
register('exam.list_plans', '列出考试');
register('exam.get_plan', '读取考试计划', 'examPlanId');
register('exam.get_overview', '读取考试概览', 'examPlanId');
register('exam.get_drill', '读取考试训练队列', 'examPlanId');
register('exam.create_plan', '创建考试并打开，日期 YYYY-MM-DD', 'title date spaceIds kind?', true, ['navigate']);
register('exam.update_plan', '更新考试标题、日期、范围或类型', 'examPlanId title? date? spaceIds? kind?', true);
register('exam.delete_plan', '删除考试计划（移入回收站）', 'examPlanId', true);
register('exam.delete_sheet', '删除考试的某个考点梳理或试卷版本', 'examPlanId sheetId', true);
register('plan.list_tasks', '列出学习任务', 'spaceId');
register('plan.create_task', '创建学习任务', 'spaceId title dueDate?', true);
register('plan.update_task', '修改学习任务标题、截止日期或状态', 'spaceId taskId title? dueDate? status?', true);
register('plan.cancel_task', '取消学习任务', 'spaceId taskId', true);
register('english.handoff_to_coach', '创建英语精读会话并打开', 'title text', true, ['navigate']);
register('english.list_coach_sessions', '英语会话目录');
register('library.import', '把正文保存到应用资料库/课程资料；Markdown 自动按渲染资料保存', 'title text spaceId? courseName?', true);
register('library.save_markdown', '把整理好的 Markdown 或 HTML 直接保存到资料库/课程资料（可按课程名归入课程，打开即渲染排版，不需要手动复制）', 'title? markdown? html? workspacePath? format? spaceId? courseName? source? open?', true);
register('library.read_article', '分页读取应用内资料或课程资料正文（供读取后生成总结/讲义/模拟题）', 'articleId offset? limit?');
register('library.search_articles', '在应用资料库/课程资料中搜索关键词', 'query spaceId? limit?');
register('library.import_url', '从网页链接导入文章到阅读空间', 'url title?', true);
register('library.update_article', '修改资料标题、移动课程或更新 Markdown/HTML 正文（覆盖已有正文需 overwrite: true，旧版本会保留供撤销）', 'articleId title? spaceId? markdown? html? workspacePath? format? overwrite?', true);
register('library.delete_article', '删除阅读资料', 'articleId', true);
register('library.open_browser', '打开当前页面的网页资料对照面板（仅课堂、课程资料、备考页面可用）', '', false, ['open_panel']);
register('library.search_books', '打开应用内置学习浏览器（Z-Library）搜索图书或教材；用户说 zlib、zlibrary、找书、搜书时调用，query 传书名或关键词', 'query?', false, [], '找书窗口回执');
register('library.open_in_browser', '用应用内置学习浏览器打开公开网页或视频（统一持久化窗口，保留登录数据）；用户要求用内置浏览器打开链接、网站或看视频时调用', 'url title?', false, [], '浏览器打开回执');
register('bookshelf.import_url', '从用户已启用的推送链接读取正文', 'url', true);
register('bookshelf.discover', '查看已配置的候选正文链接');
register('bookshelf.remove', '将指定推送移入回收站', 'articleId', true);
register('library.list_articles', '通用书架');
register('footprints.list_inquiries', '课程提问足迹', 'spaceId');
register('footprints.search', '查找课程提问', 'spaceId query');
register('dictionary.lookup', '查单词', 'word');
register('dictionary.list_wordbooks', '词书目录');
register('settings.get_status', '读取记忆开关和版本状态');
register('files.list', '列出 Ice 工作区文件（可递归、按目录/扩展名过滤，支持 name/mtime/size 排序）', 'path? recursive? ext? sort? order?');
register('files.read', '分块读取工作区文本文件（支持 offset/limit 或 startLine/endLine，自动分页）', 'path offset? limit? startLine? endLine?');
register('files.read_many', '一次读取多个工作区文件或片段', 'paths offset? limit?');
register('files.stat', '读取工作区文件大小、行数、更新时间', 'path');
register('files.search', '在工作区文件中搜索关键词或正则（返回文件名、行号、上下文，支持 offset/limit 分页）', 'query path? regex? offset? limit?');
register('files.write', '创建/覆盖/追加工作区文本文件（支持子目录，长内容可用 append 分章写入，无需重复发全文）', 'path content mode? overwrite?', true);
register('files.patch', '局部修改工作区文本文件（可用 oldText/newText、edits 批量替换，或 startLine/endLine 原子替换行范围，避免整篇重发）', 'path oldText? newText? replaceAll? edits? startLine? endLine?', true);
register('files.move', '移动或重命名工作区文件', 'path destination', true);
register('files.delete', '删除工作区文件（可撤销）', 'path', true);
register('files.export_pdf', '把 Markdown/HTML/工作区文件排成真实 PDF（保存到工作区或资料库）', 'sourcePath? markdown? html? title? outputPath? saveToLibrary? spaceId?', true);
register('files.request_permission', '请求生成或修改文件授权，编辑须提供差异', 'operation path purpose preview scope content diff?', true, ['request_authorization']);
for (const action of ['create', 'edit'] as const) register(`files.${action}`, action === 'create' ? '生成已授权文件' : '保存已授权文件修改', 'grantId path content', true);
register('files.undo', '撤销文件操作（传 undoToken 撤销指定批次；省略 undoToken 时撤销本会话最近一次操作）', 'undoToken?', true, ['request_authorization']);
register('files.list_operations', '本会话文件操作');
register('deps.install', '经用户确认后，在 Ice 独立依赖目录安装 npm 或 pip 包（仅桌面本地服务）', 'manager package purpose', true, ['request_authorization']);
register('bookshelf.get_daily', '今日阅读推送');
register('bookshelf.refresh', '刷新已授权来源', '', true);
register('bookshelf.get_settings', '推送设置');
register('bookshelf.set_settings', '更新推送设置', 'enabled sources dailyLimit', true);
register('memory.list', '已确认记忆', 'spaceId?');
register('footprints.list_memories', '已确认记忆', 'spaceId?');
register('memory.search', '检索已确认记忆', 'query spaceId?');
register('memory.create', '添加候选记忆', 'category content spaceId?', true);
register('memory.update', '编辑记忆', 'memoryId content spaceId?', true);
register('memory.forget', '遗忘记忆', 'memoryId spaceId?', true);
register('memory.consolidate', '整理本地记忆候选', '', true);
register('memory.resolve_conflict', '解决记忆冲突', 'conflictId resolution content?', true);

register('coach.read_material_range', '读取材料区间', 'startBlock endBlock');
register('coach.read_draft_range', '读取草稿区间', 'startParagraph? endParagraph?');
register('coach.lookup_word_context', '语境查词', 'word sentence?');
register('coach.control_playback', '控制播放', 'action startBlock? endBlock? sentenceIndex?', true);
register('coach.switch_or_resume_task', '切换或恢复任务', 'mode? taskId? materialId? strategy?', true);
register('coach.select_recent_article', '选择近期文章', 'articleId? targetMode? listOnly?', true);
register('coach.generate_material', '生成练习材料', 'topic? kind? language? level? lengthHint? mode? basedOnCurrentMaterial? speakers?', true);
register('coach.manage_quiz', '出题、提示与判题', 'operation examStyle? count? delivery? startBlock? endBlock? questionId? answer?', true);
register('coach.grade_draft', '批改草稿', 'hintOnly? level? kind?', true);
register('coach.analyze_pronunciation', '分析发音', '', true);
register('coach.manage_expressions', '管理表达', 'operation query? text? meaning? example? userSentence?', true);
register('coach.get_learning_profile', '读取英语学习画像');

export function listIceCapabilities(mode: IceMode = 'ice'): IceCapability[] {
  return structuredClone([...catalog.values()].filter(c => (c.group === 'coach') === (mode === 'coach')));
}
const schemaOf = (c: IceCapability) => ({ type: 'function', function: { name: c.name.replace('.', '__'), description: c.description, parameters: c.inputSchema } });
export function getIceToolSchemas(mode: IceMode = 'ice') {
  return listIceCapabilities(mode).map(schemaOf);
}
const DEFAULT_ICE_CAPABILITY_NAMES = [
  'ice.current_context', 'ice.current_input', 'ice.list_capabilities', 'ice.search_capabilities', 'ice.list_skills', 'ice.read_skill',
  'files.list', 'files.read', 'files.read_many', 'files.stat', 'files.search', 'files.write', 'files.patch', 'files.move', 'files.delete', 'files.export_pdf',
  'library.list_articles', 'library.open_article', 'library.read_article', 'library.search_articles', 'library.save_markdown', 'library.search_books', 'library.open_in_browser', 'library.open_browser',
  'notes.search', 'notes.get', 'notes.create', 'notes.update', 'notes.append',
  'study.save', 'study.undo', 'wrongs.add', 'exam.save_outline', 'deps.install',
  'nav.open_today', 'nav.open_space', 'nav.open_lesson', 'nav.open_article', 'nav.open_exam', 'nav.open_review'
] as const;
export function defaultIceCapabilityNames(mode: IceMode = 'ice'): string[] {
  if (mode === 'coach') return [...catalog.values()].filter(c => c.group === 'coach').map(c => c.name);
  return [...DEFAULT_ICE_CAPABILITY_NAMES];
}
export function getIceToolSchemasFor(names: Iterable<string>, mode: IceMode = 'ice') {
  const allowed = new Set(names);
  return listIceCapabilities(mode).filter(c => allowed.has(c.name)).map(schemaOf);
}
export function searchIceCapabilities(query: string, mode: IceMode = 'ice'): IceCapability[] {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const scored: { cap: IceCapability; index: number; score: number; }[] = [];
  listIceCapabilities(mode).forEach((cap, index) => {
    const name = cap.name.toLowerCase();
    const title = cap.title.toLowerCase();
    const description = cap.description.toLowerCase();
    if (!terms.every(t => name.includes(t) || title.includes(t) || description.includes(t))) return;
    let score = 0;
    for (const term of terms) {
      if (name === term) score += 100;
      else if (name.includes(term)) score += 40;
      else if (title.includes(term)) score += 20;
      else score += 10;
    }
    scored.push({ cap, index, score });
  });
  return scored.sort((a, b) => b.score - a.score || a.index - b.index).map(item => item.cap);
}
export function fail(code: string, message: string, suggestions: string[] = []): IceToolError {
  return { ok: false, code, message, suggestions, recoverable: code !== 'denied' };
}
export const capability = (name: string) => catalog.get(name);
export function validate(name: string, args: Record<string, unknown>, mode: IceMode) {
  const cap = catalog.get(name);
  if (!cap || (cap.group === 'coach') !== (mode === 'coach')) return fail('not_supported', '当前没有这个接口');
  if (!args || typeof args !== 'object' || Array.isArray(args) || ![Object.prototype, null].includes(Object.getPrototypeOf(args))) return fail('invalid_input', '工具参数必须是对象');
  const { properties, required } = cap.inputSchema as { properties: Record<string, Field>; required: string[]; };
  const missing = required.filter(k => !Object.hasOwn(args, k) || args[k] == null || args[k] === '' || (Array.isArray(args[k]) && !args[k].length));
  const labels: Record<string, string> = { title: '名称', date: '日期', spaceIds: '关联课程', spaceId: '所属课程', examPlanId: '考试计划', front: '闪卡正面', back: '闪卡背面', markdown: '笔记正文' };
  if (missing.length) return fail('invalid_input', '请补充' + missing.map(k => labels[k] ?? k).join('、') + '。', missing);
  for (const [k, v] of Object.entries(args)) {
    if (!Object.hasOwn(properties, k)) return fail('invalid_input', '存在未声明的参数', [k]);
    const f = properties[k];
    const valid = f.type === 'array'
      ? Array.isArray(v) && v.length <= (f.items?.type === 'object' ? 50 : 100) && v.every(x =>
          f.items?.type === 'object'
            ? Boolean(x) && typeof x === 'object' && !Array.isArray(x) && Object.getPrototypeOf(x) === Object.prototype
            : typeof x === 'string' && x.trim())
      : f.type === 'integer' ? Number.isSafeInteger(v) : typeof v === f.type;
    const longField = ['content', 'markdown', 'html', 'text', 'newText', 'oldText'].includes(k);
    if (!valid || (typeof v === 'string' && (v.length > (longField ? 400000 : 64000) || (!v.trim() && (required.includes(k) || k.endsWith('Id') || k === 'title')))) ||
      (f.enum && !f.enum.includes(String(v)))) return fail('invalid_input', '请检查参数 ' + k, [k]);
  }
}
