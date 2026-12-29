import { iceCue } from '../../iceVoiceEvents';
import type { IceToolResult } from '../types';

const completed: Record<string, string> = {
  'courses.create': 'course_05', 'lessons.confirm_notes': 'course_09',
  'review.create_flashcard': 'review_01', 'exam.create_questions': 'exam_01',
  'wrongs.add': 'exam_10', 'plan.create_task': 'today_08',
  'library.import': 'read_05', 'library.import_url': 'read_05', 'bookshelf.import_url': 'read_05',
  'library.open_in_browser': 'read_12', 'browser.navigate': 'read_12',
  'memory.create': 'trace_01', 'memory.forget': 'trace_02', 'memory.update': 'trace_01',
  'files.export_pdf': 'file_02', 'files.edit': 'file_06', 'files.patch': 'file_06',
  'library.save_markdown': 'file_03', 'notes.create': 'file_03', 'notes.update': 'file_03',
  'study.save': 'file_03', 'files.move': 'file_06'
};

export function toolCue(name: string, status: string, result?: IceToolResult, args?: Record<string, unknown>): string[] {
  if (status === 'running') {
    if (name.startsWith('nav.')) return ['chat_23'];
    if (/search|\.find$/.test(name)) return ['chat_07'];
    if (/^(library.read_article|files.read|files.read_many|coach.read_material_range)$/.test(name)) return ['chat_08'];
    if (name === 'files.stat') return ['chat_09'];
    if (name === 'memory.consolidate' || name === 'exam.generate_outline') return ['chat_10'];
    if (/^files\.(create|write|export_pdf)$/.test(name)) return ['file_07'];
    return [];
  }
  if (status === 'cancelled') return ['chat_15'];
  if (status !== 'done' || result?.ok === false) {
    const code = result?.ok === false ? result.code : '';
    if (code === 'cancelled') return ['chat_15'];
    if (code === 'conflict' && name === 'files.create') return ['file_09'];
    if (name === 'files.export_pdf') return ['file_08'];
    if (code === 'denied' || code === 'permission_denied') return ['safe_09'];
    if (code === 'expired') return ['safe_04'];
    if (code === 'timeout') return ['safe_11'];
    if (code === 'not_found' && name.includes('search')) return ['chat_20'];
    if (name === 'files.read') return ['safe_10'];
    if (name === 'study.save' || name === 'library.save_markdown') return ['safe_13'];
    return result?.ok === false && result.recoverable ? ['safe_06'] : ['safe_05'];
  }
  const data = result?.ok ? result.data : null;
  if (/search|\.find$/.test(name)) {
    const items = Array.isArray(data) ? data : (data as {items?:unknown[]})?.items;
    if (Array.isArray(items) && !items.length) return ['chat_20'];
    if (items?.length && name === 'footprints.search') return ['trace_03'];
  }
  if (name === 'files.write' || name === 'files.create') {
    const path = String(args?.path ?? '');
    return [/\.svg$/i.test(path) ? 'file_05' : /\.(md|html|docx|pdf)$/i.test(path) ? 'file_01' : 'file_03'];
  }
  if (name === 'plan.update_task') {
    if (args?.status === 'done') return ['today_06'];
    if (typeof args?.dueDate === 'string' && /明天|tomorrow/i.test(args.dueDate)) return ['today_10'];
    return ['today_09'];
  }
  if (completed[name]) return [completed[name]];
  return /\.(create|update|append|restore|delete|undo)$/.test(name) ? ['chat_13'] : [];
}

// Short social turns only. Never modify the model input, tool selection or reply.
export function greetTurn(text: string) {
  const line = text.trim().replace(/[。！!～~，,？?]+$/u, '');
  if (/^(你好|嗨|哈喽|早上好|下午好|晚上好|hello|hi)$/i.test(line)) return iceCue('pet_07');
  if (/^(谢谢你?|谢啦|多谢|感谢你?|谢谢冰|谢谢 ?ice)$/i.test(line)) return iceCue('pet_11','pet_12');
  if (/^(再见|拜拜|回头见)$/.test(line)) return iceCue('pet_13');
  if (/^晚安(啦|哦)?$/.test(line)) return iceCue('pet_14');
  if (/^(我)?(好累|太累了|累了|学累了)$/.test(line)) return iceCue('today_12');
  if (/^(我)?(不想学了?|学不进去|又拖延了)$/.test(line)) return iceCue('today_11');
  if (/^(今天就到这[里儿]吧?|结束学习)$/.test(line)) return iceCue('today_13');
  iceCue('chat_01','chat_02','chat_03','chat_04');
}

// Only echo the meaning of an actual opening sentence, never infer an action from a request.
const replies: [RegExp, string][] = [
  [/^(你指的是|你说的是哪|具体是哪)/, 'chat_16'],
  [/^(你想从哪|想从哪|先从哪)/, 'chat_17'],
  [/^(请|可以)?(先)?(上传|把资料发|发一下资料)/, 'chat_18'],
  [/^(我)?(暂时|目前|还)?(无法确定|不能确定|没有足够的依据)/, 'chat_19'],
  [/^(还要|要不要|需要我)继续(讲|解释)/, 'chat_21'],
  [/^(抱歉[，,])?(刚才|之前|上面)(我)?(说|算|答)错了/, 'chat_25'],
  [/^(找到了[，,]?\s*(原文|出处|来源)|原文(就在|在这儿|在这里|如下))/, 'chat_24'],
  [/^(我们)?先(来看|看)(题目|题干)|这道题(要|要求)我们/, 'exam_11'],
  [/^(我们)?(一步|分步|慢慢来|一步一步)/, 'exam_16'],
  [/^(最后|做完后|交卷前)[，,]?(再)?(检查|核对|复查)一遍/, 'exam_17'],
  [/^(请|需要你)(先|自己|手动)*(登录|登陆)/, 'safe_08'],
  [/^(只完成了部分|部分成功|只完成了一部分)/,'safe_12'],
  [/^(结果未知|无法确认执行结果|还没确认结果)/,'safe_16'],
  [/^(请|需要你)(先)?(核对|确认)(收件人|接收人)/,'safe_15'],
  [/^(接下来|现在)(请你|由你|换你)(操作|接管)/,'read_10'],
  [/^(你想看哪个页面|请选择.*网页)/,'read_11'],
  [/^(这两个问题|这两道题)(有|存在)/,'trace_04'],
  [/^(我们)?(先)?(找出|看|分析)(句子|这个句子|这句话)的主干/,'read_03'],
  [/^(我们)?(先)?(总结|概括)(一下)?这段/,'read_08'],
  [/^(要不要|需要)(我给你)?(一点|一个)?提示/,'exam_03'],
  [/^(我们)?(先)?(列出|整理|梳理)(一下)?已知条件/,'exam_12'],
  [/^这一步(是怎么|怎么得到)/,'exam_13'],
  [/^(我们|咱们)?换个(角度|思路)/,'exam_14'],
  [/^(先不看原文|试着复述|请复述)/,'english_14'],
  [/^(请|试着|尝试)?用英语(回答|说)/,'english_12'],
  [/^(请)?(注意|听)(一下)?(单词的)?重音/,'english_13']
];

export function replyCue(text: string) {
  const opening = text.trim().slice(0, 80);
  const match = replies.find(([pattern]) => pattern.test(opening));
  if (match) iceCue(match[1]);
}
