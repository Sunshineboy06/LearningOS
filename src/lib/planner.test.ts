import { afterEach, describe, expect, it, vi } from 'vitest';
import { setAiSettings } from './ai';
import { db } from './db';
import { createKnowledgePoint } from './knowledge';
import {
  createStudyTask,
  deleteStudyTask,
  generateStudyPlan,
  listStudyTasks,
  listWeekCalendar,
  moveTaskToDate,
  onPlannerChanged,
  setTaskStatus,
  updateStudyTask
} from './planner';
import { createSpace } from './spaces';

const AI_SETTINGS = {
  baseUrl: 'https://ai.example.test/v1',
  apiKey: 'planner-secret',
  model: 'deepseek-chat'
};

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  await db.delete({ disableAutoOpen: false });
});

describe('study planner & weekly calendar (C6)', () => {
  it('supports task CRUD, week calendar grouping, date moving, completion timeline, and soft delete', async () => {
    const space = await createSpace({ name: '概率论', category: 'math' });
    const listener = vi.fn();
    const unsub = onPlannerChanged(listener);

    const t1 = await createStudyTask({
      spaceId: space.id,
      title: '完成大数定律习题',
      priority: 1,
      estimatedMinutes: 40,
      dueDate: '2026-05-04'
    });
    const t2 = await createStudyTask({
      spaceId: space.id,
      title: '整理随机变量笔记',
      priority: 2,
      estimatedMinutes: 25,
      dueDate: null
    });

    const cal = await listWeekCalendar(space.id, '2026-05-04');
    expect(cal.dates).toHaveLength(7);
    expect(cal.startDate).toBe('2026-05-04');
    expect(cal.endDate).toBe('2026-05-10');
    expect(cal.days['2026-05-04'].map((t) => t.id)).toEqual([t1.id]);
    expect(cal.unscheduled.map((t) => t.id)).toEqual([t2.id]);

    await moveTaskToDate(t2.id, '2026-05-06');
    const cal2 = await listWeekCalendar(space.id, '2026-05-04');
    expect(cal2.unscheduled).toHaveLength(0);
    expect(cal2.days['2026-05-06'].map((t) => t.id)).toEqual([t2.id]);

    const done = await setTaskStatus(t1.id, 'done');
    expect(done?.status).toBe('done');
    expect(done?.completedAt).toBeTypeOf('number');
    const events = await db.timelineEvents.toArray();
    expect(events.some((e) => e.type === 'task_completed' && e.entityId === t1.id)).toBe(true);

    await updateStudyTask(t2.id, { estimatedMinutes: 45 });
    expect((await listStudyTasks(space.id)).find((t) => t.id === t2.id)?.estimatedMinutes).toBe(45);

    expect(await deleteStudyTask(t2.id)).toBe(true);
    expect(await listStudyTasks(space.id)).toHaveLength(1);
    const trash = await db.trashItems.get(`study_task:${t2.id}`);
    expect(trash?.entityType).toBe('study_task');
    expect(listener).toHaveBeenCalled();

    unsub();
  });

  it('generates a 7-day actionable plan offline from weak points and unfinished materials', async () => {
    const space = await createSpace({
      name: '线性代数',
      category: 'math',
      examDate: '2026-05-15'
    });
    const kp1 = await createKnowledgePoint({ spaceId: space.id, name: '正交矩阵', masteryScore: 30 });
    const kp2 = await createKnowledgePoint({ spaceId: space.id, name: '二次型', masteryScore: 45 });
    const now = Date.now();
    await db.articles.add({id: 'art-la-1', blocks: [{type:'p', text:'对角化'}]});
    await db.articleSummaries.add({id:'missing', title:'缺失', kind:'pdf', progress:0, wordCount:0,
      createdAt:now, updatedAt:now, spaceId:space.id});
    await db.articleSummaries.add({
      id: 'art-la-1',
      title: '矩阵对角化讲义',
      kind: 'pdf',
      wordCount: 1200,
      createdAt: now,
      updatedAt: now,
      progress: 0.2,
      spaceId: space.id,
      studyStatus: 'in_progress'
    });

    const result = await generateStudyPlan(space.id, {
      days: 7,
      dailyMinutes: 60,
      startDate: '2026-05-04',
      useAi: false
    });

    expect(result.source).toBe('local');
    expect(result.tasks.length).toBeGreaterThanOrEqual(7);
    expect(result.tasks.some((t) => t.knowledgePointId === kp1.id)).toBe(true);
    expect(result.tasks.some((t) => t.knowledgePointId === kp2.id)).toBe(true);
    expect(result.tasks.some((t) => t.articleId === 'art-la-1')).toBe(true);
    expect(result.tasks.some((t) => t.articleId === 'missing')).toBe(false);

    const cal = await listWeekCalendar(space.id, '2026-05-04');
    // Every day of the 7-day plan has at least one scheduled task
    for (const day of cal.dates) {
      expect(cal.days[day].length).toBeGreaterThanOrEqual(1);
    }

    const events = await db.timelineEvents.toArray();
    expect(events.some((e) => e.meta?.kind === 'plan_change' && e.spaceId === space.id)).toBe(true);
  });

  it('uses AI when configured and gracefully falls back to local rules on AI failure', async () => {
    setAiSettings(AI_SETTINGS);
    const space = await createSpace({ name: '计算机网络', category: 'programming' });
    const kp = await createKnowledgePoint({ spaceId: space.id, name: 'TCP 拥塞控制', masteryScore: 35 });

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        choices: [{
          message: {
            content: JSON.stringify({
              summary: '优先攻克 TCP 拥塞控制再进行刷题复盘',
              tasks: [
                {
                  dayOffset: 0,
                  title: '精读 TCP 慢启动与拥塞避免',
                  description: '画出 cwnd 变化曲线',
                  priority: 1,
                  estimatedMinutes: 45,
                  knowledgePointId: kp.id
                },
                {
                  dayOffset: 1,
                  title: '完成传输层综合练习',
                  priority: 2,
                  estimatedMinutes: 35,
                  knowledgePointId: 'non-existent-id'
                }
              ]
            })
          }
        }]
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const aiPlan = await generateStudyPlan(space.id, {
      days: 5,
      dailyMinutes: 50,
      startDate: '2026-06-01',
      useAi: true
    });

    expect(aiPlan.source).toBe('ai');
    expect(aiPlan.tasks).toHaveLength(2);
    expect(aiPlan.tasks[0].knowledgePointId).toBe(kp.id);
    expect(aiPlan.tasks[0].dueDate).toBe('2026-06-01');
    expect(aiPlan.tasks[0].sourceType).toBe('ai');
    // Invalid hallucinated IDs are safely stripped
    expect(aiPlan.tasks[1].knowledgePointId).toBeUndefined();

    // Now simulate AI outage -> graceful fallback to local plan
    fetchMock.mockRejectedValueOnce(new TypeError('Network down'));
    const fallbackPlan = await generateStudyPlan(space.id, {
      days: 3,
      dailyMinutes: 45,
      startDate: '2026-06-10',
      useAi: true
    });
    expect(fallbackPlan.source).toBe('local');
    expect(fallbackPlan.fallbackReason).toBeTruthy();
    expect(fallbackPlan.tasks.length).toBeGreaterThanOrEqual(3);
  });

  it('generates a cold-start 7-day plan for an empty space and validates calendar dates', async () => {
    const emptySpace = await createSpace({ name: '微观经济学', category: 'general' });
    const coldPlan = await generateStudyPlan(emptySpace.id, { days: 7, dailyMinutes: 45, startDate: '2026-07-01' });
    expect(coldPlan.source).toBe('local');
    expect(coldPlan.tasks.length).toBeGreaterThanOrEqual(7);

    await expect(
      createStudyTask({ spaceId: emptySpace.id, title: '无效日期', dueDate: '2026-02-31' })
    ).rejects.toThrow(/无效/);
  });

  it('skips tasks that already exist when generating the same plan again', async () => {
    const space = await createSpace({ name: '概率论', category: 'math', examDate: '2026-08-04' });
    const first = await generateStudyPlan(space.id, {
      days: 3,
      dailyMinutes: 45,
      startDate: '2026-08-01',
      useAi: false
    });
    expect(first.tasks.length).toBeGreaterThan(0);
    expect(first.tasks.every((task) => !task.dueDate || task.dueDate <= '2026-08-03')).toBe(true);

    const second = await generateStudyPlan(space.id, {
      days: 3,
      dailyMinutes: 45,
      startDate: '2026-08-01',
      useAi: false
    });
    expect(second.tasks).toHaveLength(0);
    expect(second.summary).toContain('已跳过');

    const stored = await listStudyTasks(space.id);
    expect(stored).toHaveLength(first.tasks.length);
  });
});
