import { describe, expect, it } from 'vitest';
import './study-fixture';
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
  });
});
