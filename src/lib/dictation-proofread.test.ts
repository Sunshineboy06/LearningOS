import { beforeEach, expect, it, vi } from 'vitest';
import { aiConfigured, complete, getAiSettings } from './ai';
import { proofreadDictation } from './dictation-proofread';
import type { AiSettings } from './types';

vi.mock('./ai', () => ({
  aiConfigured: vi.fn(),
  getAiSettings: vi.fn(),
  complete: vi.fn()
}));

const settings: AiSettings = { baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test-model' };

beforeEach(() => {
  vi.mocked(complete).mockReset();
  vi.mocked(aiConfigured).mockReturnValue(true);
  vi.mocked(getAiSettings).mockReturnValue(settings);
});

it('only proofreads Han text when AI is configured', async () => {
  vi.mocked(aiConfigured).mockReturnValue(false);
  expect(await proofreadDictation('今天讲函数')).toEqual({ text: '今天讲函数', corrected: false });
  vi.mocked(aiConfigured).mockReturnValue(true);
  expect(await proofreadDictation('The derivative is two.')).toEqual({ text: 'The derivative is two.', corrected: false });
  expect(await proofreadDictation('   ')).toEqual({ text: '', corrected: false });
  expect(complete).not.toHaveBeenCalled();
});

it('fixes homophones with the configured AI and rejects rewrites', async () => {
  vi.mocked(complete).mockResolvedValueOnce('同学们好，今天我们来讲函数的导数。');
  const fixed = await proofreadDictation('同学们好，今天我们来讲寒树的道术。');
  expect(fixed).toEqual({ text: '同学们好，今天我们来讲函数的导数。', corrected: true });
  expect(complete).toHaveBeenCalledWith(
    settings,
    [
      { role: 'system', content: expect.stringContaining('同音') },
      { role: 'user', content: '同学们好，今天我们来讲寒树的道术。' }
    ],
    expect.any(Number),
    expect.any(AbortSignal),
    expect.objectContaining({ feature: 'other', temperature: 0 })
  );

  vi.mocked(complete).mockResolvedValueOnce('这道题可以通过求导来解决，具体步骤如下：首先求导，然后判断单调性，最后得到答案。');
  expect(await proofreadDictation('这道题怎么做？')).toEqual({ text: '这道题怎么做？', corrected: false });

  vi.mocked(complete).mockResolvedValueOnce('```\n请帮我解释一下这道题为什么选C。\n```');
  expect(await proofreadDictation('请帮我解释一下这道题为什么选丽。')).toEqual({
    text: '请帮我解释一下这道题为什么选C。',
    corrected: true
  });
});

it('propagates cancellation instead of inserting a stale transcript', async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(proofreadDictation('今天讲函数', { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  expect(complete).not.toHaveBeenCalled();
});

it('falls back to the local text when the AI fails and remembers the failure briefly', async () => {
  vi.mocked(complete).mockRejectedValueOnce(new Error('network down'));
  expect(await proofreadDictation('今天讲寒树。')).toEqual({ text: '今天讲寒树。', corrected: false });
  expect(await proofreadDictation('再试一句。')).toEqual({ text: '再试一句。', corrected: false });
  expect(complete).toHaveBeenCalledTimes(1);
});
