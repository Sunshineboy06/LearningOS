import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const mocks = vi.hoisted(() => ({
  listSpaces: vi.fn(),
  listArticles: vi.fn()
}));

vi.mock('../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib')>();
  return { ...actual, ...mocks };
});

import CommandPalette from './CommandPalette.svelte';

let app: ReturnType<typeof mount> | null = null;

function mountPalette() {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  const onClose = vi.fn();
  const onNavigate = vi.fn();
  app = mount(CommandPalette, {
    target: document.body,
    props: { open: true, onClose, onNavigate }
  });
  flushSync();
  return { onClose, onNavigate };
}

function search(term: string) {
  const input = document.querySelector<HTMLInputElement>('.cmd-input')!;
  input.value = term;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.listSpaces.mockResolvedValue([]);
  mocks.listArticles.mockResolvedValue([]);
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('CommandPalette navigation commands', () => {
  it('splits vocabulary review, knowledge flashcards and learn-new-words commands', () => {
    const cases: Array<{ query: string; title: string; hash: string }> = [
      { query: '今日复习', title: '英语生词 · 今日复习', hash: '#/review?tab=words' },
      { query: '知识闪卡', title: '知识闪卡', hash: '#/review?tab=cards' },
      { query: '学新词', title: '背单词 · 学新词', hash: '#/review' }
    ];
    for (const entry of cases) {
      const { onNavigate, onClose } = mountPalette();
      search(entry.query);
      expect(document.body.textContent).not.toContain('统一复习队列');
      const item = [...document.querySelectorAll<HTMLButtonElement>('.cmd-item')].find((button) =>
        button.querySelector('.cmd-item-title')?.textContent?.includes(entry.title)
      );
      expect(item, entry.title).toBeTruthy();
      item!.click();
      flushSync();
      expect(onNavigate).toHaveBeenCalledWith(entry.hash);
      expect(onClose).toHaveBeenCalled();
    }
  });

  it('never advertises the retired unified review queue description', () => {
    mountPalette();
    search('复习');
    expect(document.body.textContent).not.toContain('统一复习队列');
    expect(document.body.textContent).toContain('英语生词 · 今日复习');
    expect(document.body.textContent).toContain('知识闪卡');
  });
});
