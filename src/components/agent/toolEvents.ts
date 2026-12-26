import type { IceToolStep } from '../../lib';
import type { StudyResult, StudyTool, StudyToolEvent } from './contract';

export const STUDY_TOOLS: readonly StudyTool[] = [
  'search',
  'inquiries',
  'save_note',
  'make_card',
  'outline',
  'exam_overview',
  'drill',
  'questions',
  'search_notes',
  'handoff_english_coach',
  'create_study_plan',
  'web_browse'
];

/** Short Chinese labels for each learning action. Internal instructions never reach the UI. */
export const TOOL_TEXT: Record<StudyTool, { running: string; done: string; tag: string }> = {
  search: { running: '正在检索课程资料…', done: '已检索课程资料', tag: '检索' },
  inquiries: { running: '正在查看之前的问题…', done: '已查看之前的问题', tag: '问题' },
  save_note: { running: '正在保存笔记…', done: '已保存笔记', tag: '笔记' },
  make_card: { running: '正在制作闪卡…', done: '已制作闪卡', tag: '闪卡' },
  outline: { running: '正在整理考点…', done: '已整理考点', tag: '考点' },
  exam_overview: { running: '正在分析错题与薄弱点…', done: '已分析错题与薄弱点', tag: '分析' },
  drill: { running: '正在挑选要练的题…', done: '已挑选练习题', tag: '练习' },
  questions: { running: '正在出题…', done: '已出题', tag: '出题' },
  search_notes: { running: '正在查阅个人笔记…', done: '已查阅个人笔记', tag: '笔记检索' },
  handoff_english_coach: { running: '正在转交英语 Coach…', done: '已转交英语 Coach', tag: '英语精读' },
  create_study_plan: { running: '正在创建学习任务…', done: '已创建学习任务', tag: '学习计划' },
  web_browse: { running: '正在查看已批准网页…', done: '已完成网页查看', tag: '受控浏览' }
};

/** Plain one-line text for labels / messages; strips control characters and truncates. */
export function shortText(raw: unknown, max = 80): string {
  if (typeof raw !== 'string') return '';
  const clean = raw
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(1, max - 1))}…`;
}

export function resultText(result: StudyResult): string {
  if (!result || typeof result !== 'object') return '';
  if (result.kind === 'evidence') {
    return shortText(result.label, 80) || `已查阅 ${Number.isFinite(result.count) ? Math.max(0, Math.round(result.count)) : 0} 条依据`;
  }
  if (result.kind === 'practice') {
    const count = Array.isArray(result.questionIds) ? result.questionIds.length : 0;
    return shortText(result.label, 80) || `本次题组 · ${count} 道`;
  }
  if (result.kind === 'coach_handoff') {
    return shortText(result.label, 80) || '已转交英语 Coach 精读';
  }
  if (result.kind === 'study_task') {
    const due = shortText(result.dueDate, 10);
    if (shortText(result.label, 80)) return shortText(result.label, 80);
    if (result.action === 'updated') return `已调整学习任务${due ? ` · ${due}` : ''}`;
    if (result.action === 'cancelled') return '已取消学习任务';
    return `学习任务${due ? ` · ${due}` : ''}`;
  }
  if (result.kind === 'web_excerpt') {
    return shortText(result.label, 80) || `网页摘录 · ${shortText(result.domain, 40)}`;
  }
  if (result.kind === 'article' || result.kind === 'wrong') {
    return shortText(result.label, 80) || (result.kind === 'article' ? '已保存的资料' : '错题本');
  }
  const fallback = result.kind === 'note' ? '已保存的笔记' : result.kind === 'card' ? '已制作的闪卡' : '新版考点梳理';
  return shortText(result.label, 80) || fallback;
}

/**
 * Only persisted targets with a real id (or a real question group) may become result cards.
 * A partial/refused/failed call can still carry a malformed result object; it must not look saved.
 */
export function isDisplayableResult(result: unknown): result is StudyResult {
  if (!result || typeof result !== 'object') return false;
  const r = result as Record<string, unknown>;
  if (r.kind === 'note' || r.kind === 'card' || r.kind === 'outline' || r.kind === 'article' || r.kind === 'wrong') {
    return typeof r.id === 'string' && r.id.trim().length > 0;
  }
  if (r.kind === 'practice') {
    if (typeof r.planId !== 'string' || !r.planId.trim()) return false;
    if (!Array.isArray(r.questionIds)) return false;
    return r.questionIds.some((id) => typeof id === 'string' && id.trim().length > 0);
  }
  if (r.kind === 'evidence') {
    return typeof r.label === 'string' || (typeof r.count === 'number' && Number.isFinite(r.count));
  }
  if (r.kind === 'coach_handoff') {
    return (
      typeof r.id === 'string' && r.id.trim().length > 0 &&
      typeof r.sessionId === 'string' && r.sessionId.trim().length > 0 &&
      typeof r.materialId === 'string' && r.materialId.trim().length > 0
    );
  }
  if (r.kind === 'study_task') {
    const actionOk = r.action === undefined || ['created', 'updated', 'cancelled'].includes(String(r.action));
    return (
      actionOk &&
      typeof r.id === 'string' && r.id.trim().length > 0 &&
      typeof r.spaceId === 'string' && r.spaceId.trim().length > 0
    );
  }
  if (r.kind === 'web_excerpt') {
    return (
      typeof r.id === 'string' && r.id.trim().length > 0 &&
      typeof r.pageId === 'string' && r.pageId.trim().length > 0 &&
      typeof r.handle === 'string' && r.handle.trim().length > 0 &&
      typeof r.domain === 'string' && r.domain.trim().length > 0 &&
      typeof r.source === 'string' && r.source.trim().length > 0 &&
      typeof r.text === 'string' && r.text.trim().length > 0
    );
  }
  return false;
}

export type FailureTone = 'clarify' | 'rejected' | 'failed' | 'cancelled';

export interface MergedToolEvent {
  callId: string;
  tool: StudyTool;
  /** Underlying host tool when the UI event collapses plan mutations into create_study_plan. */
  actionTool?: StudyToolEvent['actionTool'];
  state: StudyToolEvent['state'];
  result?: StudyResult;
  message?: string;
  /** Original host message, kept in-memory so notices stay classified after cleanup. */
  rawMessage?: string;
  tone?: FailureTone;
}

const CLARIFY_RE = /请先询问学生|请向学生(?:具体)?确认|请先向学生确认|请先确认是否|向学生确认是否|尚未明确确认|可直接口头出题，或向学生确认|请确认后再执行|尚未明确本次要执行/;
const REJECTED_RE = /已明确要求不|仅要求临时口头|未授权|已阻止|已拦截|已按你的要求|未包含对应的持久化写入授权|未绑定课程|未检测到|仅要求讨论/;
/**
 * Host-internal tone must never reach the UI. The literal rewrites below are a convenience, not the
 * guarantee: if the host wording changes and no rewrite matches, this falls back to neutral copy.
 */
const HOST_TONE_RE = /宿主|未包含(?:对应的)?(?:持久化)?写入授权|未授权修改或写入本地学习数据/;

function stripInternalInstructions(raw: string): string {
  let text = shortText(raw, 160);
  text = text
    .replace(/(?:请先询问学生|请向学生(?:具体)?确认|请先向学生确认|可直接口头出题，或向学生确认|请先确认是否要保存)[\s\S]*$/u, '')
    .replace(/[，,；;]\s*不要擅自[\s\S]*$/u, '')
    .replace(/[，,；;]\s*请先向学生确认一次[\s\S]*$/u, '')
    .trim()
    .replace(/[，,；;。\s]+$/u, '');
  if (!text) return '';
  return /[。.!?！？]$/u.test(text) ? text : `${text}。`;
}

/** Turns a host failure message into honest, user-facing copy without model instructions. */
export function failureNoticeText(
  tool: StudyTool,
  raw: unknown,
  actionTool?: StudyToolEvent['actionTool']
): { tone: FailureTone; text: string } {
  const original = shortText(raw, 160);
  const tone: FailureTone = CLARIFY_RE.test(original)
    ? 'clarify'
    : REJECTED_RE.test(original)
      ? 'rejected'
      : 'failed';
  let text = stripInternalInstructions(original);
  if (tone === 'clarify' || tone === 'rejected') {
    text = text
      .replace(/^用户已明确要求不(.+?)，宿主已拦截写入并保留原状。?$/u, '已按你的要求不$1，本次没有写入。')
      .replace(/^当前问题仅要求讨论、分析或讲解，未授权修改或写入本地学习数据。?$/u, '这次只讨论，没有修改或写入本地学习数据。')
      .replace(/^当前提问未包含对应的持久化写入授权，宿主已阻止修改本地数据。?$/u, '这次没有明确要求保存，未写入本地数据。')
      .replace(/^未明确要求加入题库，宿主已阻止入库。?$/u, '这次没有明确要求加入题库，未写入题库。')
      .replace(/^写入对象尚未明确（笔记或复习闪卡），宿主已阻止写入。?$/u, '还不明确要保存成笔记还是闪卡，确认前没有写入。')
      .replace(/^尚未明确确认是否生成或修改考点版本，宿主已阻止写入。?$/u, '还没有确认是否生成或修改考点版本，本次没有改稿。')
      .replace(/^你在本轮未授权读取或发送「(.+)」的资料，宿主已阻止跨课程外发。?$/u, '这次没有授权读取或发送「$1」的资料，已阻止跨课程读取。')
      .replace(/^你在本轮未要求对照或读取「(.+)」的资料，宿主已阻止跨课程外发。?$/u, '这次没有要求对照或读取「$1」的资料，没有读取或发送该课程内容。')
      .replace(/^当前请求属于讨论、翻译、假设或背景说明，未包含实际持久化写入授权，宿主已阻止写入。?$/u, '这次只是在讨论、翻译或假设，没有要求保存，本次没有写入。')
      .replace(/^当前请求属于转述任务、个人自述、讨论、翻译或假设，未包含助手执行写入授权，宿主已阻止写入。?$/u, '这次只是转述、个人说明、讨论、翻译或假设，没有要求助手保存，本次没有写入。')
      .replace(/^你在前文提到了多项待办，尚未明确本次要执行哪一项写入，请确认后再执行。?$/u, '你在前文提到了多项待办，还不确定这次要执行哪一项写入，请先确认后再继续。')
      .replace(/^你在本轮并未授权保存到「(.+)」。?$/u, '要保存到「$1」还需要你确认，本次没有写入。')
      .replace(/^已按你的要求取消待确认操作，宿主已拦截本次写入并保留原状。?$/u, '已按你的要求取消这次待确认的保存，本次没有写入。')
      .replace(/^已按你的要求取消待确认的跨课程检索，宿主已拦截本次外发。?$/u, '已按你的要求取消待确认的跨课程检索，本次没有读取或发送其他课程内容。')
      .replace(/^已按你的要求取消保存到「(.+)」。?$/u, '已按你的要求取消保存到「$1」，本次没有写入。')
      .replace(/^尚未确认具体对照哪一门课（(.+)），宿主已拦截外发。?$/u, '还没确认要对照哪一门课（$1），本次没有读取或发送其他课程内容。')
      .replace(/^当前提问已转向其他话题或未确认对照该课程，宿主已阻止跨课程外发。?$/u, '这次提问转向了其他内容，没有确认对照该课程，未读取或发送该课程内容。')
      .replace(/^未检测到有效确认内容，宿主已拦截原待确认操作。?$/u, '没有识别到明确的确认或新请求，之前的待确认操作已失效，本次没有执行。')
      .replace(/^所选课程不在待确认候选范围内，已阻止写入。?$/u, '所选课程不在这次待确认的范围内，本次没有写入。')
      .replace(/^所选课程不在待确认候选范围内，已阻止跨课外发。?$/u, '所选课程不在这次待确认的范围内，没有读取或发送该课程内容。');
  }
  if (HOST_TONE_RE.test(text)) text = '';
  if (!text) {
    if (tone === 'clarify') {
      const subject =
        tool === 'save_note'
          ? '保存笔记'
          : tool === 'make_card'
            ? '制作闪卡'
            : tool === 'outline'
              ? '生成或修改考点版本'
              : tool === 'questions'
                ? '把题目加入题库'
                : tool === 'search_notes'
                  ? '查阅个人笔记'
                  : tool === 'handoff_english_coach'
                    ? '转交英语 Coach'
                    : tool === 'create_study_plan'
                      ? actionTool === 'update_study_plan'
                        ? '调整学习任务'
                        : actionTool === 'cancel_study_plan'
                          ? '取消学习任务'
                          : '创建学习任务'
                      : tool === 'web_browse'
                        ? '查看已批准网页'
                        : '读取其他课程';
      text = `${subject}还需要你确认一次，本次没有执行。`;
    } else if (tone === 'rejected') {
      text = '已按你的要求拦截，本次没有执行，也没有修改学习记录。';
    } else if (tool) {
      text = '这一步没有完成，可以稍后重试。';
    }
  }
  return { tone, text };
}

export function isStudyTool(value: unknown): value is StudyTool {
  return typeof value === 'string' && (STUDY_TOOLS as readonly string[]).includes(value);
}

/** Keeps only contract-shaped events that are safe to render; unknown tools/states are ignored. */
export function isToolEvent(value: unknown): value is StudyToolEvent {
  if (!value || typeof value !== 'object') return false;
  const e = value as Record<string, unknown>;
  if (typeof e.callId !== 'string' || !e.callId.trim()) return false;
  if (!isStudyTool(e.tool)) return false;
  if (e.state === 'running') return true;
  if (e.state === 'done') return Boolean(e.result && typeof e.result === 'object');
  if (e.state === 'failed' || e.state === 'cancelled') return typeof e.message === 'string';
  return false;
}

/** Merges events by callId in first-seen order; the first terminal state for a call wins. */
export function mergeToolEvents(events: readonly StudyToolEvent[]): MergedToolEvent[] {
  const order: string[] = [];
  const byId = new Map<string, MergedToolEvent>();
  for (const event of events) {
    if (!isToolEvent(event)) continue;
    const existing = byId.get(event.callId);
    if (!existing) {
      order.push(event.callId);
      const meta = event.actionTool ? { actionTool: event.actionTool } : {};
      if (event.state === 'running') {
        byId.set(event.callId, { callId: event.callId, tool: event.tool, ...meta, state: 'running' });
      } else if (event.state === 'done') {
        byId.set(event.callId, { callId: event.callId, tool: event.tool, ...meta, state: 'done', result: event.result });
      } else {
        byId.set(event.callId, {
          callId: event.callId,
          tool: event.tool,
          ...meta,
          state: event.state,
          ...(event.state === 'failed'
            ? (() => {
                const notice = failureNoticeText(event.tool, event.message, event.actionTool);
                return { message: notice.text, tone: notice.tone, rawMessage: event.message };
              })()
            : { message: shortText(event.message, 160) })
        });
      }
      continue;
    }
    // A call only moves forward: running -> one terminal state.
    if (existing.state !== 'running') continue;
    if (event.state === 'running') continue;
    if (event.state === 'done') {
      byId.set(event.callId, { callId: event.callId, tool: existing.tool, ...(existing.actionTool ? { actionTool: existing.actionTool } : {}), state: 'done', result: event.result });
    } else {
      byId.set(event.callId, {
        callId: event.callId,
        tool: existing.tool,
        ...(existing.actionTool ? { actionTool: existing.actionTool } : {}),
        state: event.state,
        ...(event.state === 'failed'
          ? (() => {
              const notice = failureNoticeText(event.tool, event.message, existing.actionTool);
              return { message: notice.text, tone: notice.tone, rawMessage: event.message };
            })()
          : { message: shortText(event.message, 160) })
      });
    }
  }
  return order.map((id) => byId.get(id)!);
}

/** Bounded append for the live event list; keeps the newest tail and never mutates the input. */
export function appendToolEvent(
  events: readonly StudyToolEvent[],
  event: StudyToolEvent,
  limit = 60
): StudyToolEvent[] {
  if (!isToolEvent(event)) return [...events];
  const next = [...events, event];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

/** Turns any still-running calls into a terminal state when a turn ends without a reply. */
export function settleRunningToolEvents(
  events: readonly StudyToolEvent[],
  message: string
): StudyToolEvent[] {
  const out: StudyToolEvent[] = [];
  for (const item of mergeToolEvents(events)) {
    const meta = item.actionTool ? { actionTool: item.actionTool } : {};
    if (item.state === 'running') {
      out.push({ callId: item.callId, tool: item.tool, ...meta, state: 'cancelled', message });
    } else if (item.state === 'done' && item.result) {
      out.push({ callId: item.callId, tool: item.tool, ...meta, state: 'done', result: item.result });
    } else if (item.state === 'failed' || item.state === 'cancelled') {
      out.push({
        callId: item.callId,
        tool: item.tool,
        ...meta,
        state: item.state,
        message: shortText(item.rawMessage ?? item.message, 160)
      });
    }
  }
  return out;
}

export function runningLabel(event: MergedToolEvent): string {
  if (event.actionTool === 'update_study_plan') return '正在调整学习任务…';
  if (event.actionTool === 'cancel_study_plan') return '正在取消指定学习任务…';
  return TOOL_TEXT[event.tool]?.running ?? '正在处理…';
}

export function doneLabel(event: MergedToolEvent): string {
  if (event.result) return resultText(event.result);
  return TOOL_TEXT[event.tool]?.done ?? '已完成';
}

export function terminalLabel(event: MergedToolEvent): string {
  const message = shortText(event.message, 140);
  if (event.state === 'cancelled') return message || '已取消，未完成的操作不会保存。';
  if (event.state === 'failed') return message || '这一步没有完成，可以稍后重试。';
  return message;
}

export function terminalStateLabel(event: MergedToolEvent): string {
  if (event.state === 'cancelled') return '已取消';
  if (event.state === 'failed') {
    if (event.tone === 'clarify') return '需要确认';
    if (event.tone === 'rejected') return '未执行';
    return '未完成';
  }
  return '';
}

/** Keeps only terminal failures/cancellations so they stay visible after a completed turn. */
export function leftoverFailureEvents(events: readonly StudyToolEvent[]): StudyToolEvent[] {
  const out: StudyToolEvent[] = [];
  for (const item of mergeToolEvents(events)) {
    const meta = item.actionTool ? { actionTool: item.actionTool } : {};
    if (item.state === 'failed') {
      out.push({ callId: item.callId, tool: item.tool, ...meta, state: 'failed', message: item.rawMessage ?? item.message ?? '' });
    } else if (item.state === 'cancelled') {
      out.push({ callId: item.callId, tool: item.tool, ...meta, state: 'cancelled', message: item.message ?? '' });
    }
  }
  return out;
}

/**
 * After a completed turn keep failures/cancellations plus local-only web excerpt previews
 * (they are deliberately not persisted in chat history and still need a confirm/save step).
 */
export function leftoverTurnEvents(events: readonly StudyToolEvent[]): StudyToolEvent[] {
  const out: StudyToolEvent[] = [];
  for (const item of mergeToolEvents(events)) {
    const meta = item.actionTool ? { actionTool: item.actionTool } : {};
    if (item.state === 'failed') {
      out.push({ callId: item.callId, tool: item.tool, ...meta, state: 'failed', message: item.rawMessage ?? item.message ?? '' });
    } else if (item.state === 'cancelled') {
      out.push({ callId: item.callId, tool: item.tool, ...meta, state: 'cancelled', message: item.message ?? '' });
    } else if (item.state === 'done' && item.result?.kind === 'web_excerpt' && isDisplayableResult(item.result)) {
      out.push({ callId: item.callId, tool: item.tool, ...meta, state: 'done', result: item.result });
    } else if (
      item.state === 'done' &&
      item.tool === 'search_notes' &&
      item.result?.kind === 'evidence' &&
      Array.isArray(item.result.refs) &&
      item.result.refs.length > 0 &&
      isDisplayableResult(item.result)
    ) {
      out.push({ callId: item.callId, tool: item.tool, ...meta, state: 'done', result: item.result });
    }
  }
  return out;
}

function studyResultKey(r: StudyResult): string {
  return r.kind === 'practice'
    ? `practice:${r.planId}:${(r.questionIds ?? []).join(',')}`
    : r.kind === 'evidence'
      ? `evidence:${r.count}:${r.label}`
      : r.kind === 'coach_handoff'
        ? `coach:${r.sessionId}:${r.materialId}:${r.taskId ?? ''}`
        : r.kind === 'web_excerpt'
          ? `web:${r.pageId}:${r.handle}`
          : r.kind === 'study_task'
            ? `study_task:${r.id}:${r.action ?? 'created'}`
            : `${r.kind}:${r.id}`;
}

export function mergeDoneResults(...lists: ReadonlyArray<readonly StudyResult[]>): StudyResult[] {
  const out: StudyResult[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    for (const r of list) {
      if (!isDisplayableResult(r)) continue;
      const key = studyResultKey(r);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(r);
    }
  }
  return out;
}

/** Extracts displayable persisted StudyResult items from completed Ice steps (for live/failed UI states). */
export function iceStepsToStudyResults(steps: readonly IceToolStep[]): StudyResult[] {
  const raw: StudyResult[] = [];
  for (const step of steps) {
    if (step.status !== 'done' || !step.result?.ok) continue;
    const payload = step.result.data;
    if (isDisplayableResult(payload)) {
      raw.push(payload);
      continue;
    }
    if (!payload || typeof payload !== 'object') continue;
    const data = payload as {
      id?: string;
      title?: string;
      label?: string;
      front?: string;
      spaceId?: string;
      dueDate?: string;
      url?: string;
      savedTo?: string;
      document?: { id?: string; title?: string; url?: string; spaceId?: string };
    };
    if (!data.id) continue;
    if (
      step.name === 'notes.create' ||
      step.name === 'notes.save_from_answer' ||
      step.name === 'notes.save_web_excerpt' ||
      step.name === 'notes.update' ||
      step.name === 'notes.append'
    ) {
      raw.push({ kind: 'note', id: data.id, label: data.title || '学习笔记' });
    } else if (step.name === 'study.save') {
      if (data.savedTo === 'library' || (data.savedTo === 'wrongs' && data.document)) {
        const doc = data.savedTo === 'library' ? data : data.document!;
        const url = doc.url;
        const id = url?.includes('/read/')
          ? decodeURIComponent(url.split('/read/')[1].split(/[?#]/)[0])
          : doc.id;
        if (id) {
          raw.push({
            kind: 'article',
            id,
            label: doc.title || '资料',
            ...(doc.spaceId ? { spaceId: doc.spaceId } : {})
          });
        }
      }
      if (data.savedTo === 'wrongs') {
        raw.push({
          kind: 'wrong',
          id: data.id,
          label: data.title || '错题',
          ...(data.spaceId ? { spaceId: data.spaceId } : {})
        });
      } else if (data.savedTo === 'notes') {
        raw.push({ kind: 'note', id: data.id, label: data.title || '学习笔记' });
      } else if (data.savedTo === 'exam') {
        raw.push({ kind: 'outline', id: data.id, label: data.label || '考点梳理' });
      }
    } else if (step.name === 'library.save_markdown' || step.name === 'library.import') {
      const id =
        step.name === 'library.save_markdown' && data.url?.includes('/read/')
          ? decodeURIComponent(data.url.split('/read/')[1].split(/[?#]/)[0])
          : data.id;
      raw.push({
        kind: 'article',
        id,
        label: data.title || '资料',
        ...(data.spaceId ? { spaceId: data.spaceId } : {})
      });
    } else if (step.name === 'wrongs.add') {
      raw.push({
        kind: 'wrong',
        id: data.id,
        label: data.title || '错题',
        ...(data.spaceId ? { spaceId: data.spaceId } : {})
      });
    } else if (step.name === 'review.create_flashcard') {
      raw.push({ kind: 'card', id: data.id, label: data.front || '闪卡' });
    } else if (step.name === 'exam.generate_outline' || step.name === 'exam.save_outline') {
      raw.push({ kind: 'outline', id: data.id, label: data.label || '考点梳理' });
    } else if (step.name.startsWith('plan.') && data.spaceId) {
      raw.push({
        kind: 'study_task',
        id: data.id,
        label: data.title || '学习任务',
        spaceId: data.spaceId,
        dueDate: data.dueDate,
        action:
          step.name === 'plan.cancel_task'
            ? 'cancelled'
            : step.name === 'plan.update_task'
              ? 'updated'
              : 'created'
      });
    }
  }
  return mergeDoneResults(raw);
}

export function doneResults(events: readonly StudyToolEvent[]): StudyResult[] {
  const raw: StudyResult[] = [];
  for (const item of mergeToolEvents(events)) {
    if (item.state !== 'done' || !isDisplayableResult(item.result)) continue;
    raw.push(item.result);
  }
  return mergeDoneResults(raw);
}
