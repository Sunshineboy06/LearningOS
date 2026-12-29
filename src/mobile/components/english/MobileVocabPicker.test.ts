import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import MobileVocabPicker from './MobileVocabPicker.svelte';

const api = vi.hoisted(() => ({
  getVocabBookWords: vi.fn(),
  listSavedWords: vi.fn()
}));

vi.mock('../../../lib', () => api);

const book = {
  id: 'cet4-frequency',
  goal: 'cet4',
  title: '四级真题高频词',
  subtitle: '76 套真题',
  description: '',
  wordCount: 527,
  frequencyLabel: '真题考频',
  difficultyLabel: '基础 / 核心 / 进阶 / 高阶',
  sourceNote: '',
  recommendedOrder: 1,
  added: true,
  active: true,
  memorizedCount: 0,
  progress: 0
};

function item(word: string, meaning: string, order: number) {
  return {
    word,
    order,
    meta: { word, rank: order * 100, cefr: 'B1', difficulty: 'core', examFrequency: order },
    entry: {
      word,
      phonetic: 'ˈæpəl',
      senses: [
        { pos: 'n.', meaning },
        { pos: 'v.', meaning: `${meaning}（动词）` }
      ],
      tags: ['cet4'],
      collins: 3,
      oxford: true,
      forms: [word]
    }
  };
}

let app: ReturnType<typeof mount> | null = null;

function mountComponent(props: Record<string, unknown>) {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  app = mount(MobileVocabPicker as Parameters<typeof mount>[0], { target: document.body, props });
  flushSync();
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  flushSync();
  await new Promise((resolve) => setTimeout(resolve, 0));
  flushSync();
}

function click(element: Element) {
  (element as HTMLElement).click();
  flushSync();
}

beforeEach(() => {
  api.getVocabBookWords.mockReset();
  api.listSavedWords.mockReset();
  api.listSavedWords.mockResolvedValue([]);
  api.getVocabBookWords.mockResolvedValue({
    items: [item('online', '在线的', 1), item('accord', '协定', 2)],
    total: 90,
    offset: 0,
    limit: 40
  });
  (window as unknown as { __LO_ANDROID__?: unknown }).__LO_ANDROID__ = { haptic: vi.fn() };
});

afterEach(() => {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  delete (window as unknown as { __LO_ANDROID__?: unknown }).__LO_ANDROID__;
  vi.restoreAllMocks();
});

describe('MobileVocabPicker 快速选词', () => {
  it('按未背筛选分页加载，选中后生成带完整释义的卡片并开始背诵', async () => {
    const onStart = vi.fn();
    const onClose = vi.fn();
    mountComponent({ book, mode: 'card', onStart, onClose });
    await settle();

    expect(api.getVocabBookWords).toHaveBeenCalledWith('cet4-frequency', {
      query: '',
      status: 'unlearned',
      offset: 0,
      limit: 40
    });
    expect(document.body.textContent).toContain('四级真题高频词');
    expect(document.body.textContent).toContain('在线的');
    expect(document.body.textContent).toContain('真题 1 次');
    expect(document.body.textContent).toContain('还有 88 词');

    click(document.querySelector('[data-picker-word="online"]')!);
    expect(document.querySelector('[data-picker-word="online"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('[data-picker-start]')?.hasAttribute('disabled')).toBe(false);

    click(document.querySelector('[data-picker-start]')!);
    expect(onStart).toHaveBeenCalledTimes(1);
    const cards = onStart.mock.calls[0][0];
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      word: 'online',
      phonetic: '/ˈæpəl/',
      kind: 'new',
      meta: { word: 'online', examFrequency: 1 }
    });
    expect(cards[0].senses).toEqual([
      { pos: 'n.', meaning: '在线的' },
      { pos: 'v.', meaning: '在线的（动词）' }
    ]);
  });

  it('已收藏的词按复习卡生成，切换筛选与搜索重新加载第一页', async () => {
    api.listSavedWords.mockResolvedValue([{ word: 'accord' }]);
    const onStart = vi.fn();
    mountComponent({ book, mode: 'list', onStart, onClose: vi.fn() });
    await settle();

    expect(document.querySelector('[data-picker-word="accord"]')?.textContent).toContain('已学');
    click(document.querySelector('[data-picker-word="accord"]')!);
    click(document.querySelector('[data-picker-start]')!);
    expect(onStart.mock.calls[0][0][0].kind).toBe('review');

    mountComponent({ book, mode: 'card', onStart: vi.fn(), onClose: vi.fn() });
    await settle();
    click(document.querySelector('[data-picker-status="all"]')!);
    await settle();
    expect(api.getVocabBookWords).toHaveBeenLastCalledWith('cet4-frequency', {
      query: '',
      status: 'all',
      offset: 0,
      limit: 40
    });

    const input = document.querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = 'app';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    await settle();
    expect(api.getVocabBookWords).toHaveBeenLastCalledWith('cet4-frequency', {
      query: 'app',
      status: 'all',
      offset: 0,
      limit: 40
    });
  });

  it('加载更多追加下一页，可全选已加载并清空选择，返回关闭面板', async () => {
    const onStart = vi.fn();
    const onClose = vi.fn();
    api.getVocabBookWords
      .mockResolvedValueOnce({
        items: [item('online', '在线的', 1), item('accord', '协定', 2)],
        total: 3,
        offset: 0,
        limit: 40
      })
      .mockResolvedValueOnce({
        items: [item('career', '职业', 3)],
        total: 3,
        offset: 2,
        limit: 40
      });
    mountComponent({ book, mode: 'card', onStart, onClose });
    await settle();

    click(document.querySelector('.m-picker-more')!);
    await settle();
    expect(api.getVocabBookWords).toHaveBeenLastCalledWith('cet4-frequency', {
      query: '',
      status: 'unlearned',
      offset: 2,
      limit: 40
    });
    expect(document.querySelector('[data-picker-word="career"]')).not.toBeNull();

    click(document.querySelector('.m-picker-select-page')!);
    expect(document.querySelector('.m-picker-bar-info')?.textContent).toContain('3');
    click(document.querySelector('.m-picker-clear-sel')!);
    expect(document.querySelector('[data-picker-start]')?.hasAttribute('disabled')).toBe(true);

    click(document.querySelector('.m-picker-back')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('每行提供朗读按钮，点击只发音不勾选单词', async () => {
    const onSpeak = vi.fn();
    mountComponent({ book, mode: 'card', onStart: vi.fn(), onClose: vi.fn(), onSpeak });
    await settle();
    const speak = document.querySelector<HTMLButtonElement>('[data-picker-speak="online"]');
    expect(speak).not.toBeNull();
    expect(speak?.getAttribute('aria-label')).toBe('朗读 online');
    click(speak!);
    expect(onSpeak).toHaveBeenCalledWith('online');
    expect(document.querySelector('[data-picker-word="online"]')?.getAttribute('aria-pressed')).toBe('false');
    expect(document.querySelector('[data-picker-start]')?.hasAttribute('disabled')).toBe(true);
  });

  it('没有词书时提示先去选词书', async () => {
    const onClose = vi.fn();
    mountComponent({ book: null, mode: 'card', onStart: vi.fn(), onClose });
    await settle();
    expect(document.body.textContent).toContain('请先选择一本词书');
    expect(api.getVocabBookWords).not.toHaveBeenCalled();
    click(document.querySelector('.m-picker-primary')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
