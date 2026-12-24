import type { StudyBrowserSurfaceKey } from './desktop-api';
import { browserSurfaceEval } from './desktop-api';
import { streamComplete, getAiSettings } from './ai';
import { providerToAiSettings, resolveAiProvider } from './ai-providers';
import { isProviderUsable } from './gateway';
import { importMarkdown } from './import';
import { BILIBILI_EXTRACT_SCRIPT, EXTRACT_RESULT_KEY, YOUTUBE_EXTRACT_SCRIPT } from './browser-video-scripts';

export type VideoSite = 'bilibili' | 'youtube';

export interface VideoTranscript {
  site: VideoSite;
  title: string;
  url: string;
  text: string;
}

export function videoSiteFromUrl(url: string): VideoSite | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if ((host === 'www.bilibili.com' || host === 'bilibili.com' || host === 'm.bilibili.com') && /^\/video\/BV/i.test(parsed.pathname)) {
      return 'bilibili';
    }
    if ((host === 'www.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com') && parsed.pathname === '/watch') {
      return 'youtube';
    }
  } catch {
    return null;
  }
  return null;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason ?? new Error('已取消')); return; }
    const timer = setTimeout(() => { cleanup(); resolve(); }, ms);
    const onAbort = () => { cleanup(); reject(signal?.reason ?? new Error('已取消')); };
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function extractVideoTranscript(
  surface: StudyBrowserSurfaceKey,
  url: string,
  opts: { signal?: AbortSignal } = {}
): Promise<VideoTranscript> {
  const site = videoSiteFromUrl(url);
  if (!site) throw new Error('当前页面不是支持的视频页（支持 B 站与 YouTube 视频页）');
  const script = site === 'bilibili' ? BILIBILI_EXTRACT_SCRIPT : YOUTUBE_EXTRACT_SCRIPT;
  await browserSurfaceEval(surface, script);
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    opts.signal?.throwIfAborted();
    await sleep(600, opts.signal);
    const raw = await browserSurfaceEval(surface, `JSON.stringify(window.${EXTRACT_RESULT_KEY}||null)`);
    if (!raw) continue;
    let state: { state?: string; data?: VideoTranscript; message?: string } | null = null;
    try { state = JSON.parse(raw); } catch { continue; }
    if (!state) continue;
    if (state.state === 'done' && state.data) {
      const text = String(state.data.text ?? '').trim();
      if (!text) throw new Error('没有提取到字幕文字');
      return { ...state.data, site, text };
    }
    if (state.state === 'error') throw new Error(state.message || '字幕提取失败');
  }
  throw new Error('字幕提取超时，请确认视频页已加载完成后再试');
}

export function buildVideoSummaryPrompt(transcript: VideoTranscript): { system: string; user: string } {
  const clipped = transcript.text.length > 28_000 ? transcript.text.slice(0, 28_000) + '\n…（后文过长已截断）' : transcript.text;
  return {
    system: '你是学习助手 Ice。请把视频字幕整理成适合复习的中文 Markdown 学习笔记，只基于提供的字幕内容，不要编造未出现的信息。结构固定为：开头一两句概括视频主题；## 核心要点（分点）；## 关键术语（术语：解释）；## 时间线（按 [mm:ss] 概括阶段）；## 可自测的问题（3–5 题，附简短答案）。',
    user: `视频标题：${transcript.title || '未命名视频'}\n来源：${transcript.url}\n\n字幕内容：\n${clipped}`
  };
}

export async function summarizeVideoTranscript(
  transcript: VideoTranscript,
  opts: { signal?: AbortSignal } = {}
): Promise<string> {
  const provider = resolveAiProvider(undefined, 'chat');
  let settings = isProviderUsable(provider) ? providerToAiSettings(provider!) : null;
  if (!settings) {
    const legacy = getAiSettings();
    if (isProviderUsable(legacy)) settings = legacy;
  }
  if (!settings) throw new Error('还没有配好 AI，请先在设置里配置 AI 服务后再总结视频。');
  const prompt = buildVideoSummaryPrompt(transcript);
  const text = await streamComplete(
    settings,
    [
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user }
    ],
    { feature: 'chat', signal: opts.signal, maxTokens: 2400 }
  );
  const trimmed = text.trim();
  if (!trimmed) throw new Error('AI 没有返回总结内容，请重试。');
  return trimmed;
}

export async function saveVideoSummary(title: string, markdown: string, sourceUrl: string) {
  const cleanTitle = (title.trim() || '视频学习笔记').slice(0, 80);
  const body = `${markdown.trim()}\n\n---\n\n来源：[${sourceUrl}](${sourceUrl})\n`;
  return importMarkdown(body, cleanTitle, { readingNamespace: 'reading', source: sourceUrl });
}