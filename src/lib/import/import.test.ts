import { describe, expect, it, vi } from 'vitest';
import { bookmarkletSource, importFile, importHtml, listenForBookmarklet } from './index';
import { ImportError } from './errors';
import articleHtml from './fixtures/article.html?raw';

const origin = 'https://field-notes.example';
const url = origin + '/research/wetlands';

describe('HTML and file import', () => {
  it('extracts metadata, structural blocks and plain table rows', async () => {
    const article = await importHtml(articleHtml, url);
    expect(article).toMatchObject({
      title: 'How wetlands protect a coastline',
      kind: 'web',
      siteName: 'Field Notes',
      byline: 'Ada Chen',
      source: url
    });
    expect(article.blocks).toEqual(expect.arrayContaining([
      { type: 'h2', text: 'Field observations' },
      { type: 'quote', text: 'The soil changes slowly. We returned the next spring.' },
      { type: 'li', text: 'Record the weather' },
      { type: 'li', text: 'Check wind direction' },
      { type: 'pre', text: 'rainfall = 4 depth = 7' },
      { type: 'p', text: 'Site Observation' },
      { type: 'p', text: 'North marsh Fine sediment' }
    ]));
    expect(article.blocks.map(({ text }) => text).join(' ')).not.toMatch(/<a|Navigation|should not/);
  });

  it('rejects empty HTML with an ImportError', async () => {
    await expect(importHtml('<html><body><img alt="Only a picture"></body></html>'))
      .rejects.toMatchObject({ name: 'ImportError', code: 'empty' });
  });

  it('imports text and local HTML with their filenames as the source', async () => {
    const text = await importFile(new File(['First line\ncontinues.\n\nSecond paragraph.'], 'Reading.MD'));
    expect(text).toMatchObject({
      title: 'Reading',
      kind: 'text',
      source: 'Reading.MD',
      blocks: [
        { type: 'p', text: 'First line continues.' },
        { type: 'p', text: 'Second paragraph.' }
      ]
    });
    const html = await importFile(new File([articleHtml], 'wetlands.htm'));
    expect(html).toMatchObject({ title: 'How wetlands protect a coastline', source: 'wetlands.htm' });
  });

  it('rejects large and unknown files before reading them', async () => {
    const large = new File([], 'paper.pdf');
    Object.defineProperty(large, 'size', { value: 50 * 1024 * 1024 + 1 });
    await expect(importFile(large)).rejects.toMatchObject({ code: 'too-large' });
    await expect(importFile(new File([], 'paper.docx'))).rejects.toMatchObject({ code: 'unsupported' });
  });
});

describe('bookmarklet import', () => {
  const payload = { type: 'learningos:import', v: 1, url, title: 'Wetlands', html: articleHtml };

  it('acknowledges retries and imports each page only once', async () => {
    const acknowledge = vi.fn();
    const source = { postMessage: acknowledge } as unknown as Window;
    const onArticle = vi.fn();
    const onError = vi.fn();
    const unsubscribe = listenForBookmarklet(onArticle, onError);
    try {
      for (let i = 0; i < 3; i++) window.dispatchEvent(new MessageEvent('message', { data: payload, origin, source }));
      expect(acknowledge.mock.calls).toEqual(Array.from({ length: 3 }, () => [{ type: 'learningos:ack' }, origin]));
      await vi.waitFor(() => expect(onArticle).toHaveBeenCalledTimes(1));
      expect(onArticle).toHaveBeenCalledWith(expect.objectContaining({ source: url }));
      expect(onError).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
    }
    window.dispatchEvent(new MessageEvent('message', { data: payload, origin, source }));
    expect(acknowledge).toHaveBeenCalledTimes(3);
  });

  it('rejects oversized UTF-8 payloads and ignores invalid messages', () => {
    const acknowledge = vi.fn();
    const source = { postMessage: acknowledge } as unknown as Window;
    const onArticle = vi.fn();
    const onError = vi.fn();
    const unsubscribe = listenForBookmarklet(onArticle, onError);
    try {
      window.dispatchEvent(new MessageEvent('message', { data: { ...payload, v: 2 }, origin, source }));
      window.dispatchEvent(new MessageEvent('message', { data: payload, origin: 'https://elsewhere.example', source }));
      const data = { ...payload, html: '字'.repeat(Math.ceil((8 * 1024 * 1024 + 1) / 3)) };
      window.dispatchEvent(new MessageEvent('message', { data, origin, source }));
      window.dispatchEvent(new MessageEvent('message', { data, origin, source }));
      expect(acknowledge).toHaveBeenCalledTimes(2);
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith(expect.any(ImportError));
      expect(onError.mock.calls[0][0]).toMatchObject({ code: 'too-large' });
      expect(onArticle).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
    }
  });

  it('opens the app, posts every 300 ms and stops after an authenticated acknowledgement', () => {
    const app = 'https://reader.example/path%20name/#/settings';
    const target = 'https://reader.example';
    const alerts = vi.fn();
    const send = vi.fn();
    const popUp = { postMessage: send };
    const open = vi.fn(() => popUp);
    const addListener = vi.fn();
    const removeListener = vi.fn();
    const startInterval = vi.fn((_retry: () => void, _delay: number) => 1);
    const startTimeout = vi.fn(() => 2);
    const clearInterval = vi.fn();
    const clearTimeout = vi.fn();
    const bookmark = bookmarkletSource(app);
    expect(bookmark).toMatch(/^javascript:/);
    const run = new Function(
      'document', 'location', 'alert', 'open', 'addEventListener', 'removeEventListener',
      'setInterval', 'setTimeout', 'clearInterval', 'clearTimeout', bookmark.slice('javascript:'.length)
    );
    run(
      { contentType: 'text/html', title: payload.title, documentElement: { outerHTML: articleHtml } },
      { href: url }, alerts, open, addListener, removeListener, startInterval, startTimeout, clearInterval, clearTimeout
    );
    expect(open).toHaveBeenCalledWith(target + '/path%20name/#/import', 'learningos-import');
    expect(send).toHaveBeenCalledWith(payload, target);
    expect(startInterval).toHaveBeenCalledWith(expect.any(Function), 300);
    expect(startTimeout).toHaveBeenCalledWith(expect.any(Function), 15000);
    const retry = startInterval.mock.calls[0][0];
    retry();
    expect(send).toHaveBeenCalledTimes(2);
    const ack = addListener.mock.calls[0][1];
    ack({ source: popUp, origin, data: { type: 'learningos:ack' } });
    expect(clearInterval).not.toHaveBeenCalled();
    ack({ source: popUp, origin: target, data: { type: 'learningos:ack' } });
    expect(clearInterval).toHaveBeenCalledWith(1);
    expect(clearTimeout).toHaveBeenCalledWith(2);
    expect(removeListener).toHaveBeenCalledWith('message', ack);
    expect(alerts).not.toHaveBeenCalled();
  });

  it('prompts users viewing a PDF to download it before importing', () => {
    const alert = vi.fn();
    const open = vi.fn();
    const script = bookmarkletSource('https://reader.example/').slice('javascript:'.length);
    new Function('document', 'alert', 'open', script)({ contentType: 'application/pdf' }, alert, open);
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('下载 PDF'));
    expect(open).not.toHaveBeenCalled();
  });
});
