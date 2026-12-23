import { describe, expect, it } from 'vitest';
import './study-fixture';
import { ARTIFACT_POLICY, TEACHING_POLICY, environment, teachingGuidance } from './companion';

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
    for (const mode of ['direct', 'deep', 'explore'] as const) {
      const text = await environment(mode, {});
      expect(text).toContain(TEACHING_POLICY);
    }
  });

  it('only expands long analogies after a real comprehension follow-up and returns concise next turn', () => {
    expect(teachingGuidance('讲一下极坐标面积元', 0)).toContain('只解释那一步');
    expect(teachingGuidance('极坐标面积元为什么有 r？', 0)).toContain('补关键依据');
    expect(teachingGuidance('为什么有 r', 1)).toContain('补关键依据');
    const stuck = teachingGuidance('还是很难理解', 1);
    expect(stuck).toContain('生活类比');
    expect(stuck).toContain('前置概念');
    expect(teachingGuidance('太抽象了，打个比方', 1)).toContain('生活类比');
    expect(teachingGuidance('下一题：这个条件的作用是什么', 2)).toContain('只解释那一步');
  });

  it('switches artifact requests to the coverage checklist policy and passes prior diagram history', async () => {
    const artifact = await environment('direct', {}, '读取第四次测试并生成完整讲义和模拟题');
    expect(artifact).toContain(ARTIFACT_POLICY);
    expect(artifact).toContain('覆盖清单');
    expect(artifact).not.toContain(TEACHING_POLICY);
    expect(artifact).toContain('缺项继续调用写入/追加工具补齐');
    const followUp = await environment('direct', {}, '还是看不懂', 1, { previousHadDiagram: true });
    expect(followUp).toContain('换一个角度');
  });
});
