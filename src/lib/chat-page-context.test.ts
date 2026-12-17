import { beforeEach, expect, it, vi } from 'vitest';
import './study-fixture';
import { setAiSettings, streamComplete } from './ai';
import { createArticle } from './articles';
import { loadRetrievalChunks, sendChatMessageStream } from './chat-store';

vi.mock('./ai', async importOriginal => ({
  ...await importOriginal<typeof import('./ai')>(),
  streamComplete: vi.fn()
}));

beforeEach(() => {
  vi.mocked(streamComplete).mockReset().mockResolvedValue('已回答');
  setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test', model: 'fixture' });
});

function pdf(...pages: string[][]) {
  return createArticle({ title: '概率论试卷', kind: 'pdf', blocks: [] }, {
    pages: pages.map((blocks, i) => ({
      page: i + 1, text: blocks.join('\n\n'), blocks: blocks.map(text => ({ type: 'p', text }))
    }))
  });
}

async function ask(articleId: string, content: string, currentPage?: number) {
  const reply = await sendChatMessageStream({
    articleId, content, currentPage, sessionId: crypto.randomUUID(), sourceMode: 'material_assisted'
  });
  const messages = vi.mocked(streamComplete).mock.calls.at(-1)![1];
  expect(messages[0].role).toBe('system');
  expect(messages.at(-1)?.content).toBe(content);
  return { prompt: messages[0].content, citations: reply.citations! };
}

it('sends the complete probability exercise and a separate page 2 link', async () => {
  const blocks = ['2', '1.（本题满分17分）', '设随机变量(X,Y)的联合概率密度函数为',
    'p(x,y) = 6, x² < y < x,', '0, 其他.', '求: (1)Cov(X,Y); (2)P(Y ≥ 0.4|X = 0.5).',
    '2.（本题满分17分）', '另一题'];
  const a = await pdf(['封面'], blocks);
  const { prompt, citations } = await ask(a.id, '带我做第一题', 2);
  expect(prompt).toContain('当前阅读页（第 2 页）全文');
  expect(citations).toEqual([{ articleId: a.id, label: '第 2 页', page: 2, excerpt: blocks.join('\n') }]);
  const focus = prompt.split('【用户指定题目开始】')[1]?.split('【用户指定题目结束】')[0];
  expect(focus?.trim()).toBe(blocks.slice(1, 6).join('\n'));
  expect(prompt.split('p(x,y) = 6')).toHaveLength(2);
  expect(prompt).toContain('最终答案并自检');
  expect(prompt).toContain('不得编造');
  expect(prompt).toContain('确实缺少');
});

it('cuts long pages at whole blocks without a 220 character excerpt', async () => {
  const first = '甲'.repeat(5990);
  const a = await pdf([first, '未完公式'.repeat(30)]);
  const { prompt, citations } = await ask(a.id, '总结本页', 1);
  expect(prompt).toContain(first);
  expect(prompt).not.toContain('未完');
  expect(citations[0].excerpt).toBe(first);
});

it.each([
  ['第1题', '1．'], ['第 3 题', '3、'], ['题 2', '二、'], ['第二小题', '（2）'],
  ['1.(2)', '1.'], ['第十二题', '12.'], ['第一题', '(1)']
])('prioritizes %s beyond the cap through the next peer across pages', async (query, marker) => {
  const sub = marker.includes('2）') || marker === '(1)';
  const next = sub ? '(3)' : marker === '二、' ? '三、' : '13.';
  const a = await pdf([marker + '远处同号题', next + '结束'], ['甲'.repeat(6000), marker + '本题条件', '0.25 是常数'],
    [sub ? '跨页条件' : '(2)跨页条件', '结尾公式', next + '不相关内容']);
  const { prompt, citations } = await ask(a.id, '讲一下' + query, 2);
  expect(prompt).toContain('本题条件\n0.25 是常数');
  expect(prompt).toContain('跨页条件\n结尾公式');
  expect(prompt).not.toContain('不相关内容');
  expect(prompt).not.toContain('远处同号题');
  expect(citations.some(c => c.page === 3 && c.excerpt.includes('结尾公式'))).toBe(true);
});

it('finds a nearby question and keeps its continuation ahead of a decimal', async () => {
  const a = await pdf(['3.题干', '0.5 是给定概率'], ['续页条件', '4.下一题']);
  const { prompt, citations } = await ask(a.id, '第 3 题怎么做', 2);
  const focus = prompt.split('【用户指定题目开始】')[1]?.split('【用户指定题目结束】')[0];
  expect(focus).toContain('3.题干\n0.5 是给定概率');
  expect(focus).toContain('续页条件');
  expect(focus).not.toContain('下一题');
  expect(citations.map(c => c.page)).toEqual([1, 2]);
});

it('keeps inline subquestions together beyond the page budget', async () => {
  const a = await pdf(['甲'.repeat(6000), '求: (1)Cov(X,Y); (2)P(Y ≥ 0.4|X = 0.5).', '2.另一题'], ['（2）外页同号小问']);
  const { prompt } = await ask(a.id, '第二小题怎么做', 1);
  expect(prompt).toContain('(2)P(Y ≥ 0.4|X = 0.5)');
  expect(prompt).not.toContain('另一题');
  expect(prompt).not.toContain('外页同号小问');
});

it('numbers other page hits alongside the current page', async () => {
  const a = await pdf(['梯度消失', '由链式法则解释'], ['当前页正文']);
  const { prompt, citations } = await ask(a.id, '解释梯度消失', 2);
  expect(citations.map(c => c.page)).toEqual([1, 2]);
  expect(prompt).toContain('[1] (第 1 页 · 第 1 段) 梯度消失');
  expect(prompt).toContain('[2] 当前阅读页（第 2 页）全文\n当前页正文');
});

it('keeps plain text retrieval and paragraph labels without a page', async () => {
  const a = await createArticle({ title: '笔记', kind: 'text', blocks: [
    { type: 'p', text: '导言' }, { type: 'p', text: '条件概率' }
  ] });
  const { prompt, citations } = await ask(a.id, '条件概率');
  expect(citations.map(c => c.label)).toEqual(['第 2 段']);
  expect(prompt).not.toContain('当前阅读页');
});

it('merges short fragments only within a page and keeps the first block index', async () => {
  const long = '文'.repeat(80);
  const a = await pdf(['密度', '取值范围', long, '求', '期望'], ['新页', ...Array<string>(10).fill('短'.repeat(75))]);
  const chunks = await loadRetrievalChunks(a.id);
  expect(chunks.slice(0, 3).map(c => [c.text, c.blockIndex])).toEqual([
    ['密度\n取值范围', 0], [long, 2], ['求\n期望', 3]
  ]);
  expect(chunks.slice(3).map(c => c.page)).toEqual([2, 2]);
  expect(chunks.every(c => c.text.length <= 600)).toBe(true);
});

it('limits a 42-page Methods section to the starting and following pages', async () => {
  const pages = Array.from({ length: 42 }, (_, i) => [
    i === 0 ? '3. Methods' : i === 41 ? '4. Results' : 'chapter-page-' + (i + 1) + ':',
    'material '.repeat(78)
  ]);
  const a = await pdf(...pages);
  const { prompt, citations } = await ask(a.id, '第3题怎么做', 1);
  expect(prompt.length).toBeLessThan(15000);
  expect(prompt).toContain('chapter-page-2:');
  expect(prompt).toContain('（题目较长，已截取到第 2 页）');
  expect(prompt).not.toMatch(/chapter-page-(?!2:)|4\. Results/);
  expect(citations.map(c => c.page)).toEqual([1, 2]);
});

it('stops at a whole paragraph before the 8000-character question limit', async () => {
  const a = await pdf(['1.条件', '甲'.repeat(5500)], ['乙'.repeat(2400), '丙'.repeat(200), '2.新题']);
  const { prompt } = await ask(a.id, '第一题', 1);
  expect(prompt).toContain('乙'.repeat(2400));
  expect(prompt).not.toContain('丙');
  expect(prompt).toContain('（题目较长，已截取到第 2 页）');
});

it('does not mark a complete question ending before page three as truncated', async () => {
  const a = await pdf(['1.条件'], ['求期望'], ['2.新题']);
  const { prompt } = await ask(a.id, '第一题', 1);
  expect(prompt).toContain('求期望');
  expect(prompt).not.toContain('题目较长');
});
