import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildVideoSummaryPrompt,
  extractVideoTranscript,
  saveVideoSummary,
  videoSiteFromUrl
} from './browser-video';
import { browserSurfaceEval } from './desktop-api';
import { importMarkdown } from './import';
import { BILIBILI_EXTRACT_SCRIPT, YOUTUBE_EXTRACT_SCRIPT } from './browser-video-scripts';

vi.mock('./desktop-api', async (original) => {
  const actual = await original<typeof import('./desktop-api')>();
  return { ...actual, browserSurfaceEval: vi.fn() };
});

vi.mock('./import', () => ({
  importMarkdown: vi.fn(async (markdown: string, title: string, opts?: Record<string, unknown>) => ({
    id: 'saved-article',
    title,
    markdown,
    opts
  }))
}));

const evalMock = vi.mocked(browserSurfaceEval);
const importMock = vi.mocked(importMarkdown);

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('videoSiteFromUrl', () => {
  it('recognizes Bilibili and YouTube video pages only', () => {
    expect(videoSiteFromUrl('https://www.bilibili.com/video/BV1xx411c7mD?p=2')).toBe('bilibili');
    expect(videoSiteFromUrl('https://m.bilibili.com/video/BV1xx411c7mD')).toBe('bilibili');
    expect(videoSiteFromUrl('https://www.youtube.com/watch?v=abc123')).toBe('youtube');
    expect(videoSiteFromUrl('https://www.bilibili.com/')).toBeNull();
    expect(videoSiteFromUrl('https://www.youtube.com/results?search_query=x')).toBeNull();
    expect(videoSiteFromUrl('https://example.com/watch?v=abc')).toBeNull();
    expect(videoSiteFromUrl('not a url')).toBeNull();
  });
});

describe('extractVideoTranscript', () => {
  it('rejects unsupported pages without touching the browser surface', async () => {
    await expect(extractVideoTranscript('pane', 'https://example.com/video/1')).rejects.toThrow('当前页面不是支持的视频页');
    expect(evalMock).not.toHaveBeenCalled();
  });

  it('polls the page extraction result until subtitles are ready', async () => {
    vi.useFakeTimers();
    evalMock
      .mockResolvedValueOnce('started')
      .mockResolvedValueOnce(JSON.stringify({ state: 'pending' }))
      .mockResolvedValueOnce(
        JSON.stringify({
          state: 'done',
          data: {
            site: 'bilibili',
            title: '线性代数速成',
            url: 'https://www.bilibili.com/video/BV1xx411c7mD',
            text: '[00:01] 矩阵乘法'
          }
        })
      );

    const pending = extractVideoTranscript('pane', 'https://www.bilibili.com/video/BV1xx411c7mD');
    await vi.advanceTimersByTimeAsync(600);
    await vi.advanceTimersByTimeAsync(600);
    await expect(pending).resolves.toMatchObject({
      site: 'bilibili',
      title: '线性代数速成',
      text: '[00:01] 矩阵乘法'
    });
    expect(evalMock).toHaveBeenCalledTimes(3);
  });

  it('surfaces a readable error returned by the page script', async () => {
    vi.useFakeTimers();
    evalMock
      .mockResolvedValueOnce('started')
      .mockResolvedValueOnce(JSON.stringify({ state: 'error', message: '这个视频没有可用字幕' }));

    const pending = extractVideoTranscript('pane', 'https://www.youtube.com/watch?v=abc123');
    const assertion = expect(pending).rejects.toThrow('这个视频没有可用字幕');
    await vi.advanceTimersByTimeAsync(600);
    await assertion;
  });
});

describe('video site extract scripts', () => {
  it('compile as valid JavaScript before being sent to the page webview', () => {
    expect(() => new Function(BILIBILI_EXTRACT_SCRIPT)).not.toThrow();
    expect(() => new Function(YOUTUBE_EXTRACT_SCRIPT)).not.toThrow();
  });
});

describe('buildVideoSummaryPrompt', () => {
  it('asks for structured Chinese notes and truncates very long subtitles', () => {
    const prompt = buildVideoSummaryPrompt({
      site: 'youtube',
      title: 'Attention Is All You Need',
      url: 'https://www.youtube.com/watch?v=abc123',
      text: 'a'.repeat(30_000)
    });
    expect(prompt.system).toContain('## 核心要点');
    expect(prompt.system).toContain('## 时间线');
    expect(prompt.user).toContain('Attention Is All You Need');
    expect(prompt.user).toContain('后文过长已截断');
    expect(prompt.user.length).toBeLessThan(29_000);
  });
});

describe('saveVideoSummary', () => {
  it('saves markdown into the reading space with a source link', async () => {
    await saveVideoSummary('  视频笔记  ', '## 要点\n- 第一点', 'https://www.bilibili.com/video/BV1xx411c7mD');
    expect(importMock).toHaveBeenCalledTimes(1);
    const [body, title, opts] = importMock.mock.calls[0];
    expect(title).toBe('视频笔记');
    expect(body).toContain('## 要点');
    expect(body).toContain('来源：[https://www.bilibili.com/video/BV1xx411c7mD]');
    expect(opts).toMatchObject({
      readingNamespace: 'reading',
      source: 'https://www.bilibili.com/video/BV1xx411c7mD'
    });
  });
});
