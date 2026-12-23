import type { IceCapability, IceMode, IceToolError, IceUiEffect } from '../types';
import { ICE_ROUTE_TARGETS } from './context';
import { ICE_CAPABILITY_NAMES } from './names';

type Name = typeof ICE_CAPABILITY_NAMES[number];
const catalog = new Map<string, IceCapability>();
type Field = { type: string; items?: Field; enum?: string[]; };
const fields: Record<string, Field> = {
  spaceIds: { type: 'array', items: { type: 'string' } }, speakers: { type: 'array', items: { type: 'string' } },
  sources: { type: 'array', items: { type: 'string' } }, scope: { type: 'string', enum: ['once', 'session'] },
  category: { type: 'string', enum: ['preference', 'habit', 'goal', 'terminology', 'confusion'] },
  manager: { type: 'string', enum: ['npm', 'pip'] },
  resolution: { type: 'string', enum: ['keep_existing', 'replace', 'merge', 'keep_both'] }
};
for (const k of ['startBlock', 'endBlock', 'startParagraph', 'endParagraph', 'sentenceIndex', 'count', 'dailyLimit']) fields[k] = { type: 'integer' };
for (const k of ['enabled', 'basedOnCurrentMaterial', 'listOnly', 'hintOnly', 'isFavorite']) fields[k] = { type: 'boolean' };

function register(name: Name, title: string, signature = '', write = false, effects: IceUiEffect['type'][] = [], returns = '结构化执行结果') {
  const properties: Record<string, Field> = {};
  const required: string[] = [];
  for (const part of signature.split(' ').filter(Boolean)) {
    const key = part.replace('?', '');
    if (!part.endsWith('?')) required.push(key);
    properties[key] = fields[key] ?? { type: 'string' };
    if (key === 'kind' && name.startsWith('exam.')) properties[key] = { type: 'string', enum: ['quiz', 'midterm', 'final', 'other'] };
    if (key === 'operation' && name.startsWith('files.')) properties[key] = { type: 'string', enum: ['create', 'edit'] };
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
register('ice.list_capabilities', '列出可用能力');
register('ice.search_capabilities', '按名称或说明查找能力', 'query');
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
register('courses.list_materials', '课程资料列表', 'spaceId');
register('lessons.create', '创建课堂', 'spaceId title? date?', true);
register('lessons.update', '修改课堂标题、日期、状态、笔记或草稿', 'lessonId title? date? status? notesMarkdown? draftMarkdown?', true);
register('lessons.confirm_notes', '确认并保存课堂笔记', 'lessonId markdown', true);
register('lessons.delete', '删除课堂', 'lessonId', true);
register('lessons.get', '课堂详情', 'lessonId');
register('lessons.list_marks', '课堂标记', 'lessonId');
register('lessons.get_notes', '课堂确认笔记', 'lessonId');
register('notes.search', '搜索课程笔记', 'spaceId query');
register('notes.get', '读取课程笔记', 'spaceId noteId');
register('notes.create', '创建课程笔记', 'spaceId title markdown lessonId?', true);
register('notes.save_web_excerpt', '确认保存用户在受控浏览器选中的摘录', '', true, ['request_authorization']);
register('notes.save_from_answer', '保存当前课程会话中的回答', 'spaceId messageId', true);
register('exam.generate_outline', '生成或修改考试考点梳理；传 instruction 可按要求修复乱码、重排版式、增删或改写内容并另存新版', 'examPlanId instruction? outlineId? courseName?', true);
register('exam.create_questions', '生成考试题目', 'examPlanId count?', true);
register('notes.update', '更新课程笔记', 'spaceId noteId markdown title?', true);
register('notes.delete', '删除课程笔记', 'spaceId noteId', true);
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
register('library.import', '导入纯文本到通用阅读', 'title text', true);
register('library.import_url', '从网页链接导入文章到阅读空间', 'url title?', true);
register('library.update_article', '修改阅读资料标题或移动到课程', 'articleId title? spaceId?', true);
register('library.delete_article', '删除阅读资料', 'articleId', true);
register('library.open_browser', '打开受控浏览器面板', '', false, ['open_panel']);
register('bookshelf.import_url', '从用户已启用的推送链接读取正文', 'url', true);
register('bookshelf.discover', '查看已配置的候选正文链接');
register('bookshelf.remove', '将指定推送移入回收站', 'articleId', true);
register('library.list_articles', '通用书架');
register('footprints.list_inquiries', '课程提问足迹', 'spaceId');
register('footprints.search', '查找课程提问', 'spaceId query');
register('dictionary.lookup', '查单词', 'word');
register('dictionary.list_wordbooks', '词书目录');
register('settings.get_status', '读取记忆开关和版本状态');
register('files.list', '列出 Ice 工作区（或已授权文件夹）中的文件');
register('files.read', '读取 Ice 工作区中的文本文件', 'path');
register('files.request_permission', '请求生成或修改文件授权，编辑须提供差异', 'operation path purpose preview scope content diff?', true, ['request_authorization']);
for (const action of ['create', 'edit'] as const) register(`files.${action}`, action === 'create' ? '生成已授权文件' : '保存已授权文件修改', 'grantId path content', true);
register('files.undo', '撤销文件操作', 'undoToken', true, ['request_authorization']);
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
export function getIceToolSchemas(mode: IceMode = 'ice') {
  return listIceCapabilities(mode).map(c => ({ type: 'function', function: { name: c.name.replace('.', '__'), description: c.description, parameters: c.inputSchema } }));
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
    const valid = f.type === 'array' ? Array.isArray(v) && v.length <= 100 && v.every(x => typeof x === 'string' && x.trim()) :
      f.type === 'integer' ? Number.isSafeInteger(v) : typeof v === f.type;
    if (!valid || (typeof v === 'string' && (v.length > 64000 || (!v.trim() && (required.includes(k) || k.endsWith('Id') || k === 'title')))) ||
      (f.enum && !f.enum.includes(String(v)))) return fail('invalid_input', '请检查参数 ' + k, [k]);
  }
}
