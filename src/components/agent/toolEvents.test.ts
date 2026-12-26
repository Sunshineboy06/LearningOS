import { describe, expect, it } from 'vitest';
import type { StudyToolEvent } from './contract';
import {
  appendToolEvent,
  doneLabel,
  doneResults,
  isDisplayableResult,
  isToolEvent,
  leftoverFailureEvents,
  leftoverTurnEvents,
  mergeToolEvents,
  resultText,
  settleRunningToolEvents,
  shortText,
  STUDY_TOOLS,
  TOOL_TEXT,
  terminalLabel,
  terminalStateLabel,
  runningLabel
} from './toolEvents';

describe('agent tool event helpers', () => {
  it('merges running and terminal events by callId in first-seen order', () => {
    const events: StudyToolEvent[] = [
      { callId: 'call-1', tool: 'search', state: 'running' },
      { callId: 'call-1', tool: 'search', state: 'done', result: { kind: 'evidence', count: 2, label: '查到 2 处相关资料' } },
      { callId: 'call-2', tool: 'save_note', state: 'running' },
      { callId: 'call-2', tool: 'save_note', state: 'done', result: { kind: 'note', id: 'note-1', label: '极限定义' } }
    ];
    const merged = mergeToolEvents(events);
    expect(merged).toEqual([
      { callId: 'call-1', tool: 'search', state: 'done', result: { kind: 'evidence', count: 2, label: '查到 2 处相关资料' } },
      { callId: 'call-2', tool: 'save_note', state: 'done', result: { kind: 'note', id: 'note-1', label: '极限定义' } }
    ]);
    expect(merged.map(doneLabel)).toEqual(['查到 2 处相关资料', '极限定义']);
  });

  it('keeps the first terminal state and ignores late or invalid events', () => {
    const events: StudyToolEvent[] = [
      { callId: 'c1', tool: 'questions', state: 'running' },
      { callId: 'c1', tool: 'questions', state: 'failed', message: '范围内的可用材料不足 300 字。' },
      { callId: 'c1', tool: 'questions', state: 'running' },
      { callId: 'c1', tool: 'questions', state: 'done', result: { kind: 'practice', planId: 'p1', questionIds: ['q1'], label: '1 道题' } },
      { callId: '', tool: 'search', state: 'running' },
      { callId: 'c2', tool: 'not-a-tool' as never, state: 'running' }
    ];
    const merged = mergeToolEvents(events);
    expect(merged).toHaveLength(1);
    expect(merged[0].state).toBe('failed');
    expect(terminalLabel(merged[0])).toBe('范围内的可用材料不足 300 字。');
    expect(isToolEvent({ callId: 'x', tool: 'search', state: 'weird' })).toBe(false);
  });

  it('renders plain text only and truncates long labels/messages', () => {
    expect(shortText('<b>hi</b>\n\t<script>x</script>', 80)).toBe('<b>hi</b> <script>x</script>');
    expect(shortText('a'.repeat(200), 20)).toHaveLength(20);
    expect(shortText('a'.repeat(200), 20).endsWith('…')).toBe(true);
    const event = mergeToolEvents([
      { callId: 'c1', tool: 'make_card', state: 'failed', message: '第一行\n\n第二行  ' + '长'.repeat(200) }
    ])[0];
    expect(terminalLabel(event)).not.toContain('\n');
    expect(terminalLabel(event).length).toBeLessThanOrEqual(140);
    expect(runningLabel(mergeToolEvents([{ callId: 'c2', tool: 'save_note', state: 'running' }])[0])).toBe('正在保存笔记…');
  });

  it('settles leftover running calls and preserves completed results', () => {
    const events: StudyToolEvent[] = [
      { callId: 'c1', tool: 'search', state: 'running' },
      { callId: 'c1', tool: 'search', state: 'done', result: { kind: 'evidence', count: 3, label: '查到 3 处' } },
      { callId: 'c2', tool: 'save_note', state: 'running' }
    ];
    const settled = settleRunningToolEvents(events, '连接中断，未完成的操作没有保存。');
    expect(settled).toEqual([
      { callId: 'c1', tool: 'search', state: 'done', result: { kind: 'evidence', count: 3, label: '查到 3 处' } },
      { callId: 'c2', tool: 'save_note', state: 'cancelled', message: '连接中断，未完成的操作没有保存。' }
    ]);
    expect(doneResults(events)).toEqual([{ kind: 'evidence', count: 3, label: '查到 3 处' }]);
  });

  it('caps the live event list and deduplicates done results', () => {
    let list: StudyToolEvent[] = [];
    for (let i = 0; i < 70; i++) list = appendToolEvent(list, { callId: `c${i}`, tool: 'search', state: 'running' }, 60);
    expect(list).toHaveLength(60);
    expect(list[0].callId).toBe('c10');

    const events: StudyToolEvent[] = [
      { callId: 'a', tool: 'save_note', state: 'done', result: { kind: 'note', id: 'n1', label: '笔记' } },
      { callId: 'b', tool: 'save_note', state: 'done', result: { kind: 'note', id: 'n1', label: '笔记' } },
      { callId: 'c', tool: 'questions', state: 'done', result: { kind: 'practice', planId: 'p', questionIds: ['q1', 'q2'], label: '2 道题' } }
    ];
    expect(doneResults(events)).toHaveLength(2);
  });

  it('turns host refusal and clarification messages into user-facing notices without internal instructions', () => {
    const clarify = mergeToolEvents([
      { callId: 'c1', tool: 'save_note', state: 'failed', message: '当前考试涵盖多门课程（「高等数学」、「数学分析」），目标课程不明确。请先询问学生要保存到哪一门课，不要擅自写入。' }
    ])[0];
    expect(clarify.tone).toBe('clarify');
    expect(terminalStateLabel(clarify)).toBe('需要确认');
    expect(terminalLabel(clarify)).toBe('当前考试涵盖多门课程（「高等数学」、「数学分析」），目标课程不明确。');
    expect(terminalLabel(clarify)).not.toContain('请先询问学生');
    expect(terminalLabel(clarify)).not.toContain('不要擅自写入');

    const searchClarify = mergeToolEvents([
      { callId: 'c2', tool: 'search', state: 'failed', message: '尚未确认是否读取并发送「数学分析」的内容，宿主已拦截本次外发。请向学生具体确认是否要对照该课程。' }
    ])[0];
    expect(searchClarify.tone).toBe('clarify');
    // Host-internal tone ("宿主已拦截…") must never reach the UI, even when no literal rewrite matches.
    expect(terminalLabel(searchClarify)).toBe('读取其他课程还需要你确认一次，本次没有执行。');
    expect(terminalLabel(searchClarify)).not.toContain('宿主');

    const rejected = mergeToolEvents([
      { callId: 'c3', tool: 'make_card', state: 'failed', message: '用户已明确要求不制作闪卡，宿主已拦截写入并保留原状。' }
    ])[0];
    expect(rejected.tone).toBe('rejected');
    expect(terminalStateLabel(rejected)).toBe('未执行');
    expect(terminalLabel(rejected)).toBe('已按你的要求不制作闪卡，本次没有写入。');

    const discuss = mergeToolEvents([
      { callId: 'c4', tool: 'outline', state: 'failed', message: '当前问题仅要求讨论、分析或讲解，未授权修改或写入本地学习数据。' }
    ])[0];
    expect(discuss.tone).toBe('rejected');
    expect(terminalLabel(discuss)).toBe('这次只讨论，没有修改或写入本地学习数据。');

    const translated = mergeToolEvents([
      { callId: 'c6', tool: 'make_card', state: 'failed', message: '当前请求属于讨论、翻译、假设或背景说明，未包含实际持久化写入授权，宿主已阻止写入。' }
    ])[0];
    expect(translated.tone).toBe('rejected');
    expect(terminalStateLabel(translated)).toBe('未执行');
    expect(terminalLabel(translated)).toBe('这次只是在讨论、翻译或假设，没有要求保存，本次没有写入。');

    const background = mergeToolEvents([
      { callId: 'c7', tool: 'search', state: 'failed', message: '你在本轮未要求对照或读取「数学分析」的资料，宿主已阻止跨课程外发。' }
    ])[0];
    expect(background.tone).toBe('rejected');
    expect(terminalLabel(background)).toBe('这次没有要求对照或读取「数学分析」的资料，没有读取或发送该课程内容。');

    const reported = mergeToolEvents([
      { callId: 'c9', tool: 'make_card', state: 'failed', message: '当前请求属于转述任务、个人自述、讨论、翻译或假设，未包含助手执行写入授权，宿主已阻止写入。' }
    ])[0];
    expect(reported.tone).toBe('rejected');
    expect(terminalStateLabel(reported)).toBe('未执行');
    expect(terminalLabel(reported)).toBe('这次只是转述、个人说明、讨论、翻译或假设，没有要求助手保存，本次没有写入。');

    const ambiguousTodo = mergeToolEvents([
      { callId: 'c10', tool: 'save_note', state: 'failed', message: '你在前文提到了多项待办，尚未明确本次要执行哪一项写入，请确认后再执行。' }
    ])[0];
    expect(ambiguousTodo.tone).toBe('clarify');
    expect(terminalStateLabel(ambiguousTodo)).toBe('需要确认');
    expect(terminalLabel(ambiguousTodo)).toBe('你在前文提到了多项待办，还不确定这次要执行哪一项写入，请先确认后再继续。');

    const targetClarify = mergeToolEvents([
      { callId: 'c8', tool: 'save_note', state: 'failed', message: '你在本轮并未授权保存到「高等数学」，请向学生确认要保存到哪一门课程（「高等数学」、「数学分析」）。' }
    ])[0];
    expect(targetClarify.tone).toBe('clarify');
    expect(terminalStateLabel(targetClarify)).toBe('需要确认');
    expect(terminalLabel(targetClarify)).toBe('要保存到「高等数学」还需要你确认，本次没有写入。');
    expect(terminalLabel(targetClarify)).not.toContain('请向学生确认');

    const failed = mergeToolEvents([
      { callId: 'c5', tool: 'questions', state: 'failed', message: '范围内的可用材料不足 300 字，未写入题库。' }
    ])[0];
    expect(failed.tone).toBe('failed');
    expect(terminalStateLabel(failed)).toBe('未完成');
    expect(terminalLabel(failed)).toBe('范围内的可用材料不足 300 字，未写入题库。');
  });

  it('cleans round-4 cancellation, topic-shift and multi-course contrast notices without changing classification', () => {
    const cancelPending = mergeToolEvents([
      { callId: 'r1', tool: 'save_note', state: 'failed', message: '已按你的要求取消待确认操作，宿主已拦截本次写入并保留原状。' }
    ])[0];
    expect(cancelPending.tone).toBe('rejected');
    expect(terminalStateLabel(cancelPending)).toBe('未执行');
    expect(terminalLabel(cancelPending)).toBe('已按你的要求取消这次待确认的保存，本次没有写入。');

    const cancelSearch = mergeToolEvents([
      { callId: 'r2', tool: 'search', state: 'failed', message: '已按你的要求取消待确认的跨课程检索，宿主已拦截本次外发。' }
    ])[0];
    expect(cancelSearch.tone).toBe('rejected');
    expect(terminalLabel(cancelSearch)).toBe('已按你的要求取消待确认的跨课程检索，本次没有读取或发送其他课程内容。');

    const cancelSaveCourse = mergeToolEvents([
      { callId: 'r3', tool: 'save_note', state: 'failed', message: '已按你的要求取消保存到「数学分析（合成）」。' }
    ])[0];
    expect(cancelSaveCourse.tone).toBe('rejected');
    expect(terminalLabel(cancelSaveCourse)).toBe('已按你的要求取消保存到「数学分析（合成）」，本次没有写入。');

    const contrastClarify = mergeToolEvents([
      { callId: 'r4', tool: 'search', state: 'failed', message: '尚未确认具体对照哪一门课（「高等数学（合成）」、「数学分析（合成）」），宿主已拦截外发。请向学生具体确认课程名称。' }
    ])[0];
    expect(contrastClarify.tone).toBe('clarify');
    expect(terminalStateLabel(contrastClarify)).toBe('需要确认');
    expect(terminalLabel(contrastClarify)).toBe('还没确认要对照哪一门课（「高等数学（合成）」、「数学分析（合成）」），本次没有读取或发送其他课程内容。');

    const topicShift = mergeToolEvents([
      { callId: 'r5', tool: 'search', state: 'failed', message: '当前提问已转向其他话题或未确认对照该课程，宿主已阻止跨课程外发。' }
    ])[0];
    expect(topicShift.tone).toBe('rejected');
    expect(terminalLabel(topicShift)).toBe('这次提问转向了其他内容，没有确认对照该课程，未读取或发送该课程内容。');

    const noSelection = mergeToolEvents([
      { callId: 'r6', tool: 'make_card', state: 'failed', message: '未检测到有效确认内容，宿主已拦截原待确认操作。' }
    ])[0];
    expect(noSelection.tone).toBe('rejected');
    expect(terminalLabel(noSelection)).toBe('没有识别到明确的确认或新请求，之前的待确认操作已失效，本次没有执行。');

    const outOfScopeWrite = mergeToolEvents([
      { callId: 'r7', tool: 'save_note', state: 'failed', message: '所选课程不在待确认候选范围内，已阻止写入。' }
    ])[0];
    expect(outOfScopeWrite.tone).toBe('rejected');
    expect(terminalLabel(outOfScopeWrite)).toBe('所选课程不在这次待确认的范围内，本次没有写入。');

    const outOfScopeSearch = mergeToolEvents([
      { callId: 'r8', tool: 'search', state: 'failed', message: '所选课程不在待确认候选范围内，已阻止跨课外发。' }
    ])[0];
    expect(outOfScopeSearch.tone).toBe('rejected');
    expect(terminalLabel(outOfScopeSearch)).toBe('所选课程不在这次待确认的范围内，没有读取或发送该课程内容。');
  });

  it('keeps only unresolved failures after a completed turn, never done successes', () => {
    const events: StudyToolEvent[] = [
      { callId: 'a', tool: 'save_note', state: 'done', result: { kind: 'note', id: 'n1', label: '笔记' } },
      { callId: 'b', tool: 'make_card', state: 'failed', message: '用户已明确要求不制作闪卡，宿主已拦截写入并保留原状。' },
      { callId: 'c', tool: 'questions', state: 'cancelled', message: '操作已取消' }
    ];
    const left = leftoverFailureEvents(events);
    expect(left).toHaveLength(2);
    expect(left.map((e) => e.state)).toEqual(['failed', 'cancelled']);
    expect(left.some((e) => e.state === 'done')).toBe(false);
    expect(mergeToolEvents(left).map(terminalStateLabel)).toEqual(['未执行', '已取消']);
  });

  it('never turns malformed or empty results into a success card', () => {
    expect(isDisplayableResult({ kind: 'note', id: '', label: '假笔记' })).toBe(false);
    expect(isDisplayableResult({ kind: 'practice', planId: 'p1', questionIds: [], label: '已存入题库' })).toBe(false);
    expect(isDisplayableResult({ kind: 'practice', planId: '', questionIds: ['q1'], label: '题组' })).toBe(false);
    expect(isDisplayableResult({ kind: 'practice', planId: 'p1', questionIds: ['q1'], label: '1 道' })).toBe(true);
    const events = [
      { callId: 'a', tool: 'questions', state: 'done', result: { kind: 'practice', planId: 'p1', questionIds: [], label: '已存入题库' } },
      { callId: 'b', tool: 'save_note', state: 'done', result: { kind: 'note', id: '', label: '假笔记' } },
      { callId: 'c', tool: 'questions', state: 'done', result: { kind: 'practice', planId: 'p1', questionIds: ['q1'], label: '1 道' } }
    ] as StudyToolEvent[];
    expect(doneResults(events)).toEqual([{ kind: 'practice', planId: 'p1', questionIds: ['q1'], label: '1 道' }]);
  });

  it('supports the round 4 cross-module tools and result kinds with validation and dedup', () => {
    expect(STUDY_TOOLS).toEqual(expect.arrayContaining(['search_notes', 'handoff_english_coach', 'create_study_plan', 'web_browse']));
    expect(TOOL_TEXT.search_notes).toEqual({ running: '正在查阅个人笔记…', done: '已查阅个人笔记', tag: '笔记检索' });
    expect(TOOL_TEXT.handoff_english_coach.tag).toBe('英语精读');
    expect(TOOL_TEXT.create_study_plan.tag).toBe('学习计划');
    expect(TOOL_TEXT.web_browse.tag).toBe('受控浏览');
    expect(runningLabel({ callId: 'c', tool: 'web_browse', state: 'running' })).toContain('已批准网页');
    const clarify = mergeToolEvents([
      { callId: 'c0', tool: 'web_browse', state: 'failed', message: '请先向学生确认是否查看已批准网页。' }
    ])[0];
    expect(clarify.tone).toBe('clarify');
    expect(terminalLabel(clarify)).toBe('查看已批准网页还需要你确认一次，本次没有执行。');

    const coach = {
      kind: 'coach_handoff' as const,
      id: 's-en',
      sessionId: 's-en',
      materialId: 'm-en',
      mode: 'translation' as const,
      label: '转交英语精读：极限'
    };
    const task = { kind: 'study_task' as const, id: 't1', spaceId: 'sp1', dueDate: '2099-01-02', label: '明天复习' };
    const excerpt = {
      kind: 'web_excerpt' as const,
      id: 'p1:b1',
      pageId: 'p1',
      handle: 'b1',
      domain: 'example.org',
      source: 'https://example.org/notes',
      text: 'Definition 1...',
      label: '网页摘录预览 · example.org'
    };
    expect(resultText(coach)).toBe('转交英语精读：极限');
    expect(resultText({ ...task, label: '' })).toBe('学习任务 · 2099-01-02');
    expect(resultText({ ...excerpt, label: '' })).toBe('网页摘录 · example.org');
    expect(isDisplayableResult(coach)).toBe(true);
    expect(isDisplayableResult({ ...coach, materialId: '' })).toBe(false);
    expect(isDisplayableResult(task)).toBe(true);
    expect(isDisplayableResult({ ...task, spaceId: '' })).toBe(false);
    expect(isDisplayableResult(excerpt)).toBe(true);
    expect(isDisplayableResult({ ...excerpt, text: '  ' })).toBe(false);

    const events: StudyToolEvent[] = [
      { callId: 'a', tool: 'handoff_english_coach', state: 'done', result: coach },
      { callId: 'b', tool: 'web_browse', state: 'done', result: excerpt },
      { callId: 'c', tool: 'web_browse', state: 'done', result: { ...excerpt, id: 'p1:b1x' } },
      { callId: 'd', tool: 'create_study_plan', state: 'failed', message: '用户已明确要求不创建学习任务，宿主已拦截写入并保留原状。' }
    ];
    expect(doneResults(events)).toEqual([coach, excerpt]);
  });

  it('keeps local-only web excerpts and failures after a completed turn, not persisted success results', () => {
    const excerpt = {
      kind: 'web_excerpt' as const,
      id: 'p1:b1',
      pageId: 'p1',
      handle: 'b1',
      domain: 'example.org',
      source: 'https://example.org/notes',
      text: 'Definition 1...',
      label: '网页摘录预览 · example.org'
    };
    const events: StudyToolEvent[] = [
      { callId: 'n1', tool: 'save_note', state: 'done', result: { kind: 'note', id: 'note-1', label: '笔记' } },
      { callId: 'w1', tool: 'web_browse', state: 'done', result: excerpt },
      {
        callId: 's1',
        tool: 'search_notes',
        state: 'done',
        result: { kind: 'evidence', count: 1, label: '查到 1 条个人笔记', refs: [{ kind: 'note', id: 'n9', label: '旧笔记' }] }
      },
      { callId: 't1', tool: 'create_study_plan', state: 'failed', message: '用户已明确要求不创建学习任务，宿主已拦截写入并保留原状。' }
    ];
    const kept = leftoverTurnEvents(events);
    expect(kept.map((e) => e.state)).toEqual(['done', 'done', 'failed']);
    expect(kept[0]).toMatchObject({ callId: 'w1', tool: 'web_browse', state: 'done' });
    expect(kept[1]).toMatchObject({ callId: 's1', tool: 'search_notes', state: 'done' });
    expect(kept.some((e) => e.callId === 'n1')).toBe(false);
    expect(doneResults(kept)).toHaveLength(2);
    expect(leftoverFailureEvents(events)).toHaveLength(1);
  });

  it('moves plan mutations to honest adjustment/cancellation labels while keeping actionTool', () => {
    const updated = mergeToolEvents([
      { callId: 'u1', tool: 'create_study_plan', actionTool: 'update_study_plan', state: 'running' },
      {
        callId: 'u1',
        tool: 'create_study_plan',
        actionTool: 'update_study_plan',
        state: 'done',
        result: { kind: 'study_task', id: 'task-1', spaceId: 'sp1', dueDate: '2099-01-05', action: 'updated', label: '已调整 · 2099-01-05 复习极限证明' }
      }
    ])[0];
    expect(updated.actionTool).toBe('update_study_plan');
    expect(doneLabel(updated)).toBe('已调整 · 2099-01-05 复习极限证明');

    const runningCancel = mergeToolEvents([
      { callId: 'c1', tool: 'create_study_plan', actionTool: 'cancel_study_plan', state: 'running' }
    ])[0];
    expect(runningCancel.actionTool).toBe('cancel_study_plan');
    expect(runningLabel(runningCancel)).toBe('正在取消指定学习任务…');
    const settled = settleRunningToolEvents(
      [{ callId: 'c1', tool: 'create_study_plan', actionTool: 'cancel_study_plan', state: 'running' }],
      '操作已取消'
    )[0];
    expect(settled.actionTool).toBe('cancel_study_plan');
    expect(terminalStateLabel(mergeToolEvents([settled])[0])).toBe('已取消');

    const clarify = mergeToolEvents([
      { callId: 'c2', tool: 'create_study_plan', actionTool: 'cancel_study_plan', state: 'failed', message: '请向学生确认要取消哪一条学习任务。' }
    ])[0];
    expect(clarify.tone).toBe('clarify');
    expect(terminalLabel(clarify)).toContain('取消学习任务还需要你确认一次');

    const cancelledResult = {
      kind: 'study_task' as const,
      id: 'task-1',
      spaceId: 'sp1',
      dueDate: '2099-01-05',
      action: 'cancelled' as const,
      label: '已取消 · 复习极限证明'
    };
    expect(resultText({ ...cancelledResult, label: '' })).toBe('已取消学习任务');
    expect(isDisplayableResult({ ...cancelledResult, action: 'bogus' as never })).toBe(false);
    expect(doneResults([
      { callId: 'x1', tool: 'create_study_plan', actionTool: 'update_study_plan', state: 'done', result: { kind: 'study_task', id: 'task-1', spaceId: 'sp1', action: 'updated', label: '已调整' } },
      { callId: 'x2', tool: 'create_study_plan', actionTool: 'cancel_study_plan', state: 'done', result: cancelledResult }
    ])).toHaveLength(2);
    const keptFailure = leftoverTurnEvents([
      { callId: 'f1', tool: 'create_study_plan', actionTool: 'cancel_study_plan', state: 'failed', message: '请向学生确认要取消哪一条学习任务。' }
    ]);
    expect(keptFailure[0]).toMatchObject({ actionTool: 'cancel_study_plan' });
    const keptCancel = leftoverTurnEvents([
      { callId: 'c3', tool: 'create_study_plan', actionTool: 'cancel_study_plan', state: 'done', result: cancelledResult }
    ]);
    // Cancellation results are persisted in message.studyResults now; keeping them in the live
    // trail as well would render a duplicate card until reload.
    expect(keptCancel).toHaveLength(0);
    expect(doneResults([
      { callId: 'c3', tool: 'create_study_plan', actionTool: 'cancel_study_plan', state: 'done', result: cancelledResult }
    ])[0]).toMatchObject({ action: 'cancelled', id: 'task-1' });
  });
});
