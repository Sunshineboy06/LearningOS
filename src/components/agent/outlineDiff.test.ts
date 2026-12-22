import { describe, expect, it } from 'vitest';
import { diffOutlineLines, diffWithContext } from './outlineDiff';

describe('outline revision diff', () => {
  it('reports added, removed and unchanged lines across two versions', () => {
    const before = '# 梳理\n\n## 一、极限\n\n数列极限定义\n\n## 二、导数\n\n差商极限\n';
    const after = '# 梳理\n\n## 一、极限\n\n数列极限定义与唯一性\n\n## 二、导数与微分\n\n差商极限\n';
    const diff = diffOutlineLines(before, after);
    expect(diff.added).toBeGreaterThan(0);
    expect(diff.removed).toBeGreaterThan(0);
    expect(diff.unchanged).toBeGreaterThan(0);

    const addedText = diff.rows.filter((r) => r.type === 'added').map((r) => r.text).join('\n');
    const removedText = diff.rows.filter((r) => r.type === 'removed').map((r) => r.text).join('\n');
    expect(addedText).toContain('数列极限定义与唯一性');
    expect(addedText).toContain('导数与微分');
    expect(removedText).toContain('数列极限定义');
    expect(removedText).toContain('二、导数');
    expect(addedText).not.toContain('一、极限');
  });

  it('treats identical revisions as unchanged (no fake changes)', () => {
    const text = '# 梳理\n\n## 一、极限\n\n内容\n';
    const diff = diffOutlineLines(text, text);
    expect(diff.added).toBe(0);
    expect(diff.removed).toBe(0);
    expect(diff.unchanged).toBeGreaterThan(0);
  });

  it('collapses long untouched stretches but keeps context around changes', () => {
    const unchanged = Array.from({ length: 12 }, (_, i) => `相同内容 ${i}`);
    const before = ['# 标题', ...unchanged, '旧结论'];
    const after = ['# 标题', ...unchanged, '新结论'];
    const result = diffOutlineLines(before.join('\n'), after.join('\n'));
    const rows = diffWithContext(result, 1);
    expect(rows.some((r) => r.type === 'gap')).toBe(true);
    expect(rows.some((r) => r.type === 'added' && r.text === '新结论')).toBe(true);
    expect(rows.some((r) => r.type === 'removed' && r.text === '旧结论')).toBe(true);
    // Context-only output still never mutates the source strings.
    expect(before.join('\n')).toContain('旧结论');
    expect(after.join('\n')).toContain('新结论');
  });
});
