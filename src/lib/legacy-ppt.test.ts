import { describe, expect, it } from 'vitest';
import { buildLegacyPptFixture } from './import/fixtures/legacyPpt';
import { parsePpt } from './legacy-ppt';

describe('parsePpt', () => {
  it('extracts slide text, pages, and paginated markdown from a legacy binary PPT', () => {
    const parsed = parsePpt(buildLegacyPptFixture(), 'fallback');
    expect(parsed.title).toBe('旧版标题');
    expect(parsed.pageCount).toBe(2);
    expect(parsed.pages).toHaveLength(2);
    expect(parsed.pages?.[0].text).toContain('旧版标题');
    expect(parsed.pages?.[0].text).toContain('第一条结论');
    expect(parsed.pages?.[1].text).toContain('Legacy bullet');
    expect(parsed.markdown).toContain('## 旧版标题');
    expect(parsed.markdown).toContain('## Slide 2');
    expect(parsed.markdown.split('\n\n---\n\n')).toHaveLength(2);
  });

  it('rejects files that are not OLE PowerPoint containers', () => {
    expect(() => parsePpt(new Uint8Array([1, 2, 3, 4]))).toThrow();
  });
});
