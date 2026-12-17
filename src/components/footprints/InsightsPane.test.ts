import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const api = vi.hoisted(() => ({
  generateInsights: vi.fn(async (): Promise<unknown[]> => []),
  getGrowthStories: vi.fn(async (): Promise<unknown[]> => []),
  insightReadiness: vi.fn(async () => ({ ready: false, evidenceCount: 0, needed: 12, courseCount: 0 })),
  listInsights: vi.fn(async (): Promise<unknown[]> => []),
  listSpaces: vi.fn(async () => [
    { id: 'sp1', name: '概率论' },
    { id: 'sp2', name: '高等数学' }
  ]),
  onInquiriesChanged: vi.fn(() => () => {}),
  onInsightsChanged: vi.fn(() => () => {}),
  setInsightStatus: vi.fn(async () => undefined),
  aiConfigured: vi.fn(() => false),
  listAiProviders: vi.fn(() => []),
  isProviderUsable: vi.fn(() => false)
}));

vi.mock('../../lib', () => api);

import InsightsPane from './InsightsPane.svelte';

let app: ReturnType<typeof mount> | null = null;

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('InsightsPane course filter', () => {
  it('shows 全部课程 and filters insights and stories by the chosen course', async () => {
    app = mount(InsightsPane, {
      target: document.body,
      props: { onNavigate: () => {}, onGoSettings: () => {} }
    });
    await vi.waitFor(() => expect(document.querySelectorAll('#insights-space-filter option').length).toBe(3));
    await Promise.resolve();
    flushSync();
    expect(api.listInsights).toHaveBeenCalledWith(undefined);
    expect(api.getGrowthStories).toHaveBeenCalledWith(12, undefined);

    api.listInsights.mockResolvedValue([
      { id: 'i1', title: '只属于高数的盲区', summary: 's', gapKind: 'concept', spaceIds: ['sp2'], evidence: [], status: 'candidate', createdAt: 1, updatedAt: 1 }
    ] as unknown[]);
    api.getGrowthStories.mockResolvedValue([
      { id: 'g1', title: '高数错题做对', spaceId: 'sp2', before: { at: 1, text: '错', ref: { type: 'inquiry', id: 'q', text: 'q', at: 1 } }, steps: [], after: { at: 2, text: '对了' } }
    ] as unknown[]);
    const select = document.querySelector<HTMLSelectElement>('#insights-space-filter')!;
    select.value = 'sp2';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();

    await vi.waitFor(() => expect(api.listInsights).toHaveBeenCalledWith({ spaceId: 'sp2' }));
    expect(api.getGrowthStories).toHaveBeenCalledWith(12, { spaceId: 'sp2' });
    await vi.waitFor(() => expect(document.body.textContent).toContain('只属于高数的盲区'));
    expect(document.body.textContent).toContain('高数错题做对');
  });
});
