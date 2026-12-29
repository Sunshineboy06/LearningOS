import type { IceCapability, IceMode, IcePageContext, IceToolError, IceUiEffect } from '../types';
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
  order: { type: 'string', enum: ['asc', 'desc'] },
  recurrence: { type: 'string', enum: ['once', 'daily', 'weekly'] },
  rating: { type: 'integer', enum: ['1', '2', '3', '4'] },
  goals: { type: 'array', items: { type: 'string' } },
  types: { type: 'array', items: { type: 'string' } },
  entityType: { type: 'string', enum: ['article', 'space', 'flashcard', 'knowledge_point', 'study_task', 'question', 'wrong_question', 'exam', 'memory', 'lesson', 'note', 'exam_plan'] }
};
for (const k of ['startBlock', 'endBlock', 'startParagraph', 'endParagraph', 'sentenceIndex', 'count', 'dailyLimit', 'offset', 'limit', 'startLine', 'endLine', 'page', 'difficulty', 'delayMinutes', 'weekday']) fields[k] = { type: 'integer' };
for (const k of ['enabled', 'basedOnCurrentMaterial', 'listOnly', 'hintOnly', 'isFavorite', 'overwrite', 'open', 'saveToLibrary', 'regex', 'replaceAll', 'recursive', 'memorized', 'unreadOnly', 'show', 'submit', 'keepOpen']) fields[k] = { type: 'boolean' };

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
    if (key === 'action' && name === 'browser.navigate') properties[key] = { type: 'string', enum: ['back', 'forward', 'reload'] };
    if (key === 'direction' && name === 'browser.scroll') properties[key] = { type: 'string', enum: ['up', 'down', 'top', 'bottom'] };
    if (key === 'section' && name === 'nav.open_reading') properties[key] = { type: 'string', enum: ['daily', 'shelf', 'discover', 'import'] };
    if (key === 'tab' && name === 'nav.open_notifications') properties[key] = { type: 'string', enum: ['alerts', 'tasks'] };
    if (key === 'target' && name === 'library.move_to_folder') properties[key] = { type: 'string', enum: ['english', 'unfiled'] };
    if (key === 'stage' && name === 'files.export_pdf') properties[key] = { type: 'string', enum: ['append', 'finish'] };
  }
  catalog.set(name, {
    name, title, description: title, group: name.split('.')[0] as IceCapability['group'],
    inputSchema: { type: 'object', properties, required, additionalProperties: false }, readOnly: !write, effects, returns
  });
}
register('ice.current_context', '读取当前页面与选区', 'query? role? limit?');
const currentContextCap = catalog.get('ice.current_context');
if (currentContextCap) {
  currentContextCap.description = '读取当前页面、选区与可交互控件（可传 query/role/limit 按关键词或角色过滤控件）';
}
register('ice.current_input', '读取本轮用户输入');
register('ice.list_capabilities', '列出可用能力名称（只列名称，不加载工具）');
register('ice.search_capabilities', '按关键词查找并加载能力（用 1-3 个短关键词，如 任务、错题、词书、回收站；加载后同一轮即可直接调用）', 'query');
register('ice.list_skills', '列出内置文档技能（讲义/复习提纲/试卷/报告/通用文档），用于生成文档前选择骨架');
register('ice.read_skill', '读取指定文档技能的内容骨架、格式与版式要求、模板和自检清单', 'id');
const routes: Record<string, string> = {
  space: 'spaceId? courseName?',
  lesson: 'lessonId',
  article: 'articleId',
  exam: 'examPlanId',
  english_coach: 'sessionId?',
  settings: 'section',
  search: 'query?',
  reading: 'section?',
  notifications: 'tab?'
};
const routeTitles: Record<(typeof ICE_ROUTE_TARGETS)[number], string> = {
  today: '今天',
  courses: '课程列表',
  space: '课程',
  lesson: '课堂',
  article: '文章',
  exams: '备考列表',
  exam: '考试',
  review: '复习',
  words: '单词',
  footprints: '足迹',
  english_coach: '英语 Coach',
  settings: '设置分区',
  search: '搜索',
  import: '导入',
  reading: '阅读',
  notifications: '消息提醒',
  ice_appearance: 'Ice 形象',
  convert: '文档转换',
  privacy: '隐私说明'
};
export const navigation = new Map<string, string>();
ICE_ROUTE_TARGETS.forEach((target) => {
  const name = ('nav.open_' + target + (target === 'settings' ? '_section' : '')) as Name;
  register(name, '打开' + routeTitles[target], routes[target] ?? '', false, ['navigate'], '页面回执');
  navigation.set(name, target);
});
const openReadingCap = catalog.get('nav.open_reading');
if (openReadingCap) {
  openReadingCap.description = '打开阅读页面，可用 section 指定分区：daily（今日推送）、shelf（书架）、discover（发现）、import（导入）';
}
const openTodayCap = catalog.get('nav.open_today');
if (openTodayCap) {
  openTodayCap.description = '打开「今天」概览页（今日待办、到期复习与学习续接；若要打开今日阅读推送请调用 nav.open_reading 且 section="daily"）';
}
const openNotificationsCap = catalog.get('nav.open_notifications');
if (openNotificationsCap) {
  openNotificationsCap.description = '打开消息提醒页面，可用 tab 指定 alerts（提醒列表）或 tasks（Ice 任务页/任务中心）';
}
const settingsSectionDesc = '打开设置页并定位到指定分区或细粒度子区块：大分区支持 ai（AI 与模型）、reading（阅读与语音）、backup（数据）、trash（回收站）、appearance（外观）、about（关于）、account（账号）、local（本地服务）、bookmarklet（网页小书签）；细粒度子区块支持 skin（学习空间风格）、theme（外观配色）、zoom（窗口与界面缩放）、voice（语音设置）、companion（伴学与回忆）、local-models（本地模型包）、model-tiers（模型分层）、providers（多服务商优先级）、budget（Token 预算与费用）、update（应用更新）';
const openSettingsCap = catalog.get('nav.open_settings_section');
if (openSettingsCap) openSettingsCap.description = settingsSectionDesc;
for (const [name, target] of [['review.open_review', 'review'], ['library.open_article', 'article'], ['english.open_coach', 'english_coach'], ['settings.open_section', 'settings']] as const) {
  register(name, '打开' + routeTitles[target], routes[target] ?? '', false, ['navigate']);
  navigation.set(name, target);
}
const settingsAliasCap = catalog.get('settings.open_section');
if (settingsAliasCap) settingsAliasCap.description = settingsSectionDesc;
for (const type of ['focus', 'highlight', 'scroll', 'open_panel', 'toast'] as const) {
  register('ui.' + type as Name, ({ focus: '聚焦', highlight: '高亮', scroll: '滚动到', open_panel: '打开面板', toast: '提示' })[type], type === 'toast' ? 'message' : 'target', false, [type]);
}
register('ui.click', '点击当前页面上的按钮、链接、标签、开关或菜单项（可用于切换深色/浅色主题或收起/展开侧栏等界面操作）', 'target', false, ['open_panel']);
register('ui.fill', '填写当前页面输入框、文本域，或选择下拉选项', 'target text?', false, ['fill']);
register('courses.list', '列出课程');
register('courses.create', '创建课程', 'name category? description?', true);
register('courses.update', '修改课程名称、分类、简介或收藏', 'spaceId name? category? description? isFavorite?', true);
register('courses.delete', '删除课程（移入回收站）', 'spaceId', true);
register('courses.restore', '恢复回收站中的课程', 'spaceId', true);
register('courses.get_overview', '课程概览', 'spaceId? courseName?');
register('courses.list_lessons', '课程课堂列表', 'spaceId? courseName?');
register('courses.list_materials', '列出课程资料（含标题、类型、页数、是否可读）', 'spaceId? courseName?');
register('courses.resolve', '按课程名称查找课程 id，用于把资料/笔记/错题放进指定课程', 'name');
register('lessons.create', '创建课堂', 'spaceId? courseName? title? date?', true);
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
register('review.get_due', '到期闪卡（不传 spaceId 时列出全部可用课程）', 'spaceId?');
register('review.list_flashcards', '课程闪卡（不传 spaceId 时列出全部可用课程）', 'spaceId?');
register('review.create_flashcard', '创建闪卡', 'spaceId? courseName? front back', true);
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
register('plan.list_tasks', '列出学习任务（不传 spaceId 时列出全部可用课程）', 'spaceId?');
register('plan.create_task', '创建学习任务', 'spaceId? courseName? title dueDate?', true);
register('plan.update_task', '修改学习任务标题、截止日期或状态', 'spaceId? taskId title? dueDate? status?', true);
register('plan.cancel_task', '取消学习任务', 'spaceId? taskId', true);
register('english.handoff_to_coach', '创建英语精读会话并打开', 'title text', true, ['navigate']);
register('english.list_coach_sessions', '英语会话目录');
register('library.import', '把正文保存到应用资料库/课程资料/阅读书架文件夹；Markdown 自动按渲染资料保存', 'title text spaceId? courseName? folderId? folderName?', true);
register('library.save_markdown', '把整理好的 Markdown 或 HTML 直接保存到资料库、课程资料或阅读书架文件夹（打开即渲染排版，不需要手动复制）', 'title? markdown? html? workspacePath? format? spaceId? courseName? folderId? folderName? source? open?', true);
register('library.list_folders', '列出阅读区书架的全部文件夹（课程文件夹、英语资料与自定义文件夹及各自资料数）');
register('library.create_folder', '在阅读区书架新建自定义分类文件夹（同名则直接返回已有文件夹）', 'name', true);
register('library.move_to_folder', '把资料放入阅读区书架的指定文件夹（支持自定义文件夹 folderId/folderName，没有时自动新建；也支持课程 spaceId/courseName、英语资料 target="english" 或移回根目录 target="unfiled"）', 'articleId folderId? folderName? spaceId? courseName? target?', true);
register('library.read_article', '分页读取应用内资料或课程资料正文（供读取后生成总结/讲义/模拟题）', 'articleId offset? limit?');
register('library.search_articles', '在应用资料库/课程资料中搜索关键词', 'query spaceId? limit?');
register('library.import_url', '从网页链接导入文章到阅读空间', 'url title?', true);
register('library.update_article', '修改资料标题、移动课程或更新 Markdown/HTML 正文（覆盖已有正文需 overwrite: true，旧版本会保留供撤销）', 'articleId title? spaceId? markdown? html? workspacePath? format? overwrite?', true);
register('library.delete_article', '删除阅读资料', 'articleId', true);
register('library.open_browser', '打开当前页面的网页资料对照面板（仅课堂、课程资料、备考页面可用）', '', false, ['open_panel']);
register('library.search_books', '打开应用内置学习浏览器（Z-Library）搜索图书或教材；用户说 zlib、zlibrary、找书、搜书时调用，query 传书名或关键词', 'query?', false, [], '找书窗口回执');
register('library.open_in_browser', '用应用内置学习浏览器打开公开网页或视频供用户查看（弹出持久化窗口并保留登录数据）；仅当用户希望亲自打开网站、链接或看视频时调用。用户要自己看/继续浏览这个页面时传 keepOpen: true，窗口在回合结束后保留；只是借浏览器取资料再总结时不传，临时窗口会自动关闭', 'url title? keepOpen?', true, ['open_panel'], '浏览器打开回执');
register('browser.read', '读取内置学习浏览器当前页面：标题、网址、正文与可交互元素（带 ref）；长网页可用 offset/limit 分页续读（默认 offset=0、limit=6000，最大 20000）', 'offset? limit?', false, [], '当前页面快照');
register('browser.click', '点击内置学习浏览器页面上的元素（ref 来自 browser.read，会先滚动到可见位置并等待页面响应）', 'ref', true, [], '点击回执');
register('browser.fill', '填写内置学习浏览器页面上的输入框、文本域或选择下拉选项（ref 来自 browser.read；传 submit: true 可自动提交搜索或表单）', 'ref text submit?', true, [], '填写回执');
register('browser.navigate', '在内置学习浏览器中打开网页进行查阅或搜索（默认后台静默加载，任务结束后自动关闭；需要显示窗口给用户看时传 show: true），或执行后退/前进/刷新', 'url? action? show?', true, [], '浏览回执');
register('browser.find', '在内置学习浏览器当前页面正文中查找文字，返回匹配片段与上下文', 'query', false, [], '查找结果');
register('browser.scroll', '滚动内置学习浏览器页面（direction 可选 up/down/top/bottom）', 'direction', true, [], '滚动位置');
register('browser.close', '关闭应用内置学习浏览器独立窗口', '', true, [], '关闭回执');
register('background.schedule', '安排一个到点自动执行或定时提醒的 Ice 后台任务（支持单次 once 或周期 daily/weekly，每周可用 weekday 0-6 指定周日到周六；完成后写入通知中心，可用 background.list 查看进度与结果）', 'title? prompt runAt? delayMinutes? recurrence? weekday?', true, [], '后台任务记录');
register('background.list', '列出已安排、运行中或已完成的 Ice 后台任务及周期/进度摘要', '', false, [], '后台任务列表');
register('background.cancel', '取消尚未执行、正在执行或周期重复中的后台任务', 'id', true, [], '后台任务记录');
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
const filesWriteCap = catalog.get('files.write');
if (filesWriteCap) {
  filesWriteCap.description = '创建/覆盖/追加文本文件（支持 HTML/网页版、Markdown、讲义、复习提纲、试卷、报告等文档，写入后自动同步到阅读书架；长内容可用 mode:"append" 分章写入）';
}
register('files.patch', '局部修改工作区文本文件（可用 oldText/newText、edits 批量替换，或 startLine/endLine 原子替换行范围，避免整篇重发）', 'path oldText? newText? replaceAll? edits? startLine? endLine?', true);
register('files.move', '移动或重命名工作区文件', 'path destination', true);
register('files.delete', '删除工作区文件（可撤销）', 'path', true);
register('files.export_pdf', '把 Markdown/HTML/工作区文件排成真实 PDF（保存到工作区或资料库；超长文档可分章传 stage:"append" 暂存，最后传 stage:"finish" 合并导出完整 PDF）', 'sourcePath? markdown? html? title? outputPath? saveToLibrary? spaceId? stage?', true);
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
register('knowledge.list_points', '列出课程知识点与掌握度（不传 spaceId 时列出全部可用课程）', 'spaceId? courseName?');
register('knowledge.delete_point', '删除课程知识点（移入回收站可恢复）', 'spaceId? courseName? pointId', true);
register('vocab.list_books', '列出词书和我的词书进度（含词书 id、是否已加入、当前词书、已掌握数与进度）');
register('vocab.today', '读取当前词书今日要学的新词、已学数量与待复习数量');
register('vocab.add_book', '把词书加入我的词书', 'bookId', true);
register('vocab.remove_book', '从我的词书移除词书', 'bookId', true);
register('vocab.set_active_book', '切换当前学习的词书', 'bookId', true);
register('vocab.set_daily_new', '设置每日新词数量（1-200）', 'count', true);
register('vocab.set_goals', '设置词汇学习目标（cet4/cet6/kaoyan/ielts/toefl）', 'goals', true);
register('vocab.learn_word', '记录一个单词的学习结果（rating：1 忘记 / 2 模糊 / 3 认识 / 4 熟练）', 'word rating', true);
register('vocab.set_memorized', '标记或取消单词为已掌握', 'word memorized', true);
register('trash.list', '查看回收站项目（不传 entityType 时一次返回全部类型，不要逐类重复查询）', 'entityType?');
register('trash.restore', '从回收站恢复误删的项目', 'id', true);
register('search.global', '在全部本地数据中全局搜索（课程、资料、页面、笔记、闪卡、单词、任务、错题、记忆、课堂、提问等），返回标题、片段与页面路由', 'query spaceId? types? limit?');
register('stats.summary', '读取学习统计概览（今日阅读词数、目标、连续天数、本周阅读、待复习与收藏单词数）');
register('notifications.list', '列出通知中心消息（可只看未读）', 'unreadOnly? limit?');
register('notifications.mark_read', '把通知标为已读（不传 id 则全部已读）', 'id?', true);
register('settings.set_memory_enabled', '开启或关闭长期记忆总开关', 'enabled', true);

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

const capabilitiesByMode: Record<IceMode, IceCapability[]> = {
  ice: [...catalog.values()].filter((c) => c.group !== 'coach'),
  coach: [...catalog.values()].filter((c) => c.group === 'coach')
};
const schemaOf = (c: IceCapability) => ({ type: 'function', function: { name: c.name.replace('.', '__'), description: c.description, parameters: c.inputSchema } });
type ToolSchema = ReturnType<typeof schemaOf>;
const freezeSchema = (schema: ToolSchema): ToolSchema => {
  Object.freeze(schema.function.parameters);
  Object.freeze(schema.function);
  return Object.freeze(schema);
};
const schemaEntriesByMode: Record<IceMode, ReadonlyArray<{ name: string; schema: ToolSchema }>> = {
  ice: capabilitiesByMode.ice.map((c) => ({ name: c.name, schema: freezeSchema(schemaOf(c)) })),
  coach: capabilitiesByMode.coach.map((c) => ({ name: c.name, schema: freezeSchema(schemaOf(c)) }))
};
const schemasByMode: Record<IceMode, ToolSchema[]> = {
  ice: schemaEntriesByMode.ice.map((entry) => entry.schema),
  coach: schemaEntriesByMode.coach.map((entry) => entry.schema)
};
const capabilityNamesByMode: Record<IceMode, string[]> = {
  ice: capabilitiesByMode.ice.map((c) => c.name),
  coach: capabilitiesByMode.coach.map((c) => c.name)
};

export function listIceCapabilities(mode: IceMode = 'ice'): IceCapability[] {
  return structuredClone(capabilitiesByMode[mode]);
}
export function getIceToolSchemas(mode: IceMode = 'ice'): ToolSchema[] {
  return schemasByMode[mode];
}
export function iceCapabilityNames(mode: IceMode = 'ice'): readonly string[] {
  return capabilityNamesByMode[mode];
}
const DEFAULT_ICE_CAPABILITY_NAMES = [
  'ice.current_context', 'ice.current_input', 'ice.list_capabilities', 'ice.search_capabilities', 'ice.list_skills', 'ice.read_skill',
  'library.list_articles', 'library.open_article', 'library.read_article', 'library.search_articles',
  'notes.search', 'notes.get',
  'files.list', 'files.read', 'files.search'
] as const;

/**
 * Local keyword rules that preload capability groups for a turn, so the model can call them
 * directly instead of spending an extra round on ice.search_capabilities. Unmatched requests
 * still reach the full catalog through ice.search_capabilities.
 */
const AUTO_ENABLE_RULES: ReadonlyArray<{ pattern: RegExp; groups?: readonly string[]; names?: readonly string[] }> = [
  { pattern: /闪卡|卡片|记忆卡|抽认卡|背诵卡|制卡/, groups: ['review'] },
  { pattern: /复习|到期/, groups: ['review'], names: ['nav.open_review'] },
  { pattern: /错题|做错|错题本|掌握/, groups: ['wrongs'] },
  { pattern: /考试|考点|模拟考|模拟题|真题|期末|期中|测验|冲刺|备考|押题|考纲|刷题|试卷/, groups: ['exam'], names: ['nav.open_exams'] },
  { pattern: /任务|计划|待办|日程|截止|打卡/, groups: ['plan'] },
  { pattern: /课程|学期|科目|新建课|建课|选课/, groups: ['courses'], names: ['nav.open_courses'] },
  { pattern: /课堂|课次|上课|板书|听课/, groups: ['lessons'] },
  { pattern: /单词|查词|词典|释义|音标|词义|词书|词汇/, groups: ['dictionary'] },
  { pattern: /英语|口语|听力|写作|作文|批改|发音|跟读|陪练|翻译|表达库/, groups: ['english'] },
  { pattern: /记忆|记住|忘记|遗忘|偏好/, groups: ['memory'] },
  { pattern: /足迹|提问记录|我问过|之前问|历史问题|问题库/, groups: ['footprints'] },
  { pattern: /知识点|知识图谱|薄弱点|掌握度/, groups: ['knowledge'] },
  { pattern: /推送|每日|周刊|外刊|资讯|书架|订阅/, groups: ['bookshelf'], names: ['nav.open_reading'] },
  { pattern: /设置|配置|主题|皮肤|空间风格|界面缩放|语音设置|伴学|本地模型|模型分层|服务商|预算|费用|账号|登录|版本|升级|检查更新|应用更新|api|key/, groups: ['settings'], names: ['nav.open_settings_section'] },
  { pattern: /打开|进入|跳到|跳转|前往|切到|切换到|回到|导航|定位到|页面|界面|首页/, groups: ['nav'] },
  { pattern: /高亮|滚动|点击|勾选|聚焦/, groups: ['ui'] },
  { pattern: /安装|依赖|npm|pip/, groups: ['deps'] },
  { pattern: /资料|文章|文献|阅读|导入|资料库|教材|电子书|找书|搜书|zlib|zlibrary|文件夹|书架|分类/, groups: ['library'] },
  { pattern: /浏览器|网页|网址|链接|网站|视频|上网|联网|网上搜|网上|官网|github|文档站|在线查|搜一下|查一下|百度|谷歌|必应|维基/, names: ['library.search_books', 'library.open_in_browser', 'library.open_browser', 'browser.read', 'browser.click', 'browser.fill', 'browser.navigate', 'browser.find', 'browser.scroll', 'browser.close'] },
  { pattern: /后台任务|定时任务|后台执行|稍后执行|到点|预约任务|定时执行|定时提醒|提醒我|过.{1,4}(?:分钟|小时)|(?:明天|后天|今晚).{0,6}(?:点|时|早|上|下|晚)|每天.{0,8}(?:帮|执行|整理|提醒)/, groups: ['background'] },
  { pattern: /笔记|知识库/, groups: ['notes'] },
  { pattern: /保存|存到|存入|记下来|记到|收进|归档|帮我记|写入|收藏/, names: ['study.save', 'study.undo', 'notes.create', 'notes.append', 'notes.update', 'library.save_markdown', 'files.write'] },
  { pattern: /文件|工作区|pdf|导出|讲义|文档|报告|手册|提纲|排版|重排|乱码|markdown|html|网页版|模板/, names: ['files.write', 'files.patch', 'files.move', 'files.delete', 'files.export_pdf', 'files.stat', 'files.read_many', 'library.save_markdown', 'notes.create', 'notes.append'] },
  { pattern: /背单词|词书|词汇书|每日新词|生词|记单词|学单词|背词|词汇量|单词书|单词计划|学习单词|单词学习/, groups: ['vocab', 'dictionary'] },
  { pattern: /回收站|误删|恢复删除|还原删除/, groups: ['trash'] },
  { pattern: /全局搜索|搜索所有|搜一下|找一下|全库搜索|全局查找|搜遍|全部数据/, groups: ['search'] },
  { pattern: /通知|消息中心|消息提醒|提醒中心|未读消息|提醒消息|任务页|任务中心/, groups: ['notifications'], names: ['nav.open_notifications'] },
  { pattern: /ice\s*形象|形象|换装|桌宠|缩放/, names: ['nav.open_ice_appearance'] },
  { pattern: /文档转换|格式转换/, names: ['nav.open_convert'] },
  { pattern: /隐私说明|隐私政策|隐私/, names: ['nav.open_privacy'] },
  { pattern: /学习统计|数据统计|学了多少|坚持了几天|连续天数|打卡记录|阅读统计|学习情况|学习概览|数据概览|学习进度/, groups: ['stats'] },
  { pattern: /今天(?:的|有|要|还|任务|安排|计划|学|复习|待办)|今日(?:任务|安排|计划|学习|复习|待办|概览)/, names: ['nav.open_today', 'stats.summary', 'plan.list_tasks', 'review.get_due', 'notifications.list'] },
  { pattern: /开关|按钮|输入框|下拉|勾选|选项|滑块|弹窗|菜单|标签页|页签|点一下|点击|填写|滚动|高亮|聚焦|深色|浅色|暗黑|护眼|侧栏|侧边栏|左边栏|右边栏|收起|展开|折叠|切换/, groups: ['ui'] }
];

export function autoEnableCapabilityNames(text: string, mode: IceMode = 'ice'): string[] {
  if (mode !== 'ice' || !text) return [];
  const input = text.toLowerCase();
  const picked = new Set<string>();
  for (const rule of AUTO_ENABLE_RULES) {
    if (!rule.pattern.test(input)) continue;
    for (const group of rule.groups ?? []) {
      for (const cap of catalog.values()) {
        if ((cap.group as string) === group && cap.group !== 'coach') picked.add(cap.name);
      }
    }
    for (const name of rule.names ?? []) {
      const cap = catalog.get(name);
      if (cap && cap.group !== 'coach') picked.add(name);
    }
  }
  return [...picked];
}

export function defaultIceCapabilityNames(mode: IceMode = 'ice'): string[] {
  if (mode === 'coach') return [...catalog.values()].filter(c => c.group === 'coach').map(c => c.name);
  return [...DEFAULT_ICE_CAPABILITY_NAMES];
}

const GROUP_KEYWORDS: Record<string, readonly string[]> = {
  review: ['闪卡', '卡片', '抽认卡', '记忆卡', '制卡', '背诵卡', '复习', '到期'],
  wrongs: ['错题', '错题本', '做错', '错题练习'],
  exam: ['考试', '考点', '模拟考', '模拟题', '真题', '期末', '期中', '测验', '冲刺', '备考', '押题', '考纲', '刷题', '试卷'],
  plan: ['任务', '计划', '待办', '日程', '截止', '打卡', '安排', '日历'],
  courses: ['课程', '学期', '科目', '建课', '选课', '新建课'],
  lessons: ['课堂', '课次', '上课', '板书', '听课'],
  notes: ['笔记', '知识库'],
  knowledge: ['知识点', '知识图谱', '薄弱点', '掌握度'],
  vocab: ['背单词', '词书', '词汇书', '每日新词', '生词', '词汇量', '单词书', '记单词', '学单词', '背词', '词表', '已背', '学习单词', '单词计划'],
  dictionary: ['查词', '词典', '释义', '音标', '词义', '查单词'],
  english: ['英语', '口语', '听力', '写作', '作文', '批改', '发音', '跟读', '陪练', '表达库'],
  memory: ['记忆', '记住', '忘记', '遗忘', '偏好'],
  footprints: ['足迹', '提问记录', '我问过', '之前问', '历史问题', '问题库'],
  bookshelf: ['推送', '每日', '周刊', '外刊', '资讯', '书架', '订阅'],
  settings: ['设置', '配置', '主题', '配色', '皮肤', '空间风格', '界面缩放', '缩放', '语音设置', '伴学', '本地模型', '模型分层', '服务商', '预算', '费用', '账号', '登录', '版本', '升级', '检查更新', '应用更新', '记忆开关'],
  library: ['资料', '文章', '文献', '阅读', '导入', '资料库', '教材', '电子书', '找书', '搜书', 'zlib', 'zlibrary', '网页', '网址', '链接', '网站', '视频', '浏览器', '文件夹', '书架', '分类'],
  browser: ['浏览器', '网页', '页面', '点击', '填写', '输入框', '下拉', '滚动', '链接', '网址', '视频', '关闭', '上网', '联网', '官网', 'github', '文档站', '网上', '搜一下', '查一下'],
  background: ['后台任务', '定时任务', '定时', '后台', '稍后', '到点', '预约', '提醒我', '定时提醒', '明天', '后天', '周期任务'],
  files: ['文件', '工作区', 'pdf', '导出', '讲义', '文档', '报告', '手册', '提纲', '排版', '重排', '乱码', 'markdown', 'html', '网页版', '模板'],
  study: ['保存', '存到', '存入', '记下来', '记到', '收进', '归档', '收藏', '撤销'],
  trash: ['回收站', '恢复', '还原', '误删', '彻底删除', '清空回收站'],
  search: ['全局搜索', '搜索', '查找', '搜一下', '找一下', '检索', '搜索所有', '全部数据'],
  stats: ['学习统计', '数据统计', '学了多少', '坚持了几天', '连续天数', '打卡记录', '阅读统计', '学习情况', '学习概览', '数据概览', '统计'],
  notifications: ['通知', '消息中心', '消息提醒', '提醒中心', '未读', '提醒消息', '任务页', '任务中心'],
  deps: ['安装', '依赖', 'npm', 'pip'],
  nav: ['打开', '进入', '跳到', '跳转', '前往', '切到', '切换到', '回到', '导航', '定位到', '页面', '界面', '首页', '课程列表', '备考列表', '消息提醒', '任务页', '换装', '形象', '文档转换', '隐私'],
  ui: ['高亮', '滚动', '点击', '勾选', '聚焦', '填写', '按钮', '输入框', '深色', '浅色', '暗黑', '主题', '侧栏', '侧边栏', '左边栏', '右边栏', '收起', '展开', '折叠', '切换', '开关', '滑块', '菜单', '标签'],
  ice: ['当前页面', '当前上下文']
};

const SEARCH_STOP_WORDS = new Set([
  '帮我', '请', '一下', '怎么', '如何', '怎样', '把', '给', '我', '要', '想', '可以', '能', '吗', '呢', '吧',
  '的', '了', '和', '与', '及', '并', '然后', '再', '这个', '那个', '一个', '一些', '所有', '查看', '看看',
  '告诉', '需要', '应该', '进行', '操作', '功能', '什么', '有哪些', '哪些', '里', '中', '上', '到', '在', '是',
  '有', '没', '就', '都', '也', '还', '很', '来', '去', '用', '对', '向', '从', '让', '被', '跟', '或', '或者',
  '如果', '那么', '这', '那', '它', '他', '她', '你', '您', '我们', '咱们'
]);

function searchTokens(query: string): string[] {
  const normalized = query.toLowerCase().trim()
    .replace(/([\u4e00-\u9fff])([a-z0-9])/g, '$1 $2')
    .replace(/([a-z0-9])([\u4e00-\u9fff])/g, '$1 $2');
  const parts = normalized
    .split(/[\s,，。.！!？?、;；:：/\\|"'“”‘’()（）【】\[\]{}<>《》]+/)
    .filter(Boolean);
  const tokens = parts.filter((part) => !SEARCH_STOP_WORDS.has(part));
  return tokens.length ? tokens : parts;
}

function chineseBigrams(text: string): string[] {
  const chars = text.replace(/[^\u4e00-\u9fff]/g, '');
  const grams: string[] = [];
  for (let i = 0; i < chars.length - 1; i++) grams.push(chars.slice(i, i + 2));
  return [...new Set(grams)];
}

/** Capabilities preloaded while the user is on a matching page, so page-aware requests need no discovery round. */
const PAGE_CAPABILITY_NAMES: Partial<Record<IcePageContext['page'], readonly string[]>> = {
  review: ['review.get_due', 'review.list_flashcards', 'review.create_flashcard', 'review.update_flashcard', 'review.delete_flashcard', 'nav.open_review'],
  words: ['vocab.list_books', 'vocab.today', 'vocab.add_book', 'vocab.remove_book', 'vocab.set_active_book', 'vocab.set_daily_new', 'vocab.learn_word', 'vocab.set_memorized', 'dictionary.lookup', 'dictionary.list_wordbooks', 'nav.open_words'],
  reading: ['bookshelf.get_daily', 'bookshelf.discover', 'bookshelf.get_settings', 'bookshelf.set_settings', 'bookshelf.refresh', 'bookshelf.import_url', 'bookshelf.remove', 'library.list_articles', 'library.list_folders', 'library.create_folder', 'library.move_to_folder', 'library.search_books', 'library.open_in_browser', 'browser.read', 'browser.click', 'browser.fill', 'browser.navigate', 'browser.find', 'browser.scroll', 'nav.open_reading'],
  english: ['english.list_coach_sessions', 'english.handoff_to_coach', 'english.open_coach', 'vocab.list_books', 'vocab.today', 'vocab.learn_word', 'vocab.set_memorized', 'nav.open_english_coach'],
  exam: ['exam.list_plans', 'exam.get_plan', 'exam.get_overview', 'exam.get_drill', 'exam.create_plan', 'exam.update_plan', 'exam.generate_outline', 'exam.save_outline', 'exam.create_questions', 'wrongs.list', 'wrongs.add', 'wrongs.resolve', 'nav.open_exam'],
  footprints: ['footprints.list_inquiries', 'footprints.search', 'memory.list', 'memory.search', 'notes.search', 'notes.get', 'trash.list', 'nav.open_footprints'],
  settings: ['settings.get_status', 'settings.set_memory_enabled', 'nav.open_settings_section']
};

export function pageCapabilityNames(page: IcePageContext['page'], mode: IceMode = 'ice'): string[] {
  if (mode !== 'ice') return [];
  const names = PAGE_CAPABILITY_NAMES[page] ?? [];
  return names.filter((name) => {
    const cap = catalog.get(name);
    return Boolean(cap && cap.group !== 'coach');
  });
}

export function getIceToolSchemasFor(names: Iterable<string>, mode: IceMode = 'ice') {
  const allowed = new Set(names);
  const out: ToolSchema[] = [];
  for (const entry of schemaEntriesByMode[mode]) if (allowed.has(entry.name)) out.push(entry.schema);
  return out;
}
export function searchIceCapabilities(query: string, mode: IceMode = 'ice'): IceCapability[] {
  const raw = query.toLowerCase().trim();
  if (!raw) return [];
  const tokens = searchTokens(raw);
  const scored: { cap: IceCapability; index: number; score: number; }[] = [];
  capabilitiesByMode[mode].forEach((cap, index) => {
    const name = cap.name.toLowerCase();
    const title = cap.title.toLowerCase();
    const description = cap.description.toLowerCase();
    const hay = `${name} ${title} ${description}`;
    let score = 0;
    if (name === raw) score += 200;
    else if (raw.length >= 3 && name.includes(raw)) score += 80;
    for (const token of tokens) {
      if (name === token) score += 120;
      else if (name.includes(token)) score += token.length >= 2 ? 48 : 16;
      if (title.includes(token)) score += 30;
      if (description.includes(token)) score += 14;
      const grams = chineseBigrams(token);
      if (grams.length) {
        const hits = grams.filter((gram) => hay.includes(gram)).length;
        score += Math.min(24, hits * 7);
      }
    }
    for (const keyword of GROUP_KEYWORDS[cap.group] ?? []) {
      if (raw.includes(keyword)) score += 34;
      else if (tokens.some((token) => token.length >= 2 && (keyword.includes(token) || token.includes(keyword)))) score += 16;
    }
    // Search verbs should favour abilities that actually search, read or list.
    if (/搜|找|查|检索/.test(raw) && /搜索|查找|检索|查询|查阅|读取|列出/.test(hay)) score += 8;
    // Web lookup cues favour navigating to a public page rather than clicking/scrolling blindly.
    if (/官网|github|网站|网页|文档站|网上|看看/.test(raw) && cap.name === 'browser.navigate') score += 18;
    // Opening a public site or watching video in the built-in browser favours browser open/navigate tools.
    if (/浏览器|视频|网站/.test(raw) && !/找书|搜书|zlib/.test(raw) && (cap.name === 'library.open_in_browser' || cap.name === 'browser.navigate')) score += 55;
    // Writing HTML/Markdown/web-page documents favours files.write ahead of PDF-only export.
    if (/(?:html|markdown|\bmd\b|网页版|讲义|提纲|试卷|报告|笔记|文档)/.test(raw) && !/pdf/.test(raw) && cap.name === 'files.write') score += 32;
    // Scheduling / reminder cues favour creating a background task over listing/cancelling.
    if (/提醒我|定时提醒|安排|预约|(?:明天|后天|每天).{0,6}(?:点|时|提醒)/.test(raw) && cap.name === 'background.schedule') score += 22;
    if (score > 0) scored.push({ cap, index, score });
  });
  return scored.sort((a, b) => b.score - a.score || a.index - b.index).map((item) => item.cap);
}
const SEARCH_QUERY_KEYS = ['query', 'queries', 'keywords', 'keyword', 'q', 'queryText', 'text', 'search', 'terms', '关键词', '搜索词', 'query_text'];
const SEARCH_QUERY_LIMIT = 240;

/** Host-side tolerance for search calls: models often use aliases, arrays or empty args. */
export function normalizeSearchArgs(args: unknown, fallbackQuery = ''): Record<string, unknown> {
  const parts: string[] = [];
  const collect = (value: unknown) => {
    if (typeof value === 'string') {
      const text = value.trim();
      if (text) parts.push(text);
    } else if (typeof value === 'number') {
      parts.push(String(value));
    } else if (Array.isArray(value)) {
      value.forEach(collect);
    } else if (value && typeof value === 'object') {
      Object.values(value).forEach(collect);
    }
  };
  if (args && typeof args === 'object' && !Array.isArray(args)) {
    const record = args as Record<string, unknown>;
    for (const key of SEARCH_QUERY_KEYS) {
      if (Object.hasOwn(record, key)) {
        collect(record[key]);
        if (parts.length) break;
      }
    }
    if (!parts.length) {
      for (const value of Object.values(record)) {
        if (typeof value === 'string' || Array.isArray(value)) collect(value);
        if (parts.length) break;
      }
    }
  } else if (typeof args === 'string' || Array.isArray(args)) {
    collect(args);
  }
  if (!parts.length && fallbackQuery.trim()) parts.push(fallbackQuery.trim());
  const query = Array.from(new Set(parts)).join(' ').replace(/\s+/g, ' ').trim().slice(0, SEARCH_QUERY_LIMIT);
  return query ? { query } : {};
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
