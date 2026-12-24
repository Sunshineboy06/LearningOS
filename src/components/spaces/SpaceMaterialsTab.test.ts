import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const openBookBrowser = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib')>();
  return { ...actual, openBookBrowser };
});

import {
  createSpace,
  importFile,
  listArticles,
  updateArticleMeta,
  type StudySpace
} from '../../lib';
import { countHanChars, setReadRatioV2 } from '../reader/materialText';
import SpaceMaterialsTab from './SpaceMaterialsTab.svelte';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

async function createCourse(): Promise<StudySpace> {
  return createSpace({ name: `B组课程${Math.random().toString(36).slice(2, 7)}`, category: 'math' });
}

async function mountTab(spaceId: string, onOpenArticle = vi.fn()) {
  app = mount(SpaceMaterialsTab, {
    target: document.body,
    props: { spaceId, onOpenArticle }
  });
  flushSync();
  await vi.waitFor(() => expect(document.body.textContent).not.toContain('正在加载课程资料'));
  return { onOpenArticle };
}

function dropFiles(target: Element, files: File[]) {
  const event = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { files } });
  target.dispatchEvent(event);
}

describe('SpaceMaterialsTab', () => {
  it('collapses zero-value stats and filters for an empty course but keeps tools and dropzone', async () => {
    const space = await createCourse();
    await mountTab(space.id);

    const banner = document.querySelector('.stats-banner');
    expect(banner?.classList.contains('is-empty')).toBe(true);
    expect(banner?.textContent).toContain('给这门课添加第一份资料');
    expect(document.querySelector('.progress-track')).toBeNull();
    expect(document.querySelector('.stat-pills')).toBeNull();
    expect(document.querySelector('.filter-bar')).toBeNull();
    expect(document.querySelector('.dropzone')).not.toBeNull();
    const buttons = Array.from(document.querySelectorAll('button')).map((button) =>
      button.textContent?.replace(/\s+/g, ' ').trim()
    );
    expect(buttons).toContain('上传新资料');
    expect(buttons).toContain('从书架关联材料');

    // The Z-Library entry is present but only opens the site after an explicit click.
    openBookBrowser.mockClear();
    const findBook = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) =>
      button.textContent?.includes('去 Z-Library 找书')
    );
    expect(findBook).toBeTruthy();
    expect(openBookBrowser).not.toHaveBeenCalled();
    findBook!.click();
    await vi.waitFor(() => expect(openBookBrowser).toHaveBeenCalledTimes(1));
    expect(openBookBrowser).toHaveBeenCalledWith('');
  });

  it('auto-opens the article after the first single-file import', async () => {
    const space = await createCourse();
    const { onOpenArticle } = await mountTab(space.id);

    const file = new File(['First lecture text for the new course.'], '第一讲.txt', { type: 'text/plain' });
    dropFiles(document.querySelector('.dropzone')!, [file]);

    await vi.waitFor(() => expect(onOpenArticle).toHaveBeenCalledTimes(1));
    const list = await listArticles({ spaceId: space.id });
    expect(list).toHaveLength(1);
    expect(onOpenArticle).toHaveBeenCalledWith(list[0].id, list[0].lastPage);
    await vi.waitFor(() => expect(document.body.textContent).toContain('已成功导入 1 份资料'));
  });

  it('shows an in-place entry for multi-file imports and keeps partial failure reasons', async () => {
    const space = await createCourse();
    const { onOpenArticle } = await mountTab(space.id);

    const good = new File(['Batch lecture text for reading.'], '批次讲义.txt', { type: 'text/plain' });
    const bad = new File(['not supported'], '坏文件.bin', { type: 'application/octet-stream' });
    dropFiles(document.querySelector('.dropzone')!, [good, bad]);

    await vi.waitFor(() => {
      expect(document.querySelector('.import-result')).not.toBeNull();
      expect(document.querySelector('.import-error')?.textContent ?? '').toContain('坏文件.bin');
    });
    expect(onOpenArticle).not.toHaveBeenCalled();
    const openFirst = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) =>
      button.textContent?.includes('打开第一份')
    )!;
    expect(openFirst).not.toBeUndefined();
    expect(document.querySelector('.import-result-list')?.textContent).toContain('批次讲义');

    const errorBox = document.querySelector('.import-error');
    expect(errorBox?.textContent).toContain('坏文件.bin');

    openFirst.click();
    expect(onOpenArticle).toHaveBeenCalledTimes(1);
  });

  it('shows the controlled web browser entry and honest manual fallback in browser builds', async () => {
    const space = await createCourse();
    await mountTab(space.id);
    const webButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) =>
      button.textContent?.includes('浏览网页资料')
    );
    expect(webButton).toBeTruthy();
    webButton!.click();
    await vi.waitFor(() => expect(document.querySelector('.study-browser')).not.toBeNull());
    await vi.waitFor(() => expect(document.body.textContent).toContain('当前环境不能直接读取网页'));
    expect(document.body.textContent).toContain('手动下载');
    expect(document.querySelector('#study-browser-url')).toBeNull();
  });

  it('opens the web materials panel when Ice requests the study browser', async () => {
    const space = await createCourse();
    app = mount(SpaceMaterialsTab, {
      target: document.body,
      props: { spaceId: space.id, onOpenArticle: vi.fn(), browserRequest: 1 }
    });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.study-browser')).not.toBeNull());
  });

  it('shows Chinese character counts and keeps manual completion separate from the reading record', async () => {
    const space = await createCourse();
    const content = '这是一段纯中文短文，用来检查字数显示。';
    const article = await importFile(new File([content], '中文笔记.txt', { type: 'text/plain' }), {
      spaceId: space.id,
      sourceType: 'notes'
    });
    expect(article.wordCount).toBe(0);
    setReadRatioV2(article.id, 1);

    await mountTab(space.id);
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain(`${countHanChars(content).toLocaleString()} 字`)
    );
    const card = document.querySelector('.material-card')!;
    expect(card.textContent).toContain(`${countHanChars(content).toLocaleString()} 字`);
    expect(card.textContent).toContain('阅读记录：已读完');
    expect(card.querySelector('.status-badge')?.textContent?.trim()).toBe('未标记');
    expect(card.textContent).not.toContain('0 词');

    // Manual completion is independent from reading progress.
    await updateArticleMeta(article.id, { studyStatus: 'completed' });
    await vi.waitFor(() =>
      expect(document.querySelector('.status-badge')?.textContent?.trim()).toBe('已学习')
    );

    // Storage keeps the original wordCount; only the display changed.
    const stored = (await listArticles({ spaceId: space.id })).find((item) => item.id === article.id);
    expect(stored?.wordCount).toBe(0);
  });
});
