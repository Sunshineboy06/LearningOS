import { describe, expect, it } from 'vitest';
import {
  MAX_READER_TABS,
  READER_TABS_STORAGE_KEY,
  closeReaderTab,
  loadReaderTabs,
  openReaderTab,
  saveReaderTabs,
  updateReaderTab,
  type ReaderTab
} from './readerTabs';

const origin = (hash = '/reading', label = '阅读') => ({ label, hash });
const tab = (id: string, extra: Partial<ReaderTab> = {}): ReaderTab => ({
  id,
  title: `标题 ${id}`,
  origin: origin(),
  direct: false,
  updatedAt: 1,
  ...extra
});

describe('reader tabs', () => {
  it('opens new tabs, updates an existing tab in place and remembers its source', () => {
    const first = openReaderTab([], { id: 'a', origin: origin('/spaces/s1', '课程'), direct: false, title: 'A' });
    expect(first).toEqual([expect.objectContaining({
      id: 'a', title: 'A', origin: { label: '课程', hash: '/spaces/s1' }, direct: false
    })]);
    const second = openReaderTab(first, { id: 'b', page: 3, origin: origin(), direct: true });
    expect(second.map((item) => item.id)).toEqual(['a', 'b']);
    expect(second[1]).toMatchObject({ page: 3, direct: true });

    const reopened = openReaderTab(second, { id: 'a', page: 5, origin: origin('/footprints', '足迹'), direct: false });
    expect(reopened.map((item) => item.id)).toEqual(['a', 'b']);
    expect(reopened[0]).toMatchObject({ title: 'A', page: 5, origin: { label: '足迹', hash: '/footprints' } });
  });

  it('keeps at most the latest tabs and updates titles/pages', () => {
    let tabs: ReaderTab[] = [];
    for (let i = 0; i < MAX_READER_TABS + 3; i++) {
      tabs = openReaderTab(tabs, { id: `t${i}`, origin: origin(), direct: false });
    }
    expect(tabs).toHaveLength(MAX_READER_TABS);
    expect(tabs[0].id).toBe('t3');
    const updated = updateReaderTab(tabs, 't4', { title: '新标题', page: 2 });
    expect(updated[1]).toMatchObject({ title: '新标题', page: 2 });
    expect(updateReaderTab(updated, 'missing', { title: 'x' })).toBe(updated);
  });

  it('picks a neighbour when closing the active tab and returns null after the last one', () => {
    const tabs = [tab('a'), tab('b'), tab('c')];
    expect(closeReaderTab(tabs, 'b', 'b')).toMatchObject({ activeId: 'c' });
    expect(closeReaderTab(tabs, 'c', 'c')).toMatchObject({ activeId: 'b' });
    expect(closeReaderTab([tab('a')], 'a', 'a')).toEqual({ tabs: [], activeId: null });
    expect(closeReaderTab(tabs, 'a', 'c')).toMatchObject({ activeId: 'c' });
  });

  it('persists valid tabs and ignores malformed storage', () => {
    const storage = new Map<string, string>();
    const mock = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value); }
    } as Storage;
    const tabs = [tab('a', { origin: origin('/spaces/s1', '课程'), direct: true }), tab('b')];
    saveReaderTabs(tabs, mock);
    const loaded = loadReaderTabs(mock);
    expect(loaded).toMatchObject([
      { id: 'a', origin: { label: '课程', hash: '/spaces/s1' }, direct: true },
      { id: 'b', direct: false }
    ]);
    storage.set(READER_TABS_STORAGE_KEY, JSON.stringify([
      { id: 'bad', origin: { label: 'x', hash: 'https://evil.test' } },
      { id: 'good', origin: { label: '阅读', hash: '/reading' } },
      { id: 'good', origin: { label: '重复', hash: '/reading' } }
    ]));
    expect(loadReaderTabs(mock)).toHaveLength(1);
    storage.set(READER_TABS_STORAGE_KEY, '{broken');
    expect(loadReaderTabs(mock)).toEqual([]);
  });
});