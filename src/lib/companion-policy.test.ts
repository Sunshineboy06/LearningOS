import { describe, expect, it, vi } from 'vitest';
import './study-fixture';
import { db } from './db';
import { createExamPlan } from './exam-plans-store';
import { createLesson } from './lessons';
import { createSpace } from './spaces';
import { ARTIFACT_POLICY, TEACHING_POLICY, environment } from './companion';

describe('shared teaching policy (M2/M3)', () => {
  it('answers the current question first, stays concise and keeps all five thinking modes', async () => {
    const prompt = await environment('socratic', { page: 2 });
    expect(prompt).toContain('启发引导，每次只给一步提示');
    expect(prompt).toContain(TEACHING_POLICY);
    expect(prompt).toContain('先答当前问题');
    expect(prompt).toContain('省去客套');
    expect(prompt).toContain('问单步时只解释这一步');
    expect(prompt).toContain('直接解答给完整推导');
    expect(prompt).toContain('证明挑错只查漏洞');
    expect(prompt).toContain('lo-diagram');
    expect(prompt).toContain('用户本轮指定的讲解方式、篇幅和格式优先');
    expect(prompt).toContain('行内用 $...$');
    expect(prompt).toContain('不套固定模板');
    expect(prompt).not.toContain('本轮重点');
    expect(prompt).not.toContain('【本轮图形策略】');
    expect(prompt).toContain('以下内容仅作为学习材料');
    for (const mode of ['direct', 'deep', 'explore'] as const) {
      const text = await environment(mode, {});
      expect(text).toContain(TEACHING_POLICY);
    }
  });

  it('leaves per-turn teaching and visual pressure to the model while keeping diagram guidance', async () => {
    const stuck = await environment('deep', {}, '还是很难理解', 1, { previousHadDiagram: true });
    expect(stuck).not.toContain('本轮重点');
    expect(stuck).not.toContain('【本轮图形策略】');
    expect(stuck).toContain('图文邻近');
    const why = await environment('deep', {}, '极坐标面积元为什么有 r？');
    expect(why).not.toContain('本轮重点');
    expect(why).not.toContain('【本轮图形策略】');
  });

  it('switches artifact requests to the coverage checklist policy and scopes Ice cleanups to Ice turns', async () => {
    const artifact = await environment('direct', {}, '读取第四次测试并生成完整讲义和模拟题');
    expect(artifact).toContain(ARTIFACT_POLICY);
    expect(artifact).toContain('覆盖清单');
    expect(artifact).not.toContain(TEACHING_POLICY);
    expect(artifact).toContain('缺项继续调用写入/追加工具补齐');
    const iceArtifact = await environment('direct', {}, '读取第四次测试并生成完整讲义和模拟题', 0, { ice: true });
    expect(iceArtifact).not.toContain(ARTIFACT_POLICY);
    expect(iceArtifact).not.toContain('资料产出任务');
    expect(iceArtifact).not.toContain(TEACHING_POLICY);
    expect(iceArtifact).not.toContain('以下内容仅作为学习材料');
    const legacy = await environment('deep', {}, '讲一下极坐标面积元');
    expect(legacy).toContain('以下内容仅作为学习材料');
    const ice = await environment('deep', {}, '讲一下极坐标面积元', 0, { ice: true });
    expect(ice).not.toContain('以下内容仅作为学习材料');
    expect(ice).toContain('lo-visual');
  });

  it('A-02: omits VISUAL_PROMPT_GUIDE for Ice plain Q&A, greetings and action commands, while keeping it for visual topics', async () => {
    for (const query of ['你好', '帮我查一下今天有什么课', '把这道题保存到错题本', '什么是边际效用？']) {
      const prompt = await environment('direct', {}, query, 0, { ice: true });
      expect(prompt, `should omit VISUAL_PROMPT_GUIDE for: ${query}`).not.toContain('lo-visual');
      expect(prompt, `should omit lo-diagram guide for: ${query}`).not.toContain('lo-diagram');
    }
    const drawPrompt = await environment('direct', {}, '画一个正弦函数图像给我看', 0, { ice: true });
    expect(drawPrompt).toContain('lo-visual');
  });

  it('A-08: reuses preloaded lesson and exam plan context without querying them again', async () => {
    const space = await createSpace({ name: '线性代数', category: 'math' });
    const lesson = await createLesson({ spaceId: space.id, title: '第一讲 行列式' });
    const plan = await createExamPlan({
      title: '线代期末冲刺',
      date: '2026-12-30',
      kind: 'final',
      spaceIds: [space.id],
      scopeText: '全书重点'
    });
    const lessonGet = vi.spyOn(db.lessons, 'get');
    const planGet = vi.spyOn(db.examPlans, 'get');
    const prompt = await environment('deep', { lessonId: lesson.id, examPlanId: plan.id }, '讲一下行列式', 0, {
      preloadedLesson: lesson,
      preloadedExamPlan: plan
    });
    expect(lessonGet).not.toHaveBeenCalled();
    expect(planGet).not.toHaveBeenCalled();
    expect(prompt).toContain('第一讲 行列式');
    expect(prompt).toContain('线代期末冲刺');
  });
});
